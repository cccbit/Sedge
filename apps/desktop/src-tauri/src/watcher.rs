use crate::fs_vault::{notes_root, now_ms};
use crate::models::ExternalChangeEvent;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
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

            for path in event.paths {
                let normalized_event_path = canonicalize_lossy(&path);
                let Ok(rel_path) = normalized_event_path
                    .strip_prefix(&notes_for_cb)
                    .or_else(|_| path.strip_prefix(&notes_for_cb))
                else {
                    continue;
                };
                if rel_path
                    .components()
                    .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
                {
                    continue;
                }
                let rel = rel_path.to_string_lossy().replace('\\', "/");

                // 忽略应用自身刚刚触发的保存事件（同时兼容 .table 目录下的子文件 schema.json / records.jsonl）
                {
                    let map = self_writes.lock().unwrap_or_else(|e| e.into_inner());
                    let is_self_write = map.iter().any(|(written, ts)| {
                        now - *ts < 1500
                            && (rel == *written || rel.starts_with(&format!("{}/", written)))
                    });
                    if is_self_write {
                        continue;
                    }
                }

                let payload = ExternalChangeEvent {
                    kind: kind_str.to_string(),
                    relative_path: rel,
                    timestamp_ms: now_ms(),
                };
                let _ = app.emit("sedge://external-change", payload);
            }
        })
        .map_err(|e| format!("初始化文件监听器失败: {}", e))?;

        watcher
            .watch(Path::new(&notes_dir), RecursiveMode::Recursive)
            .map_err(|e| format!("监听 notes 目录失败: {}", e))?;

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
