use crate::ExportedFilesState;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{Manager, State};
#[cfg(target_os = "windows")]
use tauri::{WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

const PRINT_WORKER_LABEL: &str = "sedge-print-worker";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PrintOptions {
    /// "portrait" | "landscape"
    pub orientation: Option<String>,
    /// 纸张宽度（英寸），例如 A4 = 8.27，Letter = 8.5
    pub page_width: Option<f64>,
    /// 纸张高度（英寸），例如 A4 = 11.69，Letter = 11.0
    pub page_height: Option<f64>,
    /// 缩放比例（0.1 ~ 2.0，默认 1.0）
    pub scale_factor: Option<f64>,
    /// 页边距（英寸）
    pub margin_top: Option<f64>,
    pub margin_bottom: Option<f64>,
    pub margin_left: Option<f64>,
    pub margin_right: Option<f64>,
    /// 页码范围，例如 "1-5, 8, 11-13"（留空表示全部页面）
    pub page_ranges: Option<String>,
    /// 是否打印背景色/背景图（默认 true）
    pub should_print_backgrounds: Option<bool>,
    /// 是否打印页眉页脚（默认 false）
    pub should_print_header_and_footer: Option<bool>,
    /// 目标打印机名称（仅用于直接打印到系统打印机）
    pub printer_name: Option<String>,
}

#[cfg(target_os = "windows")]
fn enumerate_windows_printers() -> Result<Vec<PrinterInfo>, String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    const PRINTER_ENUM_LOCAL: u32 = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x0000_0004;

    #[repr(C)]
    struct PrinterInfo4W {
        p_printer_name: *mut u16,
        p_server_name: *mut u16,
        attributes: u32,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn EnumPrintersW(
            flags: u32,
            name: *const u16,
            level: u32,
            p_printer_enum: *mut u8,
            cb_buf: u32,
            pcb_needed: *mut u32,
            pc_returned: *mut u32,
        ) -> i32;
        fn GetDefaultPrinterW(psz_buffer: *mut u16, pcch_buffer: *mut u32) -> i32;
    }

    unsafe fn wide_ptr_to_string(ptr: *const u16) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        let mut len = 0usize;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        if len == 0 {
            return None;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        Some(OsString::from_wide(slice).to_string_lossy().into_owned())
    }

    let default_name: Option<String> = unsafe {
        let mut needed: u32 = 0;
        let _ = GetDefaultPrinterW(std::ptr::null_mut(), &mut needed);
        if needed > 0 {
            let mut buf = vec![0u16; needed as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut needed) != 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                if end > 0 {
                    Some(OsString::from_wide(&buf[..end]).to_string_lossy().into_owned())
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        }
    };

    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let mut needed: u32 = 0;
    let mut returned: u32 = 0;
    unsafe {
        let _ = EnumPrintersW(
            flags,
            std::ptr::null(),
            4,
            std::ptr::null_mut(),
            0,
            &mut needed,
            &mut returned,
        );
    }
    if needed == 0 {
        return Ok(Vec::new());
    }

    let mut buffer = vec![0u8; needed as usize];
    let ok = unsafe {
        EnumPrintersW(
            flags,
            std::ptr::null(),
            4,
            buffer.as_mut_ptr(),
            needed,
            &mut needed,
            &mut returned,
        )
    };
    if ok == 0 {
        return Ok(Vec::new());
    }

    let mut seen = std::collections::HashSet::<String>::new();
    let mut printers = Vec::<PrinterInfo>::with_capacity(returned as usize);
    let entries = buffer.as_ptr() as *const PrinterInfo4W;

    for i in 0..(returned as usize) {
        let entry = unsafe { &*entries.add(i) };
        if let Some(name) = unsafe { wide_ptr_to_string(entry.p_printer_name) } {
            let trimmed = name.trim().to_string();
            if trimmed.is_empty() || !seen.insert(trimmed.to_lowercase()) {
                continue;
            }
            let is_default = default_name
                .as_deref()
                .map(|d| d.eq_ignore_ascii_case(&trimmed))
                .unwrap_or(false);
            printers.push(PrinterInfo {
                name: trimmed,
                is_default,
            });
        }
    }

    printers.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(printers)
}

#[cfg(not(target_os = "windows"))]
fn enumerate_unix_printers() -> Result<Vec<PrinterInfo>, String> {
    use std::process::Command;

    let default_name = Command::new("lpstat")
        .arg("-d")
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .and_then(|text| {
            text.split(':')
                .nth(1)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });

    let list_out = match Command::new("lpstat").arg("-a").output() {
        Ok(out) => String::from_utf8_lossy(&out.stdout).into_owned(),
        Err(_) => return Ok(Vec::new()),
    };

    let mut printers = Vec::new();
    for line in list_out.lines() {
        if let Some(name) = line.split_whitespace().next() {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let is_default = default_name
                .as_deref()
                .map(|d| d == trimmed)
                .unwrap_or(false);
            printers.push(PrinterInfo {
                name: trimmed.to_string(),
                is_default,
            });
        }
    }

    printers.sort_by(|a, b| {
        b.is_default
            .cmp(&a.is_default)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(printers)
}

#[tauri::command]
pub async fn list_system_printers() -> Result<Vec<PrinterInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            return enumerate_windows_printers();
        }
        #[cfg(not(target_os = "windows"))]
        {
            return enumerate_unix_printers();
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
unsafe fn build_webview2_print_settings(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    options: &PrintOptions,
) -> Result<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2PrintSettings, String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2PrintSettings2, ICoreWebView2_2,
        COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::pwstr_from_str;
    use windows_core::Interface;

    let core2: ICoreWebView2_2 = core
        .cast()
        .map_err(|e| format!("获取 ICoreWebView2_2 失败: {e}"))?;
    let env = core2
        .Environment()
        .map_err(|e| format!("获取 WebView2 环境失败: {e}"))?;
    let env6: ICoreWebView2Environment6 = env
        .cast()
        .map_err(|e| format!("当前 WebView2 版本不支持打印参数配置: {e}"))?;
    let settings = env6
        .CreatePrintSettings()
        .map_err(|e| format!("创建打印参数失败: {e}"))?;

    let orientation = match options.orientation.as_deref() {
        Some("landscape") => COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE,
        _ => COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    let _ = settings.SetOrientation(orientation);

    if let Some(w) = options.page_width.filter(|v| v.is_finite() && *v > 1.0) {
        let _ = settings.SetPageWidth(w);
    }
    if let Some(h) = options.page_height.filter(|v| v.is_finite() && *v > 1.0) {
        let _ = settings.SetPageHeight(h);
    }
    if let Some(scale) = options.scale_factor.filter(|v| v.is_finite()) {
        let _ = settings.SetScaleFactor(scale.clamp(0.1, 2.0));
    }
    if let Some(m) = options.margin_top.filter(|v| v.is_finite() && *v >= 0.0) {
        let _ = settings.SetMarginTop(m);
    }
    if let Some(m) = options.margin_bottom.filter(|v| v.is_finite() && *v >= 0.0) {
        let _ = settings.SetMarginBottom(m);
    }
    if let Some(m) = options.margin_left.filter(|v| v.is_finite() && *v >= 0.0) {
        let _ = settings.SetMarginLeft(m);
    }
    if let Some(m) = options.margin_right.filter(|v| v.is_finite() && *v >= 0.0) {
        let _ = settings.SetMarginRight(m);
    }

    let _ = settings.SetShouldPrintBackgrounds(options.should_print_backgrounds.unwrap_or(true));
    let _ = settings.SetShouldPrintHeaderAndFooter(
        options.should_print_header_and_footer.unwrap_or(false),
    );

    if let Ok(settings2) = settings.cast::<ICoreWebView2PrintSettings2>() {
        if let Some(ranges) = options
            .page_ranges
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let ranges_w = pwstr_from_str(ranges);
            settings2
                .SetPageRanges(ranges_w)
                .map_err(|_| format!("页码范围格式无效：{ranges}"))?;
        }
        if let Some(printer) = options
            .printer_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let printer_w = pwstr_from_str(printer);
            let _ = settings2.SetPrinterName(printer_w);
        }
    }

    Ok(settings)
}

#[cfg(target_os = "windows")]
async fn print_webview_to_pdf_file(
    window: &tauri::WebviewWindow,
    target_path: &str,
    options: Option<PrintOptions>,
) -> Result<(), String> {
    let target_buf = PathBuf::from(target_path);
    if let Some(parent) = target_buf.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
        }
    }

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let target_for_wv = target_path.to_string();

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
                    let _ = tx.send(Err(format!("当前 WebView2 版本不支持导出 PDF: {e}")));
                    return;
                }
            };

            let print_settings = match options.as_ref() {
                Some(opts) => match build_webview2_print_settings(&core, opts) {
                    Ok(s) => Some(s),
                    Err(err) => {
                        let _ = tx.send(Err(err));
                        return;
                    }
                },
                None => None,
            };

            let tx_cb = tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(
                move |error_code, is_successful| {
                    if error_code.is_ok() && is_successful {
                        let _ = tx_cb.send(Ok(()));
                    } else {
                        let _ = tx_cb.send(Err(format!(
                            "生成 PDF 失败 (HRESULT: {:?}, ok: {})",
                            error_code, is_successful
                        )));
                    }
                    Ok(())
                },
            ));

            let path_wstr = pwstr_from_str(&target_for_wv);
            let result = match print_settings.as_ref() {
                Some(s) => core7.PrintToPdf(path_wstr, s, &handler),
                None => core7.PrintToPdf(path_wstr, None, &handler),
            };
            if let Err(e) = result {
                let _ = tx.send(Err(format!("调用 PrintToPdf 失败: {e}")));
            }
        })
        .map_err(|e| format!("访问 WebView 失败: {e}"))?;

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(60))
            .map_err(|_| "生成 PDF 超时，请重试".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?;

    outcome
}

#[cfg(target_os = "windows")]
fn ensure_print_worker_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window(PRINT_WORKER_LABEL) {
        return Ok(existing);
    }
    WebviewWindowBuilder::new(
        app,
        PRINT_WORKER_LABEL,
        WebviewUrl::App("print-frame.html".into()),
    )
    .title("Sedge Print Worker")
    .inner_size(960.0, 1280.0)
    .visible(false)
    .skip_taskbar(true)
    .decorations(false)
    .focused(false)
    .build()
    .map_err(|e| format!("创建离屏打印窗口失败: {e}"))
}

#[cfg(target_os = "windows")]
async fn eval_webview2_script(
    window: &tauri::WebviewWindow,
    script: String,
) -> Result<String, String> {
    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    window
        .with_webview(move |webview| unsafe {
            use webview2_com::pwstr_from_str;
            use webview2_com::ExecuteScriptCompletedHandler;

            let core = match webview.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    let _ = tx.send(Err(format!("获取 WebView2 实例失败: {e}")));
                    return;
                }
            };
            let tx_cb = tx.clone();
            let handler = ExecuteScriptCompletedHandler::create(Box::new(
                move |error_code, result_json| {
                    if error_code.is_ok() {
                        let _ = tx_cb.send(Ok(result_json));
                    } else {
                        let _ = tx_cb.send(Err(format!("执行离屏脚本失败: {:?}", error_code)));
                    }
                    Ok(())
                },
            ));
            let script_w = pwstr_from_str(&script);
            if let Err(e) = core.ExecuteScript(script_w, &handler) {
                let _ = tx.send(Err(format!("调用 ExecuteScript 失败: {e}")));
            }
        })
        .map_err(|e| format!("访问离屏 WebView 失败: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(10))
            .map_err(|_| "离屏打印窗口脚本执行超时".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 在隐藏的离屏 WebView 中准备待打印文档，彻底避免主窗口在 PrintToPdf 时发生白屏闪烁
#[tauri::command]
pub async fn prepare_print_worker_content(
    app: tauri::AppHandle,
    title: String,
    css: String,
    body_html: String,
    stylesheet_hrefs: Vec<String>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let worker = ensure_print_worker_window(&app)?;

        // 等待 print-frame.html 完成初始加载
        let mut dom_ready = false;
        for _ in 0..80 {
            let check = eval_webview2_script(
                &worker,
                "Boolean(document.readyState === 'complete' && document.getElementById('sedge-print-root'))".to_string(),
            )
            .await;
            if matches!(check.as_deref(), Ok("true")) {
                dom_ready = true;
                break;
            }
            let _ = tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(40));
            })
            .await;
        }
        if !dom_ready {
            return Err("离屏打印容器初始化超时".to_string());
        }

        let title_json = serde_json::to_string(&title).map_err(|e| e.to_string())?;
        let css_json = serde_json::to_string(&css).map_err(|e| e.to_string())?;
        let body_json = serde_json::to_string(&body_html).map_err(|e| e.to_string())?;
        let hrefs_json = serde_json::to_string(&stylesheet_hrefs).map_err(|e| e.to_string())?;

        let inject_script = format!(
            r#"(() => {{
                document.documentElement.setAttribute('data-sedge-printing', 'true');
                document.title = {title_json};
                const head = document.head;
                head.querySelectorAll('link[data-sedge-print-sheet]').forEach((n) => n.remove());
                const hrefs = {hrefs_json};
                for (const href of hrefs) {{
                    if (!href) continue;
                    const link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.href = href;
                    link.setAttribute('data-sedge-print-sheet', '1');
                    head.appendChild(link);
                }}
                let styleEl = document.getElementById('sedge-print-style');
                if (!styleEl) {{
                    styleEl = document.createElement('style');
                    styleEl.id = 'sedge-print-style';
                    head.appendChild(styleEl);
                }}
                styleEl.textContent = {css_json};
                let root = document.getElementById('sedge-print-root');
                if (!root) {{
                    root = document.createElement('div');
                    root.id = 'sedge-print-root';
                    document.body.appendChild(root);
                }}
                root.innerHTML = {body_json};
                return true;
            }})()"#
        );

        let _ = eval_webview2_script(&worker, inject_script).await?;

        // 等待内嵌图片加载完成
        for _ in 0..75 {
            let done = eval_webview2_script(
                &worker,
                "Array.from(document.images).every((img) => img.complete)".to_string(),
            )
            .await;
            if matches!(done.as_deref(), Ok("true")) {
                break;
            }
            let _ = tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(40));
            })
            .await;
        }

        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, title, css, body_html, stylesheet_hrefs);
        Ok(())
    }
}

/// 关闭并销毁离屏打印窗口，释放内存并避免阻塞应用退出
#[tauri::command]
pub fn close_print_worker(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(worker) = app.get_webview_window(PRINT_WORKER_LABEL) {
        let _ = worker.destroy();
    }
    Ok(())
}

/// 生成当前打印隔离层的真实 PDF 预览字节流（Base64 编码），用于前端 pdfjs-dist 实时预览
#[tauri::command]
pub async fn render_print_preview_pdf(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    options: PrintOptions,
) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let target_window = app
            .get_webview_window(PRINT_WORKER_LABEL)
            .unwrap_or(window);
        let temp_path = std::env::temp_dir().join(format!("sedge-print-preview-{}.pdf", Uuid::new_v4()));
        let temp_str = temp_path.to_string_lossy().into_owned();
        let res = print_webview_to_pdf_file(&target_window, &temp_str, Some(options)).await;
        if let Err(err) = res {
            let _ = std::fs::remove_file(&temp_path);
            return Err(err);
        }
        return tauri::async_runtime::spawn_blocking(move || {
            let bytes = std::fs::read(&temp_path).map_err(|e| format!("读取预览 PDF 失败: {e}"));
            let _ = std::fs::remove_file(&temp_path);
            let bytes = bytes?;
            Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
        })
        .await
        .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, window, options);
        Err("UNSUPPORTED_PLATFORM_PDF".to_string())
    }
}

/// 带完整打印参数导出当前打印隔离层为 PDF 文件
#[tauri::command]
pub async fn export_current_page_to_pdf_with_options(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    exported_state: State<'_, ExportedFilesState>,
    target_path: String,
    options: Option<PrintOptions>,
) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let target_window = app
            .get_webview_window(PRINT_WORKER_LABEL)
            .unwrap_or(window);
        print_webview_to_pdf_file(&target_window, &target_path, options).await?;
        exported_state.register(Path::new(&target_path));
        return Ok(target_path);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, window, exported_state, target_path, options);
        Err("UNSUPPORTED_PLATFORM_PDF".to_string())
    }
}

/// 使用指定系统打印机与参数直接打印当前打印隔离层
#[tauri::command]
pub async fn print_current_page_to_printer(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    options: PrintOptions,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let target_window = app
            .get_webview_window(PRINT_WORKER_LABEL)
            .unwrap_or(window);
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();

        target_window
            .with_webview(move |webview| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_16, COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE,
                    COREWEBVIEW2_PRINT_STATUS_SUCCEEDED,
                };
                use webview2_com::PrintCompletedHandler;
                use windows_core::Interface;

                let core = match webview.controller().CoreWebView2() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("获取 WebView2 实例失败: {e}")));
                        return;
                    }
                };
                let core16: ICoreWebView2_16 = match core.cast() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("当前 WebView2 版本不支持指定打印机打印: {e}")));
                        return;
                    }
                };

                let settings = match build_webview2_print_settings(&core, &options) {
                    Ok(s) => s,
                    Err(err) => {
                        let _ = tx.send(Err(err));
                        return;
                    }
                };

                let tx_cb = tx.clone();
                let handler = PrintCompletedHandler::create(Box::new(
                    move |error_code, print_status| {
                        if error_code.is_ok() && print_status == COREWEBVIEW2_PRINT_STATUS_SUCCEEDED {
                            let _ = tx_cb.send(Ok(()));
                        } else if print_status == COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE {
                            let _ = tx_cb.send(Err("所选打印机不可用或处于脱机状态，请检查连接后重试".to_string()));
                        } else {
                            let _ = tx_cb.send(Err(format!(
                                "打印失败 (HRESULT: {:?}, status: {:?})",
                                error_code, print_status
                            )));
                        }
                        Ok(())
                    },
                ));

                if let Err(e) = core16.Print(&settings, &handler) {
                    let _ = tx.send(Err(format!("调用打印接口失败: {e}")));
                }
            })
            .map_err(|e| format!("访问 WebView 失败: {e}"))?;

        let outcome = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(120))
                .map_err(|_| "打印等待超时".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?;

        return outcome;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, options);
        window.print().map_err(|e| format!("调用系统打印失败: {e}"))
    }
}

/// 调出系统原生打印对话框（Windows 11 现代打印窗口 / macOS / Linux 系统打印窗口）
#[tauri::command]
pub async fn show_system_print_dialog(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        window
            .with_webview(move |webview| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_16, COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM,
                };
                use windows_core::Interface;

                let core = match webview.controller().CoreWebView2() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("获取 WebView2 实例失败: {e}")));
                        return;
                    }
                };
                let core16: ICoreWebView2_16 = match core.cast() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tx.send(Err(format!("当前 WebView2 版本不支持系统打印对话框: {e}")));
                        return;
                    }
                };
                match core16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM) {
                    Ok(()) => {
                        let _ = tx.send(Ok(()));
                    }
                    Err(e) => {
                        let _ = tx.send(Err(format!("打开系统打印对话框失败: {e}")));
                    }
                }
            })
            .map_err(|e| format!("访问 WebView 失败: {e}"))?;

        return tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(5))
                .map_err(|_| "打开系统打印对话框超时".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        window.print().map_err(|e| format!("打开系统打印对话框失败: {e}"))
    }
}
