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
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(BASE64_STANDARD.encode(&png_bytes))
}

#[tauri::command]
pub async fn clipboard_read_text() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut cb =
            arboard::Clipboard::new().map_err(|e| crate::i18n::err_code("CLIPBOARD_INIT_FAILED", e))?;
        match cb.get_text() {
            Ok(text) => Ok(text),
            Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
            Err(e) => Err(crate::i18n::err_code("CLIPBOARD_READ_FAILED", e)),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn clipboard_read_rich() -> Result<ClipboardRichPayload, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut cb =
            arboard::Clipboard::new().map_err(|e| crate::i18n::err_code("CLIPBOARD_INIT_FAILED", e))?;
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
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn clipboard_write_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cb =
            arboard::Clipboard::new().map_err(|e| crate::i18n::err_code("CLIPBOARD_INIT_FAILED", e))?;
        cb.set_text(text)
            .map_err(|e| crate::i18n::err_code("CLIPBOARD_WRITE_FAILED", e))
    })
    .await
    .map_err(|e| e.to_string())?
}
