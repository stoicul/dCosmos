use dcosmos_core::{ElementInternals, ExtractedFileFacts};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

/// Generates a compact, deterministic Markdown digest at `.dcosmos/system-digest.md`
/// (`< 1,500 tokens`) so coding agents can understand execution zones, entry handlers,
/// runtime bindings, commit anchors, and saved memory notes without re-scanning source code.
pub fn render_system_digest(
    repo_root: &Path,
    project_commits: &BTreeMap<String, String>,
    elements: &[ElementInternals],
    facts: &[ExtractedFileFacts],
    generated_at_iso: &str,
) -> String {
    let mut out = String::with_capacity(4096);
    out.push_str("---\n");
    out.push_str("schemaVersion: 1\n");
    out.push_str(&format!("generatedAt: \"{generated_at_iso}\"\n"));
    out.push_str("projectCommits:\n");
    if project_commits.is_empty() {
        out.push_str("  {}\n");
    } else {
        for (name, oid) in project_commits {
            let short = if oid.len() > 12 { &oid[..12] } else { oid.as_str() };
            out.push_str(&format!("  \"{}\": \"{}\"\n", name.replace('"', "\\\""), short));
        }
    }
    out.push_str("---\n\n");
    out.push_str("# sCosmos System Digest\n\n");
    out.push_str("> Read this file or call `dcosmos-mcp` `query_system_context` / `search_system` before scanning raw source directories.\n\n");

    // 1. Zones & Services Table
    out.push_str("## Zones & Services\n\n");
    out.push_str("| Element | Zone | Runtime | Handlers | Bindings |\n");
    out.push_str("| :--- | :--- | :--- | :--- | :--- |\n");
    for el in elements {
        let zone = el.zone.map(|z| z.as_str()).unwrap_or("local");
        let h_list = if el.handlers.is_empty() {
            "—".to_string()
        } else {
            el.handlers
                .iter()
                .take(5)
                .map(|h| format!("`{}()`", h.name))
                .collect::<Vec<_>>()
                .join(", ")
        };
        let b_list = if el.bindings.is_empty() {
            "—".to_string()
        } else {
            el.bindings
                .iter()
                .take(6)
                .map(|b| format!("`{}` ({})", b.name, b.kind))
                .collect::<Vec<_>>()
                .join(", ")
        };
        out.push_str(&format!(
            "| `{}` | `{}` | {} | {} | {} |\n",
            el.element_name, zone, el.runtime_kind, h_list, b_list
        ));
    }

    // 2. Entrypoints & File:Line Coordinates
    let mut entry_lines = Vec::new();
    for el in elements {
        for h in el.handlers.iter().take(10) {
            entry_lines.push(format!(
                "- **`{}` · `{}()`** (`{}`) — `{}:{}` — {}",
                el.element_name, h.name, h.trigger_kind, h.file_path, h.line_start, h.summary
            ));
        }
    }
    if !entry_lines.is_empty() {
        out.push_str("\n## Key Entrypoints\n\n");
        for l in entry_lines.into_iter().take(24) {
            out.push_str(&l);
            out.push('\n');
        }
    }

    // 3. Data Tables (from cached schema extraction)
    let mut tables = Vec::new();
    for f in facts {
        for t in &f.tables {
            tables.push(format!("- **`{}`** ({} cols) — `{}`", t.name, t.columns.len(), f.rel_path));
        }
    }
    if !tables.is_empty() {
        out.push_str("\n## Data Tables\n\n");
        for t in tables.into_iter().take(20) {
            out.push_str(&t);
            out.push('\n');
        }
    }

    // 4. Screen Memory Notes Index
    let notes_dir = repo_root.join(".dcosmos").join("notes");
    if let Ok(entries) = fs::read_dir(&notes_dir) {
        let mut note_lines = Vec::new();
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&p) else {
                continue;
            };
            let fname = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("note.md");
            let mut title = fname.trim_end_matches(".md").to_string();
            let mut mode = "summary".to_string();
            let mut commit = String::new();
            for line in raw.lines().take(12) {
                if let Some((k, v)) = line.split_once(':') {
                    let val = v.trim().trim_matches('"').trim_matches('\'');
                    match k.trim() {
                        "title" => title = val.to_string(),
                        "mode" => mode = val.to_string(),
                        "anchoredCommit" => commit = val.chars().take(7).collect(),
                        _ => {}
                    }
                }
            }
            let commit_badge = if commit.is_empty() {
                String::new()
            } else {
                format!(" @ `{commit}`")
            };
            note_lines.push(format!(
                "- `{}` — **{}** (`{}`{commit_badge})",
                format!(".dcosmos/notes/{fname}"),
                title,
                mode
            ));
        }
        note_lines.sort();
        if !note_lines.is_empty() {
            out.push_str("\n## Saved Screen Memories\n\n");
            for l in note_lines.into_iter().take(24) {
                out.push_str(&l);
                out.push('\n');
            }
        }
    }

    out
}

/// Writes `.dcosmos/system-digest.md` inside `repo_root` and returns the relative path.
pub fn write_system_digest(
    repo_root: &Path,
    project_commits: &BTreeMap<String, String>,
    elements: &[ElementInternals],
    facts: &[ExtractedFileFacts],
    generated_at_iso: &str,
) -> std::io::Result<String> {
    let dir = repo_root.join(".dcosmos");
    fs::create_dir_all(&dir)?;
    let content = render_system_digest(repo_root, project_commits, elements, facts, generated_at_iso);
    fs::write(dir.join("system-digest.md"), content)?;
    Ok(".dcosmos/system-digest.md".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use dcosmos_core::{ElementHandlerSummary, ExecutionZone, RuntimeBinding};

    #[test]
    fn renders_compact_system_digest_with_commits_zones_and_memories() {
        let dir = std::env::temp_dir().join(format!("dcosmos_digest_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".dcosmos/notes")).unwrap();
        fs::write(
            dir.join(".dcosmos/notes/email.md"),
            "---\ntitle: \"Email Gate\"\nmode: \"summary\"\nanchoredCommit: \"a1b2c3d4e5f6\"\n---\nBody.\n",
        )
        .unwrap();

        let mut commits = BTreeMap::new();
        commits.insert("email-worker".to_string(), "a1b2c3d4e5f67890".to_string());

        let el = ElementInternals {
            repo_root: dir.to_string_lossy().to_string(),
            element_name: "email-worker".to_string(),
            scope_path: None,
            runtime_kind: "Cloudflare Email Worker".to_string(),
            zone: Some(ExecutionZone::Edge),
            handlers: vec![ElementHandlerSummary {
                id: "src/index.ts::email::6".to_string(),
                name: "email".to_string(),
                trigger_kind: "email".to_string(),
                file_path: "src/index.ts".to_string(),
                line_start: 6,
                line_end: 24,
                summary: "19 lines".to_string(),
                bindings: vec!["ALLOWLIST_KV".to_string()],
            }],
            bindings: vec![RuntimeBinding {
                name: "ALLOWLIST_KV".to_string(),
                kind: "kv".to_string(),
                detail: "wrangler.toml".to_string(),
                source_path: Some("wrangler.toml".to_string()),
            }],
            nodes: Vec::new(),
            edges: Vec::new(),
            ai_flow_doc_path: None,
        };

        let rel = write_system_digest(&dir, &commits, &[el], &[], "2026-12-27T01:00:00Z").unwrap();
        assert_eq!(rel, ".dcosmos/system-digest.md");
        let md = fs::read_to_string(dir.join(&rel)).unwrap();
        assert!(md.contains("a1b2c3d4e5f6"));
        assert!(md.contains("`edge`"));
        assert!(md.contains("`ALLOWLIST_KV` (kv)"));
        assert!(md.contains("Email Gate"));
        assert!(md.contains("@ `a1b2c3d`"));

        let _ = fs::remove_dir_all(&dir);
    }
}
