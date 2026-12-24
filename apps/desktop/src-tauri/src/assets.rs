use crate::fs_vault::{
    normalize_non_empty_rel_path, notes_root, safe_resolve_under, write_atomic, ASSETS_DIR,
};
use crate::models::{AssetEntry, DeleteAssetsResult, PickedLocalAsset, SaveAssetRequest, SaveAssetResult};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;
use walkdir::WalkDir;

pub fn assets_root(vault_root: &Path) -> PathBuf {
    vault_root.join(ASSETS_DIR)
}

/// 将 Unix 天数转换为公历 YYYY-MM 字符串（Howard Hinnant 算法，零外部日期库依赖）
fn current_year_month() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}", year, m)
}

fn sanitize_asset_filename(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "asset.bin".to_string());
    let cleaned: String = base
        .trim()
        .chars()
        .map(|c| {
            if c.is_whitespace() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.is_empty() {
        "asset.bin".to_string()
    } else {
        cleaned
    }
}

pub fn infer_mime_type(path: &str) -> String {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "ogv" => "video/ogg",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "xml" => "application/xml",
        "json" => "application/json",
        "zip" => "application/zip",
        "7z" => "application/x-7z-compressed",
        "rar" => "application/vnd.rar",
        "gz" => "application/gzip",
        "tar" => "application/x-tar",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
    .to_string()
}

pub fn save_asset(vault_root: &Path, req: &SaveAssetRequest) -> Result<SaveAssetResult, String> {
    let bytes = BASE64_STANDARD
        .decode(req.bytes_base64.trim())
        .map_err(|e| format!("解码附件数据失败: {}", e))?;

    let ym = current_year_month();
    let short_id = &Uuid::new_v4().simple().to_string()[..8];
    let safe_name = sanitize_asset_filename(&req.file_name);
    let stored_name = format!("ast_{}_{}", short_id, safe_name);
    let rel_asset_path = format!("{}/{}", ym, stored_name);
    let full_path = assets_root(vault_root).join(&ym).join(&stored_name);

    write_atomic(&full_path, &bytes)?;

    let mime_type = if req.mime_type.trim().is_empty() {
        infer_mime_type(&stored_name)
    } else {
        req.mime_type.clone()
    };

    Ok(SaveAssetResult {
        asset_path: rel_asset_path,
        file_name: stored_name,
        mime_type,
        size_bytes: bytes.len() as u64,
    })
}

pub fn read_asset_data_url(vault_root: &Path, asset_path: &str) -> Result<String, String> {
    let trimmed = asset_path.trim().replace('\\', "/");
    let stripped = trimmed
        .strip_prefix(".assets/")
        .or_else(|| trimmed.strip_prefix("assets/"))
        .unwrap_or(&trimmed);
    let clean = normalize_non_empty_rel_path(stripped)?;
    let full_path = safe_resolve_under(&assets_root(vault_root), &clean)?;
    if !full_path.exists() || !full_path.is_file() {
        return Err(format!("附件不存在: {}", clean));
    }
    let meta = fs::metadata(&full_path).map_err(|e| format!("读取附件元信息失败: {}", e))?;
    if meta.len() > 200 * 1024 * 1024 {
        return Err("附件体积超过 200MB 安全读取上限".to_string());
    }
    let bytes = fs::read(&full_path).map_err(|e| format!("读取附件失败: {}", e))?;
    let mime = infer_mime_type(&clean);
    let b64 = BASE64_STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

pub fn asset_exists(vault_root: &Path, asset_path: &str) -> Result<bool, String> {
    let trimmed = asset_path.trim().replace('\\', "/");
    let stripped = trimmed
        .strip_prefix(".assets/")
        .or_else(|| trimmed.strip_prefix("assets/"))
        .unwrap_or(&trimmed);
    let Ok(clean) = normalize_non_empty_rel_path(stripped) else {
        return Ok(false);
    };
    let Ok(full_path) = safe_resolve_under(&assets_root(vault_root), &clean) else {
        return Ok(false);
    };
    Ok(full_path.exists() && full_path.is_file())
}

pub fn read_local_file_as_picked_asset(file_path: &Path) -> Result<PickedLocalAsset, String> {
    let meta = fs::metadata(file_path).map_err(|e| format!("读取所选文件元信息失败: {}", e))?;
    if !meta.is_file() {
        return Err("所选目标不是有效文件".to_string());
    }
    if meta.len() > 200 * 1024 * 1024 {
        return Err("单个附件不能超过 200MB".to_string());
    }
    let bytes = fs::read(file_path).map_err(|e| format!("读取所选文件失败: {}", e))?;
    let file_name = file_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "file.bin".to_string());
    let mime_type = infer_mime_type(&file_name);
    Ok(PickedLocalAsset {
        file_name,
        mime_type,
        bytes_base64: BASE64_STANDARD.encode(&bytes),
    })
}

/// 将外部本地文件直接复制到 `.assets/YYYY-MM/`（零 base64 编码开销，适合拖放与大文件）
pub fn import_local_file_as_asset(
    vault_root: &Path,
    source_path: &Path,
) -> Result<SaveAssetResult, String> {
    let meta = fs::metadata(source_path).map_err(|e| format!("读取拖入文件元信息失败: {}", e))?;
    if !meta.is_file() {
        return Err("拖入目标不是有效文件".to_string());
    }
    if meta.len() > 200 * 1024 * 1024 {
        return Err("单个附件不能超过 200MB".to_string());
    }

    let raw_name = source_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "file.bin".to_string());
    let ym = current_year_month();
    let short_id = &Uuid::new_v4().simple().to_string()[..8];
    let safe_name = sanitize_asset_filename(&raw_name);
    let stored_name = format!("ast_{}_{}", short_id, safe_name);
    let rel_asset_path = format!("{}/{}", ym, stored_name);
    let dest_dir = assets_root(vault_root).join(&ym);
    fs::create_dir_all(&dest_dir).map_err(|e| format!("创建附件目录失败: {}", e))?;
    let full_path = dest_dir.join(&stored_name);

    fs::copy(source_path, &full_path).map_err(|e| format!("复制附件失败: {}", e))?;

    let mime_type = infer_mime_type(&stored_name);
    Ok(SaveAssetResult {
        asset_path: rel_asset_path,
        file_name: stored_name,
        mime_type,
        size_bytes: meta.len(),
    })
}

pub fn list_assets(vault_root: &Path) -> Result<Vec<AssetEntry>, String> {
    let base = assets_root(vault_root);
    if !base.exists() {
        return Ok(vec![]);
    }

    // 1. 枚举 assets/ 下全部物理文件
    let mut files: Vec<(String, String, u64, i64)> = Vec::new();
    for entry in WalkDir::new(&base).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().to_string();
        if fname.starts_with('.') {
            continue;
        }
        let rel = match entry.path().strip_prefix(&base) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        let meta = entry.metadata().ok();
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let updated = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        files.push((rel, fname, size, updated));
    }

    // 2. 扫描 notes/ 下全部内容文件建立附件反向引用集合（兼容 URL %20 编码与预计算目标串）
    let mut refs_map: HashMap<String, HashSet<String>> = HashMap::new();
    let asset_needles: Vec<(String, String, String, String, String)> = files
        .iter()
        .map(|(asset_rel, _, _, _)| {
            let dot_needle = format!(".assets/{}", asset_rel);
            let dot_encoded = dot_needle.replace(' ', "%20");
            let legacy_needle = format!("assets/{}", asset_rel);
            let legacy_encoded = legacy_needle.replace(' ', "%20");
            (asset_rel.clone(), dot_needle, dot_encoded, legacy_needle, legacy_encoded)
        })
        .collect();
    let notes = notes_root(vault_root);
    if notes.exists() {
        for entry in WalkDir::new(&notes)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
            .flatten()
        {
            if !entry.file_type().is_file() || entry.file_type().is_symlink() {
                continue;
            }
            let Ok(doc_rel_raw) = entry.path().strip_prefix(&notes) else {
                continue;
            };
            let doc_rel = doc_rel_raw.to_string_lossy().replace('\\', "/");
            let Ok(raw) = fs::read_to_string(entry.path()) else {
                continue;
            };
            if !raw.contains("assets/") {
                continue;
            }
            for (asset_rel, dot_needle, dot_encoded, legacy_needle, legacy_encoded) in &asset_needles {
                if raw.contains(dot_needle)
                    || (dot_encoded != dot_needle && raw.contains(dot_encoded))
                    || raw.contains(legacy_needle)
                    || (legacy_encoded != legacy_needle && raw.contains(legacy_encoded))
                {
                    refs_map
                        .entry(asset_rel.clone())
                        .or_default()
                        .insert(doc_rel.clone());
                }
            }
        }
    }

    let mut entries: Vec<AssetEntry> = files
        .into_iter()
        .map(|(asset_path, file_name, size_bytes, updated_at_ms)| {
            let mut referenced_by: Vec<String> = refs_map
                .remove(&asset_path)
                .map(|s| s.into_iter().collect())
                .unwrap_or_default();
            referenced_by.sort();
            let is_orphan = referenced_by.is_empty();
            let mime_type = infer_mime_type(&file_name);
            AssetEntry {
                asset_path,
                file_name,
                mime_type,
                size_bytes,
                updated_at_ms,
                referenced_by,
                is_orphan,
            }
        })
        .collect();

    entries.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));
    Ok(entries)
}

pub fn delete_assets(vault_root: &Path, asset_paths: &[String]) -> Result<DeleteAssetsResult, String> {
    let base = assets_root(vault_root);
    // 先全量校验路径合法性，再执行物理删除
    let mut validated: Vec<(String, PathBuf)> = Vec::with_capacity(asset_paths.len());
    for raw in asset_paths {
        let stripped = raw.trim().replace('\\', "/");
        let clean = normalize_non_empty_rel_path(
            stripped
                .strip_prefix(".assets/")
                .or_else(|| stripped.strip_prefix("assets/"))
                .unwrap_or(&stripped),
        )?;
        validated.push((clean.clone(), safe_resolve_under(&base, &clean)?));
    }
    let mut deleted_count = 0usize;
    for (clean, full) in validated {
        if full.exists() && full.is_file() {
            fs::remove_file(&full).map_err(|e| format!("删除附件 {} 失败: {}", clean, e))?;
            deleted_count += 1;
        }
    }
    Ok(DeleteAssetsResult { deleted_count })
}
