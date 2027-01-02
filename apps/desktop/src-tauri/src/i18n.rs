use std::fmt::Display;
use std::io;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppLocale {
    ZhCn,
    EnUs,
}

pub fn detect_system_locale() -> AppLocale {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(key) {
            let lower = val.trim().to_ascii_lowercase();
            if lower.starts_with("en") {
                return AppLocale::EnUs;
            }
            if lower.starts_with("zh") {
                return AppLocale::ZhCn;
            }
        }
    }
    AppLocale::ZhCn
}

pub fn normalize_locale_pref(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if lower == "en" || lower.starts_with("en-") || lower == "pseudo" {
        "en-US".to_string()
    } else if lower == "zh" || lower.starts_with("zh-") {
        "zh-CN".to_string()
    } else {
        "system".to_string()
    }
}

pub fn resolve_locale(pref: &str) -> AppLocale {
    let lower = pref.trim().to_ascii_lowercase();
    if lower == "en" || lower.starts_with("en-") || lower == "pseudo" {
        AppLocale::EnUs
    } else if lower == "zh" || lower.starts_with("zh-") {
        AppLocale::ZhCn
    } else {
        detect_system_locale()
    }
}

pub fn tray_show(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "显示主窗口",
        AppLocale::EnUs => "Show Window",
    }
}

pub fn tray_quit(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "退出 Sedge",
        AppLocale::EnUs => "Quit Sedge",
    }
}

pub fn dialog_pick_assets_title(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "选择要导入工作空间的图片、视频或文件",
        AppLocale::EnUs => "Select images, videos, or files to import",
    }
}

pub fn dialog_filter_all(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "所有文件",
        AppLocale::EnUs => "All Files",
    }
}

pub fn dialog_filter_images(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "图片",
        AppLocale::EnUs => "Images",
    }
}

pub fn dialog_filter_videos(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "视频",
        AppLocale::EnUs => "Videos",
    }
}

pub fn dialog_filter_docs(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "文档与压缩包",
        AppLocale::EnUs => "Documents & Archives",
    }
}

/// 构造结构化后端错误码字符串：`[SEDGE_ERR:CODE]`
pub fn err_code_only(code: &str) -> String {
    format!("[SEDGE_ERR:{}]", code)
}

/// 构造带上下文细节的结构化后端错误码字符串：`[SEDGE_ERR:CODE] detail`
pub fn err_code(code: &str, detail: impl Display) -> String {
    format!("[SEDGE_ERR:{}] {}", code, detail)
}

/// 判断错误字符串是否属于指定结构化错误码
pub fn is_err_code(err: &str, code: &str) -> bool {
    let prefix = format!("[SEDGE_ERR:{}]", code);
    err.starts_with(&prefix)
}

/// 将标准 I/O 错误归类为稳定错误码，供前端按当前语言展示，杜绝中文子串匹配
pub fn map_io_err(fallback_code: &str, err: io::Error) -> String {
    match err.kind() {
        io::ErrorKind::PermissionDenied => return err_code("PERMISSION_DENIED", err),
        io::ErrorKind::NotFound => return err_code("NOT_FOUND", err),
        _ => {}
    }
    if let Some(os_code) = err.raw_os_error() {
        #[cfg(target_os = "windows")]
        match os_code {
            39 | 112 => return err_code("DISK_FULL", err),
            32 | 33 => return err_code("FILE_BUSY", err),
            _ => {}
        }
        #[cfg(not(target_os = "windows"))]
        if os_code == 28 {
            return err_code("DISK_FULL", err);
        }
    }
    err_code(fallback_code, err)
}
