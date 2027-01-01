pub mod architecture;
pub mod digest;
pub mod drift;
pub mod frameworks;
pub mod library;
pub mod splicer;

pub use architecture::{read_architecture_reply, ArchitectureReply, NO_CHANGE};
pub use digest::{render_system_digest, write_system_digest};

use dcosmos_core::{
    normalize_rel_path, BlueprintGraph, DocTargetSummary, ExtractedFileFacts, ManagedBlockInfo,
    ManagedBlockPatch,
};
use dcosmos_mermaid::emit_mermaid;
pub use drift::scan_broken_refs;
pub use frameworks::{classify_doc_file, detect_repo_framework, extract_doc_title};
use ignore::WalkBuilder;
pub use splicer::{find_mermaid_blocks, splice_mermaid_block, FencedMermaidBlock};
use std::fs;
use std::path::Path;

/// Scans all Markdown / MDX / Astro Starlight documentation files in a repo.
pub fn scan_docs(
    repo_root: &Path,
    facts: &[ExtractedFileFacts],
    current_graph: Option<&BlueprintGraph>,
) -> Vec<DocTargetSummary> {
    let repo_fw = detect_repo_framework(repo_root);
    let mut results = Vec::new();

    let walker = WalkBuilder::new(repo_root)
        .hidden(false)
        .git_ignore(true)
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().is_some_and(|ft| ft.is_dir()) {
                if let Some(name) = entry.file_name().to_str() {
                    return !matches!(
                        name,
                        ".git" | ".dcosmos" | "node_modules" | "target" | "dist" | "build" | ".astro" | ".next"
                    );
                }
            }
            true
        })
        .build();

    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let abs = entry.path();
        let Ok(rel) = abs.strip_prefix(repo_root) else {
            continue;
        };
        let rel_str = normalize_rel_path(&rel.to_string_lossy());
        let lower = rel_str.to_ascii_lowercase();
        let is_doc = lower.ends_with(".md")
            || lower.ends_with(".mdx")
            || lower.ends_with(".markdown")
            || lower.ends_with(".rst")
            || lower.ends_with(".adoc")
            || lower.ends_with(".asciidoc")
            || lower.ends_with(".qmd");
        if !is_doc {
            continue;
        }
        let Ok(raw) = fs::read_to_string(abs) else {
            continue;
        };
        let framework = classify_doc_file(&rel_str, repo_fw);
        let title = extract_doc_title(&rel_str, &raw);
        let blocks = find_mermaid_blocks(&raw);
        let mut managed_blocks = Vec::new();
        let mut drifted = 0u32;

        for blk in blocks {
            if let Some(sync) = blk.sync {
                let synced = match current_graph {
                    Some(g) if g.lens == sync.lens => {
                        let expected = emit_mermaid(g, &sync.id);
                        normalize_eol(&blk.inner_content).trim() == normalize_eol(&expected).trim()
                    }
                    _ => true,
                };
                if !synced {
                    drifted += 1;
                }
                managed_blocks.push(ManagedBlockInfo {
                    id: sync.id,
                    lens: sync.lens,
                    scope: sync.scope,
                    start_byte: blk.inner_start_byte,
                    end_byte: blk.inner_end_byte,
                    start_line: blk.start_line,
                    end_line: blk.end_line,
                    synced,
                });
            }
        }

        let broken_refs = scan_broken_refs(repo_root, &rel_str, &raw, facts);
        results.push(DocTargetSummary {
            rel_path: rel_str,
            framework,
            title,
            managed_block_count: managed_blocks.len() as u32,
            drifted_block_count: drifted,
            managed_blocks,
            broken_refs,
        });
    }

    results.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    results
}

/// Computes exact patch previews for managed Mermaid blocks inside a doc file.
pub fn preview_managed_patches<F>(
    repo_root: &Path,
    doc_rel_path: &str,
    graph_for_block: F,
) -> std::io::Result<Vec<ManagedBlockPatch>>
where
    F: Fn(&dcosmos_mermaid::SyncDirective) -> BlueprintGraph,
{
    let abs = repo_root.join(doc_rel_path);
    let raw = fs::read_to_string(&abs)?;
    let blocks = find_mermaid_blocks(&raw);
    let mut patches = Vec::new();

    for blk in blocks {
        let Some(sync) = &blk.sync else {
            continue;
        };
        let graph = graph_for_block(sync);
        let emitted = emit_mermaid(&graph, &sync.id);
        let old_norm = normalize_eol(&blk.inner_content).trim().to_string();
        let new_norm = normalize_eol(&emitted).trim().to_string();
        patches.push(ManagedBlockPatch {
            rel_path: normalize_rel_path(doc_rel_path),
            block_id: sync.id.clone(),
            lens: sync.lens,
            changed: old_norm != new_norm,
            old_content: old_norm,
            new_content: new_norm,
            start_byte: blk.inner_start_byte,
            end_byte: blk.inner_end_byte,
        });
    }

    Ok(patches)
}

/// Applies all changed managed Mermaid blocks to disk in reverse byte order
/// so earlier byte offsets remain exact.
pub fn apply_managed_patches<F>(
    repo_root: &Path,
    doc_rel_path: &str,
    graph_for_block: F,
) -> std::io::Result<u32>
where
    F: Fn(&dcosmos_mermaid::SyncDirective) -> BlueprintGraph,
{
    let abs = repo_root.join(doc_rel_path);
    let raw = fs::read_to_string(&abs)?;
    let mut blocks = find_mermaid_blocks(&raw);
    blocks.sort_by(|a, b| b.inner_start_byte.cmp(&a.inner_start_byte));

    let mut updated = raw.clone();
    let mut count = 0u32;

    for blk in blocks {
        let Some(sync) = &blk.sync else {
            continue;
        };
        let graph = graph_for_block(sync);
        let emitted = emit_mermaid(&graph, &sync.id);
        let old_norm = normalize_eol(&blk.inner_content);
        let new_norm = normalize_eol(&emitted);
        if old_norm.trim() != new_norm.trim() {
            updated = splice_mermaid_block(
                &updated,
                blk.inner_start_byte,
                blk.inner_end_byte,
                &emitted,
                blk.uses_crlf,
            );
            count += 1;
        }
    }

    if count > 0 {
        fs::write(&abs, updated)?;
    }
    Ok(count)
}

fn normalize_eol(s: &str) -> String {
    s.replace("\r\n", "\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn surgical_mdx_splice_preserves_frontmatter_jsx_and_crlf() {
        let original = concat!(
            "---\r\n",
            "title: Architecture Overview\r\n",
            "sidebar:\r\n",
            "  order: 2\r\n",
            "---\r\n",
            "import { Steps, Aside } from '@astrojs/starlight/components';\r\n",
            "\r\n",
            "<Aside type=\"tip\">Human prose stays untouched: $100 value.</Aside>\r\n",
            "\r\n",
            "```mermaid\r\n",
            "flowchart LR\r\n",
            "    %% @dcosmos-sync id=\"main-arch\" lens=\"c4-container\"\r\n",
            "    old_a[\"Old A\"] --> old_b[\"Old B\"]\r\n",
            "```\r\n",
            "\r\n",
            "<Steps>\r\n",
            "1. Keep this exact paragraph!\r\n",
            "</Steps>\r\n"
        );

        let blocks = find_mermaid_blocks(original);
        assert_eq!(blocks.len(), 1);
        assert!(blocks[0].uses_crlf);
        assert_eq!(blocks[0].sync.as_ref().unwrap().id, "main-arch");

        let replacement = "flowchart LR\n    %% @dcosmos-sync id=\"main-arch\" lens=\"c4-container\"\n    ui[\"UI\"] --> api[\"API\"]";
        let spliced = splice_mermaid_block(
            original,
            blocks[0].inner_start_byte,
            blocks[0].inner_end_byte,
            replacement,
            blocks[0].uses_crlf,
        );

        let prefix = &original[..blocks[0].inner_start_byte];
        let suffix = &original[blocks[0].inner_end_byte..];
        assert!(spliced.starts_with(prefix), "frontmatter/JSX prefix altered!");
        assert!(spliced.ends_with(suffix), "trailing JSX/prose suffix altered!");
        assert!(spliced.contains("ui[\"UI\"] --> api[\"API\"]\r\n"));
        assert!(!spliced.contains("old_a"));
    }

    #[test]
    fn surgical_lf_splice_preserves_bytes_identically() {
        let original = "---\ntitle: Core\n---\n\n```mermaid\nflowchart LR\n    %% @dcosmos-sync id=\"c\" lens=\"c4-container\"\n    a[\"A\"]\n```\n\nFooter line.\n";
        let blocks = find_mermaid_blocks(original);
        assert!(!blocks[0].uses_crlf);
        let spliced = splice_mermaid_block(
            original,
            blocks[0].inner_start_byte,
            blocks[0].inner_end_byte,
            "flowchart LR\n    %% @dcosmos-sync id=\"c\" lens=\"c4-container\"\n    b[\"B\"]",
            false,
        );
        assert!(spliced.starts_with(&original[..blocks[0].inner_start_byte]));
        assert!(spliced.ends_with(&original[blocks[0].inner_end_byte..]));
    }
}
