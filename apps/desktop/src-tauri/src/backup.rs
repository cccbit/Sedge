use crate::fs_vault::validate_single_segment_id;
use crate::index_db;
use crate::models::{
    RestoreSnapshotResult, SnapshotEntry, ZipBackupResult, ZipRestoreValidation,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotMeta {
    id: String,
    created_at_ms: i64,
    reason: String,
    file_count: usize,
    total_bytes: u64,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn snapshots_root(vault_root: &Path) -> PathBuf {
    vault_root.join(".sedge").join("sync").join("snapshots")
}

fn is_safe_relative_path(raw: &str) -> bool {
    if raw.is_empty() || raw.contains('\0') {
        return false;
    }
    let normalized = raw.replace('\\', "/");
    if normalized.starts_with('/') {
        return false;
    }
    let p = Path::new(&normalized);
    if p.is_absolute() {
        return false;
    }
    let mut has_normal = false;
    for comp in p.components() {
        match comp {
            Component::Normal(_) => has_normal = true,
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return false,
        }
    }
    has_normal
}

fn collect_backup_files(vault_root: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    let mut files = Vec::new();

    // 1. 收集根目录下的所有开放文档文件（自动跳过 .sedge、.assets、.git 等隐藏目录）
    if vault_root.exists() {
        for entry in WalkDir::new(vault_root)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
            .filter_map(|e| e.ok())
        {
            if !entry.file_type().is_file() || entry.file_type().is_symlink() {
                continue;
            }
            let rel = entry
                .path()
                .strip_prefix(vault_root)
                .map_err(|e| format!("路径前缀计算失败: {}", e))?;
            let rel_posix = rel.to_string_lossy().replace('\\', "/");
            files.push((rel_posix, entry.path().to_path_buf()));
        }
    }

    // 2. 收集 .assets 与 .sedge/config（不含可重建的 .sedge/cache）
    let extra_targets = [
        (".assets", vault_root.join(".assets")),
        (".sedge/config", vault_root.join(".sedge").join("config")),
    ];

    for (prefix, dir) in extra_targets {
        if !dir.exists() {
            continue;
        }
        for entry in WalkDir::new(&dir)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
            .filter_map(|e| e.ok())
        {
            if !entry.file_type().is_file() || entry.file_type().is_symlink() {
                continue;
            }
            let rel = entry
                .path()
                .strip_prefix(&dir)
                .map_err(|e| format!("路径前缀计算失败: {}", e))?;
            let rel_posix = rel.to_string_lossy().replace('\\', "/");
            let archive_path = format!("{}/{}", prefix, rel_posix);
            files.push((archive_path, entry.path().to_path_buf()));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(files)
}

/// 创建本地完整快照（存入 `.sedge/sync/snapshots/<id>/`，不含可重建的 `.sedge/cache`）
pub fn create_snapshot(vault_root: &Path, reason: Option<String>) -> Result<SnapshotEntry, String> {
    let ts = now_ms();
    let id = format!("snap_{}_{}", ts, &uuid::Uuid::new_v4().to_string()[..6]);
    let snap_dir = snapshots_root(vault_root).join(&id);
    let data_dir = snap_dir.join("data");
    fs::create_dir_all(&data_dir).map_err(|e| format!("创建快照目录失败: {}", e))?;

    let files = collect_backup_files(vault_root)?;
    let mut total_bytes: u64 = 0;

    for (rel_path, src_path) in &files {
        let dest = data_dir.join(rel_path);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建快照子目录失败: {}", e))?;
        }
        let bytes = fs::read(src_path).map_err(|e| format!("读取源文件失败: {}", e))?;
        total_bytes += bytes.len() as u64;
        crate::fs_vault::write_atomic(&dest, &bytes)
            .map_err(|e| format!("原子写入快照文件失败: {}", e))?;
    }

    let meta = SnapshotMeta {
        id: id.clone(),
        created_at_ms: ts,
        reason: reason.unwrap_or_else(|| "手动快照".to_string()),
        file_count: files.len(),
        total_bytes,
    };

    let meta_json =
        serde_json::to_string_pretty(&meta).map_err(|e| format!("序列化快照元数据失败: {}", e))?;
    crate::fs_vault::write_atomic(&snap_dir.join("snapshot.json"), meta_json.as_bytes())
        .map_err(|e| format!("原子写入快照元数据失败: {}", e))?;

    Ok(SnapshotEntry {
        id: meta.id,
        created_at_ms: meta.created_at_ms,
        reason: meta.reason,
        file_count: meta.file_count,
        total_bytes: meta.total_bytes,
    })
}

pub fn list_snapshots(vault_root: &Path) -> Result<Vec<SnapshotEntry>, String> {
    let root = snapshots_root(vault_root);
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(&root).map_err(|e| format!("读取快照目录失败: {}", e))? {
        let entry = entry.map_err(|e| format!("遍历快照目录项失败: {}", e))?;
        if !entry.path().is_dir() {
            continue;
        }
        let meta_path = entry.path().join("snapshot.json");
        if !meta_path.exists() {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&meta_path) {
            if let Ok(meta) = serde_json::from_str::<SnapshotMeta>(&raw) {
                items.push(SnapshotEntry {
                    id: meta.id,
                    created_at_ms: meta.created_at_ms,
                    reason: meta.reason,
                    file_count: meta.file_count,
                    total_bytes: meta.total_bytes,
                });
            }
        }
    }
    items.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
    Ok(items)
}

pub fn restore_snapshot(
    vault_root: &Path,
    snapshot_id: &str,
) -> Result<RestoreSnapshotResult, String> {
    let safe_id = validate_single_segment_id(snapshot_id)?;
    let data_dir = snapshots_root(vault_root).join(safe_id).join("data");
    if !data_dir.exists() {
        return Err(format!("快照不存在: {}", snapshot_id));
    }

    let mut restored_files = 0usize;
    for entry in WalkDir::new(&data_dir).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = entry
            .path()
            .strip_prefix(&data_dir)
            .map_err(|e| format!("解析快照路径失败: {}", e))?;
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if !is_safe_relative_path(&rel_str) {
            continue;
        }
        // 兼容旧版快照中的 .workspace/config/ 与 notes/ 路径
        let mapped_rel = if let Some(rest) = rel_str.strip_prefix(".workspace/config/") {
            format!(".sedge/config/{}", rest)
        } else if let Some(rest) = rel_str.strip_prefix("notes/") {
            rest.to_string()
        } else {
            rel_str
        };
        let target = crate::fs_vault::safe_resolve_under(vault_root, &mapped_rel)?;
        let bytes = fs::read(entry.path()).map_err(|e| format!("读取快照文件失败: {}", e))?;
        crate::fs_vault::write_atomic(&target, &bytes)
            .map_err(|e| format!("原子恢复文件失败: {}", e))?;
        restored_files += 1;
    }

    let _ = index_db::rebuild_search_index(vault_root);
    Ok(RestoreSnapshotResult { restored_files })
}

pub fn delete_snapshot(vault_root: &Path, snapshot_id: &str) -> Result<(), String> {
    let safe_id = validate_single_segment_id(snapshot_id)?;
    let snap_dir = snapshots_root(vault_root).join(safe_id);
    if snap_dir.exists() {
        fs::remove_dir_all(&snap_dir).map_err(|e| format!("删除快照失败: {}", e))?;
    }
    Ok(())
}

// =========================================================================
// 纯 Rust 标准 ZIP (Store + 256项查表 IEEE CRC32) 打包与解包（零外部依赖，兼容全平台）
// =========================================================================

const CRC32_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            if (c & 1) != 0 {
                c = (c >> 1) ^ 0xEDB8_8320;
            } else {
                c >>= 1;
            }
            k += 1;
        }
        table[i] = c;
        i += 1;
    }
    table
};

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc = CRC32_TABLE[((crc ^ b as u32) & 0xFF) as usize] ^ (crc >> 8);
    }
    !crc
}

pub fn encode_zip_store(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central_dir = Vec::new();

    for (name, data) in entries {
        let name_bytes = name.as_bytes();
        let crc = crc32_ieee(data);
        let size = data.len() as u32;
        let local_offset = out.len() as u32;

        // Local File Header (PK\x03\x04)
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed
        out.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        out.extend_from_slice(&0u16.to_le_bytes()); // method: Store
        out.extend_from_slice(&0u16.to_le_bytes()); // mod time
        out.extend_from_slice(&0u16.to_le_bytes()); // mod date
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra len
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        // Central Directory Header (PK\x01\x02)
        central_dir.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version made by
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version needed
        central_dir.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // method: Store
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&crc.to_le_bytes());
        central_dir.extend_from_slice(&size.to_le_bytes());
        central_dir.extend_from_slice(&size.to_le_bytes());
        central_dir.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // extra len
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // comment len
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // disk start
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // internal attr
        central_dir.extend_from_slice(&0u32.to_le_bytes()); // external attr
        central_dir.extend_from_slice(&local_offset.to_le_bytes());
        central_dir.extend_from_slice(name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central_dir.len() as u32;
    out.extend_from_slice(&central_dir);

    // End of Central Directory (PK\x05\x06)
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // disk num
    out.extend_from_slice(&0u16.to_le_bytes()); // cd start disk
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // comment len
    out
}

pub fn decode_zip_store(bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut entries = Vec::new();
    let mut pos = 0usize;

    while pos + 4 <= bytes.len() {
        let sig = u32::from_le_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]);
        if sig == 0x0201_4b50 || sig == 0x0605_4b50 {
            break;
        }
        if sig != 0x0403_4b50 {
            return Err(format!("ZIP 文件头签名异常 (offset={})", pos));
        }
        if pos + 30 > bytes.len() {
            return Err("ZIP 本地文件头截断".to_string());
        }
        let method = u16::from_le_bytes([bytes[pos + 8], bytes[pos + 9]]);
        if method != 0 {
            return Err(format!(
                "当前仅支持未压缩(Store)标准归档包，检测到压缩方法 {}",
                method
            ));
        }
        let expected_crc =
            u32::from_le_bytes([bytes[pos + 14], bytes[pos + 15], bytes[pos + 16], bytes[pos + 17]]);
        let comp_size = u32::from_le_bytes([
            bytes[pos + 18],
            bytes[pos + 19],
            bytes[pos + 20],
            bytes[pos + 21],
        ]) as usize;
        let name_len = u16::from_le_bytes([bytes[pos + 26], bytes[pos + 27]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[pos + 28], bytes[pos + 29]]) as usize;

        let name_start = pos.checked_add(30).ok_or("ZIP 偏移溢出")?;
        let name_end = name_start.checked_add(name_len).ok_or("ZIP 偏移溢出")?;
        let data_start = name_end.checked_add(extra_len).ok_or("ZIP 偏移溢出")?;
        let data_end = data_start.checked_add(comp_size).ok_or("ZIP 偏移溢出")?;
        if data_end > bytes.len() {
            return Err("ZIP 条目数据长度越界".to_string());
        }
        if entries.len() >= 50_000 {
            return Err("ZIP 归档条目数量超过安全上限 (50000)".to_string());
        }

        let name = String::from_utf8(bytes[name_start..name_end].to_vec())
            .map_err(|_| "ZIP 条目文件名非有效 UTF-8".to_string())?;
        let data = bytes[data_start..data_end].to_vec();
        if crc32_ieee(&data) != expected_crc {
            return Err(format!("ZIP 条目 CRC32 校验失败: {}", name));
        }

        entries.push((name, data));
        pos = data_end;
    }

    Ok(entries)
}

/// 导出整库 ZIP 归档包（自动跳过 `.sedge/cache` 与历史快照目录）
pub fn export_vault_zip(
    vault_root: &Path,
    target_zip_path: Option<String>,
) -> Result<ZipBackupResult, String> {
    let ts = now_ms();
    let files = collect_backup_files(vault_root)?;
    let mut entries = Vec::with_capacity(files.len());

    for (archive_path, disk_path) in &files {
        let data = fs::read(disk_path).map_err(|e| format!("读取备份文件失败: {}", e))?;
        entries.push((archive_path.clone(), data));
    }

    let zip_bytes = encode_zip_store(&entries);
    let output_path = match target_zip_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => {
            let backup_dir = vault_root.join(".sedge").join("sync").join("backups");
            fs::create_dir_all(&backup_dir).map_err(|e| format!("创建备份目录失败: {}", e))?;
            backup_dir.join(format!("sedge-vault-backup-{}.zip", ts))
        }
    };

    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建导出目标目录失败: {}", e))?;
    }
    crate::fs_vault::write_atomic(&output_path, &zip_bytes)
        .map_err(|e| format!("原子写入 ZIP 备份文件失败: {}", e))?;

    Ok(ZipBackupResult {
        output_path: output_path.to_string_lossy().to_string(),
        file_count: entries.len(),
        total_bytes: zip_bytes.len() as u64,
        created_at_ms: ts,
    })
}

/// 校验并按需恢复整库 ZIP 归档（支持 dry_run 仅校验不落盘）
pub fn validate_and_restore_vault_zip(
    vault_root: &Path,
    zip_path: &str,
    dry_run: bool,
) -> Result<ZipRestoreValidation, String> {
    let raw_bytes = fs::read(zip_path).map_err(|e| format!("读取 ZIP 归档失败: {}", e))?;
    let entries = match decode_zip_store(&raw_bytes) {
        Ok(list) => list,
        Err(err) => {
            return Ok(ZipRestoreValidation {
                valid: false,
                dry_run,
                note_file_count: 0,
                asset_file_count: 0,
                config_file_count: 0,
                warnings: Vec::new(),
                errors: vec![err],
                restored_files: None,
            });
        }
    };

    let mut note_file_count = 0usize;
    let mut asset_file_count = 0usize;
    let mut config_file_count = 0usize;
    let mut warnings = Vec::new();
    let mut errors = Vec::new();

    for (raw_name, _) in &entries {
        let name = raw_name.replace('\\', "/");
        if name.ends_with('/') {
            continue;
        }
        if !is_safe_relative_path(&name) {
            errors.push(format!("检测到不安全路径穿越条目: {}", raw_name));
            continue;
        }
        if name.starts_with(".assets/") || name.starts_with("assets/") {
            asset_file_count += 1;
        } else if name.starts_with(".sedge/config/") || name.starts_with(".workspace/config/") {
            config_file_count += 1;
        } else if !name.starts_with('.') {
            note_file_count += 1;
        } else {
            warnings.push(format!("忽略非标准归档条目: {}", raw_name));
        }
    }

    if note_file_count == 0 && config_file_count == 0 {
        errors.push("归档包中未包含有效的文档或 .sedge/config/ 内容".to_string());
    }

    let valid = errors.is_empty();
    if dry_run || !valid {
        return Ok(ZipRestoreValidation {
            valid,
            dry_run,
            note_file_count,
            asset_file_count,
            config_file_count,
            warnings,
            errors,
            restored_files: None,
        });
    }

    // 恢复前先自动保留一份本地安全快照
    let _ = create_snapshot(vault_root, Some("ZIP 恢复前自动保护快照".to_string()));

    let mut restored_files = 0usize;
    for (raw_name, data) in &entries {
        let name = raw_name.replace('\\', "/");
        if name.ends_with('/') || !is_safe_relative_path(&name) {
            continue;
        }
        let is_allowed = !name.starts_with('.')
            || name.starts_with(".assets/")
            || name.starts_with(".sedge/config/")
            || name.starts_with(".workspace/config/");
        if !is_allowed {
            continue;
        }
        // 兼容旧版 ZIP 备份包中的 .workspace/config/、assets/ 与 notes/
        let mapped_name = if let Some(rest) = name.strip_prefix(".workspace/config/") {
            format!(".sedge/config/{}", rest)
        } else if let Some(rest) = name.strip_prefix("assets/") {
            format!(".assets/{}", rest)
        } else if let Some(rest) = name.strip_prefix("notes/") {
            rest.to_string()
        } else {
            name
        };
        let dest = crate::fs_vault::safe_resolve_under(vault_root, &mapped_name)?;
        crate::fs_vault::write_atomic(&dest, data)
            .map_err(|e| format!("原子写入恢复文件失败: {}", e))?;
        restored_files += 1;
    }

    let _ = index_db::rebuild_search_index(vault_root);

    Ok(ZipRestoreValidation {
        valid: true,
        dry_run: false,
        note_file_count,
        asset_file_count,
        config_file_count,
        warnings,
        errors,
        restored_files: Some(restored_files),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocVersionEntry {
    pub id: String,
    pub created_at_ms: i64,
    pub reason: String,
    pub source: String,
    pub size_bytes: u64,
    pub content_hash: String,
}

const DEFAULT_MAX_DOC_VERSIONS: usize = 20;

fn doc_history_dir(vault_root: &Path, relative_path: &str) -> PathBuf {
    let normalized = relative_path.replace('\\', "/").trim_start_matches('/').to_string();
    let key = crate::fs_vault::compute_content_sha256(&normalized);
    vault_root.join(".sedge").join("doc-history").join(&key[..24])
}

fn read_doc_history_manifest(dir: &Path) -> Vec<DocVersionEntry> {
    let manifest_path = dir.join("manifest.json");
    if !manifest_path.exists() {
        return Vec::new();
    }
    fs::read_to_string(&manifest_path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<DocVersionEntry>>(&s).ok())
        .unwrap_or_default()
}

fn write_doc_history_manifest(dir: &Path, entries: &[DocVersionEntry]) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(entries).map_err(|e| e.to_string())?;
    crate::fs_vault::write_atomic(&dir.join("manifest.json"), &bytes)
        .map_err(|e| format!("写入版本清单失败: {}", e))
}

pub fn save_doc_version(
    vault_root: &Path,
    relative_path: &str,
    content: &str,
    reason: Option<String>,
    source: Option<String>,
    force: bool,
    max_versions: Option<usize>,
) -> Result<DocVersionEntry, String> {
    if !is_safe_relative_path(relative_path) {
        return Err("无效的文档路径".to_string());
    }
    let dir = doc_history_dir(vault_root, relative_path);
    fs::create_dir_all(&dir).map_err(|e| format!("创建版本目录失败: {}", e))?;

    let content_hash = crate::fs_vault::compute_content_sha256(content);
    let mut entries = read_doc_history_manifest(&dir);

    if !force {
        if let Some(latest) = entries.first() {
            if latest.content_hash.eq_ignore_ascii_case(&content_hash) {
                return Ok(latest.clone());
            }
        }
    }

    let ts = now_ms();
    let short_hash = &content_hash[..6];
    let id = format!("v{}-{}", ts, short_hash);
    let entry = DocVersionEntry {
        id: id.clone(),
        created_at_ms: ts,
        reason: reason
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "自动保存快照".to_string()),
        source: source
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "auto".to_string()),
        size_bytes: content.as_bytes().len() as u64,
        content_hash,
    };

    let content_path = dir.join(format!("{}.content", id));
    crate::fs_vault::write_atomic(&content_path, content.as_bytes())
        .map_err(|e| format!("写入版本内容失败: {}", e))?;

    entries.insert(0, entry.clone());
    let limit = max_versions.unwrap_or(DEFAULT_MAX_DOC_VERSIONS).clamp(1, 30);
    if entries.len() > limit {
        let removed = entries.split_off(limit);
        for old in removed {
            let _ = fs::remove_file(dir.join(format!("{}.content", old.id)));
        }
    }
    write_doc_history_manifest(&dir, &entries)?;
    Ok(entry)
}

pub fn clear_all_doc_versions(vault_root: &Path) -> Result<usize, String> {
    let root = vault_root.join(".sedge").join("doc-history");
    if !root.exists() {
        return Ok(0);
    }
    let mut removed = 0usize;
    for entry in fs::read_dir(&root).map_err(|e| format!("读取历史版本目录失败: {}", e))? {
        if let Ok(ent) = entry {
            let p = ent.path();
            let ok = if p.is_dir() {
                fs::remove_dir_all(&p).is_ok()
            } else {
                fs::remove_file(&p).is_ok()
            };
            if ok {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

pub fn list_doc_versions(
    vault_root: &Path,
    relative_path: &str,
) -> Result<Vec<DocVersionEntry>, String> {
    if !is_safe_relative_path(relative_path) {
        return Err("无效的文档路径".to_string());
    }
    let dir = doc_history_dir(vault_root, relative_path);
    let mut entries = read_doc_history_manifest(&dir);
    entries.retain(|e| dir.join(format!("{}.content", e.id)).exists());
    entries.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
    Ok(entries)
}

pub fn read_doc_version(
    vault_root: &Path,
    relative_path: &str,
    version_id: &str,
) -> Result<String, String> {
    if !is_safe_relative_path(relative_path) {
        return Err("无效的文档路径".to_string());
    }
    validate_single_segment_id(version_id)?;
    let path = doc_history_dir(vault_root, relative_path).join(format!("{}.content", version_id));
    if !path.exists() {
        return Err("未找到指定历史版本".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("读取历史版本失败: {}", e))
}

pub fn delete_doc_version(
    vault_root: &Path,
    relative_path: &str,
    version_id: &str,
) -> Result<(), String> {
    if !is_safe_relative_path(relative_path) {
        return Err("无效的文档路径".to_string());
    }
    validate_single_segment_id(version_id)?;
    let dir = doc_history_dir(vault_root, relative_path);
    let _ = fs::remove_file(dir.join(format!("{}.content", version_id)));
    let mut entries = read_doc_history_manifest(&dir);
    entries.retain(|e| e.id != version_id);
    write_doc_history_manifest(&dir, &entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs_vault;
    use tempfile::tempdir;

    #[test]
    fn snapshot_and_zip_backup_restore_roundtrip() {
        let dir = tempdir().expect("tempdir");
        let root = dir.path();
        fs_vault::open_or_init_vault(root).expect("init vault");

        let note_path = root.join("阶段四测试.md");
        fs::write(&note_path, "# 原始内容\n备份测试").expect("write note");

        // 1. 创建快照 -> 修改文件 -> 还原快照
        let snap = create_snapshot(root, Some("测试快照".to_string())).expect("create snapshot");
        assert!(snap.file_count >= 1);
        let list = list_snapshots(root).expect("list snapshots");
        assert_eq!(list.len(), 1);

        fs::write(&note_path, "# 被误改的内容").expect("overwrite");
        let restored = restore_snapshot(root, &snap.id).expect("restore snapshot");
        assert!(restored.restored_files >= 1);
        assert_eq!(
            fs::read_to_string(&note_path).expect("read restored"),
            "# 原始内容\n备份测试"
        );

        // 2. 导出整库 ZIP -> dry-run 校验 -> 恢复到新目录
        let zip_res = export_vault_zip(root, None).expect("export zip");
        assert!(Path::new(&zip_res.output_path).exists());

        let target_dir = tempdir().expect("target tempdir");
        let dry = validate_and_restore_vault_zip(target_dir.path(), &zip_res.output_path, true)
            .expect("dry run");
        assert!(dry.valid);
        assert!(dry.note_file_count >= 1);
        assert!(dry.restored_files.is_none());

        let applied =
            validate_and_restore_vault_zip(target_dir.path(), &zip_res.output_path, false)
                .expect("restore zip");
        assert!(applied.valid);
        assert!(applied.restored_files.unwrap_or(0) >= 1);
        assert_eq!(
            fs::read_to_string(target_dir.path().join("阶段四测试.md"))
                .expect("read restored zip note"),
            "# 原始内容\n备份测试"
        );

        delete_snapshot(root, &snap.id).expect("delete snapshot");
    }
}
