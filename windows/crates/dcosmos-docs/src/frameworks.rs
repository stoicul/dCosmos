use dcosmos_core::DocFramework;
use std::fs;
use std::path::Path;

/// Detects the primary Git documentation framework present in a repository.
pub fn detect_repo_framework(repo_root: &Path) -> Option<DocFramework> {
    if is_astro_starlight(repo_root) {
        return Some(DocFramework::AstroStarlight);
    }
    if repo_root.join(".vitepress").exists() || repo_root.join("docs/.vitepress").exists() {
        return Some(DocFramework::Vitepress);
    }
    if repo_root.join("docusaurus.config.ts").exists()
        || repo_root.join("docusaurus.config.js").exists()
    {
        return Some(DocFramework::Docusaurus);
    }
    if repo_root.join("mkdocs.yml").exists() {
        return Some(DocFramework::Mkdocs);
    }
    if repo_root.join("docs").is_dir() || repo_root.join("README.md").is_file() {
        return Some(DocFramework::Markdown);
    }
    None
}

fn is_astro_starlight(repo_root: &Path) -> bool {
    for rel in [
        "astro.config.mjs",
        "astro.config.ts",
        "astro.config.js",
        "apps/docs/astro.config.mjs",
        "apps/docs/astro.config.ts",
    ] {
        let p = repo_root.join(rel);
        if let Ok(raw) = fs::read_to_string(p) {
            if raw.contains("starlight") {
                return true;
            }
        }
    }
    repo_root.join("src/content/docs").is_dir()
}

pub fn classify_doc_file(rel_path: &str, repo_framework: Option<DocFramework>) -> DocFramework {
    let lower = rel_path.to_ascii_lowercase();
    if lower.contains("/adr/") || lower.starts_with("adr/") || lower.contains("adr-") {
        return DocFramework::Adr;
    }
    if lower.contains("src/content/docs/") && (lower.ends_with(".mdx") || lower.ends_with(".md")) {
        return DocFramework::AstroStarlight;
    }
    if lower.ends_with(".mdx") {
        return match repo_framework {
            Some(DocFramework::AstroStarlight) => DocFramework::AstroStarlight,
            Some(DocFramework::Docusaurus) => DocFramework::Docusaurus,
            _ => DocFramework::Mdx,
        };
    }
    repo_framework.unwrap_or(DocFramework::Markdown)
}

pub fn extract_doc_title(rel_path: &str, content: &str) -> String {
    // Check YAML frontmatter `title:`
    let trimmed = content.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---\r\n").or_else(|| trimmed.strip_prefix("---\n")) {
        if let Some(end) = rest.find("\n---") {
            for line in rest[..end].lines() {
                if let Some(val) = line.trim().strip_prefix("title:") {
                    let t = val.trim().trim_matches(['"', '\'']);
                    if !t.is_empty() {
                        return t.to_string();
                    }
                }
            }
        }
    }
    // Fallback to first Markdown H1 heading
    for line in content.lines() {
        if let Some(h1) = line.trim().strip_prefix("# ") {
            let t = h1.trim();
            if !t.is_empty() {
                return t.to_string();
            }
        }
    }
    rel_path
        .rsplit('/')
        .next()
        .unwrap_or(rel_path)
        .to_string()
}
