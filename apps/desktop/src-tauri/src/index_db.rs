use crate::fs_vault::{
    cache_root, infer_content_kind, notes_root, now_ms, read_document_text,
    read_markdown_icon_from_str, resolve_relative_doc_href, strip_extension,
};
use crate::models::{BacklinkItem, IndexStatus, SearchQuery, SearchResultItem};
use jieba_rs::Jieba;
use once_cell::sync::Lazy;
use rusqlite::{params, Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

const INDEX_SCHEMA_VERSION: &str = "4";
const TOKENIZER_LABEL: &str = "sedge-hybrid-jieba-cjk-bigram-fts5";
const MAX_READ_POOL_CONNS: usize = 4;
const PARALLEL_PREPARE_THRESHOLD: usize = 16;

static JIEBA: Lazy<Jieba> = Lazy::new(Jieba::new);
static IS_REBUILDING: AtomicBool = AtomicBool::new(false);

struct VaultDbHandles {
    write_conn: Arc<Mutex<Connection>>,
    read_conns: Mutex<Vec<Connection>>,
}

static DB_CONN_POOL: Lazy<Mutex<HashMap<PathBuf, Arc<VaultDbHandles>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn normalize_pool_key(db_path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        return PathBuf::from(db_path.to_string_lossy().replace('/', "\\").to_lowercase());
    }
    #[cfg(not(target_os = "windows"))]
    {
        db_path.to_path_buf()
    }
}

fn evict_pooled_connection(db_path: &Path) {
    let key = normalize_pool_key(db_path);
    let removed = {
        if let Ok(mut pool) = DB_CONN_POOL.lock() {
            pool.remove(&key)
        } else {
            None
        }
    };
    if let Some(handles) = removed {
        if let Ok(mut readers) = handles.read_conns.lock() {
            readers.clear();
        }
    }
}

fn get_or_init_handles(vault_root: &Path) -> Result<Arc<VaultDbHandles>, String> {
    let db_path = index_db_path(vault_root);
    let key = normalize_pool_key(&db_path);

    let mut pool = DB_CONN_POOL
        .lock()
        .map_err(|_| "获取索引连接池锁失败".to_string())?;
    if let Some(existing) = pool.get(&key) {
        return Ok(existing.clone());
    }

    let fresh = open_or_init_db(vault_root)?;
    let handles = Arc::new(VaultDbHandles {
        write_conn: Arc::new(Mutex::new(fresh)),
        read_conns: Mutex::new(Vec::new()),
    });
    pool.insert(key, handles.clone());
    Ok(handles)
}

fn open_readonly_conn(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("打开只读索引连接失败: {}", e))?;
    let _ = conn.busy_timeout(std::time::Duration::from_secs(5));
    let _ = conn.execute_batch(
        "PRAGMA query_only = ON;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -16000;
         PRAGMA mmap_size = 134217728;",
    );
    Ok(conn)
}

fn is_fatal_db_err(err: &str) -> bool {
    err.contains("disk I/O")
        || err.contains("malformed")
        || err.contains("readonly")
        || err.contains("no such table")
}

fn with_write_conn<T, F>(vault_root: &Path, f: F) -> Result<T, String>
where
    F: FnOnce(&mut Connection) -> Result<T, String>,
{
    let db_path = index_db_path(vault_root);
    let handles = get_or_init_handles(vault_root)?;
    let mut guard = handles
        .write_conn
        .lock()
        .map_err(|_| "获取 SQLite 写连接锁失败".to_string())?;
    let res = f(&mut guard);
    if let Err(ref err) = res {
        if is_fatal_db_err(err) {
            drop(guard);
            evict_pooled_connection(&db_path);
        }
    }
    res
}

fn with_read_conn<T, F>(vault_root: &Path, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let db_path = index_db_path(vault_root);
    let handles = get_or_init_handles(vault_root)?;
    let conn_opt = handles
        .read_conns
        .lock()
        .ok()
        .and_then(|mut list| list.pop());
    let conn = match conn_opt {
        Some(c) => c,
        None => open_readonly_conn(&db_path)?,
    };

    let res = f(&conn);
    match res {
        Ok(val) => {
            if let Ok(mut list) = handles.read_conns.lock() {
                if list.len() < MAX_READ_POOL_CONNS {
                    list.push(conn);
                }
            }
            Ok(val)
        }
        Err(err) => {
            drop(conn);
            if is_fatal_db_err(&err) {
                evict_pooled_connection(&db_path);
            }
            Err(err)
        }
    }
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0xF900..=0xFAFF
    )
}

#[inline]
fn append_unique_token(tok: &str, out: &mut String, seen: &mut HashSet<String>) {
    if tok.is_empty() || seen.contains(tok) {
        return;
    }
    if !out.is_empty() {
        out.push(' ');
    }
    out.push_str(tok);
    seen.insert(tok.to_string());
}

#[inline]
fn append_unique_normalized(raw: &str, out: &mut String, seen: &mut HashSet<String>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return;
    }
    if trimmed.is_ascii() {
        if trimmed.bytes().any(|b| b.is_ascii_uppercase()) {
            let lowered = trimmed.to_ascii_lowercase();
            if !seen.contains(&lowered) {
                if !out.is_empty() {
                    out.push(' ');
                }
                out.push_str(&lowered);
                seen.insert(lowered);
            }
        } else {
            append_unique_token(trimmed, out, seen);
        }
        return;
    }
    // 纯 CJK 片段无大小写转换开销，直接借用切片判重
    if trimmed.chars().all(is_cjk) {
        append_unique_token(trimmed, out, seen);
        return;
    }
    let lowered = trimmed.to_lowercase();
    if !seen.contains(&lowered) {
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(&lowered);
        seen.insert(lowered);
    }
}

/// 中文混合分词器（用于写入 FTS5 与查询解析）：
/// 1. 中文片段：使用 jieba 搜索引擎模式切分语义词，同时补充 CJK 二元滑窗(Bigram)与单字保底，
///    彻底解决 SQLite FTS5 内置 trigram 无法命中 1~2 字中文词（如“画板”“导图”“锁”）及未登录词漏召回问题；
/// 2. 英文/代码标识符：保留原词小写并按驼峰(schemaVersion -> schema, version)与下划线拆分。
pub fn tokenize_for_index(text: &str) -> String {
    if text.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(text.len().saturating_mul(2).min(64 * 1024));
    let mut seen_window: HashSet<String> = HashSet::new();

    // 1. jieba 搜索引擎细粒度分词
    for seg in JIEBA.cut_for_search(text, true) {
        let trimmed = seg.trim();
        if trimmed.is_empty() {
            continue;
        }
        let has_alnum = trimmed.chars().any(|c| c.is_alphanumeric() || is_cjk(c));
        if !has_alnum {
            continue;
        }
        append_unique_normalized(trimmed, &mut out, &mut seen_window);

        // 对英文代码驼峰/下划线标识符拆分子词
        if trimmed.is_ascii() && trimmed.len() > 2 {
            for sub in split_identifier_parts(trimmed) {
                if !sub.is_empty() && !seen_window.contains(&sub) {
                    if !out.is_empty() {
                        out.push(' ');
                    }
                    out.push_str(&sub);
                    seen_window.insert(sub);
                }
            }
        }
    }

    // 2. CJK 连续串补充二元滑窗（Bigram）+ 单字（Unigram）索引保底（栈上 UTF-8 编码，零冗余 clone 与小写开销）
    let mut prev_cjk: Option<char> = None;
    let mut uni_buf = [0u8; 4];
    let mut bi_buf = [0u8; 8];
    for ch in text.chars() {
        if is_cjk(ch) {
            let uni = ch.encode_utf8(&mut uni_buf);
            append_unique_token(uni, &mut out, &mut seen_window);
            if let Some(prev) = prev_cjk {
                let n1 = prev.encode_utf8(&mut bi_buf[..4]).len();
                let n2 = ch.encode_utf8(&mut bi_buf[n1..n1 + 4]).len();
                if let Ok(bi) = std::str::from_utf8(&bi_buf[..n1 + n2]) {
                    append_unique_token(bi, &mut out, &mut seen_window);
                }
            }
            prev_cjk = Some(ch);
        } else {
            prev_cjk = None;
        }
    }

    out
}

fn split_identifier_parts(ident: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut prev_lower = false;

    for ch in ident.chars() {
        if ch == '_' || ch == '-' || ch == '.' {
            if !current.is_empty() {
                parts.push(current.to_lowercase());
                current.clear();
            }
            prev_lower = false;
            continue;
        }
        if ch.is_uppercase() && prev_lower && !current.is_empty() {
            parts.push(current.to_lowercase());
            current.clear();
        }
        current.push(ch);
        prev_lower = ch.is_lowercase() || ch.is_ascii_digit();
    }
    if !current.is_empty() {
        parts.push(current.to_lowercase());
    }
    parts
}

/// 将用户输入查询串编译为安全的 FTS5 MATCH 表达式（支持中文单/双字词、未登录词、中英混合与驼峰/连字符标识符）
pub fn build_fts5_match_query(keyword: &str) -> Option<String> {
    let trimmed = keyword.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut clauses: Vec<String> = Vec::new();
    for raw_piece in trimmed.split_whitespace() {
        let chars: Vec<char> = raw_piece.chars().collect();
        let mut idx = 0usize;
        while idx < chars.len() && clauses.len() < 24 {
            if is_cjk(chars[idx]) {
                let start = idx;
                while idx < chars.len() && is_cjk(chars[idx]) {
                    idx += 1;
                }
                let run = &chars[start..idx];
                if run.len() <= 2 {
                    let s: String = run.iter().collect();
                    clauses.push(format!("\"{}\"", escape_fts_term(&s)));
                } else {
                    let run_str: String = run.iter().collect();
                    let segs: Vec<&str> = JIEBA
                        .cut(&run_str, true)
                        .into_iter()
                        .filter(|s| !s.trim().is_empty())
                        .collect();
                    if segs.len() == 1 && segs[0].chars().count() >= 3 {
                        // 词典未切分的长串（如专有名词/未登录词）：退化为相邻双字 Bigram AND 保底召回
                        for pair in run.windows(2) {
                            let bi: String = pair.iter().collect();
                            clauses.push(format!("\"{}\"", escape_fts_term(&bi)));
                            if clauses.len() >= 24 {
                                break;
                            }
                        }
                    } else {
                        for seg in segs {
                            clauses.push(format!("\"{}\"", escape_fts_term(seg)));
                            if clauses.len() >= 24 {
                                break;
                            }
                        }
                    }
                }
            } else if chars[idx].is_alphanumeric() {
                let start = idx;
                while idx < chars.len()
                    && !is_cjk(chars[idx])
                    && (chars[idx].is_alphanumeric() || matches!(chars[idx], '_' | '-' | '.'))
                {
                    idx += 1;
                }
                let raw_ascii: String = chars[start..idx].iter().collect();
                let parts = split_identifier_parts(&raw_ascii);
                if parts.is_empty() {
                    let clean: String = raw_ascii
                        .to_lowercase()
                        .chars()
                        .filter(|c| c.is_alphanumeric())
                        .collect();
                    if !clean.is_empty() {
                        clauses.push(format!("\"{}\"*", escape_fts_term(&clean)));
                    }
                } else {
                    for (pi, part) in parts.iter().enumerate() {
                        if pi + 1 == parts.len() {
                            clauses.push(format!("\"{}\"*", escape_fts_term(part)));
                        } else {
                            clauses.push(format!("\"{}\"", escape_fts_term(part)));
                        }
                        if clauses.len() >= 24 {
                            break;
                        }
                    }
                }
            } else {
                idx += 1;
            }
        }
    }

    if clauses.is_empty() {
        None
    } else {
        Some(clauses.join(" AND "))
    }
}

fn escape_fts_term(term: &str) -> String {
    term.replace('"', "\"\"")
}

pub fn index_db_path(vault_root: &Path) -> PathBuf {
    cache_root(vault_root).join("search-index.sqlite")
}

/// 在重命名知识库根目录前主动将 SQLite WAL 落盘并切回 DELETE 模式，彻底释放 -wal/-shm 文件映射锁
pub fn checkpoint_and_close(vault_root: &Path) {
    let db_path = index_db_path(vault_root);
    // 先从连接池移出并关闭缓存的读写连接，避免 Windows 重命名目录时句柄占用
    evict_pooled_connection(&db_path);
    if !db_path.exists() {
        return;
    }
    if let Ok(conn) = Connection::open(&db_path) {
        let _ = conn.busy_timeout(std::time::Duration::from_secs(2));
        let _ = conn.execute_batch(
            "PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;",
        );
    }
}

fn open_or_init_db(vault_root: &Path) -> Result<Connection, String> {
    let db_path = index_db_path(vault_root);
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let conn = match Connection::open(&db_path) {
        Ok(c) => c,
        Err(_) => {
            // 若数据库文件损坏，删除后自动重建
            let _ = fs::remove_file(&db_path);
            Connection::open(&db_path).map_err(|e| format!("打开索引库失败: {}", e))?
        }
    };
    let _ = conn.busy_timeout(std::time::Duration::from_secs(5));

    if let Err(err) = ensure_schema(&conn) {
        if err.contains("locked") || err.contains("busy") {
            return Err(err);
        }
        drop(conn);
        for suffix in ["", "-wal", "-shm"] {
            let p = PathBuf::from(format!("{}{}", db_path.to_string_lossy(), suffix));
            let _ = fs::remove_file(&p);
        }
        let fresh = Connection::open(&db_path).map_err(|e| format!("重建索引库失败: {}", e))?;
        let _ = fresh.busy_timeout(std::time::Duration::from_secs(5));
        ensure_schema(&fresh)?;
        return Ok(fresh);
    }

    Ok(conn)
}

fn ensure_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -32000;
        PRAGMA mmap_size = 134217728;
        PRAGMA wal_autocheckpoint = 1000;

        CREATE TABLE IF NOT EXISTS index_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS documents (
            relative_path TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content_kind TEXT NOT NULL,
            content_hash TEXT NOT NULL,
            updated_at_ms INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            raw_preview TEXT NOT NULL,
            icon TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS doc_tags (
            relative_path TEXT NOT NULL,
            tag TEXT NOT NULL,
            PRIMARY KEY (relative_path, tag)
        );
        CREATE INDEX IF NOT EXISTS idx_doc_tags_tag ON doc_tags(tag);

        CREATE TABLE IF NOT EXISTS doc_links (
            source_relative_path TEXT NOT NULL,
            target_raw TEXT NOT NULL,
            excerpt TEXT NOT NULL
        );
        DROP INDEX IF EXISTS idx_doc_links_target;
        CREATE INDEX IF NOT EXISTS idx_doc_links_target_cov
            ON doc_links(target_raw, source_relative_path, excerpt);
        CREATE INDEX IF NOT EXISTS idx_doc_links_source ON doc_links(source_relative_path);
        CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at_ms DESC);

        CREATE TABLE IF NOT EXISTS doc_assets (
            source_relative_path TEXT NOT NULL,
            asset_path TEXT NOT NULL,
            PRIMARY KEY (source_relative_path, asset_path)
        );
        CREATE INDEX IF NOT EXISTS idx_doc_assets_asset ON doc_assets(asset_path);

        CREATE VIRTUAL TABLE IF NOT EXISTS fts_documents USING fts5(
            relative_path UNINDEXED,
            title_tokens,
            body_tokens,
            tags_tokens,
            tokenize = 'unicode61'
        );
        "#,
    )
    .map_err(|e| format!("初始化 SQLite Schema 失败: {}", e))?;

    // 若索引 Schema 版本变化则清空重建；版本一致时兼容旧库并延迟回填 doc_assets
    let prev_version: Option<String> = conn
        .query_row(
            "SELECT value FROM index_meta WHERE key = 'schema_version'",
            [],
            |r| r.get::<_, String>(0),
        )
        .ok();
    if prev_version.as_deref() != Some(INDEX_SCHEMA_VERSION) {
        let _ = conn.execute_batch(
            "DELETE FROM documents; DELETE FROM doc_tags; DELETE FROM doc_links; DELETE FROM doc_assets; DELETE FROM fts_documents;",
        );
        conn.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('schema_version', ?1)",
            params![INDEX_SCHEMA_VERSION],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('doc_assets_ready', '1')",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('workspace_synced', '0')",
            [],
        )
        .map_err(|e| e.to_string())?;
    } else {
        let has_assets_ready: Option<String> = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'doc_assets_ready'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok();
        if has_assets_ready.is_none() {
            let doc_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0))
                .unwrap_or(0);
            if doc_count == 0 {
                let _ = conn.execute(
                    "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('doc_assets_ready', '1')",
                    [],
                );
            }
        }
    }
    Ok(())
}

/// 从内存中的文档全文单次线性提取 `.assets/` 引用路径（零额外磁盘 I/O）
pub fn extract_asset_refs_from_raw(raw: &str) -> Vec<String> {
    if !raw.contains(".assets/") {
        return Vec::new();
    }
    let mut found: HashSet<String> = HashSet::new();
    let mut search_from = 0usize;
    while let Some(pos) = raw[search_from..].find(".assets/") {
        let start = search_from + pos + ".assets/".len();
        let rest = &raw[start..];
        let end = rest
            .find(|c: char| {
                matches!(
                    c,
                    '"' | '\'' | ')' | '>' | ']' | '|' | '#' | '?' | '\r' | '\n' | '\\' | '`'
                )
            })
            .unwrap_or(rest.len());
        let raw_candidate = rest[..end].trim();
        if !raw_candidate.is_empty() {
            let normalized = raw_candidate.replace('\\', "/");
            if normalized.contains("%20") {
                found.insert(normalized.replace("%20", " "));
            }
            if let Some((before_space, _)) = normalized.split_once(' ') {
                if !before_space.is_empty() {
                    found.insert(before_space.to_string());
                }
            }
            found.insert(normalized);
        }
        search_from = start + end;
        if search_from >= raw.len() {
            break;
        }
    }
    found.into_iter().collect()
}

fn meta_mtime_ms(meta: &fs::Metadata) -> Option<i64> {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

/// 计算文档的磁盘快速跳过指纹 `(mtime_ms, size_bytes)`：
/// - 普通文件：磁盘真实 `(modified_ms, len)`
/// - `.table` 目录：`(max(schema_mtime, records_mtime), schema_size + records_size)`
pub(crate) fn compute_doc_disk_fingerprint(
    vault_root: &Path,
    relative_path: &str,
) -> Option<(i64, i64)> {
    let full = notes_root(vault_root).join(relative_path);
    compute_path_fingerprint(&full, relative_path.to_lowercase().ends_with(".table"))
}

fn compute_path_fingerprint(full: &Path, is_table_dir: bool) -> Option<(i64, i64)> {
    if is_table_dir {
        if !full.is_dir() {
            return None;
        }
        let schema_meta = fs::metadata(full.join("schema.json")).ok();
        let records_meta = fs::metadata(full.join("records.jsonl")).ok();
        let schema_mtime = schema_meta.as_ref().and_then(meta_mtime_ms).unwrap_or(0);
        let records_mtime = records_meta.as_ref().and_then(meta_mtime_ms).unwrap_or(0);
        let schema_size = schema_meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let records_size = records_meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let combined_mtime = schema_mtime.max(records_mtime);
        let mtime = if combined_mtime > 0 {
            combined_mtime
        } else {
            fs::metadata(full)
                .ok()
                .and_then(|m| meta_mtime_ms(&m))
                .unwrap_or_else(now_ms)
        };
        Some((mtime, (schema_size + records_size) as i64))
    } else {
        let meta = fs::metadata(full).ok()?;
        let mtime = meta_mtime_ms(&meta).unwrap_or_else(now_ms);
        Some((mtime, meta.len() as i64))
    }
}

struct ExtractedDoc {
    title: String,
    icon: String,
    plain_text: String,
    tags: Vec<String>,
    links: Vec<(String, String)>,
}

struct PreparedDocRow {
    relative_path: String,
    content_kind: String,
    content_hash: String,
    updated_at_ms: i64,
    size_bytes: i64,
    title: String,
    icon: String,
    preview: String,
    tags: Vec<String>,
    links: Vec<(String, String)>,
    assets: Vec<String>,
    title_tokens: String,
    body_tokens: String,
    tags_tokens: String,
}

fn prepare_doc_row(
    relative_path: String,
    content_kind: String,
    raw: &str,
    content_hash: String,
    updated_at_ms: i64,
    disk_size_bytes: i64,
) -> PreparedDocRow {
    let extracted = extract_doc_index_payload(&relative_path, &content_kind, raw);
    let assets = extract_asset_refs_from_raw(raw);
    let title_tokens = tokenize_for_index(&extracted.title);
    let body_tokens = tokenize_for_index(&extracted.plain_text);
    let kind_keywords = match content_kind.as_str() {
        "markdown" => "markdown 笔记 md",
        "document" => "sedge文档 富文本 文档 doc",
        "board" => "无限画板 画板 board 白板",
        "mindmap" => "思维导图 导图 mindmap",
        "database" => "数据库 表格 table",
        _ => "",
    };
    let tags_joined = format!("{} {}", extracted.tags.join(" "), kind_keywords);
    let tags_tokens = tokenize_for_index(&tags_joined);
    let preview: String = extracted.plain_text.chars().take(4000).collect();

    PreparedDocRow {
        relative_path,
        content_kind,
        content_hash,
        updated_at_ms,
        size_bytes: disk_size_bytes,
        title: extracted.title,
        icon: extracted.icon,
        preview,
        tags: extracted.tags,
        links: extracted.links,
        assets,
        title_tokens,
        body_tokens,
        tags_tokens,
    }
}

fn extract_doc_index_payload(relative_path: &str, content_kind: &str, raw: &str) -> ExtractedDoc {
    let fallback_title = strip_extension(
        Path::new(relative_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| relative_path.to_string())
            .as_str(),
    );

    if content_kind == "markdown" {
        let mut title = fallback_title.clone();
        let mut tags = HashSet::new();
        let mut links = Vec::new();
        let lines: Vec<&str> = raw.lines().collect();
        let mut start_idx = 0usize;

        // 解析顶部 YAML Frontmatter 中的 tags
        if lines.first().map(|l| l.trim() == "---").unwrap_or(false) {
            if let Some(end_offset) = lines[1..].iter().position(|l| l.trim() == "---") {
                for fm_line in &lines[1..1 + end_offset] {
                    let trimmed = fm_line.trim();
                    if let Some(rest) = trimmed.strip_prefix("tags:") {
                        let clean = rest.trim().trim_start_matches('[').trim_end_matches(']');
                        for part in clean.split(',') {
                            let t = part.trim().trim_matches('"').trim_matches('\'');
                            if !t.is_empty() {
                                tags.insert(t.to_string());
                            }
                        }
                    }
                }
                start_idx = 1 + end_offset + 1;
            }
        }

        let mut in_fence = false;
        for line in &lines[start_idx..] {
            let trimmed = line.trim();
            if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                in_fence = !in_fence;
                continue;
            }
            if in_fence {
                continue;
            }

            if title == fallback_title && trimmed.starts_with("# ") {
                let h1 = trimmed.trim_start_matches("# ").trim();
                if !h1.is_empty() {
                    title = h1.to_string();
                }
            }
            // 提取 #标签
            for token in trimmed.split_whitespace() {
                if let Some(rest) = token.strip_prefix('#') {
                    let clean_tag: String = rest
                        .chars()
                        .take_while(|c| {
                            c.is_alphanumeric()
                                || is_cjk(*c)
                                || *c == '_'
                                || *c == '-'
                                || *c == '/'
                        })
                        .collect();
                    if !clean_tag.is_empty() && !clean_tag.chars().all(|c| c == '#') {
                        tags.insert(clean_tag);
                    }
                }
            }
            // 提取 [[WikiLink]]
            let mut cursor = trimmed;
            while let Some(start) = cursor.find("[[") {
                let after = &cursor[start + 2..];
                if let Some(end) = after.find("]]") {
                    let inner = &after[..end];
                    let target = inner.split('|').next().unwrap_or("").trim();
                    if !target.is_empty() {
                        links.push((target.to_string(), trimmed.chars().take(120).collect()));
                    }
                    cursor = &after[end + 2..];
                } else {
                    break;
                }
            }
            // 提取标准相对 Markdown 链接 [label](./path/to/note.md)
            let bytes = trimmed.as_bytes();
            let mut idx = 0usize;
            while idx < bytes.len() {
                if bytes[idx] == b'[' && (idx == 0 || bytes[idx - 1] != b'!') {
                    if let Some(cb_rel) = trimmed[idx + 1..].find(']') {
                        let cb = idx + 1 + cb_rel;
                        if cb + 1 < bytes.len() && bytes[cb + 1] == b'(' {
                            if let Some(cp_rel) = trimmed[cb + 2..].find(')') {
                                let cp = cb + 2 + cp_rel;
                                let href = &trimmed[cb + 2..cp];
                                if let Some(resolved) =
                                    resolve_relative_doc_href(relative_path, href)
                                {
                                    links.push((resolved, trimmed.chars().take(120).collect()));
                                }
                                idx = cp + 1;
                                continue;
                            }
                        }
                    }
                }
                idx += trimmed[idx..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
            }
        }

        let icon = read_markdown_icon_from_str(raw).unwrap_or_default();
        return ExtractedDoc {
            title,
            icon,
            plain_text: raw.to_string(),
            tags: tags.into_iter().collect(),
            links,
        };
    }

    // JSON 类文档（Sedge文档 / 画板 / 思维导图 / 数据库）统一递归提取可读文本、图标、标签与内部文档引用
    let mut title = fallback_title;
    let mut icon = String::new();
    let mut texts = Vec::new();
    let mut tags = HashSet::new();
    let mut links = Vec::new();
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(raw) {
        if let Some(t) = val
            .get("title")
            .or_else(|| val.get("schema").and_then(|s| s.get("title")))
            .and_then(|v| v.as_str())
        {
            if !t.trim().is_empty() {
                title = t.trim().to_string();
            }
        }
        if let Some(ic) = val
            .get("icon")
            .or_else(|| val.get("schema").and_then(|s| s.get("icon")))
            .and_then(|v| v.as_str())
        {
            let clean = ic.trim();
            if !clean.is_empty() {
                icon = clean.to_string();
            }
        }
        collect_json_payload(&val, &mut texts, &mut tags, &mut links);
    } else {
        texts.push(raw.to_string());
    }

    ExtractedDoc {
        title,
        icon,
        plain_text: texts.join("\n"),
        tags: tags.into_iter().collect(),
        links,
    }
}

fn collect_json_payload(
    val: &serde_json::Value,
    out: &mut Vec<String>,
    tags: &mut HashSet<String>,
    links: &mut Vec<(String, String)>,
) {
    match val {
        serde_json::Value::Object(map) => {
            if map.get("type").and_then(|v| v.as_str()) == Some("docRef") {
                if let Some(attrs) = map.get("attrs").and_then(|v| v.as_object()) {
                    if let Some(target) = attrs.get("targetPath").and_then(|v| v.as_str()) {
                        let label = attrs
                            .get("label")
                            .and_then(|v| v.as_str())
                            .unwrap_or(target);
                        if !target.trim().is_empty() {
                            links.push((
                                target.trim().to_string(),
                                format!("Sedge文档引用：{}", label),
                            ));
                        }
                    }
                }
            }

            // 画板文档引用卡（type == "doc-ref"）加入双链索引
            if map.get("type").and_then(|v| v.as_str()) == Some("doc-ref") {
                if let Some(target) = map.get("targetPath").and_then(|v| v.as_str()) {
                    let label = map
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or(target);
                    if !target.trim().is_empty() {
                        links.push((
                            target.trim().to_string(),
                            format!("画板引用：{}", label),
                        ));
                    }
                }
            }

            // 思维导图节点关联文档（docLink）加入双链索引
            if let Some(doc_link) = map.get("docLink").and_then(|v| v.as_str()) {
                if !doc_link.trim().is_empty() {
                    let label = map
                        .get("text")
                        .and_then(|v| v.as_str())
                        .unwrap_or(doc_link);
                    links.push((
                        doc_link.trim().to_string(),
                        format!("导图节点关联：{}", label),
                    ));
                }
            }

            for (k, v) in map {
                if matches!(
                    k.as_str(),
                    "text"
                        | "title"
                        | "label"
                        | "name"
                        | "note"
                        | "description"
                        | "caption"
                        | "latex"
                        | "summary"
                ) {
                    if let Some(s) = v.as_str() {
                        if !s.trim().is_empty() {
                            let clean = s.trim();
                            out.push(clean.to_string());
                            for token in clean.split_whitespace() {
                                if let Some(rest) = token.strip_prefix('#') {
                                    let clean_tag: String = rest
                                        .chars()
                                        .take_while(|c| {
                                            c.is_alphanumeric()
                                                || is_cjk(*c)
                                                || *c == '_'
                                                || *c == '-'
                                                || *c == '/'
                                        })
                                        .collect();
                                    if !clean_tag.is_empty()
                                        && !clean_tag.chars().all(|c| c == '#')
                                    {
                                        tags.insert(clean_tag);
                                    }
                                }
                            }
                        }
                    }
                } else if k == "values" {
                    if let Some(obj) = v.as_object() {
                        for cell in obj.values() {
                            if let Some(s) = cell.as_str() {
                                if !s.trim().is_empty() {
                                    out.push(s.trim().to_string());
                                }
                            } else if let Some(arr) = cell.as_array() {
                                for item in arr {
                                    if let Some(s) = item.as_str() {
                                        let trimmed = s.trim();
                                        if !trimmed.is_empty() {
                                            out.push(trimmed.to_string());
                                            if infer_content_kind(trimmed).is_some() {
                                                links.push((
                                                    trimmed.to_string(),
                                                    format!("数据库关联引用：{}", trimmed),
                                                ));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else {
                    collect_json_payload(v, out, tags, links);
                }
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                collect_json_payload(item, out, tags, links);
            }
        }
        _ => {}
    }
}

fn sha256_hex(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    format!("{:x}", hasher.finalize())
}

pub fn index_single_document(vault_root: &Path, relative_path: &str) -> Result<(), String> {
    let Some(content_kind) = infer_content_kind(relative_path) else {
        return Ok(());
    };
    let raw = match read_document_text(vault_root, relative_path) {
        Ok(r) => r,
        Err(_) => return remove_from_index(vault_root, relative_path),
    };
    let (disk_mtime, disk_size) = compute_doc_disk_fingerprint(vault_root, relative_path)
        .unwrap_or_else(|| (now_ms(), raw.len() as i64));
    let hash = sha256_hex(&raw);
    let prepared = prepare_doc_row(
        relative_path.to_string(),
        content_kind,
        &raw,
        hash,
        disk_mtime,
        disk_size,
    );

    with_write_conn(vault_root, |conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        upsert_prepared_document_row(&tx, &prepared)?;
        tx.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('last_indexed_at_ms', ?1)",
            params![now_ms().to_string()],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    })
}

pub fn remove_from_index(vault_root: &Path, relative_path: &str) -> Result<(), String> {
    with_write_conn(vault_root, |conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        delete_document_row(&tx, relative_path)?;
        tx.commit().map_err(|e| e.to_string())
    })
}

/// 精准从索引中移除指定路径（支持单个文档或整棵子目录前缀），避免全库扫描
pub fn remove_indexed_paths(vault_root: &Path, paths: &[String]) -> Result<(), String> {
    apply_incremental_index_changes(vault_root, paths, &[])
}

/// 精准增量索引指定路径（支持单个文档或文件夹内的全部文档），在事务外完成预处理
pub fn index_specific_paths(vault_root: &Path, paths: &[String]) -> Result<(), String> {
    apply_incremental_index_changes(vault_root, &[], paths)
}

/// 在单个原子事务内精准执行索引移除与新增/更新（用于改名、移动、移入回收站、还原）
pub fn apply_incremental_index_changes(
    vault_root: &Path,
    remove_paths: &[String],
    index_paths: &[String],
) -> Result<(), String> {
    if remove_paths.is_empty() && index_paths.is_empty() {
        return Ok(());
    }

    // 1. 在事务外展开待索引目标（支持单文档与目录）
    let base = notes_root(vault_root);
    let mut doc_targets: HashSet<String> = HashSet::new();
    let mut work_items: Vec<(String, String, i64, i64)> = Vec::new();

    for raw_path in index_paths {
        let rel = raw_path.trim().replace('\\', "/");
        if rel.is_empty() {
            continue;
        }
        let full = base.join(&rel);
        let is_table = rel.to_lowercase().ends_with(".table") && full.is_dir();
        if is_table || full.is_file() {
            if let Some(kind) = infer_content_kind(&rel) {
                if doc_targets.insert(rel.clone()) {
                    if let Some((mtime, size)) = compute_path_fingerprint(&full, is_table) {
                        work_items.push((rel, kind, mtime, size));
                    }
                }
            }
        } else if full.is_dir() {
            for entry in WalkDir::new(&full)
                .into_iter()
                .filter_entry(|e| {
                    e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
                })
                .flatten()
            {
                let p = entry.path();
                if entry.file_type().is_symlink() {
                    continue;
                }
                let Ok(sub_rel) = p.strip_prefix(&base) else {
                    continue;
                };
                let sub_str = sub_rel.to_string_lossy().replace('\\', "/");
                let sub_lower = sub_str.to_lowercase();
                if sub_lower.contains(".table/") {
                    continue;
                }
                let sub_is_table = entry.file_type().is_dir() && sub_lower.ends_with(".table");
                if sub_is_table || entry.file_type().is_file() {
                    if let Some(kind) = infer_content_kind(&sub_str) {
                        if doc_targets.insert(sub_str.clone()) {
                            if let Some((mtime, size)) = compute_path_fingerprint(p, sub_is_table) {
                                work_items.push((sub_str, kind, mtime, size));
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. 在事务外读取文本、哈希、提取结构化内容与分词（大批量自动多线程并行）
    let prepared_rows = prepare_batch_outside_tx(vault_root, work_items);

    // 3. 在单个写事务内使用 prepare_cached 完成移除与写入
    with_write_conn(vault_root, |conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        if !remove_paths.is_empty() {
            let mut exact_to_delete: Vec<String> = Vec::new();
            {
                let mut prefix_stmt = tx
                    .prepare_cached(
                        "SELECT relative_path FROM documents WHERE relative_path = ?1 OR relative_path LIKE ?2",
                    )
                    .map_err(|e| e.to_string())?;
                for raw_rem in remove_paths {
                    let clean = raw_rem.trim().replace('\\', "/");
                    if clean.is_empty() {
                        continue;
                    }
                    let like_pat = format!("{}/%", clean);
                    let rows = prefix_stmt
                        .query_map(params![clean, like_pat], |r| r.get::<_, String>(0))
                        .map_err(|e| e.to_string())?;
                    for r in rows.flatten() {
                        exact_to_delete.push(r);
                    }
                }
            }
            for del_path in &exact_to_delete {
                delete_document_row(&tx, del_path)?;
            }
        }

        for row in &prepared_rows {
            upsert_prepared_document_row(&tx, row)?;
        }

        tx.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('last_indexed_at_ms', ?1)",
            params![now_ms().to_string()],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    })
}

fn prepare_batch_outside_tx(
    vault_root: &Path,
    items: Vec<(String, String, i64, i64)>,
) -> Vec<PreparedDocRow> {
    if items.is_empty() {
        return Vec::new();
    }
    let worker = |(rel, kind, mtime, size): &(String, String, i64, i64)| -> Option<PreparedDocRow> {
        let raw = read_document_text(vault_root, rel).ok()?;
        let hash = sha256_hex(&raw);
        Some(prepare_doc_row(
            rel.clone(),
            kind.clone(),
            &raw,
            hash,
            *mtime,
            *size,
        ))
    };

    if items.len() <= PARALLEL_PREPARE_THRESHOLD {
        return items.iter().filter_map(worker).collect();
    }

    Lazy::force(&JIEBA);
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .min(8)
        .min(items.len());
    let chunk_size = items.len().div_ceil(threads);
    let mut results = Vec::with_capacity(items.len());

    std::thread::scope(|s| {
        let handles: Vec<_> = items
            .chunks(chunk_size)
            .map(|chunk| {
                s.spawn(move || {
                    let mut local = Vec::with_capacity(chunk.len());
                    for item in chunk {
                        if let Some(row) = worker(item) {
                            local.push(row);
                        }
                    }
                    local
                })
            })
            .collect();
        for h in handles {
            if let Ok(local) = h.join() {
                results.extend(local);
            }
        }
    });

    results
}

fn delete_document_row(conn: &Connection, relative_path: &str) -> Result<(), String> {
    let existing_rowid: Option<i64> = {
        let mut stmt = conn
            .prepare_cached("SELECT rowid FROM documents WHERE relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.query_row(params![relative_path], |r| r.get::<_, i64>(0))
            .ok()
    };
    {
        let mut stmt = conn
            .prepare_cached("DELETE FROM documents WHERE relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![relative_path])
            .map_err(|e| e.to_string())?;
    }
    {
        let mut stmt = conn
            .prepare_cached("DELETE FROM doc_tags WHERE relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![relative_path])
            .map_err(|e| e.to_string())?;
    }
    {
        let mut stmt = conn
            .prepare_cached("DELETE FROM doc_links WHERE source_relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![relative_path])
            .map_err(|e| e.to_string())?;
    }
    {
        let mut stmt = conn
            .prepare_cached("DELETE FROM doc_assets WHERE source_relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![relative_path])
            .map_err(|e| e.to_string())?;
    }
    if let Some(rowid) = existing_rowid {
        let mut stmt = conn
            .prepare_cached("DELETE FROM fts_documents WHERE rowid = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![rowid]).map_err(|e| e.to_string())?;
    } else {
        let mut stmt = conn
            .prepare_cached("DELETE FROM fts_documents WHERE relative_path = ?1")
            .map_err(|e| e.to_string())?;
        stmt.execute(params![relative_path])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn upsert_prepared_document_row(conn: &Connection, row: &PreparedDocRow) -> Result<(), String> {
    delete_document_row(conn, &row.relative_path)?;

    {
        let mut stmt = conn
            .prepare_cached(
                "INSERT INTO documents (relative_path, title, content_kind, content_hash, updated_at_ms, size_bytes, raw_preview, icon)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            )
            .map_err(|e| e.to_string())?;
        stmt.execute(params![
            row.relative_path,
            row.title,
            row.content_kind,
            row.content_hash,
            row.updated_at_ms,
            row.size_bytes,
            row.preview,
            row.icon
        ])
        .map_err(|e| e.to_string())?;
    }
    let doc_rowid = conn.last_insert_rowid();

    if !row.tags.is_empty() {
        let mut stmt = conn
            .prepare_cached(
                "INSERT OR IGNORE INTO doc_tags (relative_path, tag) VALUES (?1, ?2)",
            )
            .map_err(|e| e.to_string())?;
        for tag in &row.tags {
            stmt.execute(params![row.relative_path, tag])
                .map_err(|e| e.to_string())?;
        }
    }

    if !row.links.is_empty() {
        let mut stmt = conn
            .prepare_cached(
                "INSERT INTO doc_links (source_relative_path, target_raw, excerpt) VALUES (?1, ?2, ?3)",
            )
            .map_err(|e| e.to_string())?;
        for (target, excerpt) in &row.links {
            stmt.execute(params![row.relative_path, target, excerpt])
                .map_err(|e| e.to_string())?;
        }
    }

    if !row.assets.is_empty() {
        let mut stmt = conn
            .prepare_cached(
                "INSERT OR IGNORE INTO doc_assets (source_relative_path, asset_path) VALUES (?1, ?2)",
            )
            .map_err(|e| e.to_string())?;
        for asset in &row.assets {
            stmt.execute(params![row.relative_path, asset])
                .map_err(|e| e.to_string())?;
        }
    }

    {
        let mut stmt = conn
            .prepare_cached(
                "INSERT INTO fts_documents (rowid, relative_path, title_tokens, body_tokens, tags_tokens) VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .map_err(|e| e.to_string())?;
        stmt.execute(params![
            doc_rowid,
            row.relative_path,
            row.title_tokens,
            row.body_tokens,
            row.tags_tokens
        ])
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}

enum SyncPrepOutcome {
    Upsert(PreparedDocRow),
    MetaOnly {
        relative_path: String,
        mtime: i64,
        size: i64,
    },
    AssetsBackfill {
        relative_path: String,
        assets: Vec<String>,
        mtime: i64,
        size: i64,
    },
}

/// 增量同步工作空间索引（利用真实 mtime+size 快速跳过未变单文件与 `.table` 目录，并在事务外多线程并行预处理）
pub fn sync_workspace_index(vault_root: &Path) -> Result<IndexStatus, String> {
    let (existing, doc_assets_ready, workspace_synced): (
        HashMap<String, (String, i64, i64)>,
        bool,
        bool,
    ) = with_read_conn(vault_root, |conn| {
        let mut map = HashMap::new();
        let mut stmt = conn
            .prepare("SELECT relative_path, content_hash, updated_at_ms, size_bytes FROM documents")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            map.insert(row.0, (row.1, row.2, row.3));
        }

        let assets_ready = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'doc_assets_ready'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .as_deref()
            == Some("1");
        let synced = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'workspace_synced'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .as_deref()
            == Some("1");

        Ok((map, assets_ready, synced))
    })?;

    // 在事务外扫描磁盘并用 (mtime, size) 快速过滤未变文档（包含 `.table` 组合指纹）
    let base = notes_root(vault_root);
    let mut disk_paths: HashSet<String> = HashSet::new();
    // (rel, kind, mtime, disk_size, prev_hash_opt, prev_fingerprint_matched)
    let mut candidates: Vec<(String, String, i64, i64, Option<String>, bool)> = Vec::new();

    if base.exists() {
        for entry in WalkDir::new(&base)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
            .flatten()
        {
            let p = entry.path();
            if p == base || entry.file_type().is_symlink() {
                continue;
            }
            let rel = match p.strip_prefix(&base) {
                Ok(r) => r.to_string_lossy().replace('\\', "/"),
                Err(_) => continue,
            };

            let rel_lower = rel.to_lowercase();
            let is_inside_table = rel_lower.contains(".table/");
            if is_inside_table {
                continue;
            }
            let is_table_dir = entry.file_type().is_dir() && rel_lower.ends_with(".table");

            if is_table_dir || entry.file_type().is_file() {
                if let Some(kind) = infer_content_kind(&rel) {
                    disk_paths.insert(rel.clone());
                    let (mtime, disk_size) = if is_table_dir {
                        match compute_path_fingerprint(p, true) {
                            Some(fp) => fp,
                            None => continue,
                        }
                    } else {
                        let meta = entry.metadata().ok();
                        let m = meta
                            .as_ref()
                            .and_then(meta_mtime_ms)
                            .unwrap_or_else(now_ms);
                        let sz = meta.as_ref().map(|m| m.len() as i64).unwrap_or(0);
                        (m, sz)
                    };

                    if let Some((prev_hash, prev_mtime, prev_size)) = existing.get(&rel) {
                        let fp_matched = *prev_mtime == mtime && *prev_size == disk_size;
                        if doc_assets_ready && fp_matched {
                            continue;
                        }
                        candidates.push((
                            rel,
                            kind,
                            mtime,
                            disk_size,
                            Some(prev_hash.clone()),
                            fp_matched,
                        ));
                    } else {
                        candidates.push((rel, kind, mtime, disk_size, None, false));
                    }
                }
            }
        }
    }

    let to_delete: Vec<String> = existing
        .keys()
        .filter(|old_path| !disk_paths.contains(*old_path))
        .cloned()
        .collect();

    // 若磁盘无任何变更且旧库标记已就绪，免去写事务与写锁竞争
    if candidates.is_empty() && to_delete.is_empty() && doc_assets_ready && workspace_synced {
        return get_index_status(vault_root);
    }

    // 在事务外执行读盘、单次 SHA-256、文本提取、附件引用抽取与 Jieba 分词（>16 篇多线程并行）
    let process_candidate = |item: &(String, String, i64, i64, Option<String>, bool)| -> Option<SyncPrepOutcome> {
        let (rel, kind, mtime, disk_size, prev_hash, fp_matched) = item;
        let raw = read_document_text(vault_root, rel).ok()?;
        // 若是旧库首次平滑回填 doc_assets 且文件指纹完全未变，免算哈希与分词，仅抽取附件引用
        if !doc_assets_ready && *fp_matched && prev_hash.is_some() {
            let assets = extract_asset_refs_from_raw(&raw);
            return Some(SyncPrepOutcome::AssetsBackfill {
                relative_path: rel.clone(),
                assets,
                mtime: *mtime,
                size: *disk_size,
            });
        }
        let hash = sha256_hex(&raw);
        if prev_hash.as_deref() == Some(hash.as_str()) {
            if !doc_assets_ready {
                let assets = extract_asset_refs_from_raw(&raw);
                return Some(SyncPrepOutcome::AssetsBackfill {
                    relative_path: rel.clone(),
                    assets,
                    mtime: *mtime,
                    size: *disk_size,
                });
            }
            // 内容哈希未变但 mtime/size 变化，仅更新指纹供下次快速跳过
            return Some(SyncPrepOutcome::MetaOnly {
                relative_path: rel.clone(),
                mtime: *mtime,
                size: *disk_size,
            });
        }
        Some(SyncPrepOutcome::Upsert(prepare_doc_row(
            rel.clone(),
            kind.clone(),
            &raw,
            hash,
            *mtime,
            *disk_size,
        )))
    };

    let outcomes: Vec<SyncPrepOutcome> = if candidates.len() <= PARALLEL_PREPARE_THRESHOLD {
        candidates.iter().filter_map(process_candidate).collect()
    } else {
        Lazy::force(&JIEBA);
        let threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .min(8)
            .min(candidates.len());
        let chunk_size = candidates.len().div_ceil(threads);
        let mut combined = Vec::with_capacity(candidates.len());
        std::thread::scope(|s| {
            let handles: Vec<_> = candidates
                .chunks(chunk_size)
                .map(|chunk| {
                    s.spawn(move || {
                        let mut local = Vec::with_capacity(chunk.len());
                        for item in chunk {
                            if let Some(out) = process_candidate(item) {
                                local.push(out);
                            }
                        }
                        local
                    })
                })
                .collect();
            for h in handles {
                if let Ok(local) = h.join() {
                    combined.extend(local);
                }
            }
        });
        combined
    };

    with_write_conn(vault_root, |conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for outcome in &outcomes {
            match outcome {
                SyncPrepOutcome::Upsert(prepared) => {
                    upsert_prepared_document_row(&tx, prepared)?;
                }
                SyncPrepOutcome::MetaOnly {
                    relative_path,
                    mtime,
                    size,
                } => {
                    let mut stmt = tx
                        .prepare_cached(
                            "UPDATE documents SET updated_at_ms = ?1, size_bytes = ?2 WHERE relative_path = ?3",
                        )
                        .map_err(|e| e.to_string())?;
                    stmt.execute(params![mtime, size, relative_path])
                        .map_err(|e| e.to_string())?;
                }
                SyncPrepOutcome::AssetsBackfill {
                    relative_path,
                    assets,
                    mtime,
                    size,
                } => {
                    {
                        let mut upd = tx
                            .prepare_cached(
                                "UPDATE documents SET updated_at_ms = ?1, size_bytes = ?2 WHERE relative_path = ?3",
                            )
                            .map_err(|e| e.to_string())?;
                        upd.execute(params![mtime, size, relative_path])
                            .map_err(|e| e.to_string())?;
                    }
                    {
                        let mut del = tx
                            .prepare_cached(
                                "DELETE FROM doc_assets WHERE source_relative_path = ?1",
                            )
                            .map_err(|e| e.to_string())?;
                        del.execute(params![relative_path])
                            .map_err(|e| e.to_string())?;
                    }
                    if !assets.is_empty() {
                        let mut ins = tx
                            .prepare_cached(
                                "INSERT OR IGNORE INTO doc_assets (source_relative_path, asset_path) VALUES (?1, ?2)",
                            )
                            .map_err(|e| e.to_string())?;
                        for asset in assets {
                            ins.execute(params![relative_path, asset])
                                .map_err(|e| e.to_string())?;
                        }
                    }
                }
            }
        }
        for old_path in &to_delete {
            delete_document_row(&tx, old_path)?;
        }
        let ts = now_ms();
        tx.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('last_indexed_at_ms', ?1)",
            params![ts.to_string()],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('doc_assets_ready', '1')",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('workspace_synced', '1')",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    })?;

    get_index_status(vault_root)
}

/// 彻底删除派生索引库并从开放文件真值全量重建
pub fn rebuild_search_index(vault_root: &Path) -> Result<IndexStatus, String> {
    if IS_REBUILDING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return get_index_status(vault_root);
    }
    struct RebuildGuard;
    impl Drop for RebuildGuard {
        fn drop(&mut self) {
            IS_REBUILDING.store(false, Ordering::SeqCst);
        }
    }
    let _guard = RebuildGuard;

    let db_path = index_db_path(vault_root);
    evict_pooled_connection(&db_path);
    for suffix in ["", "-wal", "-shm"] {
        let p = PathBuf::from(format!("{}{}", db_path.to_string_lossy(), suffix));
        if p.exists() {
            let _ = fs::remove_file(&p);
        }
    }
    sync_workspace_index(vault_root)
}

/// 从 `doc_assets` 索引表一次性查询全部附件的引用关系（若索引未就绪则返回 `Ok(None)` 供调用方安全回退）
pub fn query_asset_references(
    vault_root: &Path,
) -> Result<Option<HashMap<String, Vec<String>>>, String> {
    if !index_db_path(vault_root).exists() {
        return Ok(None);
    }
    with_read_conn(vault_root, |conn| {
        let assets_ready = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'doc_assets_ready'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .as_deref()
            == Some("1");
        let synced = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'workspace_synced'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .as_deref()
            == Some("1");
        if !assets_ready || !synced {
            return Ok(None);
        }

        let mut stmt = conn
            .prepare_cached("SELECT asset_path, source_relative_path FROM doc_assets")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;

        let mut grouped: HashMap<String, HashSet<String>> = HashMap::new();
        for (asset_path, source_rel) in rows.flatten() {
            grouped.entry(asset_path).or_default().insert(source_rel);
        }
        let result: HashMap<String, Vec<String>> = grouped
            .into_iter()
            .map(|(k, v)| {
                let mut list: Vec<String> = v.into_iter().collect();
                list.sort();
                (k, list)
            })
            .collect();
        Ok(Some(result))
    })
}

/// 通过 `doc_links` 索引定位可能引用了任意 `moved_pairs` 旧路径的候选文档集合（索引未就绪时返回 `Ok(None)`）
pub fn find_referencing_docs(
    vault_root: &Path,
    moved_pairs: &[(String, String)],
) -> Result<Option<HashSet<String>>, String> {
    if moved_pairs.is_empty() || !index_db_path(vault_root).exists() {
        return Ok(None);
    }
    with_read_conn(vault_root, |conn| {
        let synced = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'workspace_synced'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .as_deref()
            == Some("1");
        if !synced {
            return Ok(None);
        }

        let mut targets: Vec<String> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for (old_rel, _) in moved_pairs {
            if seen.insert(old_rel.clone()) {
                targets.push(old_rel.clone());
            }
            let stem = strip_extension(old_rel);
            if !stem.is_empty() && seen.insert(stem.clone()) {
                targets.push(stem.clone());
            }
            if let Some(name) = Path::new(&stem).file_name().map(|n| n.to_string_lossy().to_string()) {
                if !name.is_empty() && seen.insert(name.clone()) {
                    targets.push(name);
                }
            }
        }

        let mut sources: HashSet<String> = HashSet::new();
        for chunk in targets.chunks(500) {
            let placeholders: Vec<String> = (1..=chunk.len()).map(|i| format!("?{}", i)).collect();
            let sql = format!(
                "SELECT DISTINCT source_relative_path FROM doc_links WHERE target_raw IN ({})",
                placeholders.join(", ")
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let params_vec: Vec<rusqlite::types::Value> = chunk
                .iter()
                .map(|t| rusqlite::types::Value::Text(t.clone()))
                .collect();
            let rows = stmt
                .query_map(rusqlite::params_from_iter(params_vec), |r| {
                    r.get::<_, String>(0)
                })
                .map_err(|e| e.to_string())?;
            for src in rows.flatten() {
                sources.insert(src);
            }
        }
        Ok(Some(sources))
    })
}

/// 批量直查 SQLite `raw_preview`，供文件夹卡片视图等按需获取摘要，避免逐篇读整文件
pub fn get_document_previews(
    vault_root: &Path,
    relative_paths: &[String],
) -> Result<HashMap<String, String>, String> {
    let mut map = HashMap::new();
    if relative_paths.is_empty() {
        return Ok(map);
    }
    let unique_paths: Vec<String> = {
        let mut seen = HashSet::new();
        relative_paths
            .iter()
            .filter_map(|p| {
                let clean = p.trim().replace('\\', "/");
                if !clean.is_empty() && seen.insert(clean.clone()) {
                    Some(clean)
                } else {
                    None
                }
            })
            .collect()
    };
    if unique_paths.is_empty() {
        return Ok(map);
    }

    with_read_conn(vault_root, |conn| {
        for chunk in unique_paths.chunks(500) {
            let placeholders: Vec<String> = (1..=chunk.len()).map(|i| format!("?{}", i)).collect();
            let sql = format!(
                "SELECT relative_path, raw_preview FROM documents WHERE relative_path IN ({})",
                placeholders.join(", ")
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let params_vec: Vec<rusqlite::types::Value> = chunk
                .iter()
                .map(|p| rusqlite::types::Value::Text(p.clone()))
                .collect();
            let rows = stmt
                .query_map(rusqlite::params_from_iter(params_vec), |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })
                .map_err(|e| e.to_string())?;
            for (rel, preview) in rows.flatten() {
                map.insert(rel, preview);
            }
        }
        Ok(map)
    })
}

/// 批量获取工作空间内所有文档路径及内容 SHA-256 哈希（优先复用 SQLite 缓存指纹，未变更文件零读盘）
pub fn list_workspace_file_hashes(vault_root: &Path) -> Result<HashMap<String, String>, String> {
    let cached: HashMap<String, (String, i64, i64)> = with_read_conn(vault_root, |conn| {
        let mut map = HashMap::new();
        let mut stmt = conn
            .prepare_cached(
                "SELECT relative_path, content_hash, updated_at_ms, size_bytes FROM documents",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            map.insert(row.0, (row.1, row.2, row.3));
        }
        Ok(map)
    })?;

    let base = notes_root(vault_root);
    let mut result: HashMap<String, String> = HashMap::new();
    let mut uncached: Vec<String> = Vec::new();

    if base.exists() {
        for entry in WalkDir::new(&base)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
            .flatten()
        {
            let p = entry.path();
            if p == base || entry.file_type().is_symlink() {
                continue;
            }
            let Ok(rel_raw) = p.strip_prefix(&base) else {
                continue;
            };
            let rel = rel_raw.to_string_lossy().replace('\\', "/");
            let rel_lower = rel.to_lowercase();
            if rel_lower.contains(".table/") {
                continue;
            }
            let is_table_dir = entry.file_type().is_dir() && rel_lower.ends_with(".table");
            if !(is_table_dir || entry.file_type().is_file()) {
                continue;
            }
            if infer_content_kind(&rel).is_none() {
                continue;
            }

            let fp = if is_table_dir {
                compute_path_fingerprint(p, true)
            } else {
                entry.metadata().ok().map(|m| {
                    let mt = meta_mtime_ms(&m).unwrap_or_else(now_ms);
                    (mt, m.len() as i64)
                })
            };

            if let (Some((mtime, disk_size)), Some((hash, prev_mtime, prev_size))) =
                (fp, cached.get(&rel))
            {
                if *prev_mtime == mtime && *prev_size == disk_size && !hash.is_empty() {
                    result.insert(rel, hash.clone());
                    continue;
                }
            }
            uncached.push(rel);
        }
    }

    // 仅对少数未命中或磁盘已变更的文档按需读取并计算 SHA-256
    for rel in uncached {
        if let Ok(raw) = read_document_text(vault_root, &rel) {
            result.insert(rel, sha256_hex(&raw));
        }
    }

    Ok(result)
}

/// 从本地 SQLite 派生索引一次性查询所有已索引文档的图标映射（< 1ms，不扫描磁盘文件）
pub fn list_document_icons(vault_root: &Path) -> Result<HashMap<String, String>, String> {
    with_read_conn(vault_root, |conn| {
        let mut stmt = conn
            .prepare_cached("SELECT relative_path, icon FROM documents WHERE icon != ''")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        let mut map = HashMap::new();
        for row in rows.flatten() {
            if !row.1.trim().is_empty() {
                map.insert(row.0, row.1);
            }
        }
        Ok(map)
    })
}

pub fn get_index_status(vault_root: &Path) -> Result<IndexStatus, String> {
    with_read_conn(vault_root, |conn| {
        let count: usize = conn
            .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize;
        let last_indexed: Option<i64> = conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = 'last_indexed_at_ms'",
                [],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .and_then(|s| s.parse::<i64>().ok());

        Ok(IndexStatus {
            indexed_document_count: count,
            last_indexed_at_ms: last_indexed,
            is_rebuilding: IS_REBUILDING.load(Ordering::SeqCst),
            tokenizer_name: TOKENIZER_LABEL.to_string(),
        })
    })
}

pub fn search_workspace(
    vault_root: &Path,
    query: &SearchQuery,
) -> Result<Vec<SearchResultItem>, String> {
    with_read_conn(vault_root, |conn| search_workspace_inner(conn, query))
}

fn search_workspace_inner(
    conn: &Connection,
    query: &SearchQuery,
) -> Result<Vec<SearchResultItem>, String> {
    let limit = query.limit.unwrap_or(40).min(200) as i64;
    let allowed_kinds: Vec<String> = query
        .content_kinds
        .as_ref()
        .filter(|v| !v.is_empty())
        .cloned()
        .unwrap_or_default();
    let required_tags: Vec<String> = query
        .tags
        .as_ref()
        .filter(|v| !v.is_empty())
        .cloned()
        .unwrap_or_default();

    // 动态拼装参数化 WHERE 过滤条件（在 LIMIT 之前完成过滤，避免召回丢失）
    let build_filters = |table_alias: &str,
                         params_vec: &mut Vec<rusqlite::types::Value>,
                         conditions: &mut Vec<String>| {
        if !allowed_kinds.is_empty() {
            let placeholders: Vec<String> = allowed_kinds
                .iter()
                .map(|k| {
                    params_vec.push(rusqlite::types::Value::Text(k.clone()));
                    format!("?{}", params_vec.len())
                })
                .collect();
            conditions.push(format!(
                "{}.content_kind IN ({})",
                table_alias,
                placeholders.join(", ")
            ));
        }
        for tag in &required_tags {
            params_vec.push(rusqlite::types::Value::Text(tag.clone()));
            let idx = params_vec.len();
            conditions.push(format!(
                "EXISTS (SELECT 1 FROM doc_tags dt WHERE dt.relative_path = {}.relative_path AND dt.tag = ?{})",
                table_alias, idx
            ));
        }
    };

    let mut results = Vec::new();

    if let Some(fts_expr) = build_fts5_match_query(&query.keyword) {
        let mut params_vec: Vec<rusqlite::types::Value> =
            vec![rusqlite::types::Value::Text(fts_expr)];
        let mut conditions: Vec<String> = vec!["fts_documents MATCH ?1".to_string()];
        build_filters("d", &mut params_vec, &mut conditions);
        params_vec.push(rusqlite::types::Value::Integer(limit));
        let limit_idx = params_vec.len();

        // 两阶段 rowid JOIN：内层仅携带 (rowid, updated_at_ms, bm25) 排序截断 Top-K，外层再回表取大文本字段 raw_preview
        let sql = format!(
            r#"
            SELECT d.relative_path, d.title, d.content_kind, d.updated_at_ms, d.raw_preview, m.rank
            FROM (
                SELECT d.rowid AS doc_rowid,
                       d.updated_at_ms AS doc_updated_at_ms,
                       bm25(fts_documents, 0.0, 10.0, 1.0, 5.0) AS rank
                FROM fts_documents
                JOIN documents d ON d.rowid = fts_documents.rowid
                WHERE {}
                ORDER BY rank ASC, d.updated_at_ms DESC
                LIMIT ?{}
            ) m
            JOIN documents d ON d.rowid = m.doc_rowid
            ORDER BY m.rank ASC, m.doc_updated_at_ms DESC
            "#,
            conditions.join(" AND "),
            limit_idx
        );

        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| format!("查询 FTS5 失败: {}", e))?;

        let rows = stmt
            .query_map(rusqlite::params_from_iter(params_vec), |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, f64>(5)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            let (rel, title, kind, updated_at_ms, preview, rank) = row;
            let snippet = build_context_snippet(&preview, &query.keyword);
            results.push(SearchResultItem {
                relative_path: rel,
                title,
                content_kind: kind,
                snippet,
                tags: Vec::new(),
                updated_at_ms,
                score: -rank,
            });
        }
    } else {
        // 空关键词时返回最近更新文档
        let mut params_vec: Vec<rusqlite::types::Value> = Vec::new();
        let mut conditions: Vec<String> = Vec::new();
        build_filters("d", &mut params_vec, &mut conditions);
        params_vec.push(rusqlite::types::Value::Integer(limit));
        let limit_idx = params_vec.len();

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", conditions.join(" AND "))
        };
        let sql = format!(
            "SELECT d.relative_path, d.title, d.content_kind, d.updated_at_ms, d.raw_preview
             FROM documents d {} ORDER BY d.updated_at_ms DESC LIMIT ?{}",
            where_clause, limit_idx
        );

        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(rusqlite::params_from_iter(params_vec), |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            let (rel, title, kind, updated_at_ms, preview) = row;
            results.push(SearchResultItem {
                relative_path: rel,
                title,
                content_kind: kind,
                snippet: preview.chars().take(120).collect(),
                tags: Vec::new(),
                updated_at_ms,
                score: 0.0,
            });
        }
    }

    // 批量查询全部命中文档的标签，消除 N+1 SQL 查询
    if !results.is_empty() {
        let paths: Vec<String> = results.iter().map(|r| r.relative_path.clone()).collect();
        let mut tags_map = load_tags_batch(conn, &paths);
        for item in &mut results {
            if let Some(tags) = tags_map.remove(&item.relative_path) {
                item.tags = tags;
            }
        }
    }

    Ok(results)
}

fn load_tags_batch(conn: &Connection, paths: &[String]) -> HashMap<String, Vec<String>> {
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    if paths.is_empty() {
        return map;
    }
    let placeholders: Vec<String> = (1..=paths.len()).map(|i| format!("?{}", i)).collect();
    let sql = format!(
        "SELECT relative_path, tag FROM doc_tags WHERE relative_path IN ({})",
        placeholders.join(", ")
    );
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return map;
    };
    let params_vec: Vec<rusqlite::types::Value> = paths
        .iter()
        .map(|p| rusqlite::types::Value::Text(p.clone()))
        .collect();
    if let Ok(rows) = stmt.query_map(rusqlite::params_from_iter(params_vec), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    }) {
        for (rel, tag) in rows.flatten() {
            map.entry(rel).or_default().push(tag);
        }
    }
    map
}

fn build_context_snippet(preview: &str, keyword: &str) -> String {
    let flat: String = preview
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let first_term = keyword.split_whitespace().next().unwrap_or("").to_lowercase();
    if first_term.is_empty() {
        return flat.chars().take(120).collect();
    }

    let lowered = flat.to_lowercase();
    if let Some(byte_idx) = lowered.find(&first_term) {
        let chars: Vec<char> = flat.chars().collect();
        // 防止部分 Unicode 字符小写扩展（如 İ -> i + 组合点）导致 char_idx 超出原串长度触发切片 panic
        let char_idx = lowered[..byte_idx].chars().count().min(chars.len());
        let start = char_idx.saturating_sub(32);
        let end = char_idx.saturating_add(88).min(chars.len());
        let mut snippet = String::new();
        if start > 0 {
            snippet.push('…');
        }
        snippet.extend(&chars[start..end]);
        if end < chars.len() {
            snippet.push('…');
        }
        snippet
    } else {
        flat.chars().take(120).collect()
    }
}

pub fn get_backlinks(
    vault_root: &Path,
    target_relative_path: &str,
) -> Result<Vec<BacklinkItem>, String> {
    with_read_conn(vault_root, |conn| {
        let target_stem = strip_extension(target_relative_path);
        let target_name = Path::new(&target_stem)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| target_stem.clone());

        // 去重候选项并使用 IN (...) 命中覆盖索引 idx_doc_links_target_cov
        let mut keys: Vec<String> = Vec::with_capacity(3);
        for candidate in [target_relative_path.to_string(), target_stem, target_name] {
            if !candidate.is_empty() && !keys.contains(&candidate) {
                keys.push(candidate);
            }
        }
        if keys.is_empty() {
            return Ok(Vec::new());
        }

        let placeholders: Vec<String> = (1..=keys.len()).map(|i| format!("?{}", i)).collect();
        let sql = format!(
            r#"
            SELECT l.source_relative_path, d.title, d.content_kind, l.excerpt
            FROM doc_links l
            JOIN documents d ON d.relative_path = l.source_relative_path
            WHERE l.target_raw IN ({})
            ORDER BY d.updated_at_ms DESC
            "#,
            placeholders.join(", ")
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let params_vec: Vec<rusqlite::types::Value> = keys
            .into_iter()
            .map(rusqlite::types::Value::Text)
            .collect();

        let rows = stmt
            .query_map(rusqlite::params_from_iter(params_vec), |r| {
                Ok(BacklinkItem {
                    source_relative_path: r.get(0)?,
                    source_title: r.get(1)?,
                    source_content_kind: r.get(2)?,
                    excerpt: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;

        Ok(rows.flatten().collect())
    })
}
