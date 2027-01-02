use crate::models::{
    CreateDocumentRequest, DocumentMetadataStore, RenameOrMoveResult, TrashItem, WorkspaceConfig,
    WorkspaceInfo, WorkspaceNode, WriteDocumentResult,
};
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

static CANONICAL_BASE_CACHE: Lazy<Mutex<HashMap<PathBuf, PathBuf>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn cached_canonicalize_base(base: &Path) -> Option<PathBuf> {
    if let Ok(cache) = CANONICAL_BASE_CACHE.lock() {
        if let Some(hit) = cache.get(base) {
            return Some(hit.clone());
        }
    }
    let canon = fs::canonicalize(base).ok()?;
    if let Ok(mut cache) = CANONICAL_BASE_CACHE.lock() {
        if cache.len() >= 64 {
            cache.clear();
        }
        cache.insert(base.to_path_buf(), canon.clone());
    }
    Some(canon)
}

fn invalidate_canonical_base_cache() {
    if let Ok(mut cache) = CANONICAL_BASE_CACHE.lock() {
        cache.clear();
    }
}

pub const ASSETS_DIR: &str = ".assets";
pub const WORKSPACE_SYS_DIR: &str = ".sedge";

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn now_iso_approx() -> String {
    format!("{}", now_ms())
}

pub fn normalize_rel_path(input: &str) -> Result<String, String> {
    if input.contains('\0') {
        return Err(format!("非法空字节路径: {}", input));
    }
    let replaced = input.replace('\\', "/");
    let mut parts = Vec::new();
    for comp in Path::new(&replaced).components() {
        match comp {
            Component::Normal(os) => {
                let s = os.to_string_lossy().trim().to_string();
                if !s.is_empty() {
                    parts.push(s);
                }
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("非法相对路径: {}", input));
            }
        }
    }
    Ok(parts.join("/"))
}

pub fn normalize_non_empty_rel_path(input: &str) -> Result<String, String> {
    let clean = normalize_rel_path(input)?;
    if clean.is_empty() {
        return Err("相对路径不能为空".to_string());
    }
    Ok(clean)
}

pub fn validate_single_segment_id(id: &str) -> Result<&str, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(format!("非法标识符: {}", id));
    }
    let mut comps = Path::new(trimmed).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => Ok(trimmed),
        _ => Err(format!("非法标识符: {}", id)),
    }
}

pub fn infer_content_kind(rel_path: &str) -> Option<String> {
    let lower = rel_path.to_lowercase();
    if lower.ends_with(".doc.json") {
        Some("document".to_string())
    } else if lower.ends_with(".board.json") {
        Some("board".to_string())
    } else if lower.ends_with(".mindmap.json") {
        Some("mindmap".to_string())
    } else if lower.ends_with(".table") {
        Some("database".to_string())
    } else if lower.ends_with(".md") {
        Some("markdown".to_string())
    } else {
        None
    }
}

pub fn strip_extension(file_name: &str) -> String {
    let lower = file_name.to_lowercase();
    for ext in [".doc.json", ".board.json", ".mindmap.json", ".table", ".md"] {
        if lower.ends_with(ext) {
            return file_name[..file_name.len() - ext.len()].to_string();
        }
    }
    file_name.to_string()
}

pub fn extension_for_kind(kind: &str) -> Result<&'static str, String> {
    match kind {
        "markdown" => Ok(".md"),
        "document" => Ok(".doc.json"),
        "board" => Ok(".board.json"),
        "mindmap" => Ok(".mindmap.json"),
        "database" => Ok(".table"),
        _ => Err(format!("不支持的内容类型: {}", kind)),
    }
}

/// 原子文件写入：写同目录临时文件 -> fsync 刷盘 -> 原子重命名替换目标文件
pub fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("无效目标路径: {}", target.display()))?;
    fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;

    let tmp_name = format!(".sedge-tmp-{}", Uuid::new_v4());
    let tmp_path = parent.join(tmp_name);

    let write_res = (|| -> Result<(), String> {
        let mut file =
            File::create(&tmp_path).map_err(|e| format!("创建临时文件失败: {}", e))?;
        file.write_all(bytes)
            .map_err(|e| format!("写入临时文件失败: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("刷盘 sync_all 失败: {}", e))?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    // Windows 下杀毒软件/搜索索引短暂占用目标文件时进行短退避重试
    let mut last_err = None;
    for attempt in 0..4u64 {
        match fs::rename(&tmp_path, target) {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                if attempt < 3 {
                    std::thread::sleep(std::time::Duration::from_millis(15 * (attempt + 1)));
                }
            }
        }
    }
    let _ = fs::remove_file(&tmp_path);
    Err(format!(
        "原子替换文件失败: {}",
        last_err.map(|e| e.to_string()).unwrap_or_default()
    ))
}

pub fn notes_root(vault_root: &Path) -> PathBuf {
    vault_root.to_path_buf()
}

/// 在基准目录下安全解析相对路径，拒绝符号链接/Junction 与路径逃逸
pub fn safe_resolve_under(base: &Path, rel: &str) -> Result<PathBuf, String> {
    let clean = normalize_non_empty_rel_path(rel)?;
    let target = base.join(&clean);

    // 逐段检查已存在路径是否为符号链接（防 symlink/junction 逃逸）
    let mut cur = base.to_path_buf();
    for seg in clean.split('/') {
        cur.push(seg);
        if let Ok(meta) = fs::symlink_metadata(&cur) {
            if meta.file_type().is_symlink() {
                return Err(format!("安全校验失败：拒绝访问符号链接路径 ({})", clean));
            }
        }
    }

    // 若 base 已存在，优先复用缓存的 canonical base，减少重复 canonicalize 系统调用；不匹配时刷新一次再校验
    if let Some(base_canon) = cached_canonicalize_base(base) {
        let mut probe = target.as_path();
        while !probe.exists() {
            match probe.parent() {
                Some(p) => probe = p,
                None => break,
            }
        }
        if probe.exists() {
            if let Ok(probe_canon) = fs::canonicalize(probe) {
                if !probe_canon.starts_with(&base_canon) {
                    let fresh_ok = fs::canonicalize(base)
                        .ok()
                        .map(|fresh| {
                            if let Ok(mut cache) = CANONICAL_BASE_CACHE.lock() {
                                cache.insert(base.to_path_buf(), fresh.clone());
                            }
                            probe_canon.starts_with(&fresh)
                        })
                        .unwrap_or(false);
                    if !fresh_ok {
                        return Err(format!(
                            "安全校验失败：路径超出工作空间根目录 ({})",
                            clean
                        ));
                    }
                }
            }
        }
    }

    Ok(target)
}

pub fn config_root(vault_root: &Path) -> PathBuf {
    vault_root.join(WORKSPACE_SYS_DIR).join("config")
}

pub fn themes_root(vault_root: &Path) -> PathBuf {
    config_root(vault_root).join("themes")
}

pub fn cache_root(vault_root: &Path) -> PathBuf {
    vault_root.join(WORKSPACE_SYS_DIR).join("cache")
}

pub fn trash_root(vault_root: &Path) -> PathBuf {
    vault_root.join(WORKSPACE_SYS_DIR).join("trash")
}

pub fn sync_root(vault_root: &Path) -> PathBuf {
    vault_root.join(WORKSPACE_SYS_DIR).join("sync")
}

pub fn open_or_init_vault(root_path: &Path) -> Result<WorkspaceInfo, String> {
    // 在创建内部目录前检测用户选择的目录本身是否为空
    let root_is_empty = is_dir_empty(root_path);

    // 初始化 Vault 内部系统分区目录（用户文档直接存放在根目录）
    fs::create_dir_all(root_path).map_err(|e| e.to_string())?;
    fs::create_dir_all(root_path.join(ASSETS_DIR)).map_err(|e| e.to_string())?;
    fs::create_dir_all(themes_root(root_path)).map_err(|e| e.to_string())?;
    fs::create_dir_all(cache_root(root_path).join("previews")).map_err(|e| e.to_string())?;
    fs::create_dir_all(trash_root(root_path)).map_err(|e| e.to_string())?;
    fs::create_dir_all(sync_root(root_path).join("snapshots")).map_err(|e| e.to_string())?;

    let folder_name = root_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Sedge 知识库".to_string());

    let config_file = config_root(root_path).join("workspace.json");
    let is_brand_new = !config_file.exists();

    let config: WorkspaceConfig = if config_file.exists() {
        let raw = fs::read_to_string(&config_file).map_err(|e| e.to_string())?;
        let mut parsed: WorkspaceConfig =
            serde_json::from_str(&raw).map_err(|e| format!("解析 workspace.json 失败: {}", e))?;
        // 根目录显示名始终派生自磁盘文件夹名，与文件夹名保持唯一真值
        parsed.name = folder_name;
        parsed
    } else {
        let cfg = WorkspaceConfig {
            schema_version: 1,
            workspace_id: Uuid::new_v4().to_string(),
            name: folder_name,
            default_document_theme_id: "modern-clean".to_string(),
            preferred_link_format: "relative-markdown".to_string(),
            pinned_paths: vec![],
            expanded_folders: vec!["Sedge 指南".to_string()],
            tree_sort: None,
            updated_at: now_iso_approx(),
        };
        let bytes = serde_json::to_vec_pretty(&cfg).map_err(|e| e.to_string())?;
        write_atomic(&config_file, &bytes)?;
        cfg
    };

    let doc_meta_file = config_root(root_path).join("doc-meta.json");
    if !doc_meta_file.exists() {
        let empty = DocumentMetadataStore::default();
        let bytes = serde_json::to_vec_pretty(&empty).map_err(|e| e.to_string())?;
        write_atomic(&doc_meta_file, &bytes)?;
    }

    let device_file = sync_root(root_path).join("device.json");
    if !device_file.exists() {
        let device = serde_json::json!({
            "schemaVersion": 1,
            "deviceId": Uuid::new_v4().to_string(),
            "createdAtMs": now_ms()
        });
        let bytes = serde_json::to_vec_pretty(&device).map_err(|e| e.to_string())?;
        write_atomic(&device_file, &bytes)?;
    }

    // 仅当用户选择的目录本身为空且为全新知识库时，才写入欢迎文档
    if is_brand_new && root_is_empty {
        seed_welcome_notes(root_path)?;
    }

    Ok(WorkspaceInfo {
        root_path: root_path.to_string_lossy().to_string(),
        config,
        vault_protocol_id: Some(crate::assets::vault_protocol_id(root_path)),
    })
}

fn is_dir_empty(dir: &Path) -> bool {
    fs::read_dir(dir)
        .map(|mut it| it.next().is_none())
        .unwrap_or(true)
}

fn seed_welcome_notes(root_path: &Path) -> Result<(), String> {
    let guide_dir = notes_root(root_path).join("Sedge 指南");
    fs::create_dir_all(&guide_dir).map_err(|e| e.to_string())?;

    let welcome_doc = serde_json::json!({
        "format": "sedge-richtext",
        "schemaVersion": 1,
        "title": "欢迎使用 Sedge",
        "updatedAt": now_iso_approx(),
        "doc": {
            "type": "doc",
            "content": [
                {
                    "type": "heading",
                    "attrs": { "level": 1 },
                    "content": [{ "type": "text", "text": "欢迎使用 Sedge 个人知识工作空间" }]
                },
                {
                    "type": "blockquote",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [
                                { "type": "text", "text": "Sedge 是一款" },
                                { "type": "text", "marks": [{ "type": "bold" }], "text": "本地优先、数据开放、简洁克制" },
                                { "type": "text", "text": "的个人知识工作空间。所有文档、画板、导图与数据库都以清晰开放的文件真实保存在本地 " },
                                { "type": "text", "marks": [{ "type": "code" }], "text": "notes/" },
                                { "type": "text", "text": " 目录中。" }
                            ]
                        }
                    ]
                },
                {
                    "type": "heading",
                    "attrs": { "level": 2 },
                    "content": [{ "type": "text", "text": "五种内容形态" }]
                },
                {
                    "type": "table",
                    "content": [
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableHeader", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "内容类型" }] }] },
                                { "type": "tableHeader", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "适用场景" }] }] },
                                { "type": "tableHeader", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "使用提示" }] }] }
                            ]
                        },
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "Markdown" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "极速写作、技术沉淀、代码笔记" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "标准 .md 原文件，支持双链" }] }] }
                            ]
                        },
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "Sedge文档" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "图文混排、方案撰写、会议纪要" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "输入 / 插入任意内容块" }] }] }
                            ]
                        },
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "白板" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "流程图、架构草图、白板发散" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "支持平移缩放与自动连线" }] }] }
                            ]
                        },
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "思维导图" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "知识拆解、读书笔记、大纲规划" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "Tab 子节点 / Enter 同级" }] }] }
                            ]
                        },
                        {
                            "type": "tableRow",
                            "content": [
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "多维数据库" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "任务追踪、资料归档、台账管理" }] }] },
                                { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "表格 / 看板 / 画册多视图" }] }] }
                            ]
                        }
                    ]
                },
                {
                    "type": "heading",
                    "attrs": { "level": 2 },
                    "content": [{ "type": "text", "text": "快速上手清单" }]
                },
                {
                    "type": "taskList",
                    "content": [
                        {
                            "type": "taskItem",
                            "attrs": { "checked": false },
                            "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "在空白行输入 " }, { "type": "text", "marks": [{ "type": "code" }], "text": "/" }, { "type": "text", "text": " 呼出快捷菜单，试试插入表格、折叠列表、公式或按钮" }] }]
                        },
                        {
                            "type": "taskItem",
                            "attrs": { "checked": false },
                            "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "按下 " }, { "type": "text", "marks": [{ "type": "code" }], "text": "Ctrl / Cmd + K" }, { "type": "text", "text": " 体验全局搜索与快速跳转" }] }]
                        },
                        {
                            "type": "taskItem",
                            "attrs": { "checked": false },
                            "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "点击左侧栏右上角 " }, { "type": "text", "marks": [{ "type": "code" }], "text": "+" }, { "type": "text", "text": " 按钮新建画板、思维导图或数据库" }] }]
                        },
                        {
                            "type": "taskItem",
                            "attrs": { "checked": false },
                            "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "右键任意标签页选择「向右分屏打开」，对照阅读两篇文档" }] }]
                        }
                    ]
                },
                {
                    "type": "detailsBlock",
                    "attrs": { "summary": "常用快捷键与小技巧", "open": true },
                    "content": [
                        {
                            "type": "bulletList",
                            "content": [
                                { "type": "listItem", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "应用与文档外观分离" }, { "type": "text", "text": "：深色外壳下也可为单篇文档切换暖白纸张等排版主题，不修改原文内容。" }] }] },
                                { "type": "listItem", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "收起/展开侧边栏" }, { "type": "text", "text": "：按下 " }, { "type": "text", "marks": [{ "type": "code" }], "text": "Ctrl / Cmd + \\" }, { "type": "text", "text": " 获得专注写作空间。" }] }] },
                                { "type": "listItem", "content": [{ "type": "paragraph", "content": [{ "type": "text", "marks": [{ "type": "bold" }], "text": "双链格式" }, { "type": "text", "text": "：点击左上角空间名称，可切换相对链接或 WikiLink 格式。" }] }] }
                            ]
                        }
                    ]
                },
                {
                    "type": "heading",
                    "attrs": { "level": 3 },
                    "content": [{ "type": "text", "text": "代码块与公式" }]
                },
                {
                    "type": "codeBlock",
                    "attrs": { "language": "typescript" },
                    "content": [
                        {
                            "type": "text",
                            "text": "interface SedgeNote {\n  title: string;\n  kind: 'markdown' | 'document' | 'board' | 'mindmap' | 'database';\n  tags: string[];\n}"
                        }
                    ]
                },
                {
                    "type": "paragraph",
                    "content": [
                        { "type": "text", "text": "支持行内与独立 LaTeX 公式渲染，例如质能方程：" },
                        { "type": "mathBlock", "attrs": { "latex": "E = mc^2" } },
                        { "type": "text", "text": "，点击公式即可实时编辑。" }
                    ]
                },
                {
                    "type": "heading",
                    "attrs": { "level": 3 },
                    "content": [{ "type": "text", "text": "交互按钮" }]
                },
                {
                    "type": "paragraph",
                    "content": [
                        { "type": "text", "text": "你可以插入自定义操作按钮（悬停按钮可编辑文字、颜色与动作），点击下方按钮体验一键复制当前文档：" }
                    ]
                },
                {
                    "type": "actionButton",
                    "attrs": {
                        "buttonType": "duplicate",
                        "label": "创建本文档副本",
                        "color": "blue-soft",
                        "url": ""
                    }
                }
            ]
        }
    });

    write_atomic(
        &guide_dir.join("欢迎使用 Sedge.doc.json"),
        &serde_json::to_vec_pretty(&welcome_doc).map_err(|e| e.to_string())?,
    )?;

    Ok(())
}

pub fn save_workspace_config(root_path: &Path, config: &WorkspaceConfig) -> Result<(), String> {
    let config_file = config_root(root_path).join("workspace.json");
    let bytes = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
    write_atomic(&config_file, &bytes)
}

#[cfg(target_os = "windows")]
fn find_locking_processes_windows(dir: &Path) -> Vec<String> {
    use std::collections::BTreeSet;
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct RmUniqueProcess {
        dw_process_id: u32,
        process_start_time_low: u32,
        process_start_time_high: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct RmProcessInfo {
        process: RmUniqueProcess,
        str_app_name: [u16; 256],
        str_service_short_name: [u16; 64],
        application_type: u32,
        app_status: u32,
        ts_session_id: u32,
        b_restartable: i32,
    }

    #[link(name = "rstrtmgr")]
    extern "system" {
        fn RmStartSession(
            p_session_handle: *mut u32,
            dw_session_flags: u32,
            str_session_key: *mut u16,
        ) -> u32;
        fn RmRegisterResources(
            dw_session_handle: u32,
            n_files: u32,
            rgs_file_names: *const *const u16,
            n_applications: u32,
            rg_applications: *const c_void,
            n_services: u32,
            rgs_service_names: *const *const u16,
        ) -> u32;
        fn RmGetList(
            dw_session_handle: u32,
            pn_proc_info_needed: *mut u32,
            pn_proc_info: *mut u32,
            rg_affected_apps: *mut RmProcessInfo,
            lpdw_reboot_reasons: *mut u32,
        ) -> u32;
        fn RmEndSession(dw_session_handle: u32) -> u32;
    }

    const ERROR_MORE_DATA: u32 = 234;

    let mut candidate_files: Vec<PathBuf> = Vec::new();
    let key_files = [
        dir.join(".sedge").join("cache").join("search-index.sqlite"),
        dir.join(".sedge")
            .join("cache")
            .join("search-index.sqlite-wal"),
        dir.join(".sedge")
            .join("cache")
            .join("search-index.sqlite-shm"),
        dir.join(".sedge").join("config").join("workspace.json"),
        dir.join(".sedge").join("config").join("doc-meta.json"),
    ];
    for kf in key_files {
        if kf.exists() {
            candidate_files.push(kf);
        }
    }
    for entry in walkdir::WalkDir::new(dir)
        .max_depth(4)
        .into_iter()
        .flatten()
    {
        if candidate_files.len() >= 64 {
            break;
        }
        if entry.file_type().is_file() {
            let p = entry.path().to_path_buf();
            if !candidate_files.contains(&p) {
                candidate_files.push(p);
            }
        }
    }
    if candidate_files.is_empty() {
        return Vec::new();
    }

    let wide_buffers: Vec<Vec<u16>> = candidate_files
        .iter()
        .map(|p| p.as_os_str().encode_wide().chain(Some(0)).collect())
        .collect();
    let ptrs: Vec<*const u16> = wide_buffers.iter().map(|b| b.as_ptr()).collect();

    let mut session: u32 = 0;
    let mut key_buf = [0u16; 64];
    let mut found = BTreeSet::new();

    unsafe {
        if RmStartSession(&mut session, 0, key_buf.as_mut_ptr()) != 0 {
            return Vec::new();
        }
        let reg_res = RmRegisterResources(
            session,
            ptrs.len() as u32,
            ptrs.as_ptr(),
            0,
            std::ptr::null(),
            0,
            std::ptr::null(),
        );
        if reg_res == 0 {
            let mut needed: u32 = 0;
            let mut count: u32 = 0;
            let mut reboot_reasons: u32 = 0;
            let res = RmGetList(
                session,
                &mut needed,
                &mut count,
                std::ptr::null_mut(),
                &mut reboot_reasons,
            );
            if (res == ERROR_MORE_DATA || res == 0) && needed > 0 {
                let mut infos: Vec<RmProcessInfo> = vec![std::mem::zeroed(); needed as usize];
                count = needed;
                if RmGetList(
                    session,
                    &mut needed,
                    &mut count,
                    infos.as_mut_ptr(),
                    &mut reboot_reasons,
                ) == 0
                {
                    let self_pid = std::process::id();
                    for info in infos.iter().take(count as usize) {
                        let len = info
                            .str_app_name
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(info.str_app_name.len());
                        let app_name = String::from_utf16_lossy(&info.str_app_name[..len]);
                        let name = if app_name.trim().is_empty() {
                            "未知进程".to_string()
                        } else {
                            app_name.trim().to_string()
                        };
                        let pid = info.process.dw_process_id;
                        if pid == self_pid {
                            found.insert(format!("{} (当前 Sedge 进程, PID {})", name, pid));
                        } else {
                            found.insert(format!("{} (PID {})", name, pid));
                        }
                    }
                }
            }
        }
        let _ = RmEndSession(session);
    }

    found.into_iter().collect()
}

#[cfg(not(target_os = "windows"))]
fn find_locking_processes_windows(_dir: &Path) -> Vec<String> {
    Vec::new()
}

fn canonicalize_cmp(path: &Path) -> PathBuf {
    let raw = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    #[cfg(target_os = "windows")]
    {
        let s = raw.to_string_lossy();
        let stripped = s.strip_prefix(r"\\?\").unwrap_or(&s);
        PathBuf::from(stripped.to_lowercase())
    }
    #[cfg(not(target_os = "windows"))]
    {
        raw
    }
}

/// 校验工作空间根目录是否允许重命名（拦截磁盘根目录、系统目录、以及程序自身运行目录）
pub fn can_rename_workspace_dir(root_path: &Path) -> Result<(), String> {
    if root_path.parent().is_none() {
        return Err("磁盘根目录不允许重命名".to_string());
    }
    let target_cmp = canonicalize_cmp(root_path);

    let mut protected: Vec<PathBuf> = Vec::new();
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from);
    if let Some(home_dir) = home {
        protected.push(home_dir.clone());
        for sub in [
            "Desktop",
            "Documents",
            "Downloads",
            "Pictures",
            "Music",
            "Videos",
            "Public",
            "OneDrive",
        ] {
            protected.push(home_dir.join(sub));
        }
    }
    for p in protected {
        if canonicalize_cmp(&p) == target_cmp {
            return Err("系统默认文件夹不支持直接重命名，请改用子文件夹作为知识库".to_string());
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        let exe_cmp = canonicalize_cmp(&exe_path);
        if exe_cmp.starts_with(&target_cmp) {
            return Err("当前目录包含正在运行的 Sedge 程序，无法重命名".to_string());
        }
    }

    Ok(())
}

fn rename_dir_with_retry(from: &Path, to: &Path) -> Result<(), String> {
    let mut last_err: Option<std::io::Error> = None;
    for attempt in 0..15 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                let raw = err.raw_os_error();
                let is_transient = matches!(raw, Some(5) | Some(32))
                    || err.kind() == std::io::ErrorKind::PermissionDenied;
                last_err = Some(err);
                if !is_transient || attempt == 14 {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(120));
            }
        }
    }
    let err = last_err.unwrap();
    let lockers = find_locking_processes_windows(from);
    if !lockers.is_empty() {
        Err(format!(
            "重命名空间文件夹失败（{} → {}）：{}。检测到以下程序正在占用此目录：{}。请先关闭对应程序后重试",
            from.display(),
            to.display(),
            err,
            lockers.join("、")
        ))
    } else {
        Err(format!(
            "重命名空间文件夹失败（{} → {}）：{}。请确认没有资源管理器窗口、终端、云同步或后台托盘中的其他 Sedge 窗口正在打开此目录",
            from.display(),
            to.display(),
            err
        ))
    }
}

pub fn rename_workspace_dir(root_path: &Path, new_name: &str) -> Result<PathBuf, String> {
    can_rename_workspace_dir(root_path)?;

    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("空间名称不能为空".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("空间名称不合法".to_string());
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("空间名称不能以句号或空格结尾".to_string());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
    {
        return Err("空间名称不能包含 \\ / : * ? \" < > | 等特殊字符".to_string());
    }

    let parent = root_path
        .parent()
        .ok_or_else(|| "无法获取当前空间的父目录".to_string())?;
    let current_name = root_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();

    let target_path = parent.join(trimmed);
    if target_path == root_path {
        return Ok(root_path.to_path_buf());
    }

    // 若当前进程工作目录恰好位于目标空间内，先切至父目录避免 Windows 拒绝重命名
    if let Ok(cwd) = std::env::current_dir() {
        if canonicalize_cmp(&cwd).starts_with(&canonicalize_cmp(root_path)) {
            let _ = std::env::set_current_dir(parent);
        }
    }

    let case_only = current_name.eq_ignore_ascii_case(trimmed);
    if target_path.exists() && !case_only {
        return Err(format!("目标文件夹「{}」已存在，请换一个名称", trimmed));
    }

    if case_only {
        let tmp_path = parent.join(format!(".sedge_rename_tmp_{}", Uuid::new_v4()));
        rename_dir_with_retry(root_path, &tmp_path)?;
        if let Err(err) = rename_dir_with_retry(&tmp_path, &target_path) {
            let _ = rename_dir_with_retry(&tmp_path, root_path);
            return Err(err);
        }
    } else {
        rename_dir_with_retry(root_path, &target_path)?;
    }

    invalidate_canonical_base_cache();
    Ok(target_path)
}

pub fn list_workspace_tree(root_path: &Path) -> Result<Vec<WorkspaceNode>, String> {
    let base = notes_root(root_path);
    if !base.exists() {
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    }
    build_tree_recursive(&base, &base)
}

fn build_tree_recursive(notes_base: &Path, dir: &Path) -> Result<Vec<WorkspaceNode>, String> {
    let mut nodes = Vec::new();
    let entries = fs::read_dir(dir).map_err(|e| format!("读取目录失败: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        let rel = path
            .strip_prefix(notes_base)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");

        let updated_at_ms = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let created_at_ms = metadata
            .created()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(updated_at_ms);

        // .table 目录作为结构化数据库文档节点呈现
        if metadata.is_dir() && file_name.to_lowercase().ends_with(".table") {
            let size_bytes = fs::metadata(path.join("schema.json"))
                .map(|m| m.len())
                .unwrap_or(0)
                + fs::metadata(path.join("records.jsonl"))
                    .map(|m| m.len())
                    .unwrap_or(0);
            nodes.push(WorkspaceNode {
                relative_path: rel,
                name: strip_extension(&file_name),
                file_name,
                node_type: "document".to_string(),
                content_kind: Some("database".to_string()),
                size_bytes,
                updated_at_ms,
                created_at_ms,
                children: None,
            });
            continue;
        }

        if metadata.is_dir() {
            let children = build_tree_recursive(notes_base, &path)?;
            nodes.push(WorkspaceNode {
                relative_path: rel,
                name: file_name.clone(),
                file_name,
                node_type: "folder".to_string(),
                content_kind: None,
                size_bytes: 0,
                updated_at_ms,
                created_at_ms,
                children: Some(children),
            });
        } else if let Some(kind) = infer_content_kind(&file_name) {
            nodes.push(WorkspaceNode {
                relative_path: rel,
                name: strip_extension(&file_name),
                file_name,
                node_type: "document".to_string(),
                content_kind: Some(kind),
                size_bytes: metadata.len(),
                updated_at_ms,
                created_at_ms,
                children: None,
            });
        }
    }

    // 文件夹排在文档前，同类型按名称排序（cached_key 避免比较器内 O(N log N) 次 to_lowercase 分配）
    nodes.sort_by_cached_key(|n| (n.node_type != "folder", n.name.to_lowercase()));

    Ok(nodes)
}

fn skip_json_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && matches!(bytes[i], b' ' | b'\t' | b'\r' | b'\n') {
        i += 1;
    }
    i
}

fn skip_json_string(bytes: &[u8], start: usize) -> Option<usize> {
    if start >= bytes.len() || bytes[start] != b'"' {
        return None;
    }
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 2,
            b'"' => return Some(i + 1),
            _ => i += 1,
        }
    }
    None
}

fn skip_json_value(bytes: &[u8], start: usize) -> Option<usize> {
    let i = skip_json_ws(bytes, start);
    if i >= bytes.len() {
        return None;
    }
    match bytes[i] {
        b'"' => skip_json_string(bytes, i),
        b'{' | b'[' => {
            let mut depth = 0usize;
            let mut cur = i;
            while cur < bytes.len() {
                match bytes[cur] {
                    b'"' => {
                        cur = skip_json_string(bytes, cur)?;
                        continue;
                    }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => {
                        depth = depth.checked_sub(1)?;
                        if depth == 0 {
                            return Some(cur + 1);
                        }
                    }
                    _ => {}
                }
                cur += 1;
            }
            None
        }
        _ => {
            let mut cur = i;
            while cur < bytes.len()
                && !matches!(bytes[cur], b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n')
            {
                cur += 1;
            }
            if cur > i {
                Some(cur)
            } else {
                None
            }
        }
    }
}

/// 轻量流式拆分 `.table` 顶层 `"schema"` 与 `"records"` 原始 JSON 切片（零 `serde_json::Value` AST 构造）
fn extract_table_json_parts<'a>(content: &'a str) -> Option<(Option<&'a str>, Option<Vec<&'a str>>)> {
    let bytes = content.as_bytes();
    let mut i = skip_json_ws(bytes, 0);
    if i >= bytes.len() || bytes[i] != b'{' {
        return Some((None, None));
    }
    i = skip_json_ws(bytes, i + 1);
    let mut schema_slice: Option<&'a str> = None;
    let mut records_slices: Option<Vec<&'a str>> = None;

    while i < bytes.len() {
        if bytes[i] == b'}' {
            return Some((schema_slice, records_slices));
        }
        let key_end = skip_json_string(bytes, i)?;
        let key_inner = &content[i + 1..key_end - 1];
        if key_inner.contains('\\') {
            return None;
        }
        i = skip_json_ws(bytes, key_end);
        if i >= bytes.len() || bytes[i] != b':' {
            return None;
        }
        let val_start = skip_json_ws(bytes, i + 1);
        let val_end = skip_json_value(bytes, val_start)?;

        if key_inner == "schema" {
            schema_slice = Some(&content[val_start..val_end]);
        } else if key_inner == "records" && val_start < bytes.len() && bytes[val_start] == b'[' {
            let mut list = Vec::new();
            let mut j = skip_json_ws(bytes, val_start + 1);
            while j < val_end {
                if bytes[j] == b']' {
                    break;
                }
                let el_end = skip_json_value(bytes, j)?;
                list.push(&content[j..el_end]);
                j = skip_json_ws(bytes, el_end);
                if j < val_end && bytes[j] == b',' {
                    j = skip_json_ws(bytes, j + 1);
                }
            }
            records_slices = Some(list);
        }

        i = skip_json_ws(bytes, val_end);
        if i < bytes.len() && bytes[i] == b',' {
            i = skip_json_ws(bytes, i + 1);
        }
    }
    None
}

fn append_compact_json_line(raw: &str, out: &mut String) {
    let trimmed = raw.trim();
    if !trimmed.as_bytes().iter().any(|&b| b == b'\n' || b == b'\r') {
        out.push_str(trimmed);
        return;
    }
    let bytes = trimmed.as_bytes();
    let mut i = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    let mut seg_start = 0usize;
    while i < bytes.len() {
        let b = bytes[i];
        if in_string {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if b == b'"' {
            in_string = true;
            i += 1;
            continue;
        }
        if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
            if seg_start < i {
                out.push_str(&trimmed[seg_start..i]);
            }
            i += 1;
            seg_start = i;
            continue;
        }
        i += 1;
    }
    if seg_start < bytes.len() {
        out.push_str(&trimmed[seg_start..]);
    }
}

pub fn read_document_text(root_path: &Path, relative_path: &str) -> Result<String, String> {
    let clean = normalize_non_empty_rel_path(relative_path)?;
    let full = safe_resolve_under(&notes_root(root_path), &clean)?;
    if clean.to_lowercase().ends_with(".table") {
        let schema_path = full.join("schema.json");
        let schema_raw = fs::read_to_string(&schema_path)
            .map_err(|e| format!("读取数据库 Schema 失败: {}", e))?;
        let records_path = full.join("records.jsonl");
        let records_raw = fs::read_to_string(&records_path).unwrap_or_default();

        // 流式紧凑直拼 JSON，跳过 serde_json::Value AST 构造与 pretty 格式化，同时用 IgnoredAny 确保无效 JSON 安全回退
        let schema_trimmed = schema_raw.trim();
        let schema_valid = !schema_trimmed.is_empty()
            && serde_json::from_str::<serde::de::IgnoredAny>(schema_trimmed).is_ok();

        let mut out = String::with_capacity(schema_trimmed.len() + records_raw.len() + 32);
        out.push_str("{\"schema\":");
        if schema_valid {
            out.push_str(schema_trimmed);
        } else {
            out.push_str("null");
        }
        out.push_str(",\"records\":[");
        let mut first = true;
        for line in records_raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if serde_json::from_str::<serde::de::IgnoredAny>(trimmed).is_ok() {
                if !first {
                    out.push(',');
                }
                out.push_str(trimmed);
                first = false;
            }
        }
        out.push_str("]}");
        return Ok(out);
    }
    fs::read_to_string(&full).map_err(|e| format!("读取文件失败 ({}): {}", clean, e))
}

pub(crate) fn compute_content_sha256(content: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{:02x}", byte);
    }
    hex
}

pub fn write_document_text(
    root_path: &Path,
    relative_path: &str,
    content: &str,
) -> Result<WriteDocumentResult, String> {
    write_document_text_checked(root_path, relative_path, content, None)
}

pub fn write_document_text_checked(
    root_path: &Path,
    relative_path: &str,
    content: &str,
    expected_hash: Option<&str>,
) -> Result<WriteDocumentResult, String> {
    let clean = normalize_non_empty_rel_path(relative_path)?;
    let full = safe_resolve_under(&notes_root(root_path), &clean)?;

    if clean.to_lowercase().ends_with(".table") {
        serde_json::from_str::<serde::de::IgnoredAny>(content)
            .map_err(|e| format!("数据库 JSON 格式无效，已拒绝覆盖落盘: {}", e))?;
        fs::create_dir_all(&full).map_err(|e| e.to_string())?;
        if let Some((schema_opt, records_opt)) = extract_table_json_parts(content) {
            if let Some(schema_raw) = schema_opt {
                write_atomic(&full.join("schema.json"), schema_raw.trim().as_bytes())?;
                if let Some(records) = records_opt {
                    let est_len: usize = records.iter().map(|r| r.len() + 1).sum();
                    let mut buf = String::with_capacity(est_len);
                    for rec in records {
                        append_compact_json_line(rec, &mut buf);
                        buf.push('\n');
                    }
                    write_atomic(&full.join("records.jsonl"), buf.as_bytes())?;
                }
            } else {
                write_atomic(&full.join("schema.json"), content.trim().as_bytes())?;
            }
        } else {
            let parsed = serde_json::from_str::<serde_json::Value>(content)
                .map_err(|e| format!("数据库 JSON 格式无效，已拒绝覆盖落盘: {}", e))?;
            if let Some(schema) = parsed.get("schema") {
                let bytes = serde_json::to_vec(schema).map_err(|e| e.to_string())?;
                write_atomic(&full.join("schema.json"), &bytes)?;
                if let Some(records) = parsed.get("records").and_then(|v| v.as_array()) {
                    let mut buf = String::new();
                    for rec in records {
                        if let Ok(line) = serde_json::to_string(rec) {
                            buf.push_str(&line);
                            buf.push('\n');
                        }
                    }
                    write_atomic(&full.join("records.jsonl"), buf.as_bytes())?;
                }
            } else {
                let bytes = serde_json::to_vec(&parsed).map_err(|e| e.to_string())?;
                write_atomic(&full.join("schema.json"), &bytes)?;
            }
        }
        return Ok(WriteDocumentResult {
            updated_at_ms: now_ms(),
            content_hash: Some(compute_content_sha256(content)),
        });
    }

    // 乐观并发校验：调用方提供 expected_hash 时，先核对当前磁盘文件哈希防止静默覆盖外部修改
    if let Some(expected) = expected_hash {
        let expected_trimmed = expected.trim();
        if !expected_trimmed.is_empty() && full.exists() && full.is_file() {
            let current_disk = fs::read_to_string(&full)
                .map_err(|e| format!("保存前校验磁盘文件失败 ({}): {}", clean, e))?;
            let current_hash = compute_content_sha256(&current_disk);
            if !current_hash.eq_ignore_ascii_case(expected_trimmed) {
                return Err(format!(
                    "CONFLICT: 文件「{}」已在外部被修改，为防止覆盖已拒绝自动保存",
                    clean
                ));
            }
        }
    }

    write_atomic(&full, content.as_bytes())?;
    Ok(WriteDocumentResult {
        updated_at_ms: now_ms(),
        content_hash: Some(compute_content_sha256(content)),
    })
}

pub fn create_folder(
    root_path: &Path,
    parent_folder_path: &str,
    folder_name: &str,
) -> Result<WorkspaceNode, String> {
    let clean_name = sanitize_name(folder_name);
    let rel = if parent_folder_path.trim().is_empty() {
        normalize_rel_path(&clean_name)?
    } else {
        normalize_rel_path(&format!("{}/{}", parent_folder_path, clean_name))?
    };

    let full = notes_root(root_path).join(&rel);
    if full.exists() {
        return Err(format!("文件夹已存在: {}", rel));
    }
    fs::create_dir_all(&full).map_err(|e| format!("创建文件夹失败: {}", e))?;
    let ts = now_ms();
    Ok(WorkspaceNode {
        relative_path: rel,
        name: clean_name.clone(),
        file_name: clean_name,
        node_type: "folder".to_string(),
        content_kind: None,
        size_bytes: 0,
        updated_at_ms: ts,
        created_at_ms: ts,
        children: Some(vec![]),
    })
}

pub fn create_document(
    root_path: &Path,
    req: &CreateDocumentRequest,
) -> Result<WorkspaceNode, String> {
    let ext = extension_for_kind(&req.content_kind)?;
    let base_name = sanitize_name(&req.name);
    let file_name = if base_name.to_lowercase().ends_with(ext) {
        base_name.clone()
    } else {
        format!("{}{}", base_name, ext)
    };

    let rel = if req.parent_folder_path.trim().is_empty() {
        normalize_rel_path(&file_name)?
    } else {
        normalize_rel_path(&format!("{}/{}", req.parent_folder_path, file_name))?
    };

    let full = notes_root(root_path).join(&rel);
    if full.exists() {
        return Err(format!("目标文档已存在: {}", rel));
    }

    let content = req.initial_content.clone().unwrap_or_else(|| {
        default_content_for_kind(&req.content_kind, &strip_extension(&file_name))
    });

    if req.content_kind == "database" {
        fs::create_dir_all(&full).map_err(|e| e.to_string())?;
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(schema) = parsed.get("schema") {
                let bytes = serde_json::to_vec_pretty(schema).map_err(|e| e.to_string())?;
                write_atomic(&full.join("schema.json"), &bytes)?;
                let mut buf = String::new();
                if let Some(records) = parsed.get("records").and_then(|v| v.as_array()) {
                    for rec in records {
                        if let Ok(line) = serde_json::to_string(rec) {
                            buf.push_str(&line);
                            buf.push('\n');
                        }
                    }
                }
                write_atomic(&full.join("records.jsonl"), buf.as_bytes())?;
            } else {
                write_atomic(&full.join("schema.json"), content.as_bytes())?;
                write_atomic(&full.join("records.jsonl"), b"")?;
            }
        } else {
            write_atomic(&full.join("schema.json"), content.as_bytes())?;
            write_atomic(&full.join("records.jsonl"), b"")?;
        }
    } else {
        write_atomic(&full, content.as_bytes())?;
    }

    let ts = now_ms();
    Ok(WorkspaceNode {
        relative_path: rel,
        name: strip_extension(&file_name),
        file_name,
        node_type: "document".to_string(),
        content_kind: Some(req.content_kind.clone()),
        size_bytes: content.len() as u64,
        updated_at_ms: ts,
        created_at_ms: ts,
        children: None,
    })
}

pub fn rename_or_move_node(
    root_path: &Path,
    old_relative_path: &str,
    new_relative_path: &str,
) -> Result<RenameOrMoveResult, String> {
    rename_or_move_node_with_details(root_path, old_relative_path, new_relative_path)
        .map(|(res, _)| res)
}

pub fn rename_or_move_node_with_details(
    root_path: &Path,
    old_relative_path: &str,
    new_relative_path: &str,
) -> Result<(RenameOrMoveResult, Vec<String>), String> {
    let old_rel = normalize_non_empty_rel_path(old_relative_path)?;
    let new_rel = normalize_non_empty_rel_path(new_relative_path)?;
    if old_rel == new_rel {
        return Ok((
            RenameOrMoveResult {
                old_relative_path: old_rel,
                new_relative_path: new_rel,
                updated_reference_count: 0,
            },
            Vec::new(),
        ));
    }
    if new_rel.starts_with(&format!("{}/", old_rel)) {
        return Err("不能将文件夹移动到自身子目录中".to_string());
    }

    let old_full = notes_root(root_path).join(&old_rel);
    let new_full = notes_root(root_path).join(&new_rel);

    if !old_full.exists() {
        return Err(format!("源路径不存在: {}", old_rel));
    }
    let is_case_only_rename = old_rel.eq_ignore_ascii_case(&new_rel);
    if !is_case_only_rename && new_full.exists() {
        return Err(format!("目标路径已存在: {}", new_rel));
    }
    if let Some(parent) = new_full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let was_file = old_full.is_file();
    let mut moved_pairs: Vec<(String, String)> = Vec::new();
    if was_file {
        moved_pairs.push((old_rel.clone(), new_rel.clone()));
    } else if old_full.is_dir() && !old_rel.to_lowercase().ends_with(".table") {
        let mut it = walkdir::WalkDir::new(&old_full).into_iter();
        while let Some(Ok(entry)) = it.next() {
            if entry.path() == old_full {
                continue;
            }
            if entry.file_type().is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy();
            if name.starts_with('.') {
                if entry.file_type().is_dir() {
                    it.skip_current_dir();
                }
                continue;
            }
            if entry.file_type().is_dir() && name.to_lowercase().ends_with(".table") {
                if let Ok(sub) = entry.path().strip_prefix(&old_full) {
                    let sub_str = sub.to_string_lossy().replace('\\', "/");
                    moved_pairs.push((
                        format!("{}/{}", old_rel, sub_str),
                        format!("{}/{}", new_rel, sub_str),
                    ));
                }
                it.skip_current_dir();
            } else if entry.file_type().is_file() {
                if let Ok(sub) = entry.path().strip_prefix(&old_full) {
                    let sub_str = sub.to_string_lossy().replace('\\', "/");
                    moved_pairs.push((
                        format!("{}/{}", old_rel, sub_str),
                        format!("{}/{}", new_rel, sub_str),
                    ));
                }
            }
        }
    } else {
        moved_pairs.push((old_rel.clone(), new_rel.clone()));
    }

    if is_case_only_rename {
        let tmp_parent = old_full.parent().unwrap_or_else(|| Path::new("."));
        let tmp_path = tmp_parent.join(format!(".sedge-rename-{}", Uuid::new_v4()));
        fs::rename(&old_full, &tmp_path).map_err(|e| format!("移动或重命名失败: {}", e))?;
        if let Err(err) = fs::rename(&tmp_path, &new_full) {
            let _ = fs::rename(&tmp_path, &old_full);
            return Err(format!("移动或重命名失败: {}", err));
        }
    } else {
        fs::rename(&old_full, &new_full).map_err(|e| format!("移动或重命名失败: {}", e))?;
    }

    let mut updated_ref_count = 0usize;

    // 1. 重写被移动文档自身的 .assets/ 相对路径深度（支持单文件及文件夹内全部子文件）
    for (m_old, m_new) in &moved_pairs {
        let old_depth = m_old.matches('/').count();
        let new_depth = m_new.matches('/').count();
        let moved_full = notes_root(root_path).join(m_new);
        if moved_full.is_file() {
            if let Ok(raw) = fs::read_to_string(&moved_full) {
                let mut next = raw.clone();
                if old_depth != new_depth {
                    let old_prefix = format!("{}.assets/", "../".repeat(old_depth));
                    let new_prefix = format!("{}.assets/", "../".repeat(new_depth));
                    if old_depth == 0 {
                        // 根目录文档可能写作 "./.assets/" 或 ".assets/"，避免误改已含 "../.assets/" 的路径
                        let mut out = String::with_capacity(next.len());
                        let bytes = next.as_bytes();
                        let mut i = 0usize;
                        while i < bytes.len() {
                            if next[i..].starts_with("./.assets/") {
                                let prev = if i > 0 { Some(bytes[i - 1]) } else { None };
                                let boundary = prev
                                    .map(|b| !b.is_ascii_alphanumeric() && b != b'.' && b != b'/' && b != b'_' && b != b'-')
                                    .unwrap_or(true);
                                if boundary {
                                    out.push_str(&new_prefix);
                                    i += "./.assets/".len();
                                    continue;
                                }
                            } else if next[i..].starts_with(".assets/") {
                                let prev = if i > 0 { Some(bytes[i - 1]) } else { None };
                                let boundary = prev
                                    .map(|b| !b.is_ascii_alphanumeric() && b != b'.' && b != b'/' && b != b'_' && b != b'-')
                                    .unwrap_or(true);
                                if boundary {
                                    out.push_str(&new_prefix);
                                    i += ".assets/".len();
                                    continue;
                                }
                            }
                            let ch = next[i..].chars().next().unwrap();
                            out.push(ch);
                            i += ch.len_utf8();
                        }
                        next = out;
                    } else if next.contains(&old_prefix) {
                        next = next.replace(&old_prefix, &new_prefix);
                    }
                }
                // Markdown 文档跨目录移动时同步重算其内部指向其他文档的标准相对链接
                if m_new.to_lowercase().ends_with(".md")
                    && parent_dir_of(m_old) != parent_dir_of(m_new)
                {
                    next = rewrite_md_outgoing_relative_links(&next, m_old, m_new);
                }
                if next != raw {
                    write_atomic(&moved_full, next.as_bytes())?;
                    updated_ref_count += 1;
                }
            }
        }
    }

    // 2. 同步迁移 .sedge/config/doc-meta.json 中的非侵入式文档元数据（确保单篇文档主题不丢失）
    let mut meta_store = read_document_metadata_store(root_path)?;
    let mut meta_changed = false;
    if let Some(entry) = meta_store.entries.remove(&old_rel) {
        meta_store.entries.insert(new_rel.clone(), entry);
        meta_changed = true;
    } else {
        // 文件夹移动：同步前缀匹配的所有子文档元数据
        let old_prefix = format!("{}/", old_rel);
        let keys: Vec<String> = meta_store
            .entries
            .keys()
            .filter(|k| k.starts_with(&old_prefix))
            .cloned()
            .collect();
        for key in keys {
            if let Some(entry) = meta_store.entries.remove(&key) {
                let suffix = &key[old_prefix.len()..];
                meta_store
                    .entries
                    .insert(format!("{}/{}", new_rel, suffix), entry);
                meta_changed = true;
            }
        }
    }
    if meta_changed {
        save_document_metadata_store(root_path, &meta_store)?;
    }

    // 3. 更新全库其他 Markdown（WikiLink + 标准相对链接）与 JSON/数据库指向已移动目标的引用
    //    优先通过 SQLite `doc_links` 精准定位受影响候选文档；若索引不可用则回退遍历，并先做子串预筛与单遍 HashMap 改写
    let moved_map: HashMap<&str, &str> = moved_pairs
        .iter()
        .map(|(o, n)| (o.as_str(), n.as_str()))
        .collect();
    let moved_stems: Vec<(String, String)> = moved_pairs
        .iter()
        .filter_map(|(m_old, m_new)| {
            let old_stem = strip_extension(m_old);
            let new_stem = strip_extension(m_new);
            if old_stem != new_stem && !old_stem.is_empty() {
                Some((old_stem, new_stem))
            } else {
                None
            }
        })
        .collect();

    let notes_base = notes_root(root_path);
    let candidate_files: Vec<(String, PathBuf)> =
        match crate::index_db::find_referencing_docs(root_path, &moved_pairs) {
            Ok(Some(indexed_sources)) => {
                let mut list = Vec::with_capacity(indexed_sources.len());
                for raw_src in indexed_sources {
                    let effective_src = moved_map
                        .get(raw_src.as_str())
                        .map(|s| (*s).to_string())
                        .unwrap_or(raw_src);
                    if effective_src.to_lowercase().ends_with(".table") {
                        let rec_rel = format!("{}/records.jsonl", effective_src);
                        let rec_path = notes_base.join(&rec_rel);
                        if rec_path.is_file() {
                            list.push((rec_rel, rec_path));
                        }
                    } else {
                        let full_p = notes_base.join(&effective_src);
                        if full_p.is_file() {
                            list.push((effective_src, full_p));
                        }
                    }
                }
                list
            }
            _ => {
                let mut list = Vec::new();
                for entry in walkdir::WalkDir::new(&notes_base)
                    .into_iter()
                    .filter_entry(|e| {
                        e.depth() == 0
                            || (!e.file_type().is_symlink()
                                && !e.file_name().to_string_lossy().starts_with('.'))
                    })
                    .flatten()
                {
                    if !entry.file_type().is_file() {
                        continue;
                    }
                    let Ok(src_rel_raw) = entry.path().strip_prefix(&notes_base) else {
                        continue;
                    };
                    let src_rel = src_rel_raw.to_string_lossy().replace('\\', "/");
                    list.push((src_rel, entry.path().to_path_buf()));
                }
                list
            }
        };

    let mut updated_doc_paths: Vec<String> = Vec::new();
    for (src_rel, file_path) in candidate_files {
        let lower = src_rel.to_lowercase();

        if lower.ends_with(".md") {
            if let Ok(raw) = fs::read_to_string(&file_path) {
                let has_wiki = raw.contains("[[");
                let has_md_link = raw.contains("](");
                if !has_wiki && !has_md_link {
                    continue;
                }
                let mut next = raw.clone();
                if has_wiki && !moved_stems.is_empty() {
                    for (old_stem, new_stem) in &moved_stems {
                        if next.contains(old_stem.as_str()) {
                            next = next
                                .replace(&format!("[[{}]]", old_stem), &format!("[[{}]]", new_stem))
                                .replace(&format!("[[{}|", old_stem), &format!("[[{}|", new_stem));
                        }
                    }
                }
                if has_md_link {
                    next = rewrite_md_incoming_relative_links_batch(&next, &src_rel, &moved_map);
                }
                if next != raw {
                    write_atomic(&file_path, next.as_bytes())?;
                    updated_ref_count += 1;
                    updated_doc_paths.push(src_rel);
                }
            }
        } else if lower.ends_with(".doc.json")
            || lower.ends_with(".board.json")
            || lower.ends_with(".mindmap.json")
        {
            if let Ok(raw) = fs::read_to_string(&file_path) {
                // 快速子串预筛：未出现任何旧目标路径时直接跳过昂贵的 JSON DOM 反序列化
                if !moved_pairs
                    .iter()
                    .any(|(m_old, _)| raw.contains(m_old.as_str()))
                {
                    continue;
                }
                if let Ok(mut parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if rewrite_doc_refs_in_json(&mut parsed, &moved_map) {
                        if let Ok(bytes) = serde_json::to_vec_pretty(&parsed) {
                            write_atomic(&file_path, &bytes)?;
                            updated_ref_count += 1;
                            updated_doc_paths.push(src_rel);
                        }
                    }
                }
            }
        } else if lower.ends_with(".table/records.jsonl") {
            if let Ok(raw) = fs::read_to_string(&file_path) {
                if !moved_pairs
                    .iter()
                    .any(|(m_old, _)| raw.contains(m_old.as_str()))
                {
                    continue;
                }
                let mut next_lines = Vec::new();
                let mut changed = false;
                for line in raw.lines() {
                    if line.trim().is_empty() {
                        continue;
                    }
                    if !moved_pairs
                        .iter()
                        .any(|(m_old, _)| line.contains(m_old.as_str()))
                    {
                        next_lines.push(line.to_string());
                        continue;
                    }
                    if let Ok(mut rec) = serde_json::from_str::<serde_json::Value>(line) {
                        if rewrite_doc_refs_in_json(&mut rec, &moved_map) {
                            changed = true;
                        }
                        if let Ok(serialized) = serde_json::to_string(&rec) {
                            next_lines.push(serialized);
                        }
                    } else {
                        next_lines.push(line.to_string());
                    }
                }
                if changed {
                    let out = format!("{}\n", next_lines.join("\n"));
                    write_atomic(&file_path, out.as_bytes())?;
                    updated_ref_count += 1;
                    if let Some(table_rel) = src_rel.strip_suffix("/records.jsonl") {
                        updated_doc_paths.push(table_rel.to_string());
                    }
                }
            }
        }
    }

    Ok((
        RenameOrMoveResult {
            old_relative_path: old_rel,
            new_relative_path: new_rel,
            updated_reference_count: updated_ref_count,
        },
        updated_doc_paths,
    ))
}

fn parent_dir_of(rel_path: &str) -> &str {
    match rel_path.rfind('/') {
        Some(idx) => &rel_path[..idx],
        None => "",
    }
}

pub fn resolve_relative_doc_href(source_doc_rel: &str, raw_href: &str) -> Option<String> {
    let trimmed = raw_href.trim().split('#').next()?.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("mailto:")
        || trimmed.starts_with("data:")
    {
        return None;
    }
    let decoded = trimmed.replace("%20", " ");
    let base = parent_dir_of(source_doc_rel);
    let mut stack: Vec<String> = if base.is_empty() {
        Vec::new()
    } else {
        base.split('/').map(|s| s.to_string()).collect()
    };
    for seg in decoded.replace('\\', "/").split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            stack.pop()?;
        } else {
            stack.push(seg.to_string());
        }
    }
    if stack.is_empty() {
        None
    } else {
        Some(stack.join("/"))
    }
}

fn compute_relative_doc_href(source_doc_rel: &str, target_doc_rel: &str) -> String {
    let src_parent = parent_dir_of(source_doc_rel);
    let src_parts: Vec<&str> = if src_parent.is_empty() {
        Vec::new()
    } else {
        src_parent.split('/').collect()
    };
    let dst_parts: Vec<&str> = target_doc_rel.split('/').collect();
    let mut common = 0usize;
    while common < src_parts.len()
        && common < dst_parts.len().saturating_sub(1)
        && src_parts[common] == dst_parts[common]
    {
        common += 1;
    }
    let up = src_parts.len() - common;
    let down = dst_parts[common..]
        .iter()
        .map(|seg| seg.replace(' ', "%20"))
        .collect::<Vec<_>>()
        .join("/");
    if up == 0 {
        format!("./{}", down)
    } else {
        format!("{}{}", "../".repeat(up), down)
    }
}

fn rewrite_md_links_with<F>(content: &str, mut transform_href: F) -> String
where
    F: FnMut(&str) -> Option<String>,
{
    let mut out = String::with_capacity(content.len());
    let bytes = content.as_bytes();
    let mut i = 0usize;
    let mut at_line_start = true;
    let mut fence_marker: Option<(u8, usize)> = None;
    let mut inline_code_ticks: usize = 0;

    while i < bytes.len() {
        // 识别行首围栏代码块（``` 或 ~~~）
        if at_line_start {
            let mut probe = i;
            let mut spaces = 0;
            while probe < bytes.len() && bytes[probe] == b' ' && spaces < 3 {
                probe += 1;
                spaces += 1;
            }
            if probe < bytes.len() && (bytes[probe] == b'`' || bytes[probe] == b'~') {
                let marker = bytes[probe];
                let mut count = 0;
                while probe + count < bytes.len() && bytes[probe + count] == marker {
                    count += 1;
                }
                if count >= 3 {
                    match fence_marker {
                        None => {
                            fence_marker = Some((marker, count));
                            inline_code_ticks = 0;
                        }
                        Some((m, c)) if m == marker && count >= c => {
                            fence_marker = None;
                        }
                        _ => {}
                    }
                    let line_end = content[i..]
                        .find('\n')
                        .map(|rel| i + rel + 1)
                        .unwrap_or(bytes.len());
                    out.push_str(&content[i..line_end]);
                    i = line_end;
                    at_line_start = true;
                    continue;
                }
            }
        }

        // 围栏代码块内直接透传
        if fence_marker.is_some() {
            let line_end = content[i..]
                .find('\n')
                .map(|rel| i + rel + 1)
                .unwrap_or(bytes.len());
            out.push_str(&content[i..line_end]);
            i = line_end;
            at_line_start = true;
            continue;
        }

        // 识别行内代码反引号边界
        if bytes[i] == b'`' {
            let mut count = 0;
            while i + count < bytes.len() && bytes[i + count] == b'`' {
                count += 1;
            }
            if inline_code_ticks == 0 {
                inline_code_ticks = count;
            } else if inline_code_ticks == count {
                inline_code_ticks = 0;
            }
            out.push_str(&content[i..i + count]);
            i += count;
            at_line_start = false;
            continue;
        }

        if inline_code_ticks == 0 && bytes[i] == b'[' {
            let is_image = i > 0 && bytes[i - 1] == b'!';
            let is_wikilink = i + 1 < bytes.len() && bytes[i + 1] == b'[';
            if !is_image && !is_wikilink {
                if let Some(close_bracket_rel) = content[i + 1..].find(']') {
                    let close_bracket = i + 1 + close_bracket_rel;
                    if close_bracket + 1 < bytes.len() && bytes[close_bracket + 1] == b'(' {
                        if let Some(close_paren_rel) = content[close_bracket + 2..].find(')') {
                            let close_paren = close_bracket + 2 + close_paren_rel;
                            let href = &content[close_bracket + 2..close_paren];
                            if !href.contains('\n') && !href.contains(' ') {
                                if let Some(new_href) = transform_href(href) {
                                    out.push_str(&content[i..close_bracket + 2]);
                                    out.push_str(&new_href);
                                    out.push(')');
                                    i = close_paren + 1;
                                    at_line_start = false;
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
        }
        let Some(ch) = content[i..].chars().next() else {
            break;
        };
        out.push(ch);
        at_line_start = ch == '\n';
        i += ch.len_utf8();
    }
    out
}

fn rewrite_md_outgoing_relative_links(content: &str, old_doc: &str, new_doc: &str) -> String {
    rewrite_md_links_with(content, |href| {
        let target = resolve_relative_doc_href(old_doc, href)?;
        let hash = href.find('#').map(|idx| &href[idx..]).unwrap_or("");
        Some(format!("{}{}", compute_relative_doc_href(new_doc, &target), hash))
    })
}

fn rewrite_md_incoming_relative_links_batch(
    content: &str,
    source_doc: &str,
    moved_map: &HashMap<&str, &str>,
) -> String {
    rewrite_md_links_with(content, |href| {
        let resolved = resolve_relative_doc_href(source_doc, href)?;
        let new_target = moved_map.get(resolved.as_str())?;
        let hash = href.find('#').map(|idx| &href[idx..]).unwrap_or("");
        Some(format!(
            "{}{}",
            compute_relative_doc_href(source_doc, new_target),
            hash
        ))
    })
}

fn rewrite_doc_refs_in_json(
    val: &mut serde_json::Value,
    moved_map: &HashMap<&str, &str>,
) -> bool {
    let mut changed = false;
    match val {
        serde_json::Value::Object(map) => {
            if map.get("type").and_then(|v| v.as_str()) == Some("docRef") {
                if let Some(attrs) = map.get_mut("attrs").and_then(|v| v.as_object_mut()) {
                    if let Some(new_t) = attrs
                        .get("targetPath")
                        .and_then(|v| v.as_str())
                        .and_then(|t| moved_map.get(t).copied())
                    {
                        attrs.insert(
                            "targetPath".to_string(),
                            serde_json::Value::String(new_t.to_string()),
                        );
                        changed = true;
                    }
                }
            }
            if map.get("type").and_then(|v| v.as_str()) == Some("doc-ref") {
                if let Some(new_t) = map
                    .get("targetPath")
                    .and_then(|v| v.as_str())
                    .and_then(|t| moved_map.get(t).copied())
                {
                    map.insert(
                        "targetPath".to_string(),
                        serde_json::Value::String(new_t.to_string()),
                    );
                    changed = true;
                }
            }
            if let Some(new_t) = map
                .get("docLink")
                .and_then(|v| v.as_str())
                .and_then(|t| moved_map.get(t).copied())
            {
                map.insert(
                    "docLink".to_string(),
                    serde_json::Value::String(new_t.to_string()),
                );
                changed = true;
            }
            if let Some(values) = map.get_mut("values").and_then(|v| v.as_object_mut()) {
                for cell in values.values_mut() {
                    if let Some(arr) = cell.as_array_mut() {
                        for item in arr.iter_mut() {
                            if let Some(new_t) =
                                item.as_str().and_then(|t| moved_map.get(t).copied())
                            {
                                *item = serde_json::Value::String(new_t.to_string());
                                changed = true;
                            }
                        }
                    }
                }
            }
            for v in map.values_mut() {
                if rewrite_doc_refs_in_json(v, moved_map) {
                    changed = true;
                }
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if rewrite_doc_refs_in_json(item, moved_map) {
                    changed = true;
                }
            }
        }
        _ => {}
    }
    changed
}

pub fn move_to_trash(root_path: &Path, relative_path: &str) -> Result<TrashItem, String> {
    let clean = normalize_non_empty_rel_path(relative_path)?;
    let source = notes_root(root_path).join(&clean);
    if !source.exists() {
        return Err(format!("待删除目标不存在: {}", clean));
    }

    let trash_id = Uuid::new_v4().to_string();
    let file_name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| clean.clone());
    let is_table = source.is_dir() && file_name.to_lowercase().ends_with(".table");
    let node_type = if source.is_dir() && !is_table {
        "folder".to_string()
    } else {
        "document".to_string()
    };
    let content_kind = infer_content_kind(&file_name);

    let dest = trash_root(root_path).join(&trash_id);
    fs::create_dir_all(trash_root(root_path)).map_err(|e| e.to_string())?;
    fs::rename(&source, &dest).map_err(|e| format!("删除失败: {}", e))?;

    let icon = match content_kind.as_deref() {
        Some("document" | "board" | "mindmap") => read_doc_icon_from_file(&dest),
        Some("markdown") => read_markdown_icon_from_file(&dest),
        Some("database") => read_database_icon_from_dir(&dest),
        _ => None,
    };

    let item = TrashItem {
        trash_id,
        original_relative_path: clean,
        file_name,
        node_type,
        content_kind,
        icon,
        deleted_at_ms: now_ms(),
    };

    let mut items = list_trash(root_path)?;
    items.insert(0, item.clone());
    save_trash_index(root_path, &items)?;
    Ok(item)
}

fn read_doc_icon_from_file(path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let raw = fs::read_to_string(path).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    val.get("icon")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn read_markdown_icon_from_str(raw: &str) -> Option<String> {
    let stripped = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let mut lines = stripped.lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    for line in lines {
        if line.trim() == "---" {
            break;
        }
        // 仅匹配顶层无缩进的 icon: 键
        if line.starts_with(' ') || line.starts_with('\t') {
            continue;
        }
        if let Some(rest) = line.strip_prefix("icon:") {
            let val = rest.trim();
            if val.is_empty() {
                return None;
            }
            let unquoted = if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
            {
                &val[1..val.len() - 1]
            } else {
                val
            };
            let clean = unquoted.trim();
            if !clean.is_empty() && !clean.eq_ignore_ascii_case("null") && clean != "~" {
                return Some(clean.to_string());
            }
            return None;
        }
    }
    None
}

pub fn read_markdown_icon_from_file(path: &Path) -> Option<String> {
    use std::io::Read;
    if !path.is_file() {
        return None;
    }
    let file = fs::File::open(path).ok()?;
    let mut buf = Vec::new();
    file.take(16 * 1024).read_to_end(&mut buf).ok()?;
    let head = String::from_utf8_lossy(&buf);
    read_markdown_icon_from_str(&head)
}

fn read_database_icon_from_dir(dir_path: &Path) -> Option<String> {
    if !dir_path.is_dir() {
        return None;
    }
    read_doc_icon_from_file(&dir_path.join("schema.json"))
}

pub fn list_trash(root_path: &Path) -> Result<Vec<TrashItem>, String> {
    let idx_path = trash_root(root_path).join("trash-index.json");
    if !idx_path.exists() {
        return Ok(vec![]);
    }
    let raw = fs::read_to_string(&idx_path).map_err(|e| e.to_string())?;
    let mut items: Vec<TrashItem> =
        serde_json::from_str(&raw).map_err(|e| format!("读取回收站索引失败: {}", e))?;
    let root = trash_root(root_path);
    for item in &mut items {
        if item.icon.is_none() {
            if let Ok(safe_id) = validate_single_segment_id(&item.trash_id) {
                match item.content_kind.as_deref() {
                    Some("document" | "board" | "mindmap") => {
                        item.icon = read_doc_icon_from_file(&root.join(safe_id));
                    }
                    Some("markdown") => {
                        item.icon = read_markdown_icon_from_file(&root.join(safe_id));
                    }
                    Some("database") => {
                        item.icon = read_database_icon_from_dir(&root.join(safe_id));
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(items)
}

fn save_trash_index(root_path: &Path, items: &[TrashItem]) -> Result<(), String> {
    let idx_path = trash_root(root_path).join("trash-index.json");
    let bytes = serde_json::to_vec_pretty(items).map_err(|e| e.to_string())?;
    write_atomic(&idx_path, &bytes)
}

pub fn restore_from_trash(root_path: &Path, trash_id: &str) -> Result<String, String> {
    let safe_id = validate_single_segment_id(trash_id)?;
    let mut items = list_trash(root_path)?;
    let pos = items
        .iter()
        .position(|i| i.trash_id == safe_id)
        .ok_or_else(|| format!("回收站条目不存在: {}", safe_id))?;
    let item = items.remove(pos);

    let src = trash_root(root_path).join(validate_single_segment_id(&item.trash_id)?);
    if !src.exists() {
        save_trash_index(root_path, &items)?;
        return Err("回收站物理文件已丢失".to_string());
    }

    let mut target_rel = normalize_non_empty_rel_path(&item.original_relative_path)?;
    let mut target_full = notes_root(root_path).join(&target_rel);
    if target_full.exists() {
        // 目标已被占用时自动附加唯一还原后缀避免覆盖
        let ext = item
            .content_kind
            .as_deref()
            .and_then(|k| extension_for_kind(k).ok())
            .unwrap_or("");
        let stem = strip_extension(&target_rel);
        let short_uid = &Uuid::new_v4().simple().to_string()[..6];
        target_rel = format!("{}_还原_{}{}", stem, short_uid, ext);
        target_full = notes_root(root_path).join(&target_rel);
    }

    if let Some(parent) = target_full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&src, &target_full).map_err(|e| format!("还原文件失败: {}", e))?;
    save_trash_index(root_path, &items)?;
    Ok(target_rel)
}

pub fn permanently_delete_trash_item(root_path: &Path, trash_id: &str) -> Result<(), String> {
    let safe_id = validate_single_segment_id(trash_id)?;
    if safe_id == "trash-index.json" {
        return Err("禁止删除回收站索引文件".to_string());
    }
    let mut items = list_trash(root_path)?;
    let prev_len = items.len();
    items.retain(|i| i.trash_id != safe_id);
    if items.len() == prev_len {
        return Err(format!("回收站条目不存在: {}", safe_id));
    }
    let src = trash_root(root_path).join(safe_id);
    if src.is_dir() {
        let _ = fs::remove_dir_all(&src);
    } else if src.exists() {
        let _ = fs::remove_file(&src);
    }
    save_trash_index(root_path, &items)
}

pub fn read_document_metadata_store(root_path: &Path) -> Result<DocumentMetadataStore, String> {
    let path = config_root(root_path).join("doc-meta.json");
    if !path.exists() {
        return Ok(DocumentMetadataStore::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 doc-meta.json 失败: {}", e))
}

pub fn save_document_metadata_store(
    root_path: &Path,
    store: &DocumentMetadataStore,
) -> Result<(), String> {
    let path = config_root(root_path).join("doc-meta.json");
    let bytes = serde_json::to_vec_pretty(store).map_err(|e| e.to_string())?;
    write_atomic(&path, &bytes)
}

pub fn list_custom_themes(root_path: &Path) -> Result<Vec<serde_json::Value>, String> {
    let dir = themes_root(root_path);
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        if p.extension().map(|e| e == "json").unwrap_or(false) {
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    out.push(val);
                }
            }
        }
    }
    Ok(out)
}

pub fn save_custom_theme(root_path: &Path, theme: &serde_json::Value) -> Result<(), String> {
    let id = theme
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "自定义主题缺少 id 字段".to_string())?;
    let safe_id = sanitize_name(id);
    let path = themes_root(root_path).join(format!("{}.theme.json", safe_id));
    let bytes = serde_json::to_vec_pretty(theme).map_err(|e| e.to_string())?;
    write_atomic(&path, &bytes)
}

pub fn delete_custom_theme(root_path: &Path, theme_id: &str) -> Result<(), String> {
    let safe_id = sanitize_name(theme_id);
    let path = themes_root(root_path).join(format!("{}.theme.json", safe_id));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn sanitize_name(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '.' || c == ' ').to_string();
    if trimmed.is_empty() {
        return "未命名".to_string();
    }
    let upper = trimmed.to_ascii_uppercase();
    let is_reserved = matches!(
        upper.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    );
    if is_reserved {
        format!("_{}", trimmed)
    } else {
        trimmed
    }
}

fn default_content_for_kind(kind: &str, title: &str) -> String {
    let ts = now_iso_approx();
    match kind {
        "markdown" => String::new(),
        "document" => serde_json::to_string_pretty(&serde_json::json!({
            "format": "sedge-richtext",
            "schemaVersion": 1,
            "title": title,
            "updatedAt": ts,
            "doc": {
                "type": "doc",
                "content": [
                    { "type": "paragraph" }
                ]
            }
        }))
        .unwrap_or_default(),
        "board" => serde_json::to_string_pretty(&serde_json::json!({
            "format": "sedge-board",
            "schemaVersion": 1,
            "title": title,
            "updatedAt": ts,
            "viewport": { "x": 0, "y": 0, "zoom": 1, "gridMode": "dots" },
            "elements": {},
            "groups": {}
        }))
        .unwrap_or_default(),
        "mindmap" => serde_json::to_string_pretty(&serde_json::json!({
            "format": "sedge-mindmap",
            "schemaVersion": 1,
            "title": title,
            "updatedAt": ts,
            "layout": "logic-right",
            "rootId": "node_root",
            "nodes": {
                "node_root": { "id": "node_root", "text": title, "childrenIds": [], "collapsed": false }
            },
            "relations": []
        }))
        .unwrap_or_default(),
        "database" => serde_json::to_string_pretty(&serde_json::json!({
            "format": "sedge-database-schema",
            "schemaVersion": 1,
            "title": title,
            "updatedAt": ts,
            "columns": [
                { "id": "col_title", "name": "文本", "type": "title", "width": 240 },
                { "id": "col_status", "name": "单选", "type": "select", "width": 130 }
            ],
            "views": [
                { "id": "view_table", "name": "表格", "type": "table" }
            ]
        }))
        .unwrap_or_default(),
        _ => String::new(),
    }
}
