//! Commands of the Documentation view.

use dcosmos_docs::library::{
    list_library, read_library_doc, read_library_image, resolve_doc, search_library, DocLibrary, LibraryDoc,
    LibraryHit,
};
use std::path::Path;
use std::process::Command;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_documentation(repo_path: String) -> Result<DocLibrary, String> {
    blocking(move || list_library(Path::new(&repo_path))).await
}

#[tauri::command]
pub async fn read_documentation(repo_path: String, doc_rel_path: String) -> Result<LibraryDoc, String> {
    blocking(move || read_library_doc(Path::new(&repo_path), &doc_rel_path)).await?
}

/// Returns the first candidate that exists, because sites keep images in different folders.
#[tauri::command]
pub async fn read_documentation_image(repo_path: String, candidates: Vec<String>) -> Result<String, String> {
    blocking(move || read_library_image(Path::new(&repo_path), &candidates)).await?
}

#[tauri::command]
pub async fn search_documentation(repo_path: String, query: String) -> Result<Vec<LibraryHit>, String> {
    blocking(move || search_library(Path::new(&repo_path), &query, 60)).await
}

/// Opens a PDF or Office document in the user's own app for it. Other files are refused.
#[tauri::command]
pub async fn open_documentation_file(repo_path: String, doc_rel_path: String) -> Result<(), String> {
    let (path, format) = resolve_doc(Path::new(&repo_path), &doc_rel_path)?;
    if !format.is_binary() {
        return Err("Only PDF and Office documents open in another app".into());
    }
    let path = path.to_string_lossy();
    open_with_system(path.strip_prefix(r"\\?\").unwrap_or(&path))
}

/// Opens a link from a document in the browser. Only web and mail links are allowed.
#[tauri::command]
pub async fn open_documentation_link(url: String) -> Result<(), String> {
    if !is_web_link(&url) {
        return Err("Only web and mail links can be opened".into());
    }
    open_with_system(&url)
}

fn is_web_link(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    ["https://", "http://", "mailto:"].iter().any(|s| low.starts_with(s))
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || matches!(c, '"' | '<' | '>' | '\\'))
}

fn open_with_system(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    let mut cmd = {
        // No shell is involved, so nothing in the target can run as a command.
        let mut c = Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    #[cfg(all(not(windows), not(target_os = "macos")))]
    let mut cmd = Command::new("xdg-open");
    cmd.arg(target).spawn().map(|_| ()).map_err(|e| format!("Could not open {target}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::is_web_link;

    #[test]
    fn only_web_and_mail_links_open() {
        assert!(is_web_link("https://example.com/a?b=c&d=e"));
        assert!(is_web_link("MAILTO:team@example.com"));
        for bad in ["file:///c:/x.exe", "javascript:alert(1)", "c:\\x.bat", "https://a.b/\" calc", "ms-settings:"] {
            assert!(!is_web_link(bad), "{bad}");
        }
    }
}
