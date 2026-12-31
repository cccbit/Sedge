use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardRichPayload {
    pub text: Option<String>,
    pub html: Option<String>,
    pub image_png_base64: Option<String>,
    pub file_paths: Option<Vec<String>>,
}

fn encode_rgba_to_png_base64(width: usize, height: usize, rgba: &[u8]) -> Option<String> {
    if width == 0 || height == 0 || rgba.is_empty() {
        return None;
    }
    let mut png_bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width as u32, height as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(BASE64_STANDARD.encode(&png_bytes))
}

#[tauri::command]
pub fn clipboard_read_text() -> Result<String, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("初始化系统剪贴板失败: {e}"))?;
    match cb.get_text() {
        Ok(text) => Ok(text),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(e) => Err(format!("读取系统剪贴板文本失败: {e}")),
    }
}

#[tauri::command]
pub fn clipboard_read_rich() -> Result<ClipboardRichPayload, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("初始化系统剪贴板失败: {e}"))?;
    let text = cb.get_text().ok().filter(|s| !s.is_empty());
    let html = cb.get().html().ok().filter(|s| !s.is_empty());
    let file_paths = cb.get().file_list().ok().and_then(|paths| {
        let valid: Vec<String> = paths
            .into_iter()
            .filter(|p| p.is_file())
            .filter_map(|p| p.to_str().map(|s| s.to_string()))
            .collect();
        if valid.is_empty() {
            None
        } else {
            Some(valid)
        }
    });
    let image_png_base64 = cb
        .get_image()
        .ok()
        .and_then(|img| encode_rgba_to_png_base64(img.width, img.height, &img.bytes));

    Ok(ClipboardRichPayload {
        text,
        html,
        image_png_base64,
        file_paths,
    })
}

#[tauri::command]
pub fn clipboard_write_text(text: String) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("初始化系统剪贴板失败: {e}"))?;
    cb.set_text(text)
        .map_err(|e| format!("写入系统剪贴板失败: {e}"))
}
