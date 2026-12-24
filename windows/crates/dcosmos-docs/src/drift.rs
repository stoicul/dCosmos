use dcosmos_core::{BrokenDocRef, BrokenRefReason, ExtractedFileFacts};
use std::collections::BTreeSet;
use std::path::Path;

/// Scans Markdown/MDX lines for broken relative links and stale backticked file paths.
pub fn scan_broken_refs(
    repo_root: &Path,
    doc_rel_path: &str,
    content: &str,
    facts: &[ExtractedFileFacts],
) -> Vec<BrokenDocRef> {
    let mut broken = Vec::new();
    let known_files: BTreeSet<&str> = facts.iter().map(|f| f.rel_path.as_str()).collect();
    let doc_dir = Path::new(doc_rel_path).parent().unwrap_or(Path::new(""));

    let mut in_code_fence = false;
    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            in_code_fence = !in_code_fence;
            continue;
        }
        if in_code_fence {
            continue;
        }
        let line_no = (idx + 1) as u32;

        // 1. Check markdown relative file links: `[label](./other.md)`
        let mut search = line;
        while let Some(open) = search.find("](") {
            let after = &search[open + 2..];
            if let Some(close) = after.find(')') {
                let raw_target = after[..close].trim();
                search = &after[close + 1..];
                if raw_target.is_empty()
                    || raw_target.starts_with("http://")
                    || raw_target.starts_with("https://")
                    || raw_target.starts_with('#')
                    || raw_target.starts_with("mailto:")
                {
                    continue;
                }
                let path_only = raw_target.split('#').next().unwrap_or(raw_target);
                if path_only.is_empty() {
                    continue;
                }
                let resolved = doc_dir.join(path_only);
                if !repo_root.join(&resolved).exists() && !repo_root.join(path_only).exists() {
                    broken.push(BrokenDocRef {
                        line: line_no,
                        raw_ref: raw_target.to_string(),
                        reason: BrokenRefReason::MissingFile,
                        suggested_replacement: None,
                    });
                }
            } else {
                break;
            }
        }

        // 2. Check backticked source-file references like `` `crates/foo/src/bar.rs` ``
        let mut rest = line;
        while let Some(s) = rest.find('`') {
            let after = &rest[s + 1..];
            let Some(e) = after.find('`') else {
                break;
            };
            let span = after[..e].trim();
            rest = &after[e + 1..];
            if looks_like_repo_file(span) {
                let exists_fs = repo_root.join(span).exists();
                if !exists_fs && !known_files.contains(span) {
                    let filename = span.rsplit('/').next().unwrap_or(span);
                    let suggestion = known_files
                        .iter()
                        .find(|p| p.ends_with(filename))
                        .map(|s| (*s).to_string());
                    broken.push(BrokenDocRef {
                        line: line_no,
                        raw_ref: span.to_string(),
                        reason: BrokenRefReason::MissingFile,
                        suggested_replacement: suggestion,
                    });
                }
            }
        }
    }

    broken
}

fn looks_like_repo_file(s: &str) -> bool {
    if !s.contains('/') || s.contains(' ') || s.contains('*') || s.contains('<') || s.contains(':') {
        return false;
    }
    matches!(
        s.rsplit('.').next(),
        Some("rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "go" | "swift" | "sql" | "prisma")
    )
}
