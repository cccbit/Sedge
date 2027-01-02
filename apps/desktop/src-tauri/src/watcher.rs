use crate::fs_vault::{notes_root, now_ms};
use crate::models::ExternalChangeEvent;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

pub struct VaultWatcherState {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_root: Mutex<Option<PathBuf>>,
    /// 记录应用自身最近写入的相对路径与时间戳，过滤 1500ms 内的自触发文件监听回声
    recent_self_writes: Arc<Mutex<HashMap<String, i64>>>,
    /// 批量恢复（快照/ZIP）期间的静默截止时间戳（ms），避免产生数百条虚假外部变更风暴
    suppress_all_until_ms: Arc<Mutex<i64>>,
}

impl Default for VaultWatcherState {
    fn default() -> Self {
        Self {
            watcher: Mutex::new(None),
            watched_root: Mutex::new(None),
            recent_self_writes: Arc::new(Mutex::new(HashMap::new())),
            suppress_all_until_ms: Arc::new(Mutex::new(0)),
        }
    }
}

fn canonicalize_lossy(path: &Path) -> PathBuf {
    let raw = fs_canonicalize(path);
    let s = raw.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        raw
    }
}

fn fs_canonicalize(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn path_has_hidden_segment_under(path: &Path, base: &Path) -> bool {
    if let Ok(rel) = path.strip_prefix(base) {
        return rel
            .components()
            .any(|c| c.as_os_str().to_string_lossy().starts_with('.'));
    }
    let path_str = path.to_string_lossy();
    let trimmed = path_str.strip_prefix(r"\\?\").unwrap_or(&path_str);
    let base_str = base.to_string_lossy();
    let base_trimmed = base_str.strip_prefix(r"\\?\").unwrap_or(&base_str);
    #[cfg(target_os = "windows")]
    let rest = {
        let p_low = trimmed.replace('/', "\\").to_lowercase();
        let b_low = base_trimmed.replace('/', "\\").to_lowercase();
        if p_low.starts_with(&b_low) {
            Some(&trimmed[b_low.len()..])
        } else {
            None
        }
    };
    #[cfg(not(target_os = "windows"))]
    let rest = trimmed.strip_prefix(base_trimmed);

    if let Some(sub) = rest {
        return sub
            .trim_start_matches(['/', '\\'])
            .split(['/', '\\'])
            .any(|seg| seg.starts_with('.'));
    }
    false
}

fn is_self_write_match(rel: &str, written: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        let r = rel.to_lowercase();
        let w = written.to_lowercase();
        return r == w || r.starts_with(&format!("{}/", w));
    }
    #[cfg(not(target_os = "windows"))]
    {
        rel == written || rel.starts_with(&format!("{}/", written))
    }
}

impl VaultWatcherState {
    pub fn mark_self_write(&self, relative_path: &str) {
        let mut map = self
            .recent_self_writes
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let now = now_ms();
        map.retain(|_, ts| now - *ts < 2000);
        map.insert(relative_path.replace('\\', "/"), now);
    }

    pub fn suppress_temporarily(&self, duration_ms: i64) {
        let mut guard = self
            .suppress_all_until_ms
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let target = now_ms().saturating_add(duration_ms);
        if target > *guard {
            *guard = target;
        }
    }

    pub fn stop(&self) {
        let watched = {
            let mut root_guard = self.watched_root.lock().unwrap_or_else(|e| e.into_inner());
            root_guard.take()
        };
        let mut guard = self.watcher.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut w) = guard.take() {
            if let Some(vault_root) = watched {
                let notes_dir = canonicalize_lossy(&notes_root(&vault_root));
                let _ = w.unwatch(&notes_dir);
            }
            drop(w);
        }
    }

    pub fn watch_vault(&self, app: AppHandle, vault_root: PathBuf) -> Result<(), String> {
        // 先释放旧 watcher 并清空旧库自写缓存
        {
            let mut guard = self.watcher.lock().unwrap_or_else(|e| e.into_inner());
            *guard = None;
        }
        {
            let mut map = self
                .recent_self_writes
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            map.clear();
        }

        let notes_dir = canonicalize_lossy(&notes_root(&vault_root));
        let self_writes = Arc::clone(&self.recent_self_writes);
        let suppress_until = Arc::clone(&self.suppress_all_until_ms);
        let notes_for_cb = notes_dir.clone();
        // 200ms 批量防抖合并队列：将 OS 连续事件与外部同步批量变更合并，避免前端刷新风暴
        let pending_events: Arc<Mutex<HashMap<String, ExternalChangeEvent>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let flush_scheduled = Arc::new(AtomicBool::new(false));
        let app_for_cb = app.clone();

        let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            let Ok(event) = res else { return };
            let now = now_ms();
            {
                let until = *suppress_until.lock().unwrap_or_else(|e| e.into_inner());
                if now <= until {
                    return;
                }
            }
            let kind_str = match event.kind {
                EventKind::Create(_) => "created",
                EventKind::Modify(_) => "modified",
                EventKind::Remove(_) => "deleted",
                _ => return,
            };

            let mut queued_any = false;
            for path in event.paths {
                // 先按路径字符串快速跳过 .sedge/.git/.assets 等隐藏目录，避免触发昂贵的 canonicalize 系统调用
                if path_has_hidden_segment_under(&path, &notes_for_cb) {
                    continue;
                }
                // 优先直接 strip_prefix，仅在前缀不匹配（如 8.3 短路径或盘符大小写差异）时才回退 canonicalize
                let owned_canon;
                let rel_path = match path.strip_prefix(&notes_for_cb) {
                    Ok(r) => r,
                    Err(_) => {
                        owned_canon = canonicalize_lossy(&path);
                        match owned_canon.strip_prefix(&notes_for_cb) {
                            Ok(r) => r,
                            Err(_) => continue,
                        }
                    }
                };
                if rel_path
                    .components()
                    .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
                {
                    continue;
                }
                let rel = rel_path.to_string_lossy().replace('\\', "/");

                // 忽略应用自身刚刚触发的保存事件（Windows 大小写不敏感，并兼容 .table 目录子文件）
                {
                    let map = self_writes.lock().unwrap_or_else(|e| e.into_inner());
                    let is_self_write = map
                        .iter()
                        .any(|(written, ts)| now - *ts < 1500 && is_self_write_match(&rel, written));
                    if is_self_write {
                        continue;
                    }
                }

                let payload = ExternalChangeEvent {
                    kind: kind_str.to_string(),
                    relative_path: rel.clone(),
                    timestamp_ms: now_ms(),
                };
                {
                    let mut pending = pending_events.lock().unwrap_or_else(|e| e.into_inner());
                    pending.insert(rel, payload);
                    queued_any = true;
                }
            }

            if queued_any
                && flush_scheduled
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok()
            {
                let pending_clone = Arc::clone(&pending_events);
                let scheduled_clone = Arc::clone(&flush_scheduled);
                let app_clone = app_for_cb.clone();
                // 使用 spawn_blocking 承载 200ms 批量防抖等待，严禁在 Tokio async worker 中调用阻塞 sleep
                tauri::async_runtime::spawn_blocking(move || {
                    std::thread::sleep(std::time::Duration::from_millis(200));
                    scheduled_clone.store(false, Ordering::SeqCst);
                    let drained: Vec<ExternalChangeEvent> = {
                        let mut pending = pending_clone.lock().unwrap_or_else(|e| e.into_inner());
                        pending.drain().map(|(_, ev)| ev).collect()
                    };
                    if !drained.is_empty() {
                        let _ = app_clone.emit("sedge://external-changes", drained);
                    }
                });
            }
        })
        .map_err(|e| crate::i18n::err_code("WATCHER_INIT_FAILED", e))?;

        watcher
            .watch(Path::new(&notes_dir), RecursiveMode::Recursive)
            .map_err(|e| crate::i18n::err_code("WATCHER_INIT_FAILED", e))?;

        {
            let mut guard = self.watcher.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(watcher);
        }
        {
            let mut root_guard = self.watched_root.lock().unwrap_or_else(|e| e.into_inner());
            *root_guard = Some(vault_root);
        }
        Ok(())
    }
}
