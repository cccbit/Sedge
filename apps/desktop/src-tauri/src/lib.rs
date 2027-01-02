pub mod assets;
pub mod backup;
pub mod clipboard;
pub mod fs_vault;
pub mod i18n;
pub mod index_db;
pub mod models;
pub mod print;
pub mod watcher;

use crate::models::{
    AssetEntry, BacklinkItem, CreateDocumentRequest, DeleteAssetsResult, DocumentMetadataStore,
    IndexStatus, PickedLocalAsset, RenameOrMoveResult, RestoreSnapshotResult, SaveAssetRequest,
    SaveAssetResult, SearchQuery, SearchResultItem, SnapshotEntry, TrashItem, WorkspaceConfig,
    WorkspaceInfo, WorkspaceNode, WriteDocumentResult, ZipBackupResult, ZipRestoreValidation,
};
use crate::watcher::VaultWatcherState;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

fn default_locale_pref() -> String {
    "system".to_string()
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBehaviorSettings {
    pub close_behavior: String,
    pub start_minimized_to_tray: bool,
    #[serde(default = "default_locale_pref")]
    pub locale: String,
}

impl Default for AppBehaviorSettings {
    fn default() -> Self {
        Self {
            close_behavior: "tray".to_string(),
            start_minimized_to_tray: false,
            locale: default_locale_pref(),
        }
    }
}

/// 工作空间级 I/O 读写锁：普通文件/索引命令持读锁，根目录重命名持写锁，彻底消除并发句柄冲突
#[derive(Clone, Default)]
struct WorkspaceIoLock(Arc<RwLock<()>>);

/// 已授权工作空间白名单（`vault_id -> vault_root`），供自定义 `sedge-asset://` 流式协议安全访问
#[derive(Clone, Default)]
struct RegisteredVaultsState(Arc<Mutex<std::collections::HashMap<String, PathBuf>>>);

impl RegisteredVaultsState {
    fn register(&self, vault_root: &Path) -> String {
        let id = assets::vault_protocol_id(vault_root);
        if let Ok(mut map) = self.0.lock() {
            map.insert(id.clone(), vault_root.to_path_buf());
        }
        id
    }

    fn resolve(&self, vault_id: &str) -> Option<PathBuf> {
        self.0.lock().ok().and_then(|m| m.get(vault_id).cloned())
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CanRenameWorkspaceResult {
    can_rename: bool,
    reason: Option<String>,
}

/// 进程内本次导出文件白名单：仅允许打开/定位由本次运行导出命令成功写入的路径，杜绝放开任意库外路径访问
#[derive(Default)]
pub struct ExportedFilesState {
    paths: Mutex<std::collections::HashSet<PathBuf>>,
}

impl ExportedFilesState {
    fn normalize_key(path: &Path) -> PathBuf {
        let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        #[cfg(target_os = "windows")]
        {
            let s = canonical
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', r"\")
                .to_lowercase();
            return PathBuf::from(s);
        }
        #[cfg(not(target_os = "windows"))]
        {
            canonical
        }
    }

    pub(crate) fn register(&self, path: &Path) {
        let key = Self::normalize_key(path);
        if let Ok(mut set) = self.paths.lock() {
            set.insert(key);
        }
    }

    fn contains(&self, path: &Path) -> bool {
        let key = Self::normalize_key(path);
        if let Ok(set) = self.paths.lock() {
            set.contains(&key)
        } else {
            false
        }
    }
}

struct AppBehaviorState {
    settings: Mutex<AppBehaviorSettings>,
    is_quitting: AtomicBool,
    tray_available: AtomicBool,
}

impl Default for AppBehaviorState {
    fn default() -> Self {
        Self {
            settings: Mutex::new(AppBehaviorSettings::default()),
            is_quitting: AtomicBool::new(false),
            tray_available: AtomicBool::new(false),
        }
    }
}

fn cleanup_background_resources_before_exit(app: &AppHandle) {
    if let Some(print_win) = app.get_webview_window("sedge-print-worker") {
        let _ = print_win.destroy();
    }
    app.state::<VaultWatcherState>().stop();
}

fn behavior_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败: {}", e))?;
    Ok(dir.join("app-behavior.json"))
}

fn load_app_behavior_from_disk(app: &AppHandle) -> AppBehaviorSettings {
    if let Ok(path) = behavior_config_path(app) {
        if let Ok(raw) = std::fs::read_to_string(path) {
            if let Ok(parsed) = serde_json::from_str::<AppBehaviorSettings>(&raw) {
                let close_behavior = if parsed.close_behavior == "quit" {
                    "quit".to_string()
                } else {
                    "tray".to_string()
                };
                return AppBehaviorSettings {
                    close_behavior,
                    start_minimized_to_tray: parsed.start_minimized_to_tray,
                    locale: i18n::normalize_locale_pref(&parsed.locale),
                };
            }
        }
    }
    AppBehaviorSettings::default()
}

fn build_tray_menu(app: &AppHandle, locale: i18n::AppLocale) -> tauri::Result<Menu<tauri::Wry>> {
    let show_item = MenuItem::with_id(app, "show", i18n::tray_show(locale), true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", i18n::tray_quit(locale), true, None::<&str>)?;
    Menu::with_items(app, &[&show_item, &quit_item])
}

#[cfg(target_os = "windows")]
fn apply_windows_acrylic(win: &tauri::WebviewWindow, is_dark: bool) {
    use std::ffi::c_void;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct AccentPolicy {
        AccentState: u32,
        AccentFlags: u32,
        GradientColor: u32,
        AnimationId: u32,
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    struct WindowCompositionAttribData {
        Attrib: u32,
        pvData: *mut c_void,
        cbData: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleA(lp_module_name: *const u8) -> isize;
        fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> *const c_void;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            attribute: u32,
            value: *const c_void,
            size: u32,
        ) -> i32;
    }

    type SetWindowCompositionAttributeFn =
        unsafe extern "system" fn(isize, *mut WindowCompositionAttribData) -> i32;

    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;
    const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;
    const DWMSBT_DISABLE: u32 = 1;
    const WCA_ACCENT_POLICY: u32 = 0x13;
    const ACCENT_ENABLE_ACRYLICBLURBEHIND: u32 = 4;

    let Ok(hwnd) = win.hwnd() else {
        return;
    };
    let hwnd_raw = hwnd.0 as isize;
    // 平衡通透度与极端黑白背景下的抗发灰/抗发亮能力：与前端轻薄润色层复合至 ~80%（浅）/ ~83%（深）
    let (r, g, b, a): (u8, u8, u8, u8) = if is_dark {
        (18, 20, 24, 185)
    } else {
        (250, 251, 253, 175)
    };
    let gradient_color =
        (r as u32) | ((g as u32) << 8) | ((b as u32) << 16) | ((a as u32) << 24);

    unsafe {
        // 同步系统暗色窗口属性与 Windows 11 原生圆角（Windows 10 上会安全忽略）
        let dark_flag: u32 = if is_dark { 1 } else { 0 };
        let _ = DwmSetWindowAttribute(
            hwnd_raw,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark_flag as *const _ as *const c_void,
            std::mem::size_of::<u32>() as u32,
        );
        let corner_pref: u32 = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd_raw,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_pref as *const _ as *const c_void,
            std::mem::size_of::<u32>() as u32,
        );

        // 关闭 Windows 11 默认失焦会退化为纯色的 DWMWA_SYSTEMBACKDROP_TYPE
        let disable: u32 = DWMSBT_DISABLE;
        let _ = DwmSetWindowAttribute(
            hwnd_raw,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &disable as *const _ as *const c_void,
            std::mem::size_of::<u32>() as u32,
        );

        // 通过 GetProcAddress 动态获取 user32.dll!SetWindowCompositionAttribute（undocumented，不在 user32.lib 中）
        let h_user32 = GetModuleHandleA(b"user32.dll\0".as_ptr());
        if h_user32 != 0 {
            let proc = GetProcAddress(h_user32, b"SetWindowCompositionAttribute\0".as_ptr());
            if !proc.is_null() {
                let swca: SetWindowCompositionAttributeFn = std::mem::transmute(proc);
                let mut policy = AccentPolicy {
                    AccentState: ACCENT_ENABLE_ACRYLICBLURBEHIND,
                    AccentFlags: 0,
                    GradientColor: gradient_color,
                    AnimationId: 0,
                };
                let mut data = WindowCompositionAttribData {
                    Attrib: WCA_ACCENT_POLICY,
                    pvData: &mut policy as *mut _ as *mut c_void,
                    cbData: std::mem::size_of::<AccentPolicy>(),
                };
                let _ = swca(hwnd_raw, &mut data);
            }
        }
    }
}

#[tauri::command]
fn set_window_vibrancy_theme(app: AppHandle, dark: bool) {
    #[cfg(target_os = "windows")]
    if let Some(win) = app.get_webview_window("main") {
        apply_windows_acrylic(&win, dark);
    }
    #[cfg(target_os = "macos")]
    if let Some(win) = app.get_webview_window("main") {
        use tauri::window::{Effect, EffectState, EffectsBuilder};
        let target_theme = if dark {
            tauri::Theme::Dark
        } else {
            tauri::Theme::Light
        };
        let _ = win.set_theme(Some(target_theme));
        let _ = win.set_effects(
            EffectsBuilder::new()
                .effect(Effect::Sidebar)
                .state(EffectState::Active)
                .radius(12.0)
                .build(),
        );
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let _ = (app, dark);
}

#[tauri::command]
async fn list_system_fonts() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        use std::collections::BTreeSet;
        let mut families: BTreeSet<String> = BTreeSet::new();

        #[cfg(target_os = "windows")]
        {
            #[repr(C)]
            struct LogFontW {
                lf_height: i32,
                lf_width: i32,
                lf_escapement: i32,
                lf_orientation: i32,
                lf_weight: i32,
                lf_italic: u8,
                lf_underline: u8,
                lf_strike_out: u8,
                lf_char_set: u8,
                lf_out_precision: u8,
                lf_clip_precision: u8,
                lf_quality: u8,
                lf_pitch_and_family: u8,
                lf_face_name: [u16; 32],
            }

            #[repr(C)]
            struct TextMetricW {
                _buf: [u8; 60],
            }

            type FontEnumProcW = extern "system" fn(
                lpelfe: *const LogFontW,
                lpntme: *const TextMetricW,
                font_type: u32,
                lparam: isize,
            ) -> i32;

            #[link(name = "user32")]
            extern "system" {
                fn GetDC(hwnd: isize) -> isize;
                fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
            }

            #[link(name = "gdi32")]
            extern "system" {
                fn EnumFontFamiliesExW(
                    hdc: isize,
                    lp_logfont: *const LogFontW,
                    lp_proc: FontEnumProcW,
                    lparam: isize,
                    dw_flags: u32,
                ) -> i32;
            }

            extern "system" fn enum_proc(
                lpelfe: *const LogFontW,
                _lpntme: *const TextMetricW,
                _font_type: u32,
                lparam: isize,
            ) -> i32 {
                if lpelfe.is_null() || lparam == 0 {
                    return 1;
                }
                unsafe {
                    let lf = &*lpelfe;
                    let set = &mut *(lparam as *mut BTreeSet<String>);
                    let len = lf
                        .lf_face_name
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(lf.lf_face_name.len());
                    let name = String::from_utf16_lossy(&lf.lf_face_name[..len]);
                    let trimmed = name.trim();
                    // 跳过 @ 开头的竖排字体副本
                    if !trimmed.is_empty() && !trimmed.starts_with('@') {
                        set.insert(trimmed.to_string());
                    }
                }
                1
            }

            let lf = LogFontW {
                lf_height: 0,
                lf_width: 0,
                lf_escapement: 0,
                lf_orientation: 0,
                lf_weight: 0,
                lf_italic: 0,
                lf_underline: 0,
                lf_strike_out: 0,
                lf_char_set: 1, // DEFAULT_CHARSET
                lf_out_precision: 0,
                lf_clip_precision: 0,
                lf_quality: 0,
                lf_pitch_and_family: 0,
                lf_face_name: [0u16; 32],
            };

            unsafe {
                let hdc = GetDC(0);
                if hdc != 0 {
                    EnumFontFamiliesExW(
                        hdc,
                        &lf,
                        enum_proc,
                        (&mut families as *mut BTreeSet<String>) as isize,
                        0,
                    );
                    ReleaseDC(0, hdc);
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            if let Ok(output) = std::process::Command::new("fc-list")
                .args([":", "family"])
                .output()
            {
                if output.status.success() {
                    let text = String::from_utf8_lossy(&output.stdout);
                    for line in text.lines() {
                        for part in line.split(',') {
                            let trimmed = part.trim();
                            if !trimmed.is_empty() && !trimmed.starts_with('.') {
                                families.insert(trimmed.to_string());
                            }
                        }
                    }
                }
            }
        }

        families.into_iter().collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_app_behavior_settings(state: State<'_, AppBehaviorState>) -> AppBehaviorSettings {
    state
        .settings
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default()
}

#[tauri::command]
async fn set_app_behavior_settings(
    app: AppHandle,
    state: State<'_, AppBehaviorState>,
    settings: AppBehaviorSettings,
) -> Result<(), String> {
    let existing_locale = state
        .settings
        .lock()
        .map(|s| s.locale.clone())
        .unwrap_or_else(|_| default_locale_pref());
    let normalized = AppBehaviorSettings {
        close_behavior: if settings.close_behavior == "quit" {
            "quit".to_string()
        } else {
            "tray".to_string()
        },
        start_minimized_to_tray: settings.start_minimized_to_tray,
        locale: existing_locale,
    };
    let normalized_for_disk = normalized.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = behavior_config_path(&app)?;
        let raw = serde_json::to_string_pretty(&normalized_for_disk).map_err(|e| e.to_string())?;
        fs_vault::write_atomic(&path, raw.as_bytes())
            .map_err(|e| i18n::err_code("CONFIG_WRITE_FAILED", e))
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(mut guard) = state.settings.lock() {
        *guard = normalized;
    }
    Ok(())
}

#[tauri::command]
async fn set_app_locale(
    app: AppHandle,
    state: State<'_, AppBehaviorState>,
    locale: String,
) -> Result<(), String> {
    let next_locale_pref = i18n::normalize_locale_pref(&locale);
    let updated = {
        let mut guard = state.settings.lock().map_err(|e| e.to_string())?;
        guard.locale = next_locale_pref.clone();
        guard.clone()
    };

    let app_for_disk = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = behavior_config_path(&app_for_disk)?;
        let raw = serde_json::to_string_pretty(&updated).map_err(|e| e.to_string())?;
        fs_vault::write_atomic(&path, raw.as_bytes())
            .map_err(|e| i18n::err_code("CONFIG_WRITE_FAILED", e))
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Some(tray) = app.tray_by_id("sedge-tray") {
        let resolved = i18n::resolve_locale(&next_locale_pref);
        if let Ok(menu) = build_tray_menu(&app, resolved) {
            let _ = tray.set_menu(Some(menu));
        }
    }

    Ok(())
}

#[cfg(target_os = "windows")]
const AUTO_LAUNCH_REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(target_os = "windows")]
const AUTO_LAUNCH_VALUE_NAME: &str = "Sedge";

#[tauri::command]
async fn get_auto_launch_enabled() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let output = std::process::Command::new("reg")
                .args(["query", AUTO_LAUNCH_REG_KEY, "/v", AUTO_LAUNCH_VALUE_NAME])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("查询开机自启失败: {}", e))?;
            Ok(output.status.success())
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(false)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_auto_launch_enabled(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            if enabled {
                let exe = std::env::current_exe().map_err(|e| format!("获取程序路径失败: {}", e))?;
                let quoted = format!("\"{}\"", exe.to_string_lossy());
                let output = std::process::Command::new("reg")
                    .args([
                        "add",
                        AUTO_LAUNCH_REG_KEY,
                        "/v",
                        AUTO_LAUNCH_VALUE_NAME,
                        "/t",
                        "REG_SZ",
                        "/d",
                        &quoted,
                        "/f",
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output()
                    .map_err(|e| format!("写入开机自启失败: {}", e))?;
                if !output.status.success() {
                    return Err("写入系统开机自启注册表失败".to_string());
                }
            } else {
                let _ = std::process::Command::new("reg")
                    .args(["delete", AUTO_LAUNCH_REG_KEY, "/v", AUTO_LAUNCH_VALUE_NAME, "/f"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = enabled;
            Err("当前平台暂不支持开机自动启动设置".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn get_default_workspace_path(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("无法获取默认文档目录: {}", e))?;
    Ok(base.join("SedgeVault").to_string_lossy().to_string())
}

#[tauri::command]
async fn open_or_init_workspace(
    app: AppHandle,
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    vaults_state: State<'_, RegisteredVaultsState>,
    root_path: String,
) -> Result<WorkspaceInfo, String> {
    let root_for_task = PathBuf::from(&root_path);
    let lock = io_lock.0.clone();
    let mut info = tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        fs_vault::open_or_init_vault(&root_for_task)
    })
    .await
    .map_err(|e| e.to_string())??;

    let vault_id = vaults_state.register(&PathBuf::from(&info.root_path));
    info.vault_protocol_id = Some(vault_id);
    let _ = watcher_state.watch_vault(app.clone(), PathBuf::from(&root_path));

    // 冷启动索引完全后台异步执行，避免阻塞工作空间首屏打开；完成后通过事件通知前端刷新状态
    let bg_root = PathBuf::from(&info.root_path);
    let bg_lock = io_lock.0.clone();
    let bg_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = bg_lock.read().unwrap_or_else(|e| e.into_inner());
        if let Ok(status) = index_db::sync_workspace_index(&bg_root) {
            let _ = bg_app.emit("sedge://index-status", status);
        }
    });

    Ok(info)
}

#[tauri::command]
async fn save_workspace_config(
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    config: WorkspaceConfig,
) -> Result<(), String> {
    let lock = io_lock.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        fs_vault::save_workspace_config(&PathBuf::from(root_path), &config)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn can_rename_workspace_folder(root_path: String) -> Result<CanRenameWorkspaceResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match fs_vault::can_rename_workspace_dir(&PathBuf::from(&root_path)) {
            Ok(()) => CanRenameWorkspaceResult {
                can_rename: true,
                reason: None,
            },
            Err(reason) => CanRenameWorkspaceResult {
                can_rename: false,
                reason: Some(reason),
            },
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn rename_workspace_folder(
    app: AppHandle,
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    vaults_state: State<'_, RegisteredVaultsState>,
    root_path: String,
    new_name: String,
) -> Result<String, String> {
    let old_path = PathBuf::from(&root_path);
    fs_vault::can_rename_workspace_dir(&old_path)?;

    // 1. 先停掉目录监听，防止 ReadDirectoryChangesW 持续占用根目录句柄
    watcher_state.stop();

    // 2. 获取工作空间独占写锁，等待所有并发文件/索引操作退出，再清理 SQLite WAL 后执行目录改名
    let lock = io_lock.0.clone();
    let old_for_task = old_path.clone();
    let rename_res = tauri::async_runtime::spawn_blocking(move || {
        let _write_guard = lock.write().unwrap_or_else(|e| e.into_inner());
        index_db::checkpoint_and_close(&old_for_task);
        std::thread::sleep(std::time::Duration::from_millis(100));
        fs_vault::rename_workspace_dir(&old_for_task, &new_name)
    })
    .await
    .map_err(|e| e.to_string())?;

    match rename_res {
        Ok(new_path) => {
            vaults_state.register(&new_path);
            let _ = watcher_state.watch_vault(app, new_path.clone());
            Ok(new_path.to_string_lossy().to_string())
        }
        Err(err) => {
            let _ = watcher_state.watch_vault(app, old_path);
            Err(err)
        }
    }
}

#[tauri::command]
async fn list_workspace_tree(root_path: String) -> Result<Vec<WorkspaceNode>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::list_workspace_tree(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_document_text(root_path: String, relative_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::read_document_text(&PathBuf::from(root_path), &relative_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn write_document_text(
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    relative_path: String,
    content: String,
    expected_hash: Option<String>,
) -> Result<WriteDocumentResult, String> {
    watcher_state.mark_self_write(&relative_path);
    let rel_for_mark = relative_path.clone();
    let lock = io_lock.0.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        let root = PathBuf::from(root_path);
        let res = fs_vault::write_document_text_checked(
            &root,
            &relative_path,
            &content,
            expected_hash.as_deref(),
        )?;
        let _ = index_db::index_single_document(&root, &relative_path);
        Ok::<WriteDocumentResult, String>(res)
    })
    .await
    .map_err(|e| e.to_string())??;
    watcher_state.mark_self_write(&rel_for_mark);
    Ok(result)
}

#[tauri::command]
async fn create_folder(
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    parent_folder_path: String,
    folder_name: String,
) -> Result<WorkspaceNode, String> {
    watcher_state.suppress_temporarily(1000);
    let lock = io_lock.0.clone();
    let node = tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        fs_vault::create_folder(&PathBuf::from(root_path), &parent_folder_path, &folder_name)
    })
    .await
    .map_err(|e| e.to_string())??;
    watcher_state.mark_self_write(&node.relative_path);
    Ok(node)
}

#[tauri::command]
async fn create_document(
    watcher_state: State<'_, VaultWatcherState>,
    root_path: String,
    request: CreateDocumentRequest,
) -> Result<WorkspaceNode, String> {
    // 写入前短时抑制回声并在写入后登记目标路径，避免 watcher 误判新建文件为外部变更
    watcher_state.suppress_temporarily(1200);
    let node = tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root_path);
        let created = fs_vault::create_document(&root, &request)?;
        let _ = index_db::index_single_document(&root, &created.relative_path);
        Ok::<WorkspaceNode, String>(created)
    })
    .await
    .map_err(|e| e.to_string())??;
    watcher_state.mark_self_write(&node.relative_path);
    Ok(node)
}

#[tauri::command]
async fn rename_or_move_node(
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    old_relative_path: String,
    new_relative_path: String,
) -> Result<RenameOrMoveResult, String> {
    watcher_state.mark_self_write(&old_relative_path);
    watcher_state.mark_self_write(&new_relative_path);
    watcher_state.suppress_temporarily(2000);
    let lock = io_lock.0.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        let root = PathBuf::from(root_path);
        let (res, updated_docs) = fs_vault::rename_or_move_node_with_details(
            &root,
            &old_relative_path,
            &new_relative_path,
        )?;
        let mut to_index = Vec::with_capacity(1 + updated_docs.len());
        to_index.push(res.new_relative_path.clone());
        to_index.extend(updated_docs);
        let _ = index_db::apply_incremental_index_changes(
            &root,
            std::slice::from_ref(&res.old_relative_path),
            &to_index,
        );
        Ok::<RenameOrMoveResult, String>(res)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(res)
}

#[tauri::command]
async fn move_to_trash(
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    relative_path: String,
) -> Result<TrashItem, String> {
    watcher_state.mark_self_write(&relative_path);
    watcher_state.suppress_temporarily(1500);
    let lock = io_lock.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        let root = PathBuf::from(root_path);
        let item = fs_vault::move_to_trash(&root, &relative_path)?;
        let _ = index_db::remove_indexed_paths(&root, std::slice::from_ref(&item.original_relative_path));
        Ok::<TrashItem, String>(item)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_trash(root_path: String) -> Result<Vec<TrashItem>, String> {
    tauri::async_runtime::spawn_blocking(move || fs_vault::list_trash(&PathBuf::from(root_path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_from_trash(
    watcher_state: State<'_, VaultWatcherState>,
    io_lock: State<'_, WorkspaceIoLock>,
    root_path: String,
    trash_id: String,
) -> Result<String, String> {
    watcher_state.suppress_temporarily(2000);
    let lock = io_lock.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.read().unwrap_or_else(|e| e.into_inner());
        let root = PathBuf::from(root_path);
        let restored = fs_vault::restore_from_trash(&root, &trash_id)?;
        let _ = index_db::index_specific_paths(&root, std::slice::from_ref(&restored));
        Ok::<String, String>(restored)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn permanently_delete_trash_item(root_path: String, trash_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::permanently_delete_trash_item(&PathBuf::from(root_path), &trash_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_document_metadata_store(root_path: String) -> Result<DocumentMetadataStore, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::read_document_metadata_store(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_document_metadata_store(
    root_path: String,
    store: DocumentMetadataStore,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::save_document_metadata_store(&PathBuf::from(root_path), &store)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_custom_document_themes(root_path: String) -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::list_custom_themes(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_custom_document_theme(
    root_path: String,
    theme: serde_json::Value,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::save_custom_theme(&PathBuf::from(root_path), &theme)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_custom_document_theme(root_path: String, theme_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_vault::delete_custom_theme(&PathBuf::from(root_path), &theme_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn search_workspace(
    root_path: String,
    query: SearchQuery,
) -> Result<Vec<SearchResultItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::search_workspace(&PathBuf::from(root_path), &query)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_backlinks(
    root_path: String,
    target_relative_path: String,
) -> Result<Vec<BacklinkItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::get_backlinks(&PathBuf::from(root_path), &target_relative_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_index_status(root_path: String) -> Result<IndexStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::get_index_status(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn rebuild_search_index(root_path: String) -> Result<IndexStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::rebuild_search_index(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_document_icons(root_path: String) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::list_document_icons(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_document_previews(
    root_path: String,
    relative_paths: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::get_document_previews(&PathBuf::from(root_path), &relative_paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_workspace_file_hashes(
    root_path: String,
) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        index_db::list_workspace_file_hashes(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_asset(
    root_path: String,
    request: SaveAssetRequest,
) -> Result<SaveAssetResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        assets::save_asset(&PathBuf::from(root_path), &request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn resolve_asset_stream_token(
    vaults_state: State<'_, RegisteredVaultsState>,
    root_path: String,
    asset_path: String,
) -> Result<String, String> {
    let vaults = vaults_state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let vault_root = PathBuf::from(&root_path);
        let (_, clean_rel) = assets::resolve_asset_file_path(&vault_root, &asset_path)?;
        let vault_id = vaults.register(&vault_root);
        Ok(format!("{}/{}", vault_id, clean_rel))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_and_import_local_assets(
    app: AppHandle,
    behavior_state: State<'_, AppBehaviorState>,
    root_path: String,
) -> Result<Vec<SaveAssetResult>, String> {
    let locale = behavior_state
        .settings
        .lock()
        .map(|s| i18n::resolve_locale(&s.locale))
        .unwrap_or_else(|_| i18n::detect_system_locale());
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title(i18n::dialog_pick_assets_title(locale))
            .add_filter(i18n::dialog_filter_all(locale), &["*"])
            .add_filter(i18n::dialog_filter_images(locale), &["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"])
            .add_filter(i18n::dialog_filter_videos(locale), &["mp4", "webm", "mov", "mkv", "m4v", "ogv", "avi"])
            .add_filter(
                i18n::dialog_filter_docs(locale),
                &["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "zip", "7z", "rar"],
            )
            .blocking_pick_files();
        let Some(files) = picked else {
            return Ok(vec![]);
        };
        let vault_root = PathBuf::from(root_path);
        let mut results = Vec::with_capacity(files.len());
        for file_path in files {
            if let Ok(path) = file_path.into_path() {
                results.push(assets::import_local_file_as_asset(&vault_root, &path)?);
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_asset_data_url(root_path: String, asset_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        assets::read_asset_data_url(&PathBuf::from(root_path), &asset_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn check_asset_exists(root_path: String, asset_path: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        assets::asset_exists(&PathBuf::from(root_path), &asset_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_assets(root_path: String) -> Result<Vec<AssetEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || assets::list_assets(&PathBuf::from(root_path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_assets(
    root_path: String,
    asset_paths: Vec<String>,
) -> Result<DeleteAssetsResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        assets::delete_assets(&PathBuf::from(root_path), &asset_paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_and_read_asset_files(
    app: AppHandle,
    behavior_state: State<'_, AppBehaviorState>,
) -> Result<Vec<PickedLocalAsset>, String> {
    let locale = behavior_state
        .settings
        .lock()
        .map(|s| i18n::resolve_locale(&s.locale))
        .unwrap_or_else(|_| i18n::detect_system_locale());
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title(i18n::dialog_pick_assets_title(locale))
            .add_filter(i18n::dialog_filter_all(locale), &["*"])
            .add_filter(i18n::dialog_filter_images(locale), &["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"])
            .add_filter(i18n::dialog_filter_videos(locale), &["mp4", "webm", "mov", "mkv", "m4v", "ogv", "avi"])
            .add_filter(
                i18n::dialog_filter_docs(locale),
                &["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "zip", "7z", "rar"],
            )
            .blocking_pick_files();
        let Some(files) = picked else {
            return Ok(vec![]);
        };
        let mut results = Vec::with_capacity(files.len());
        for file_path in files {
            if let Ok(path) = file_path.into_path() {
                results.push(assets::read_local_file_as_picked_asset(&path)?);
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_local_assets(
    root_path: String,
    file_paths: Vec<String>,
) -> Result<Vec<SaveAssetResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let vault_root = PathBuf::from(root_path);
        let mut results = Vec::with_capacity(file_paths.len());
        for raw in file_paths {
            let path = PathBuf::from(raw);
            if path.is_file() {
                results.push(assets::import_local_file_as_asset(&vault_root, &path)?);
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_snapshot(root_path: String, reason: Option<String>) -> Result<SnapshotEntry, String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::create_snapshot(&PathBuf::from(root_path), reason)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_snapshots(root_path: String) -> Result<Vec<SnapshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || backup::list_snapshots(&PathBuf::from(root_path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_snapshot(
    watcher_state: State<'_, VaultWatcherState>,
    root_path: String,
    snapshot_id: String,
) -> Result<RestoreSnapshotResult, String> {
    watcher_state.suppress_temporarily(5000);
    let res = tauri::async_runtime::spawn_blocking(move || {
        backup::restore_snapshot(&PathBuf::from(root_path), &snapshot_id)
    })
    .await
    .map_err(|e| e.to_string())??;
    watcher_state.suppress_temporarily(1500);
    Ok(res)
}

#[tauri::command]
async fn delete_snapshot(root_path: String, snapshot_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::delete_snapshot(&PathBuf::from(root_path), &snapshot_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn write_exported_text_file(
    exported_state: State<'_, ExportedFilesState>,
    target_path: String,
    content: String,
) -> Result<String, String> {
    let written = tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(&target_path);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
        }
        std::fs::write(&path, content.as_bytes()).map_err(|e| format!("写入文件失败: {e}"))?;
        Ok::<String, String>(target_path)
    })
    .await
    .map_err(|e| e.to_string())??;
    exported_state.register(Path::new(&written));
    Ok(written)
}

#[tauri::command]
async fn write_exported_binary_file(
    exported_state: State<'_, ExportedFilesState>,
    target_path: String,
    bytes_base64: String,
) -> Result<String, String> {
    let written = tauri::async_runtime::spawn_blocking(move || {
        use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
        let clean_b64 = bytes_base64
            .split_once(',')
            .map(|(_, rest)| rest)
            .unwrap_or(&bytes_base64)
            .trim();
        let bytes = BASE64_STANDARD
            .decode(clean_b64.as_bytes())
            .map_err(|e| format!("导出数据解码失败: {e}"))?;
        let path = PathBuf::from(&target_path);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
        }
        std::fs::write(&path, &bytes).map_err(|e| format!("写入文件失败: {e}"))?;
        Ok::<String, String>(target_path)
    })
    .await
    .map_err(|e| e.to_string())??;
    exported_state.register(Path::new(&written));
    Ok(written)
}

#[tauri::command]
async fn export_markdown_with_assets(
    exported_state: State<'_, ExportedFilesState>,
    root_path: String,
    target_path: String,
    content: String,
    asset_sub_paths: Vec<String>,
) -> Result<String, String> {
    let written = tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(&target_path);
        let parent = path
            .parent()
            .ok_or_else(|| "无法解析目标导出目录".to_string())?;
        std::fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
        std::fs::write(&path, content.as_bytes()).map_err(|e| format!("写入 Markdown 文件失败: {e}"))?;

        if !asset_sub_paths.is_empty() {
            let assets_src_root = PathBuf::from(&root_path).join(".assets");
            let assets_dst_dir = parent.join("assets");
            std::fs::create_dir_all(&assets_dst_dir)
                .map_err(|e| format!("创建附件导出目录失败: {e}"))?;

            for sub in asset_sub_paths {
                let clean = sub.replace('\\', "/");
                if clean.is_empty() || clean.contains("..") || clean.starts_with('/') {
                    continue;
                }
                let src = assets_src_root.join(&clean);
                if !src.is_file() {
                    continue;
                }
                if let Some(file_name) = src.file_name() {
                    let dst = assets_dst_dir.join(file_name);
                    let _ = std::fs::copy(&src, &dst);
                }
            }
        }
        Ok::<String, String>(target_path)
    })
    .await
    .map_err(|e| e.to_string())??;
    exported_state.register(Path::new(&written));
    Ok(written)
}

#[tauri::command]
async fn save_doc_version(
    root_path: String,
    relative_path: String,
    content: String,
    reason: Option<String>,
    source: Option<String>,
    force: Option<bool>,
    max_versions: Option<usize>,
) -> Result<backup::DocVersionEntry, String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::save_doc_version(
            &PathBuf::from(root_path),
            &relative_path,
            &content,
            reason,
            source,
            force.unwrap_or(false),
            max_versions,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clear_all_doc_versions(root_path: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::clear_all_doc_versions(&PathBuf::from(root_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_doc_versions(
    root_path: String,
    relative_path: String,
) -> Result<Vec<backup::DocVersionEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::list_doc_versions(&PathBuf::from(root_path), &relative_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_doc_version(
    root_path: String,
    relative_path: String,
    version_id: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::read_doc_version(&PathBuf::from(root_path), &relative_path, &version_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_doc_version(
    root_path: String,
    relative_path: String,
    version_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        backup::delete_doc_version(&PathBuf::from(root_path), &relative_path, &version_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_vault_zip(
    exported_state: State<'_, ExportedFilesState>,
    root_path: String,
    target_zip_path: Option<String>,
) -> Result<ZipBackupResult, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        backup::export_vault_zip(&PathBuf::from(root_path), target_zip_path)
    })
    .await
    .map_err(|e| e.to_string())??;
    exported_state.register(Path::new(&res.output_path));
    Ok(res)
}

#[tauri::command]
async fn open_exported_file(
    exported_state: State<'_, ExportedFilesState>,
    file_path: String,
) -> Result<(), String> {
    let target = PathBuf::from(&file_path);
    if !exported_state.contains(&target) {
        return Err(i18n::err_code_only("EXPORT_OPEN_NOT_ALLOWED"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !target.exists() {
            return Err(i18n::err_code_only("NOT_FOUND"));
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let canonical = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
            let win_path = canonical
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', r"\");
            std::process::Command::new("explorer.exe")
                .raw_arg(format!("\"{}\"", win_path))
                .spawn()
                .map_err(|e| i18n::map_io_err("OPEN_FILE_FAILED", e))?;
        }

        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&target)
                .spawn()
                .map_err(|e| i18n::map_io_err("OPEN_FILE_FAILED", e))?;
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            std::process::Command::new("xdg-open")
                .arg(&target)
                .spawn()
                .map_err(|e| i18n::map_io_err("OPEN_FILE_FAILED", e))?;
        }

        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn reveal_exported_file(
    exported_state: State<'_, ExportedFilesState>,
    file_path: String,
) -> Result<(), String> {
    let target = PathBuf::from(&file_path);
    if !exported_state.contains(&target) {
        return Err(i18n::err_code_only("EXPORT_OPEN_NOT_ALLOWED"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !target.exists() {
            return Err(i18n::err_code_only("NOT_FOUND"));
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let canonical = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
            let win_path = canonical
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', r"\");
            std::process::Command::new("explorer.exe")
                .raw_arg(format!("/select,\"{}\"", win_path))
                .spawn()
                .map_err(|e| i18n::map_io_err("REVEAL_FILE_FAILED", e))?;
        }

        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg("-R")
                .arg(&target)
                .spawn()
                .map_err(|e| i18n::map_io_err("REVEAL_FILE_FAILED", e))?;
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let open_dir = target.parent().unwrap_or(Path::new("/")).to_path_buf();
            std::process::Command::new("xdg-open")
                .arg(open_dir)
                .spawn()
                .map_err(|e| i18n::map_io_err("REVEAL_FILE_FAILED", e))?;
        }

        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn validate_and_restore_vault_zip(
    watcher_state: State<'_, VaultWatcherState>,
    root_path: String,
    zip_path: String,
    dry_run: bool,
) -> Result<ZipRestoreValidation, String> {
    if !dry_run {
        watcher_state.suppress_temporarily(5000);
    }
    let res = tauri::async_runtime::spawn_blocking(move || {
        backup::validate_and_restore_vault_zip(&PathBuf::from(root_path), &zip_path, dry_run)
    })
    .await
    .map_err(|e| e.to_string())??;
    if !dry_run {
        watcher_state.suppress_temporarily(1500);
    }
    Ok(res)
}

#[tauri::command]
async fn export_current_page_to_pdf(
    window: tauri::WebviewWindow,
    exported_state: State<'_, ExportedFilesState>,
    target_path: String,
) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let target_buf = PathBuf::from(&target_path);
        if let Some(parent) = target_buf.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
            }
        }

        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let target_for_wv = target_path.clone();

        window
            .with_webview(move |webview| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_7;
                use webview2_com::PrintToPdfCompletedHandler;
                use webview2_com::pwstr_from_str;
                use windows_core::Interface;

                let core = match webview.controller().CoreWebView2() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("获取 WebView2 实例失败: {e}")));
                        return;
                    }
                };
                let core7: ICoreWebView2_7 = match core.cast() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("当前 WebView2 版本不支持直接导出 PDF: {e}")));
                        return;
                    }
                };

                let tx_cb = tx.clone();
                let handler = PrintToPdfCompletedHandler::create(Box::new(
                    move |error_code, is_successful| {
                        if error_code.is_ok() && is_successful {
                            let _ = tx_cb.send(Ok(()));
                        } else {
                            let _ = tx_cb.send(Err(format!(
                                "导出 PDF 失败 (HRESULT: {:?}, ok: {})",
                                error_code,
                                is_successful
                            )));
                        }
                        Ok(())
                    },
                ));

                let path_wstr = pwstr_from_str(&target_for_wv);
                let result = core7.PrintToPdf(path_wstr, None, &handler);
                if let Err(e) = result {
                    let _ = tx.send(Err(format!("调用 PrintToPdf 失败: {e}")));
                }
            })
            .map_err(|e| format!("访问 WebView 失败: {e}"))?;

        let outcome = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(60))
                .map_err(|_| "导出 PDF 超时，请重试".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?;

        outcome?;
        exported_state.register(Path::new(&target_path));
        return Ok(target_path);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, exported_state, target_path);
        Err("UNSUPPORTED_PLATFORM_PDF".to_string())
    }
}

#[tauri::command]
async fn reveal_in_explorer(root_path: String, relative_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean = fs_vault::normalize_rel_path(&relative_path)?;
        let vault_root = PathBuf::from(&root_path);
        let notes_dir = fs_vault::notes_root(&vault_root);
        let target = if clean.is_empty() {
            notes_dir.clone()
        } else if clean.starts_with(".assets/") {
            fs_vault::safe_resolve_under(&vault_root, &clean)?
        } else {
            fs_vault::safe_resolve_under(&notes_dir, &clean)?
        };
        if !target.exists() {
            return Err(format!("目标文件或目录不存在: {}", target.display()));
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let canonical = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
            let win_path = canonical
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', r"\");
            let mut cmd = std::process::Command::new("explorer.exe");
            if clean.is_empty() {
                cmd.raw_arg(format!("\"{}\"", win_path));
            } else {
                cmd.raw_arg(format!("/select,\"{}\"", win_path));
            }
            cmd.spawn()
                .map_err(|e| format!("打开资源管理器失败: {}", e))?;
        }

        #[cfg(target_os = "macos")]
        {
            let mut cmd = std::process::Command::new("open");
            if !clean.is_empty() {
                cmd.arg("-R");
            }
            cmd.arg(&target);
            cmd.spawn().map_err(|e| format!("打开访达失败: {}", e))?;
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let open_dir = if target.is_dir() {
                target
            } else {
                target.parent().unwrap_or(&notes_dir).to_path_buf()
            };
            std::process::Command::new("xdg-open")
                .arg(open_dir)
                .spawn()
                .map_err(|e| format!("打开文件管理器失败: {}", e))?;
        }

        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_asset_with_default_app(
    root_path: String,
    relative_path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean = fs_vault::normalize_rel_path(&relative_path)?;
        if clean.is_empty() {
            return Err("附件路径不能为空".to_string());
        }
        let vault_root = PathBuf::from(&root_path);
        let target = if clean.starts_with(".assets/") {
            fs_vault::safe_resolve_under(&vault_root, &clean)?
        } else {
            let notes_dir = fs_vault::notes_root(&vault_root);
            fs_vault::safe_resolve_under(&notes_dir, &clean)?
        };
        if !target.exists() {
            return Err(format!("目标文件不存在: {}", target.display()));
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let canonical = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
            let win_path = canonical
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', r"\");
            std::process::Command::new("explorer.exe")
                .raw_arg(format!("\"{}\"", win_path))
                .spawn()
                .map_err(|e| format!("调用系统默认程序打开失败: {}", e))?;
        }

        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&target)
                .spawn()
                .map_err(|e| format!("调用系统默认程序打开失败: {}", e))?;
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            std::process::Command::new("xdg-open")
                .arg(&target)
                .spawn()
                .map_err(|e| format!("调用系统默认程序打开失败: {}", e))?;
        }

        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let clean = url.trim();
    if clean.is_empty() {
        return Err(i18n::err_code_only("INVALID_EXTERNAL_URL"));
    }
    let lower = clean.to_ascii_lowercase();
    if !lower.starts_with("http://")
        && !lower.starts_with("https://")
        && !lower.starts_with("mailto:")
    {
        return Err(i18n::err_code_only("INVALID_EXTERNAL_URL"));
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", clean])
            .spawn()
            .map_err(|e| i18n::map_io_err("OPEN_EXTERNAL_FAILED", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(clean)
            .spawn()
            .map_err(|e| i18n::map_io_err("OPEN_EXTERNAL_FAILED", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(clean)
            .spawn()
            .map_err(|e| i18n::map_io_err("OPEN_EXTERNAL_FAILED", e))?;
    }

    Ok(())
}

#[tauri::command]
fn send_system_notification(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let clean_title = title.trim();
    let clean_body = body.trim();
    if clean_title.is_empty() && clean_body.is_empty() {
        return Ok(());
    }
    app.notification()
        .builder()
        .title(if clean_title.is_empty() {
            "Sedge"
        } else {
            clean_title
        })
        .body(clean_body)
        .show()
        .map_err(|e| format!("发送系统通知失败: {}", e))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let line = format!("[{}] PANIC at {}: {}\n", ts, location, info);
        let log_path = std::env::temp_dir().join("sedge-crash.log");
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_path)
        {
            let _ = f.write_all(line.as_bytes());
        }
        default_hook(info);
    }));

    let mut builder = tauri::Builder::default();
    // 单实例插件必须作为首个插件注册：最小化到托盘后二次点击桌面图标自动唤起已有窗口，杜绝双进程并发锁库
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
    }

    let registered_vaults = RegisteredVaultsState::default();
    let vaults_for_protocol = registered_vaults.clone();

    builder
        .register_asynchronous_uri_scheme_protocol("sedge-asset", move |_ctx, request, responder| {
            let vaults = vaults_for_protocol.clone();
            let raw_path = request.uri().path().to_string();
            let range_header = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            tauri::async_runtime::spawn_blocking(move || {
                let decoded = assets::percent_decode_uri_path(&raw_path);
                let trimmed = decoded.trim_start_matches('/');
                let response = match trimmed.split_once('/') {
                    Some((vault_id, rel_asset)) if !vault_id.is_empty() && !rel_asset.is_empty() => {
                        if let Some(vault_root) = vaults.resolve(vault_id) {
                            assets::build_sedge_asset_http_response(
                                &vault_root,
                                rel_asset,
                                range_header.as_deref(),
                            )
                        } else {
                            tauri::http::Response::builder()
                                .status(403)
                                .header("Content-Type", "text/plain; charset=utf-8")
                                .header("Access-Control-Allow-Origin", "*")
                                .body(b"Vault not registered".to_vec())
                                .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
                        }
                    }
                    _ => tauri::http::Response::builder()
                        .status(400)
                        .header("Content-Type", "text/plain; charset=utf-8")
                        .header("Access-Control-Allow-Origin", "*")
                        .body(b"Invalid sedge-asset path".to_vec())
                        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new())),
                };
                responder.respond(response);
            });
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(VaultWatcherState::default())
        .manage(WorkspaceIoLock::default())
        .manage(registered_vaults)
        .manage(AppBehaviorState::default())
        .manage(ExportedFilesState::default())
        .setup(|app| {
            let initial_behavior = load_app_behavior_from_disk(app.handle());
            if let Ok(mut guard) = app.state::<AppBehaviorState>().settings.lock() {
                *guard = initial_behavior.clone();
            }

            let initial_locale = i18n::resolve_locale(&initial_behavior.locale);
            let tray_menu = build_tray_menu(app.handle(), initial_locale)?;

            let mut tray_builder = TrayIconBuilder::with_id("sedge-tray")
                .tooltip("Sedge")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => {
                        app.state::<AppBehaviorState>()
                            .is_quitting
                            .store(true, Ordering::SeqCst);
                        cleanup_background_resources_before_exit(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let tray_built = tray_builder.build(app).is_ok();
            app.state::<AppBehaviorState>()
                .tray_available
                .store(tray_built, Ordering::SeqCst);

            if let Some(win) = app.get_webview_window("main") {
                // Windows：使用 window-vibrancy apply_acrylic（SetWindowCompositionAttribute）
                // 避免 Windows 11 DWMWA_SYSTEMBACKDROP_TYPE 在窗口失焦时自动退化为纯色
                #[cfg(target_os = "windows")]
                {
                    let is_dark = win
                        .theme()
                        .map(|t| matches!(t, tauri::Theme::Dark))
                        .unwrap_or(false);
                    apply_windows_acrylic(&win, is_dark);
                }

                // macOS：显式挂载原生 NSVisualEffectMaterialSidebar 毛玻璃材质，避免窗口呈纯透明
                #[cfg(target_os = "macos")]
                {
                    use tauri::window::{Effect, EffectState, EffectsBuilder};
                    let _ = win.set_effects(
                        EffectsBuilder::new()
                            .effect(Effect::Sidebar)
                            .state(EffectState::Active)
                            .radius(12.0)
                            .build(),
                    );
                }

                if initial_behavior.start_minimized_to_tray && tray_built {
                    let _ = win.hide();
                } else {
                    let _ = win.show();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let state = window.state::<AppBehaviorState>();
                if state.is_quitting.load(Ordering::SeqCst) {
                    cleanup_background_resources_before_exit(window.app_handle());
                    return;
                }
                let close_behavior = state
                    .settings
                    .lock()
                    .map(|s| s.close_behavior.clone())
                    .unwrap_or_else(|_| "tray".to_string());
                if close_behavior == "tray" && state.tray_available.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    state.is_quitting.store(true, Ordering::SeqCst);
                    cleanup_background_resources_before_exit(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_default_workspace_path,
            get_app_behavior_settings,
            set_app_behavior_settings,
            set_app_locale,
            set_window_vibrancy_theme,
            list_system_fonts,
            get_auto_launch_enabled,
            set_auto_launch_enabled,
            open_or_init_workspace,
            save_workspace_config,
            can_rename_workspace_folder,
            rename_workspace_folder,
            list_workspace_tree,
            read_document_text,
            write_document_text,
            create_folder,
            create_document,
            rename_or_move_node,
            move_to_trash,
            list_trash,
            restore_from_trash,
            permanently_delete_trash_item,
            read_document_metadata_store,
            save_document_metadata_store,
            list_custom_document_themes,
            save_custom_document_theme,
            delete_custom_document_theme,
            search_workspace,
            get_backlinks,
            get_index_status,
            rebuild_search_index,
            list_document_icons,
            get_document_previews,
            list_workspace_file_hashes,
            save_asset,
            resolve_asset_stream_token,
            pick_and_import_local_assets,
            read_asset_data_url,
            check_asset_exists,
            list_assets,
            delete_assets,
            pick_and_read_asset_files,
            import_local_assets,
            create_snapshot,
            list_snapshots,
            restore_snapshot,
            delete_snapshot,
            export_vault_zip,
            write_exported_text_file,
            write_exported_binary_file,
            export_markdown_with_assets,
            export_current_page_to_pdf,
            save_doc_version,
            list_doc_versions,
            read_doc_version,
            delete_doc_version,
            clear_all_doc_versions,
            validate_and_restore_vault_zip,
            reveal_in_explorer,
            open_exported_file,
            reveal_exported_file,
            open_asset_with_default_app,
            open_external_url,
            send_system_notification,
            clipboard::clipboard_read_text,
            clipboard::clipboard_read_rich,
            clipboard::clipboard_write_text,
            print::list_system_printers,
            print::prepare_print_worker_content,
            print::close_print_worker,
            print::render_print_preview_pdf,
            print::export_current_page_to_pdf_with_options,
            print::print_current_page_to_printer,
            print::show_system_print_dialog,
        ])
        .run(tauri::generate_context!())
        .expect("启动 Sedge 桌面应用失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn vault_init_chinese_fts5_search_and_index_rebuild() {
        let dir = tempdir().expect("create temp dir");
        let root = dir.path();

        // 1. 初始化根目录直出 Vault 并验证欢迎指南生成
        let info = fs_vault::open_or_init_vault(root).expect("init vault");
        assert!(root.join("Sedge 指南").exists());
        assert!(root.join(".assets").exists());
        assert!(root.join(".sedge/config/workspace.json").exists());
        assert!(root.join(".sedge/trash").exists());
        assert!(root.join(".sedge/sync/snapshots").exists());
        assert!(!info.config.workspace_id.is_empty());

        // 2. 构建索引并测试中文单字、双字核心词检索
        let status = index_db::sync_workspace_index(root).expect("sync index");
        assert!(status.indexed_document_count >= 1);

        let two_char = index_db::search_workspace(
            root,
            &SearchQuery {
                keyword: "工作空间".to_string(),
                content_kinds: None,
                tags: None,
                limit: Some(10),
            },
        )
        .expect("search Chinese");
        assert!(
            two_char
                .iter()
                .any(|r| r.relative_path == "Sedge 指南/欢迎使用 Sedge.doc.json"),
            "中文词“工作空间”必须通过混合 FTS5 分词命中欢迎文档"
        );

        let one_char = index_db::search_workspace(
            root,
            &SearchQuery {
                keyword: "树".to_string(),
                content_kinds: None,
                tags: None,
                limit: Some(10),
            },
        )
        .expect("search 1-char Chinese");
        // 新增一条含单字“树”与驼峰“schemaVersion”的笔记后验证
        fs_vault::create_document(
            root,
            &CreateDocumentRequest {
                parent_folder_path: "".to_string(),
                name: "数据结构笔记".to_string(),
                content_kind: "markdown".to_string(),
                initial_content: Some("# 二叉树与 schemaVersion\n\n使用红黑树优化查询。".to_string()),
            },
        )
        .expect("create doc");
        index_db::index_single_document(root, "数据结构笔记.md").expect("index single");
        let single_hit = index_db::search_workspace(
            root,
            &SearchQuery {
                keyword: "树".to_string(),
                content_kinds: None,
                tags: None,
                limit: Some(10),
            },
        )
        .expect("search single char");
        assert!(single_hit.len() > one_char.len());

        let camel_hit = index_db::search_workspace(
            root,
            &SearchQuery {
                keyword: "version".to_string(),
                content_kinds: None,
                tags: None,
                limit: Some(10),
            },
        )
        .expect("search camel case");
        assert!(camel_hit
            .iter()
            .any(|r| r.relative_path == "数据结构笔记.md"));

        // 3. 验证移动文档自动重写相对 .assets/ 路径且保持非侵入式元数据同步
        fs_vault::write_document_text(
            root,
            "数据结构笔记.md",
            "# 二叉树\n\n图示：![](.assets/tree.png)",
        )
        .expect("write with asset");
        let mut meta = fs_vault::read_document_metadata_store(root).expect("read meta");
        meta.entries.insert(
            "数据结构笔记.md".to_string(),
            models::DocumentMetadataEntry {
                document_theme_id: Some("craft-paper".to_string()),
                ..Default::default()
            },
        );
        fs_vault::save_document_metadata_store(root, &meta).expect("save meta");

        fs_vault::create_folder(root, "", "开始使用").expect("create target folder");
        fs_vault::rename_or_move_node(root, "数据结构笔记.md", "开始使用/数据结构笔记.md")
            .expect("move doc");
        let moved_content =
            fs_vault::read_document_text(root, "开始使用/数据结构笔记.md").expect("read moved");
        assert!(moved_content.contains("../.assets/tree.png"));
        let moved_meta = fs_vault::read_document_metadata_store(root).expect("read moved meta");
        assert_eq!(
            moved_meta
                .entries
                .get("开始使用/数据结构笔记.md")
                .and_then(|e| e.document_theme_id.as_deref()),
            Some("craft-paper")
        );

        // 4. 删除 SQLite 派生索引库后验证无损重建
        let db_file = index_db::index_db_path(root);
        assert!(db_file.exists());
        index_db::checkpoint_and_close(root);
        fs::remove_file(&db_file).expect("delete index");
        let rebuilt = index_db::rebuild_search_index(root).expect("rebuild index");
        assert!(rebuilt.indexed_document_count >= 2);

        // 5. 软删除至回收站并一键还原
        let trashed =
            fs_vault::move_to_trash(root, "开始使用/数据结构笔记.md").expect("move to trash");
        assert!(!root.join("开始使用/数据结构笔记.md").exists());
        let restored_path =
            fs_vault::restore_from_trash(root, &trashed.trash_id).expect("restore trash");
        assert_eq!(restored_path, "开始使用/数据结构笔记.md");
        assert!(root.join("开始使用/数据结构笔记.md").exists());
    }

    #[test]
    fn phase2_assets_cross_folder_links_richdoc_backlinks_and_orphan_cleanup() {
        use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};

        let dir = tempdir().expect("create temp dir");
        let root = dir.path();
        fs_vault::open_or_init_vault(root).expect("init vault");

        // 1. 保存两个附件至 assets/YYYY-MM/（一个被引用，一个为孤立附件）
        let fake_png = BASE64_STANDARD.encode(b"\x89PNG\r\n\x1a\nfake-image-bytes");
        let used_asset = assets::save_asset(
            root,
            &SaveAssetRequest {
                file_name: "arch diagram.png".to_string(),
                mime_type: "image/png".to_string(),
                bytes_base64: fake_png.clone(),
            },
        )
        .expect("save used asset");
        let orphan_asset = assets::save_asset(
            root,
            &SaveAssetRequest {
                file_name: "unused.png".to_string(),
                mime_type: "image/png".to_string(),
                bytes_base64: fake_png,
            },
        )
        .expect("save orphan asset");

        // 验证可安全读取 Data URL
        let data_url = assets::read_asset_data_url(root, &used_asset.asset_path)
            .expect("read data url");
        assert!(data_url.starts_with("data:image/png;base64,"));

        // 2. 创建带图片与标准相对链接的 Markdown 笔记，以及引用该笔记的富文本 .doc.json
        fs_vault::create_document(
            root,
            &CreateDocumentRequest {
                parent_folder_path: "".to_string(),
                name: "目标笔记".to_string(),
                content_kind: "markdown".to_string(),
                initial_content: Some(format!(
                    "# 目标笔记\n\n![架构](.assets/{})\n\n[欢迎](./欢迎使用%20Sedge.md)\n",
                    used_asset.asset_path
                )),
            },
        )
        .expect("create target md");

        let rich_doc_json = serde_json::json!({
            "format": "sedge-richtext",
            "schemaVersion": 1,
            "title": "关联富文本",
            "updatedAt": "2026-12-20T00:00:00Z",
            "doc": {
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [
                            { "type": "text", "text": "引用了 " },
                            {
                                "type": "docRef",
                                "attrs": { "targetPath": "目标笔记.md", "label": "目标笔记" }
                            }
                        ]
                    }
                ]
            }
        });
        fs_vault::create_document(
            root,
            &CreateDocumentRequest {
                parent_folder_path: "".to_string(),
                name: "关联富文本".to_string(),
                content_kind: "document".to_string(),
                initial_content: Some(serde_json::to_string_pretty(&rich_doc_json).unwrap()),
            },
        )
        .expect("create rich doc");

        // 3. 将「目标笔记.md」跨多层移动至「深度/子目录/目标笔记.md」
        fs_vault::create_folder(root, "", "深度").expect("create folder 1");
        fs_vault::create_folder(root, "深度", "子目录").expect("create folder 2");
        fs_vault::rename_or_move_node(root, "目标笔记.md", "深度/子目录/目标笔记.md")
            .expect("move target md deep");

        // 验证自身图片相对路径深度由 .assets/ 自动重写为 ../../.assets/，且标准相对链接自动重写为 ../../欢迎使用%20Sedge.md
        let moved_md = fs_vault::read_document_text(root, "深度/子目录/目标笔记.md")
            .expect("read moved md");
        assert!(moved_md.contains(&format!("../../.assets/{}", used_asset.asset_path)));
        assert!(moved_md.contains("../../欢迎使用%20Sedge.md"));

        // 验证富文本 .doc.json 中的 docRef targetPath 已自动同步更新为新路径
        let updated_rich =
            fs_vault::read_document_text(root, "关联富文本.doc.json").expect("read rich");
        assert!(updated_rich.contains("深度/子目录/目标笔记.md"));

        // 4. 同步 SQLite 索引并验证富文本 docRef 反向链接正确命中移动后的目标笔记
        index_db::sync_workspace_index(root).expect("sync index");
        let backlinks = index_db::get_backlinks(root, "深度/子目录/目标笔记.md")
            .expect("get backlinks");
        assert!(
            backlinks
                .iter()
                .any(|b| b.source_relative_path == "关联富文本.doc.json"),
            "富文本中的 docRef 必须计入目标笔记的反向链接"
        );

        // 5. 扫描附件：验证引用态与孤立态判断准确，并清理孤立附件
        let listed = assets::list_assets(root).expect("list assets");
        let used_entry = listed
            .iter()
            .find(|a| a.asset_path == used_asset.asset_path)
            .expect("used entry");
        assert!(!used_entry.is_orphan);
        assert!(used_entry
            .referenced_by
            .contains(&"深度/子目录/目标笔记.md".to_string()));

        let orphan_entry = listed
            .iter()
            .find(|a| a.asset_path == orphan_asset.asset_path)
            .expect("orphan entry");
        assert!(orphan_entry.is_orphan);

        let del = assets::delete_assets(root, std::slice::from_ref(&orphan_asset.asset_path))
            .expect("delete orphan");
        assert_eq!(del.deleted_count, 1);
        assert_eq!(assets::list_assets(root).expect("list after del").len(), 1);
    }

    #[test]
    fn security_rejects_path_traversal_in_trash_and_snapshots_and_handles_mixed_fts5_queries() {
        let dir = tempdir().expect("tempdir");
        let root = dir.path();
        fs_vault::open_or_init_vault(root).expect("init workspace");

        // 1. 拒绝回收站与快照路径穿越及空 ID
        assert!(fs_vault::permanently_delete_trash_item(root, "../config").is_err());
        assert!(fs_vault::permanently_delete_trash_item(root, "").is_err());
        assert!(fs_vault::restore_from_trash(root, "../../evil").is_err());
        assert!(backup::delete_snapshot(root, "").is_err());
        assert!(backup::delete_snapshot(root, "../config").is_err());
        assert!(backup::restore_snapshot(root, "../config").is_err());

        // 2. 拒绝将目录移动到自身内部
        fs_vault::create_folder(root, "", "项目").expect("create folder");
        assert!(fs_vault::rename_or_move_node(root, "项目", "项目/子目录").is_err());

        // 3. 验证 CJK+ASCII 混合检索词（如 "Tauri桌面端"）能命中中文文档
        fs_vault::create_document(
            root,
            &CreateDocumentRequest {
                parent_folder_path: "".to_string(),
                name: "混合检索测试".to_string(),
                content_kind: "markdown".to_string(),
                initial_content: Some("# Tauri 桌面端架构\n支持 SQLite FTS5 中文分词。".to_string()),
            },
        )
        .expect("create mixed doc");
        index_db::sync_workspace_index(root).expect("sync index");

        let hits = index_db::search_workspace(
            root,
            &SearchQuery {
                keyword: "Tauri桌面".to_string(),
                content_kinds: None,
                tags: None,
                limit: Some(10),
            },
        )
        .expect("mixed search");
        assert!(
            hits.iter().any(|h| h.relative_path == "混合检索测试.md"),
            "CJK+ASCII 混合检索词应命中对应文档"
        );
    }

    #[test]
    fn workspace_root_rename_and_wal_cleanup_and_system_dir_guard() {
        let parent = tempdir().expect("parent tempdir");
        let initial_dir = parent.path().join("MySpace");
        fs::create_dir_all(&initial_dir).expect("create initial vault");

        let info = fs_vault::open_or_init_vault(&initial_dir).expect("init vault");
        assert_eq!(info.config.name, "MySpace");
        let original_id = info.config.workspace_id.clone();
        index_db::sync_workspace_index(&initial_dir).expect("sync index");

        // 1. 普通改名（先清理 SQLite WAL）
        index_db::checkpoint_and_close(&initial_dir);
        let renamed_dir =
            fs_vault::rename_workspace_dir(&initial_dir, "RenamedSpace").expect("rename dir");
        assert!(!initial_dir.exists());
        assert!(renamed_dir.exists());

        // 重新打开后显示名自动派生自磁盘目录名，workspace_id 保持不变
        let reopened = fs_vault::open_or_init_vault(&renamed_dir).expect("reopen vault");
        assert_eq!(reopened.config.name, "RenamedSpace");
        assert_eq!(reopened.config.workspace_id, original_id);

        // 2. 仅大小写变更改名
        index_db::checkpoint_and_close(&renamed_dir);
        let cased_dir =
            fs_vault::rename_workspace_dir(&renamed_dir, "renamedspace").expect("case-only rename");
        assert!(cased_dir.exists());
        let reopened2 = fs_vault::open_or_init_vault(&cased_dir).expect("reopen cased");
        assert_eq!(reopened2.config.name, "renamedspace");

        // 3. 系统目录拦截校验
        if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
            let home_path = PathBuf::from(home);
            assert!(fs_vault::can_rename_workspace_dir(&home_path).is_err());
            let desktop = home_path.join("Desktop");
            if desktop.exists() {
                assert!(fs_vault::can_rename_workspace_dir(&desktop).is_err());
            }
        }
    }

    #[test]
    fn perf_doc_assets_incremental_mtime_previews_hashes_and_table_streaming() {
        use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};

        let dir = tempdir().expect("tempdir");
        let root = dir.path();
        let info = fs_vault::open_or_init_vault(root).expect("init vault");
        assert!(
            info.vault_protocol_id
                .as_deref()
                .map(|s| s.len() == 16)
                .unwrap_or(false),
            "open_or_init_vault 必须返回 16 位确定性 vault_protocol_id"
        );

        // 1. 验证 .table 流式读写往返（含紧凑/美化格式、非法 JSON 拒绝）与组合指纹
        let table_payload = serde_json::json!({
            "schema": {
                "format": "sedge-database-schema",
                "schemaVersion": 1,
                "title": "项目台账",
                "icon": "📊",
                "columns": [{ "id": "col_title", "name": "标题", "type": "title" }],
                "views": [{ "id": "view_table", "name": "表格", "type": "table" }]
            },
            "records": [
                { "id": "r1", "values": { "col_title": "第一条记录" } },
                { "id": "r2", "values": { "col_title": "第二条记录" } }
            ]
        });
        fs_vault::write_document_text(
            root,
            "项目台账.table",
            &serde_json::to_string_pretty(&table_payload).unwrap(),
        )
        .expect("write pretty table");
        let read_back = fs_vault::read_document_text(root, "项目台账.table").expect("read table");
        let parsed_back: serde_json::Value =
            serde_json::from_str(&read_back).expect("valid compact table json");
        assert_eq!(parsed_back["schema"]["title"], "项目台账");
        assert_eq!(parsed_back["records"].as_array().unwrap().len(), 2);
        assert!(fs_vault::write_document_text(root, "项目台账.table", "{invalid-json").is_err());

        // 2. 验证超过 16 篇文档的多线程并行索引预处理 + 真实 mtime 快速跳过 + get_document_previews / list_workspace_file_hashes
        let fake_png = BASE64_STANDARD.encode(b"\x89PNG\r\n\x1a\npng-data");
        let asset = assets::save_asset(
            root,
            &SaveAssetRequest {
                file_name: "cover.png".to_string(),
                mime_type: "image/png".to_string(),
                bytes_base64: fake_png,
            },
        )
        .expect("save asset");

        for i in 0..20 {
            let body = if i == 0 {
                format!("# 批量文档 {i}\n\n包含封面图 ![cover](.assets/{})", asset.asset_path)
            } else {
                format!("# 批量文档 {i}\n\n正文关键词 性能优化 第{i}篇")
            };
            fs_vault::create_document(
                root,
                &CreateDocumentRequest {
                    parent_folder_path: "".to_string(),
                    name: format!("批量文档_{i:02}"),
                    content_kind: "markdown".to_string(),
                    initial_content: Some(body),
                },
            )
            .expect("create batch doc");
        }

        let status1 = index_db::sync_workspace_index(root).expect("initial parallel sync");
        assert!(status1.indexed_document_count >= 22);

        // 再次同步应完全命中 (mtime, size) 快速跳过，不会改写 last_indexed_at_ms
        let status2 = index_db::sync_workspace_index(root).expect("fast-skip sync");
        assert_eq!(status1.indexed_document_count, status2.indexed_document_count);
        assert_eq!(status1.last_indexed_at_ms, status2.last_indexed_at_ms);

        // index_single_document 写入真实磁盘 mtime 后，紧接着 sync_workspace_index 也应直接跳过
        fs_vault::write_document_text(
            root,
            "批量文档_01.md",
            "# 批量文档 1\n\n已更新的正文内容 性能优化",
        )
        .expect("update doc 01");
        index_db::index_single_document(root, "批量文档_01.md").expect("index single");
        let status_after_single = index_db::get_index_status(root).expect("status after single");
        let status_after_resync = index_db::sync_workspace_index(root).expect("resync after single");
        assert_eq!(
            status_after_single.last_indexed_at_ms,
            status_after_resync.last_indexed_at_ms,
            "index_single_document 写入真实磁盘 mtime 后，后续 sync 必须直接跳过而非重复写库"
        );

        // 3. 验证 doc_assets 索引查询及旧库缺失 doc_assets_ready 时的平滑回填
        let indexed_refs = index_db::query_asset_references(root)
            .expect("query asset refs")
            .expect("doc_assets should be ready");
        assert_eq!(
            indexed_refs.get(&asset.asset_path),
            Some(&vec!["批量文档_00.md".to_string()])
        );
        let listed_assets = assets::list_assets(root).expect("list assets from index");
        assert_eq!(listed_assets.len(), 1);
        assert!(!listed_assets[0].is_orphan);
        assert_eq!(listed_assets[0].referenced_by, vec!["批量文档_00.md".to_string()]);

        // 模拟旧版 v4 索引库：删除 doc_assets 数据与 doc_assets_ready 标记，验证平滑回填
        index_db::checkpoint_and_close(root);
        {
            let conn = rusqlite::Connection::open(index_db::index_db_path(root)).expect("open db");
            conn.execute_batch(
                "DELETE FROM doc_assets; DELETE FROM index_meta WHERE key = 'doc_assets_ready';",
            )
            .expect("simulate legacy db");
        }
        // 回填前 query_asset_references 返回 None，list_assets 仍能安全回退
        assert!(index_db::query_asset_references(root).expect("legacy query").is_none());
        let fallback_assets = assets::list_assets(root).expect("fallback list assets");
        assert!(!fallback_assets[0].is_orphan);
        // 触发一次 sync_workspace_index 自动平滑回填 doc_assets
        index_db::sync_workspace_index(root).expect("backfill sync");
        let backfilled_refs = index_db::query_asset_references(root)
            .expect("backfilled query")
            .expect("doc_assets ready after backfill");
        assert_eq!(
            backfilled_refs.get(&asset.asset_path),
            Some(&vec!["批量文档_00.md".to_string()])
        );

        // 4. 验证 get_document_previews 与 list_workspace_file_hashes
        let previews = index_db::get_document_previews(
            root,
            &["批量文档_01.md".to_string(), "项目台账.table".to_string()],
        )
        .expect("get previews");
        assert!(previews
            .get("批量文档_01.md")
            .map(|s| s.contains("已更新的正文内容"))
            .unwrap_or(false));
        assert!(previews
            .get("项目台账.table")
            .map(|s| s.contains("第一条记录"))
            .unwrap_or(false));

        let hashes = index_db::list_workspace_file_hashes(root).expect("list hashes");
        let raw_doc01 = fs_vault::read_document_text(root, "批量文档_01.md").expect("read doc01");
        assert_eq!(
            hashes.get("批量文档_01.md").map(String::as_str),
            Some(fs_vault::compute_content_sha256(&raw_doc01).as_str())
        );
        let raw_table = fs_vault::read_document_text(root, "项目台账.table").expect("read table");
        assert_eq!(
            hashes.get("项目台账.table").map(String::as_str),
            Some(fs_vault::compute_content_sha256(&raw_table).as_str())
        );

        // 5. 验证精准增量索引移除与新增（移入回收站 -> 移除索引；还原 -> 恢复索引）
        index_db::remove_indexed_paths(root, &["批量文档_00.md".to_string()])
            .expect("remove indexed path");
        let refs_after_remove = index_db::query_asset_references(root)
            .expect("query refs after remove")
            .expect("ready");
        assert!(!refs_after_remove.contains_key(&asset.asset_path));
        index_db::index_specific_paths(root, &["批量文档_00.md".to_string()])
            .expect("index specific path");
        let refs_after_restore = index_db::query_asset_references(root)
            .expect("query refs after restore")
            .expect("ready");
        assert_eq!(
            refs_after_restore.get(&asset.asset_path),
            Some(&vec!["批量文档_00.md".to_string()])
        );
    }
}
