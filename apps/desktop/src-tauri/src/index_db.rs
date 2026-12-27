use crate::fs_vault::{
    cache_root, infer_content_kind, notes_root, now_ms, read_document_text,
    read_markdown_icon_from_str, resolve_relative_doc_href, strip_extension,
};
use crate::models::{BacklinkItem, IndexStatus, SearchQuery, SearchResultItem};
use jieba_rs::Jieba;
use once_cell::sync::Lazy;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const INDEX_SCHEMA_VERSION: &str = "3";
const TOKENIZER_LABEL: &str = "sedge-hybrid-jieba-cjk-bigram-fts5";

static JIEBA: Lazy<Jieba> = Lazy::new(Jieba::new);

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0xF900..=0xFAFF
    )
}

/// 中文混合分词器（用于写入 FTS5 与查询解析）：
/// 1. 中文片段：使用 jieba 搜索引擎模式切分语义词，同时补充 CJK 二元滑窗(Bigram)与单字保底，
///    彻底解决 SQLite FTS5 内置 trigram 无法命中 1~2 字中文词（如“画板”“导图”“锁”）及未登录词漏召回问题；
/// 2. 英文/代码标识符：保留原词小写并按驼峰(schemaVersion -> schema, version)与下划线拆分。
pub fn tokenize_for_index(text: &str) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut seen_window: HashSet<String> = HashSet::new();

    let push_tok = |tok: String, out: &mut Vec<String>, seen: &mut HashSet<String>| {
        let clean = tok.trim().to_lowercase();
        if clean.is_empty() {
            return;
        }
        if seen.insert(clean.clone()) {
            out.push(clean);
        }
    };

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
        push_tok(trimmed.to_string(), &mut tokens, &mut seen_window);

        // 对英文代码驼峰/下划线标识符拆分子词
        if trimmed.is_ascii() && trimmed.len() > 2 {
            for sub in split_identifier_parts(trimmed) {
                push_tok(sub, &mut tokens, &mut seen_window);
            }
        }
    }

    // 2. CJK 连续串补充二元滑窗（Bigram）+ 单字（Unigram）索引保底
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if is_cjk(chars[i]) {
            let start = i;
            while i < chars.len() && is_cjk(chars[i]) {
                i += 1;
            }
            let run = &chars[start..i];
            for ch in run {
                push_tok(ch.to_string(), &mut tokens, &mut seen_window);
            }
            for pair in run.windows(2) {
                let mut bi = String::with_capacity(6);
                bi.push(pair[0]);
                bi.push(pair[1]);
                push_tok(bi, &mut tokens, &mut seen_window);
            }
        } else {
            i += 1;
        }
    }

    tokens.join(" ")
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
        CREATE INDEX IF NOT EXISTS idx_doc_links_target ON doc_links(target_raw);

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

    // 兼容旧版 v1 索引库：补齐 icon 列，并在版本升级时触发一次轻量重算回填图标
    let prev_version: Option<String> = conn
        .query_row(
            "SELECT value FROM index_meta WHERE key = 'schema_version'",
            [],
            |r| r.get::<_, String>(0),
        )
        .ok();
    let _ = conn.execute(
        "ALTER TABLE documents ADD COLUMN icon TEXT NOT NULL DEFAULT ''",
        [],
    );
    if prev_version.as_deref() != Some(INDEX_SCHEMA_VERSION) {
        let _ = conn.execute_batch(
            "DELETE FROM documents; DELETE FROM doc_tags; DELETE FROM doc_links; DELETE FROM fts_documents;",
        );
    }

    conn.execute(
        "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('schema_version', ?1)",
        params![INDEX_SCHEMA_VERSION],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

struct ExtractedDoc {
    title: String,
    icon: String,
    plain_text: String,
    tags: Vec<String>,
    links: Vec<(String, String)>,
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
                        .take_while(|c| c.is_alphanumeric() || is_cjk(*c) || *c == '_' || *c == '-' || *c == '/')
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
                    "text" | "title" | "label" | "name" | "note" | "description" | "caption" | "latex" | "summary"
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
    let mut conn = open_or_init_db(vault_root)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    upsert_document_row(&tx, relative_path, &content_kind, &raw, now_ms())?;
    tx.execute(
        "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('last_indexed_at_ms', ?1)",
        params![now_ms().to_string()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn remove_from_index(vault_root: &Path, relative_path: &str) -> Result<(), String> {
    let mut conn = open_or_init_db(vault_root)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    delete_document_row(&tx, relative_path)?;
    tx.commit().map_err(|e| e.to_string())
}

fn delete_document_row(conn: &Connection, relative_path: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM documents WHERE relative_path = ?1",
        params![relative_path],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM doc_tags WHERE relative_path = ?1",
        params![relative_path],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM doc_links WHERE source_relative_path = ?1",
        params![relative_path],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM fts_documents WHERE relative_path = ?1",
        params![relative_path],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn upsert_document_row(
    conn: &Connection,
    relative_path: &str,
    content_kind: &str,
    raw: &str,
    updated_at_ms: i64,
) -> Result<(), String> {
    let hash = sha256_hex(raw);
    let extracted = extract_doc_index_payload(relative_path, content_kind, raw);
    let title_tokens = tokenize_for_index(&extracted.title);
    let body_tokens = tokenize_for_index(&extracted.plain_text);
    let kind_keywords = match content_kind {
        "markdown" => "markdown 笔记 md",
        "document" => "sedge文档 富文本 文档 doc",
        "canvas" => "无限画板 画板 canvas 白板",
        "mindmap" => "思维导图 导图 mindmap",
        "database" => "数据库 表格 table",
        _ => "",
    };
    let tags_joined = format!("{} {}", extracted.tags.join(" "), kind_keywords);
    let tags_tokens = tokenize_for_index(&tags_joined);
    let preview: String = extracted.plain_text.chars().take(4000).collect();

    delete_document_row(conn, relative_path)?;

    conn.execute(
        "INSERT INTO documents (relative_path, title, content_kind, content_hash, updated_at_ms, size_bytes, raw_preview, icon)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            relative_path,
            extracted.title,
            content_kind,
            hash,
            updated_at_ms,
            raw.len() as i64,
            preview,
            extracted.icon
        ],
    )
    .map_err(|e| e.to_string())?;

    for tag in &extracted.tags {
        conn.execute(
            "INSERT OR IGNORE INTO doc_tags (relative_path, tag) VALUES (?1, ?2)",
            params![relative_path, tag],
        )
        .map_err(|e| e.to_string())?;
    }

    for (target, excerpt) in &extracted.links {
        conn.execute(
            "INSERT INTO doc_links (source_relative_path, target_raw, excerpt) VALUES (?1, ?2, ?3)",
            params![relative_path, target, excerpt],
        )
        .map_err(|e| e.to_string())?;
    }

    conn.execute(
        "INSERT INTO fts_documents (relative_path, title_tokens, body_tokens, tags_tokens) VALUES (?1, ?2, ?3, ?4)",
        params![relative_path, title_tokens, body_tokens, tags_tokens],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

/// 增量同步工作空间索引（事务包裹，仅处理新增、内容变更或已删除文件）
pub fn sync_workspace_index(vault_root: &Path) -> Result<IndexStatus, String> {
    let mut conn = open_or_init_db(vault_root)?;
    let mut existing: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT relative_path, content_hash FROM documents")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            existing.insert(row.0, row.1);
        }
    }

    let base = notes_root(vault_root);
    let mut disk_paths: HashSet<String> = HashSet::new();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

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

            let is_table_dir = entry.file_type().is_dir() && rel.to_lowercase().ends_with(".table");
            let is_inside_table = rel.to_lowercase().contains(".table/");
            if is_inside_table {
                continue;
            }

            if is_table_dir || entry.file_type().is_file() {
                if let Some(kind) = infer_content_kind(&rel) {
                    disk_paths.insert(rel.clone());
                    if let Ok(raw) = read_document_text(vault_root, &rel) {
                        let hash = sha256_hex(&raw);
                        if existing.get(&rel).map(|h| h != &hash).unwrap_or(true) {
                            let mtime = entry
                                .metadata()
                                .ok()
                                .and_then(|m| m.modified().ok())
                                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                                .map(|d| d.as_millis() as i64)
                                .unwrap_or_else(now_ms);
                            upsert_document_row(&tx, &rel, &kind, &raw, mtime)?;
                        }
                    }
                }
            }
        }
    }

    // 清理磁盘上已删除的文件索引
    for old_path in existing.keys() {
        if !disk_paths.contains(old_path) {
            delete_document_row(&tx, old_path)?;
        }
    }

    let ts = now_ms();
    tx.execute(
        "INSERT OR REPLACE INTO index_meta (key, value) VALUES ('last_indexed_at_ms', ?1)",
        params![ts.to_string()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;

    get_index_status(vault_root)
}

/// 彻底删除派生索引库并从开放文件真值全量重建
pub fn rebuild_search_index(vault_root: &Path) -> Result<IndexStatus, String> {
    let db_path = index_db_path(vault_root);
    for suffix in ["", "-wal", "-shm"] {
        let p = PathBuf::from(format!("{}{}", db_path.to_string_lossy(), suffix));
        if p.exists() {
            let _ = fs::remove_file(&p);
        }
    }
    sync_workspace_index(vault_root)
}

/// 从本地 SQLite 派生索引一次性查询所有已索引文档的图标映射（< 1ms，不扫描磁盘文件）
pub fn list_document_icons(vault_root: &Path) -> Result<HashMap<String, String>, String> {
    let conn = open_or_init_db(vault_root)?;
    let mut stmt = conn
        .prepare("SELECT relative_path, icon FROM documents WHERE icon != ''")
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
}

pub fn get_index_status(vault_root: &Path) -> Result<IndexStatus, String> {
    let conn = open_or_init_db(vault_root)?;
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
        is_rebuilding: false,
        tokenizer_name: TOKENIZER_LABEL.to_string(),
    })
}

pub fn search_workspace(
    vault_root: &Path,
    query: &SearchQuery,
) -> Result<Vec<SearchResultItem>, String> {
    let conn = open_or_init_db(vault_root)?;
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

        let sql = format!(
            r#"
            SELECT d.relative_path, d.title, d.content_kind, d.updated_at_ms, d.raw_preview,
                   bm25(fts_documents, 0.0, 10.0, 1.0, 5.0) AS rank
            FROM fts_documents
            JOIN documents d ON d.relative_path = fts_documents.relative_path
            WHERE {}
            ORDER BY rank ASC, d.updated_at_ms DESC
            LIMIT ?{}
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
            let tags = load_tags(&conn, &rel);
            let snippet = build_context_snippet(&preview, &query.keyword);
            results.push(SearchResultItem {
                relative_path: rel,
                title,
                content_kind: kind,
                snippet,
                tags,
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
            let tags = load_tags(&conn, &rel);
            results.push(SearchResultItem {
                relative_path: rel,
                title,
                content_kind: kind,
                snippet: preview.chars().take(120).collect(),
                tags,
                updated_at_ms,
                score: 0.0,
            });
        }
    }

    Ok(results)
}

fn load_tags(conn: &Connection, relative_path: &str) -> Vec<String> {
    let Ok(mut stmt) = conn.prepare("SELECT tag FROM doc_tags WHERE relative_path = ?1") else {
        return vec![];
    };
    stmt.query_map(params![relative_path], |r| r.get::<_, String>(0))
        .map(|rows| rows.flatten().collect())
        .unwrap_or_default()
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
    let conn = open_or_init_db(vault_root)?;
    let target_stem = strip_extension(target_relative_path);
    let target_name = Path::new(&target_stem)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| target_stem.clone());

    let mut stmt = conn
        .prepare(
            r#"
            SELECT l.source_relative_path, d.title, d.content_kind, l.excerpt
            FROM doc_links l
            JOIN documents d ON d.relative_path = l.source_relative_path
            WHERE l.target_raw = ?1 OR l.target_raw = ?2 OR l.target_raw = ?3
            ORDER BY d.updated_at_ms DESC
            "#,
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(
            params![target_relative_path, target_stem, target_name],
            |r| {
                Ok(BacklinkItem {
                    source_relative_path: r.get(0)?,
                    source_title: r.get(1)?,
                    source_content_kind: r.get(2)?,
                    excerpt: r.get(3)?,
                })
            },
        )
        .map_err(|e| e.to_string())?;

    Ok(rows.flatten().collect())
}
