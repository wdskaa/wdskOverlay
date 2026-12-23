//! Safe local file reader for native Tauri v2 Drag & Drop attachments.
//! Validates file count & size limits, detects MIME type via magic bytes + extension,
//! and encodes payloads to standard Base64 without external crate dependencies.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const MAX_ATTACHMENTS_PER_PROMPT: usize = 5;
pub const MAX_SINGLE_FILE_BYTES: u64 = 20 * 1024 * 1024; // 20 MiB
pub const MAX_TOTAL_BYTES: u64 = 35 * 1024 * 1024; // 35 MiB

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileAttachment {
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    pub data_base64: String,
}

pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    let mut chunks = input.chunks_exact(3);
    for c in &mut chunks {
        let n = ((c[0] as u32) << 16) | ((c[1] as u32) << 8) | (c[2] as u32);
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push(TABLE[(n & 0x3f) as usize] as char);
    }
    let rem = chunks.remainder();
    match rem.len() {
        1 => {
            let n = (rem[0] as u32) << 16;
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push('=');
            out.push('=');
        }
        2 => {
            let n = ((rem[0] as u32) << 16) | ((rem[1] as u32) << 8);
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
            out.push('=');
        }
        _ => {}
    }
    out
}

pub fn detect_mime(path: &Path, header: &[u8]) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    // Magic-byte detection for common binary formats
    if header.len() >= 8 && header[0..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        return "image/png";
    }
    if header.len() >= 3 && header[0..3] == [0xFF, 0xD8, 0xFF] {
        return "image/jpeg";
    }
    if header.len() >= 6 && (&header[0..6] == b"GIF87a" || &header[0..6] == b"GIF89a") {
        return "image/gif";
    }
    if header.len() >= 12 && &header[0..4] == b"RIFF" && &header[8..12] == b"WEBP" {
        return "image/webp";
    }
    if header.len() >= 5 && &header[0..5] == b"%PDF-" {
        return "application/pdf";
    }
    if header.len() >= 4 && header[0..4] == [0x50, 0x4B, 0x03, 0x04] {
        return match ext.as_str() {
            "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            _ => "application/zip",
        };
    }

    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "json" => "application/json",
        "xml" => "application/xml",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "js" | "mjs" | "cjs" => "text/javascript",
        "ts" | "tsx" => "text/typescript",
        "md" | "markdown" => "text/markdown",
        "txt" | "log" | "rs" | "py" | "go" | "java" | "kt" | "c" | "h" | "cpp" | "hpp" | "cs"
        | "rb" | "php" | "sh" | "ps1" | "bat" | "yaml" | "yml" | "toml" | "ini" | "sql" | "env" => {
            "text/plain"
        }
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

pub fn read_files_from_paths(paths: &[String]) -> Result<Vec<FileAttachment>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    if paths.len() > MAX_ATTACHMENTS_PER_PROMPT {
        return Err(format!(
            "Можно прикрепить не более {MAX_ATTACHMENTS_PER_PROMPT} файлов за раз"
        ));
    }

    let mut total_bytes: u64 = 0;
    let mut out = Vec::with_capacity(paths.len());

    for raw in paths {
        let path = Path::new(raw);
        let meta = fs::metadata(path)
            .map_err(|e| format!("Не удалось открыть файл '{}': {e}", path.display()))?;

        if !meta.is_file() {
            return Err(format!(
                "Папки не поддерживаются: '{}'",
                path.file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(raw.as_str())
            ));
        }

        let size = meta.len();
        if size > MAX_SINGLE_FILE_BYTES {
            let mb = (size as f64) / (1024.0 * 1024.0);
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(raw.as_str());
            return Err(format!("Файл '{name}' слишком большой ({mb:.1} МБ, лимит 20 МБ)"));
        }

        total_bytes = total_bytes.saturating_add(size);
        if total_bytes > MAX_TOTAL_BYTES {
            return Err("Суммарный размер файлов превышает лимит 35 МБ".to_string());
        }

        let bytes = fs::read(path)
            .map_err(|e| format!("Ошибка чтения файла '{}': {e}", path.display()))?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        let mime_type = detect_mime(path, &bytes).to_string();
        let data_base64 = encode_base64(&bytes);

        out.push(FileAttachment {
            name,
            mime_type,
            size,
            data_base64,
        });
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_base64_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foob"), "Zm9vYg==");
        assert_eq!(encode_base64(b"fooba"), "Zm9vYmE=");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn detects_mime_from_magic_and_extension() {
        assert_eq!(
            detect_mime(Path::new("img.bin"), &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
            "image/png"
        );
        assert_eq!(detect_mime(Path::new("a.jpg"), &[0xFF, 0xD8, 0xFF, 0xE0]), "image/jpeg");
        assert_eq!(detect_mime(Path::new("doc.pdf"), b"%PDF-1.7"), "application/pdf");
        assert_eq!(
            detect_mime(Path::new("report.docx"), &[0x50, 0x4B, 0x03, 0x04]),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        );
        assert_eq!(detect_mime(Path::new("main.rs"), b"fn main() {}"), "text/plain");
        assert_eq!(detect_mime(Path::new("data.unknown"), b"abc"), "application/octet-stream");
    }

    #[test]
    fn rejects_more_than_five_files() {
        let paths: Vec<String> = (0..6).map(|i| format!("file_{i}.txt")).collect();
        let err = read_files_from_paths(&paths).unwrap_err();
        assert!(err.contains("5"));
    }
}
