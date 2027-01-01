//! Finds, reads and searches every document in a project for the Documentation view.
//!
//! The project is untrusted: a path is only read when it is inside the project and is a document.

use base64::Engine;
use dcosmos_core::normalize_rel_path;
use ignore::WalkBuilder;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const MAX_DOCS: usize = 5000;
const MAX_DOC_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ASSET_BYTES: u64 = 12 * 1024 * 1024;
/// Titles and front matter are at the top of a file.
const HEAD_BYTES: u64 = 16 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocFormat {
    Markdown,
    Mdx,
    Astro,
    Html,
    Rst,
    Asciidoc,
    Org,
    Notebook,
    ApiSpec,
    Text,
    Pdf,
    Office,
}

impl DocFormat {
    /// PDF and Office files are listed, and opened by the app the user has for them.
    pub fn is_binary(self) -> bool {
        matches!(self, DocFormat::Pdf | DocFormat::Office)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    pub rel_path: String,
    pub title: String,
    pub description: Option<String>,
    pub format: DocFormat,
    /// Position set by the document, such as Starlight `sidebar.order` or Docusaurus `sidebar_position`.
    pub order: Option<f64>,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocLibrary {
    pub entries: Vec<LibraryEntry>,
    /// The project has more documents than are listed.
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryDoc {
    pub rel_path: String,
    pub format: DocFormat,
    pub content: String,
    pub truncated: bool,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHit {
    pub rel_path: String,
    pub title: String,
    pub format: DocFormat,
    pub match_count: u32,
    pub snippets: Vec<String>,
}

fn is_docs_dir(name: &str) -> bool {
    matches!(
        name,
        "docs" | "doc" | "documentation" | "wiki" | "guide" | "guides" | "manual" | "handbook" | "adr" | "adrs"
            | "rfc" | "rfcs" | "runbooks" | "tutorials"
    )
}

/// The format of a path, or `None` when it is not documentation.
pub fn doc_format(rel_path: &str) -> Option<DocFormat> {
    let lower = rel_path.replace('\\', "/").to_ascii_lowercase();
    let (dir, name) = lower.rsplit_once('/').unwrap_or(("", &lower));
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, e),
        _ => (name, ""),
    };
    let segments: Vec<&str> = dir.split('/').filter(|s| !s.is_empty()).collect();
    let in_docs = segments.iter().any(|s| is_docs_dir(s));
    let known_name = matches!(
        stem,
        "readme" | "license" | "licence" | "copying" | "changelog" | "changes" | "history" | "contributing"
            | "authors" | "notice" | "security" | "install" | "news" | "code_of_conduct" | "support" | "governance"
    );
    match ext {
        "md" | "markdown" | "mdown" | "mkd" | "mdc" | "qmd" | "rmd" => Some(DocFormat::Markdown),
        "mdx" => Some(DocFormat::Mdx),
        "rst" => Some(DocFormat::Rst),
        "adoc" | "asciidoc" => Some(DocFormat::Asciidoc),
        "org" => Some(DocFormat::Org),
        "ipynb" => Some(DocFormat::Notebook),
        "astro" => {
            let is_part = segments.iter().any(|s| matches!(*s, "components" | "layouts"));
            let is_page = format!("/{dir}/").contains("/src/pages/") || format!("/{dir}/").contains("/src/content/");
            ((in_docs || is_page) && !is_part).then_some(DocFormat::Astro)
        }
        "html" | "htm" => in_docs.then_some(DocFormat::Html),
        "pdf" => (in_docs || segments.is_empty()).then_some(DocFormat::Pdf),
        "docx" | "doc" | "pptx" | "odt" => (in_docs || segments.is_empty()).then_some(DocFormat::Office),
        "txt" | "text" => {
            let is_config = matches!(stem, "requirements" | "robots" | "cmakelists" | "llms-full") || stem.starts_with("requirements");
            ((in_docs && !is_config) || known_name || stem == "llms").then_some(DocFormat::Text)
        }
        "tex" | "textile" | "rdoc" | "pod" | "mediawiki" => (in_docs || known_name).then_some(DocFormat::Text),
        "yaml" | "yml" | "json" => ["openapi", "swagger", "asyncapi"]
            .iter()
            .any(|p| stem.starts_with(p))
            .then_some(DocFormat::ApiSpec),
        "" => known_name.then_some(DocFormat::Text),
        _ => None,
    }
}

fn skip_dir(path: &Path, name: &str) -> bool {
    if matches!(
        name,
        ".git" | ".dcosmos" | "node_modules" | ".astro" | ".next" | ".nuxt" | ".svelte-kit" | ".docusaurus"
            | ".vitepress" | ".venv" | "venv" | "__pycache__" | "site-packages" | "vendor" | "_site" | "_build"
            | "coverage" | "pods" | "Pods" | ".gradle"
    ) {
        return true;
    }
    // `docs/build` is output, but `docs/guides/build` can be a chapter.
    matches!(name, "target" | "dist" | "build")
        && !path.ancestors().skip(2).any(|a| {
            a.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(is_docs_dir)
        })
}

fn doc_paths(root: &Path) -> (Vec<(String, PathBuf, DocFormat)>, bool) {
    let base = root.to_path_buf();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .filter_entry(move |entry| {
            entry.depth() == 0
                || !entry.file_type().is_some_and(|ft| ft.is_dir())
                || !entry.file_name().to_str().is_some_and(|name| {
                    skip_dir(entry.path().strip_prefix(&base).unwrap_or(entry.path()), name)
                })
        })
        .build();
    let mut out = Vec::new();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let Ok(rel) = entry.path().strip_prefix(root) else {
            continue;
        };
        let rel = normalize_rel_path(&rel.to_string_lossy());
        if let Some(format) = doc_format(&rel) {
            if out.len() == MAX_DOCS {
                return (out, true);
            }
            out.push((rel, entry.path().to_path_buf(), format));
        }
    }
    (out, false)
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

/// Windows tools also write UTF-16; anything else that is not UTF-8 keeps its readable parts.
fn decode(bytes: &[u8]) -> String {
    let utf16 = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = rest.chunks_exact(2).map(|c| unit([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

fn read_up_to(path: &Path, limit: u64) -> std::io::Result<String> {
    let mut bytes = Vec::new();
    fs::File::open(path)?.take(limit).read_to_end(&mut bytes)?;
    Ok(decode(&bytes))
}

/// Lists every document of a project. Front matter and titles are read, the rest of the text is not.
pub fn list_library(root: &Path) -> DocLibrary {
    let (paths, truncated) = doc_paths(root);
    let mut entries: Vec<LibraryEntry> = paths
        .into_iter()
        .filter_map(|(rel_path, abs, format)| {
            let meta = fs::metadata(&abs).ok()?;
            // A notebook is JSON, which cannot be read in part.
            let limit = if format == DocFormat::Notebook { MAX_DOC_BYTES } else { HEAD_BYTES };
            let head = if format.is_binary() { String::new() } else { read_up_to(&abs, limit).ok()? };
            let info = read_head(&rel_path, format, &head);
            Some(LibraryEntry {
                rel_path,
                title: info.title,
                description: info.description,
                format,
                order: info.order,
                size_bytes: meta.len(),
                modified_ms: modified_ms(&meta),
            })
        })
        .collect();
    entries.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    DocLibrary { entries, truncated }
}

/// Resolves a path that came from the page, and refuses anything outside the project.
fn resolve_inside(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let root = fs::canonicalize(root).map_err(|e| format!("Invalid project path: {e}"))?;
    let path = fs::canonicalize(root.join(rel_path)).map_err(|e| format!("Could not open {rel_path}: {e}"))?;
    if !path.starts_with(&root) {
        return Err("Refused to read a file outside the project".into());
    }
    if !path.is_file() {
        return Err(format!("{rel_path} is not a file"));
    }
    Ok(path)
}

/// The absolute path and format of a document inside the project.
pub fn resolve_doc(root: &Path, rel_path: &str) -> Result<(PathBuf, DocFormat), String> {
    let format = doc_format(rel_path).ok_or_else(|| format!("{rel_path} is not a document"))?;
    let path = resolve_inside(root, rel_path)?;
    Ok((path, format))
}

pub fn read_library_doc(root: &Path, rel_path: &str) -> Result<LibraryDoc, String> {
    let (path, format) = resolve_doc(root, rel_path)?;
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let content = if format.is_binary() {
        String::new()
    } else {
        read_up_to(&path, MAX_DOC_BYTES).map_err(|e| format!("Could not read {rel_path}: {e}"))?
    };
    Ok(LibraryDoc {
        rel_path: normalize_rel_path(rel_path),
        format,
        content,
        truncated: !format.is_binary() && meta.len() > MAX_DOC_BYTES,
        size_bytes: meta.len(),
        modified_ms: modified_ms(&meta),
    })
}

fn image_mime(path: &str) -> Option<&'static str> {
    let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => return None,
    })
}

/// Reads the first of `candidates` that is an image inside the project, as a `data:` URL.
pub fn read_library_image(root: &Path, candidates: &[String]) -> Result<String, String> {
    for rel in candidates.iter().take(64) {
        let Some(mime) = image_mime(rel) else { continue };
        let Ok(path) = resolve_inside(root, rel) else { continue };
        let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size > MAX_ASSET_BYTES {
            return Err("The image is too large to show".into());
        }
        let bytes = fs::read(&path).map_err(|e| e.to_string())?;
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(format!("data:{mime};base64,{data}"));
    }
    Err("Image not found".into())
}

/// Finds documents that contain every word of `query`. Title matches come first.
pub fn search_library(root: &Path, query: &str, limit: usize) -> Vec<LibraryHit> {
    let phrase = query.trim().to_lowercase();
    let words: Vec<&str> = phrase.split_whitespace().collect();
    if words.is_empty() {
        return Vec::new();
    }
    let mut hits: Vec<(u32, LibraryHit)> = Vec::new();
    for (rel_path, abs, format) in doc_paths(root).0 {
        let text = if format.is_binary() {
            String::new()
        } else {
            read_up_to(&abs, MAX_DOC_BYTES).unwrap_or_default()
        };
        let title = read_head(&rel_path, format, &text).title;
        let low_title = format!("{} {}", title, rel_path).to_lowercase();
        let low_text = text.to_lowercase();
        if !words.iter().all(|w| low_title.contains(w) || low_text.contains(w)) {
            continue;
        }
        // Lines with the whole phrase are better than lines with one of its words.
        let has_phrase = low_text.contains(&phrase);
        let found = |line: &str| {
            if has_phrase {
                line.find(&phrase)
            } else {
                words.iter().filter_map(|w| line.find(w)).min()
            }
        };
        let mut match_count = 0u32;
        let mut snippets = Vec::new();
        let mut in_heading = false;
        for line in text.lines() {
            let low = line.to_lowercase();
            let Some(at) = found(&low) else { continue };
            match_count += 1;
            in_heading |= line.trim_start().starts_with(['#', '=']);
            if snippets.len() < 3 {
                snippets.push(snippet(line, low[..at].chars().count()));
            }
        }
        let score = if low_title.contains(&phrase) { 1000 } else { 0 }
            + if has_phrase { 200 } else { 0 }
            + if in_heading { 100 } else { 0 }
            + match_count.min(50);
        hits.push((score, LibraryHit { rel_path, title, format, match_count, snippets }));
    }
    hits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.rel_path.cmp(&b.1.rel_path)));
    hits.truncate(limit);
    hits.into_iter().map(|(_, h)| h).collect()
}

fn snippet(line: &str, at_char: usize) -> String {
    let start = at_char.saturating_sub(40);
    let total = line.chars().count();
    let body: String = line.chars().skip(start).take(150).collect();
    format!(
        "{}{}{}",
        if start > 0 { "…" } else { "" },
        body.trim(),
        if start + 150 < total { "…" } else { "" }
    )
}

struct Head {
    title: String,
    description: Option<String>,
    order: Option<f64>,
}

fn unquote(v: &str) -> &str {
    v.trim().trim_matches(['"', '\'']).trim()
}

fn read_head(rel_path: &str, format: DocFormat, head: &str) -> Head {
    let text = head.replace("\r\n", "\n");
    let (mut title, mut description, mut order) = (None, None, None);
    let mut body = text.as_str();

    for fence in ["---", "+++"] {
        let Some(rest) = text.strip_prefix(fence).and_then(|r| r.strip_prefix('\n')) else {
            continue;
        };
        let Some(end) = rest.find(&format!("\n{fence}")) else {
            continue;
        };
        body = &rest[end + 1 + fence.len()..];
        for line in rest[..end].lines() {
            let line = line.trim().trim_start_matches("const ").trim_end_matches(';');
            let Some(sep) = line.find([':', '=']) else { continue };
            let value = unquote(&line[sep + 1..]);
            // `>` and `|` start a text on the next lines.
            if value.is_empty() || matches!(value, ">" | "|" | ">-" | "|-") {
                continue;
            }
            match line[..sep].trim() {
                "title" if title.is_none() => title = Some(value.to_string()),
                "description" if description.is_none() => description = Some(value.to_string()),
                "order" | "sidebar_position" | "nav_order" | "weight" => order = value.parse().ok(),
                _ => {}
            }
        }
    }

    let title = title
        .or_else(|| match format {
            DocFormat::Notebook => notebook_title(&text),
            DocFormat::Pdf | DocFormat::Office | DocFormat::Text => None,
            DocFormat::ApiSpec => text.lines().find_map(|l| {
                let l = l.trim().trim_start_matches('"');
                let value = l.strip_prefix("title")?.trim_start_matches('"').trim().strip_prefix(':')?;
                Some(unquote(value.trim().trim_end_matches(',')).to_string())
            }),
            _ => heading_title(format, body),
        })
        .map(|t| plain_text(&t))
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| title_from_path(rel_path));
    Head { title, description: description.map(|d| plain_text(&d)), order }
}

fn heading_title(format: DocFormat, body: &str) -> Option<String> {
    let mut in_code = false;
    let mut prev = "";
    for line in body.lines() {
        let l = line.trim();
        if l.starts_with("```") || l.starts_with("~~~") {
            in_code = !in_code;
        } else if !in_code {
            let found = match format {
                DocFormat::Asciidoc => l.strip_prefix("= "),
                DocFormat::Org => l
                    .strip_prefix("#+TITLE:")
                    .or_else(|| l.strip_prefix("#+title:"))
                    .or_else(|| l.strip_prefix("* ")),
                DocFormat::Rst => is_underline(l, prev).then_some(prev),
                DocFormat::Markdown | DocFormat::Mdx => l
                    .strip_prefix("# ")
                    .or_else(|| (l.starts_with("===") && is_underline(l, prev)).then_some(prev)),
                _ => None,
            };
            if let Some(t) = found.map(str::trim).filter(|t| !plain_text(t).is_empty()) {
                return Some(t.to_string());
            }
        }
        prev = l;
    }
    ["h1", "title"].iter().find_map(|tag| {
        let low = body.to_ascii_lowercase();
        let open = low.find(&format!("<{tag}"))?;
        let start = open + low[open..].find('>')? + 1;
        let end = start + low[start..].find(&format!("</{tag}"))?;
        Some(body[start..end].to_string()).filter(|t| !t.contains('{') && !plain_text(t).is_empty())
    })
}

fn is_underline(line: &str, above: &str) -> bool {
    let Some(c) = line.chars().next() else { return false };
    c.is_ascii_punctuation()
        && line.len() >= 3
        && line.chars().all(|x| x == c)
        && !above.is_empty()
        && line.chars().count() >= above.chars().count()
        && !above.chars().all(|x| x.is_ascii_punctuation())
}

fn notebook_title(raw: &str) -> Option<String> {
    let json: serde_json::Value = serde_json::from_str(raw).ok()?;
    json.get("cells")?.as_array()?.iter().find_map(|cell| {
        if cell.get("cell_type")?.as_str()? != "markdown" {
            return None;
        }
        let source = match cell.get("source")? {
            serde_json::Value::String(s) => s.clone(),
            serde_json::Value::Array(a) => a.iter().filter_map(|v| v.as_str()).collect(),
            _ => return None,
        };
        heading_title(DocFormat::Markdown, &source)
    })
}

/// Drops tags, images, link targets and emphasis, so a heading reads as text.
fn plain_text(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(c) = rest.chars().next() {
        if c == '<' {
            if let Some(end) = rest.find('>') {
                rest = &rest[end + 1..];
                continue;
            }
        }
        if rest.starts_with("![") {
            if let Some(end) = rest.find("](").and_then(|m| rest[m..].find(')').map(|e| m + e)) {
                rest = &rest[end + 1..];
                continue;
            }
        }
        if rest.starts_with("](") {
            if let Some(end) = rest.find(')') {
                rest = &rest[end + 1..];
                continue;
            }
        }
        if rest.starts_with("{#") {
            break;
        }
        if !matches!(c, '`' | '*' | '[' | ']') {
            out.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `docs/01-getting-started.md` becomes "Getting started"; an index page takes the name of its folder.
fn title_from_path(rel_path: &str) -> String {
    let mut parts = rel_path.rsplit('/');
    let name = parts.next().unwrap_or(rel_path);
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| if s.is_empty() { name } else { s });
    let stem = match parts.next() {
        Some(folder) if stem.eq_ignore_ascii_case("index") => folder,
        _ => stem,
    };
    if stem.chars().all(|c| !c.is_lowercase()) {
        return stem.replace('_', " ");
    }
    let words = stem
        .trim_start_matches(|c: char| c.is_ascii_digit())
        .replace(['-', '_'], " ");
    let words = words.trim();
    let mut chars = words.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => stem.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Project(PathBuf);
    impl Project {
        fn new(name: &str, files: &[(&str, &[u8])]) -> Self {
            let root = std::env::temp_dir().join(format!("dcosmos-library-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            for (rel, body) in files {
                let p = root.join("project").join(rel);
                fs::create_dir_all(p.parent().unwrap()).unwrap();
                fs::write(p, body).unwrap();
            }
            Project(root)
        }
        fn root(&self) -> PathBuf {
            self.0.join("project")
        }
    }
    impl Drop for Project {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn finds_every_kind_of_document_and_nothing_else() {
        let p = Project::new(
            "kinds",
            &[
                ("README.md", b"<h1 align=\"center\">My <b>App</b></h1>\n"),
                ("LICENSE", b"MIT"),
                ("requirements.txt", b"flask"),
                ("index.html", b"<title>app shell</title>"),
                ("docs/requirements.txt", b"sphinx"),
                ("docs/01-getting-started.md", b"Just text\n```sh\n# not a title\n```\n"),
                ("docs/guide.rst", b"=====\nGuide\n=====\n\ntext"),
                ("docs/ops.adoc", b"= Operations\n"),
                ("docs/plan.org", b"#+TITLE: Plan\n"),
                ("docs/page.html", b"<html><title>Page title</title><body>x</body></html>"),
                ("docs/spec.pdf", b"%PDF"),
                ("docs/build/out.md", b"# generated"),
                ("docs/guides/build/index.md", b"no heading"),
                ("notes/a.ipynb", br##"{"cells":[{"cell_type":"markdown","source":["# Model\n","text"]}]}"##),
                ("src/content/docs/intro.mdx", b"---\ntitle: \"Intro\"\ndescription: Start here\nsidebar:\n  order: 2\n---\n"),
                ("src/pages/about.astro", b"---\nconst title = \"About us\";\n---\n<h1>{title}</h1>"),
                ("src/components/Button.astro", b"<button/>"),
                ("api/openapi.yaml", b"openapi: 3.0.0\ninfo:\n  title: Orders API\n"),
                ("node_modules/x/README.md", b"# x"),
                ("src/main.rs", b"fn main() {}"),
            ],
        );
        let lib = list_library(&p.root());
        let got: Vec<(&str, &str)> = lib.entries.iter().map(|e| (e.rel_path.as_str(), e.title.as_str())).collect();
        assert_eq!(
            got,
            vec![
                ("LICENSE", "LICENSE"),
                ("README.md", "My App"),
                ("api/openapi.yaml", "Orders API"),
                ("docs/01-getting-started.md", "Getting started"),
                ("docs/guide.rst", "Guide"),
                ("docs/guides/build/index.md", "Build"),
                ("docs/ops.adoc", "Operations"),
                ("docs/page.html", "Page title"),
                ("docs/plan.org", "Plan"),
                ("docs/spec.pdf", "Spec"),
                ("notes/a.ipynb", "Model"),
                ("src/content/docs/intro.mdx", "Intro"),
                ("src/pages/about.astro", "About us"),
            ]
        );
        let intro = lib.entries.iter().find(|e| e.title == "Intro").unwrap();
        assert_eq!(intro.order, Some(2.0));
        assert_eq!(intro.description.as_deref(), Some("Start here"));
    }

    #[test]
    fn reads_only_documents_inside_the_project() {
        let p = Project::new("inside", &[("docs/a.md", b"\xFF\xFEh\0i\0"), (".env", b"SECRET=1"), ("docs/x.png", b"png")]);
        fs::write(p.0.join("outside.md"), "secret").unwrap();
        fs::write(p.0.join("outside.png"), "secret").unwrap();
        let root = p.root();
        assert_eq!(read_library_doc(&root, "docs/a.md").unwrap().content, "hi");
        assert!(read_library_doc(&root, "../outside.md").is_err());
        assert!(read_library_doc(&root, p.0.join("outside.md").to_str().unwrap()).is_err());
        assert!(read_library_doc(&root, ".env").is_err());

        let image = |c: &str| read_library_image(&root, &[c.to_string()]);
        assert_eq!(image("docs/x.png").unwrap(), "data:image/png;base64,cG5n");
        assert!(image("../outside.png").is_err());
        assert!(image(".env").is_err());
        let found = read_library_image(&root, &["docs/none.png".into(), "docs/x.png".into()]);
        assert!(found.is_ok());
    }

    #[test]
    fn search_needs_every_word_and_puts_titles_first() {
        let p = Project::new(
            "search",
            &[
                ("docs/a.md", "# Other\n\nRotate the İstanbul deploy key.\n".as_bytes()),
                ("docs/b.md", b"# Deploy key\n\nNothing else.\n"),
                ("docs/c.md", b"# Deploy\n\nNo match here.\n"),
            ],
        );
        let hits = search_library(&p.root(), "deploy key", 10);
        let got: Vec<&str> = hits.iter().map(|h| h.rel_path.as_str()).collect();
        assert_eq!(got, vec!["docs/b.md", "docs/a.md"]);
        assert!(hits[1].snippets[0].contains("deploy key"));
        assert!(search_library(&p.root(), "  ", 10).is_empty());
    }
}
