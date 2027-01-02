use crate::fs_vault::{
    normalize_non_empty_rel_path, notes_root, safe_resolve_under, write_atomic, ASSETS_DIR,
};
use crate::models::{AssetEntry, DeleteAssetsResult, PickedLocalAsset, SaveAssetRequest, SaveAssetResult};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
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
        .map_err(|e| crate::i18n::err_code("ASSET_DECODE_FAILED", e))?;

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

pub fn resolve_asset_file_path(
    vault_root: &Path,
    asset_path: &str,
) -> Result<(PathBuf, String), String> {
    let trimmed = asset_path.trim().replace('\\', "/");
    let stripped = trimmed
        .strip_prefix(".assets/")
        .or_else(|| trimmed.strip_prefix("assets/"))
        .unwrap_or(&trimmed);
    let clean = normalize_non_empty_rel_path(stripped)?;
    let full_path = safe_resolve_under(&assets_root(vault_root), &clean)?;
    if !full_path.exists() || !full_path.is_file() {
        return Err(crate::i18n::err_code("ASSET_NOT_FOUND", &clean));
    }
    Ok((full_path, clean))
}

pub fn vault_protocol_id(vault_root: &Path) -> String {
    let canonical = fs::canonicalize(vault_root).unwrap_or_else(|_| vault_root.to_path_buf());
    #[cfg(target_os = "windows")]
    let normalized = canonical
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .replace('/', "\\")
        .to_lowercase();
    #[cfg(not(target_os = "windows"))]
    let normalized = canonical.to_string_lossy().to_string();
    let hash = crate::fs_vault::compute_content_sha256(&normalized);
    hash[..16].to_string()
}

pub fn percent_decode_uri_path(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn parse_byte_range(header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    const MAX_STREAM_CHUNK: u64 = 4 * 1024 * 1024; // 单次 Range 切片上限 4MB，视频秒开低内存

    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        let end = (start + MAX_STREAM_CHUNK - 1).min(total_len - 1);
        return Some((start, end));
    }

    let start: u64 = start_s.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let requested_end = if end_s.is_empty() {
        total_len - 1
    } else {
        end_s.parse::<u64>().ok()?.min(total_len - 1)
    };
    if requested_end < start {
        return None;
    }
    let clamped_end = requested_end.min(start.saturating_add(MAX_STREAM_CHUNK - 1));
    Some((start, clamped_end))
}

/// 处理 `sedge-asset://` 自定义流式协议请求（支持 206 Range 分片读取，零 Base64 膨胀）
pub fn build_sedge_asset_http_response(
    vault_root: &Path,
    rel_asset_path: &str,
    range_header: Option<&str>,
) -> tauri::http::Response<Vec<u8>> {
    let make_err = |status: u16, msg: &str| {
        tauri::http::Response::builder()
            .status(status)
            .header("Content-Type", "text/plain; charset=utf-8")
            .header("Access-Control-Allow-Origin", "*")
            .body(msg.as_bytes().to_vec())
            .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
    };

    let (full_path, clean) = match resolve_asset_file_path(vault_root, rel_asset_path) {
        Ok(v) => v,
        Err(err) => {
            let status = if crate::i18n::is_err_code(&err, "ASSET_NOT_FOUND") {
                404
            } else {
                403
            };
            return make_err(status, &err);
        }
    };

    let meta = match fs::metadata(&full_path) {
        Ok(m) => m,
        Err(_) => return make_err(404, &crate::i18n::err_code_only("ASSET_READ_FAILED")),
    };
    let total_len = meta.len();
    let mime = infer_mime_type(&clean);

    if let Some(range_val) = range_header {
        let Some((start, end)) = parse_byte_range(range_val, total_len) else {
            return tauri::http::Response::builder()
                .status(416)
                .header("Content-Range", format!("bytes */{}", total_len))
                .header("Access-Control-Allow-Origin", "*")
                .body(Vec::new())
                .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()));
        };
        let chunk_len = (end - start + 1) as usize;
        let mut file = match File::open(&full_path) {
            Ok(f) => f,
            Err(_) => return make_err(500, &crate::i18n::err_code_only("ASSET_READ_FAILED")),
        };
        if file.seek(SeekFrom::Start(start)).is_err() {
            return make_err(500, &crate::i18n::err_code_only("ASSET_READ_FAILED"));
        }
        let mut buf = vec![0u8; chunk_len];
        if file.read_exact(&mut buf).is_err() {
            return make_err(500, &crate::i18n::err_code_only("ASSET_READ_FAILED"));
        }
        return tauri::http::Response::builder()
            .status(206)
            .header("Content-Type", mime)
            .header("Accept-Ranges", "bytes")
            .header("Content-Range", format!("bytes {}-{}/{}", start, end, total_len))
            .header("Content-Length", chunk_len.to_string())
            .header("Cache-Control", "private, max-age=3600")
            .header("Access-Control-Allow-Origin", "*")
            .body(buf)
            .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()));
    }

    // 非 Range 全量读取（图片、小附件等；200MB 安全上限与原接口一致）
    if total_len > 200 * 1024 * 1024 {
        return make_err(413, &crate::i18n::err_code_only("ASSET_TOO_LARGE"));
    }
    let bytes = match fs::read(&full_path) {
        Ok(b) => b,
        Err(_) => return make_err(500, &crate::i18n::err_code_only("ASSET_READ_FAILED")),
    };
    tauri::http::Response::builder()
        .status(200)
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", bytes.len().to_string())
        .header("Cache-Control", "private, max-age=3600")
        .header("Access-Control-Allow-Origin", "*")
        .body(bytes)
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

pub fn read_asset_data_url(vault_root: &Path, asset_path: &str) -> Result<String, String> {
    let (full_path, clean) = resolve_asset_file_path(vault_root, asset_path)?;
    let meta = fs::metadata(&full_path).map_err(|e| crate::i18n::map_io_err("ASSET_READ_FAILED", e))?;
    if meta.len() > 200 * 1024 * 1024 {
        return Err(crate::i18n::err_code_only("ASSET_TOO_LARGE"));
    }
    let bytes = fs::read(&full_path).map_err(|e| crate::i18n::map_io_err("ASSET_READ_FAILED", e))?;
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
    let meta = fs::metadata(file_path).map_err(|e| crate::i18n::map_io_err("ASSET_READ_FAILED", e))?;
    if !meta.is_file() {
        return Err(crate::i18n::err_code_only("ASSET_INVALID_FILE"));
    }
    if meta.len() > 200 * 1024 * 1024 {
        return Err(crate::i18n::err_code_only("ASSET_TOO_LARGE"));
    }
    let bytes = fs::read(file_path).map_err(|e| crate::i18n::map_io_err("ASSET_READ_FAILED", e))?;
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
    let meta = fs::metadata(source_path).map_err(|e| crate::i18n::map_io_err("ASSET_READ_FAILED", e))?;
    if !meta.is_file() {
        return Err(crate::i18n::err_code_only("ASSET_INVALID_FILE"));
    }
    if meta.len() > 200 * 1024 * 1024 {
        return Err(crate::i18n::err_code_only("ASSET_TOO_LARGE"));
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
    fs::create_dir_all(&dest_dir).map_err(|e| crate::i18n::map_io_err("ASSET_COPY_FAILED", e))?;
    let full_path = dest_dir.join(&stored_name);

    fs::copy(source_path, &full_path).map_err(|e| crate::i18n::map_io_err("ASSET_COPY_FAILED", e))?;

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

    if files.is_empty() {
        return Ok(vec![]);
    }

    // 2. 优先查询 SQLite `doc_assets` 索引表获取附件引用（< 5ms，零文档读盘）；
    //    若索引库尚未初始化或未完成首次同步，则安全回退至磁盘线性扫描
    let mut refs_map: HashMap<String, Vec<String>> =
        match crate::index_db::query_asset_references(vault_root) {
            Ok(Some(indexed)) => indexed,
            _ => {
                let mut scanned: HashMap<String, HashSet<String>> = HashMap::new();
                let known_assets: HashSet<String> =
                    files.iter().map(|(rel, _, _, _)| rel.clone()).collect();
                let notes = notes_root(vault_root);
                if notes.exists() {
                    for entry in WalkDir::new(&notes)
                        .into_iter()
                        .filter_entry(|e| {
                            e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
                        })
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
                        for candidate in crate::index_db::extract_asset_refs_from_raw(&raw) {
                            if known_assets.contains(&candidate) {
                                scanned
                                    .entry(candidate)
                                    .or_default()
                                    .insert(doc_rel.clone());
                            }
                        }
                    }
                }
                scanned
                    .into_iter()
                    .map(|(k, v)| {
                        let mut list: Vec<String> = v.into_iter().collect();
                        list.sort();
                        (k, list)
                    })
                    .collect()
            }
        };

    let mut entries: Vec<AssetEntry> = files
        .into_iter()
        .map(|(asset_path, file_name, size_bytes, updated_at_ms)| {
            let referenced_by: Vec<String> = refs_map.remove(&asset_path).unwrap_or_default();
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
    for (_clean, full) in validated {
        if full.exists() && full.is_file() {
            fs::remove_file(&full).map_err(|e| crate::i18n::map_io_err("ASSET_DELETE_FAILED", e))?;
            deleted_count += 1;
        }
    }
    Ok(DeleteAssetsResult { deleted_count })
}
