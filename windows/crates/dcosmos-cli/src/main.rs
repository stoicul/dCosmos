use clap::{Parser, Subcommand};
use dcosmos_cache::SymbolCache;
use dcosmos_core::{
    compute_blueprint_diff, evaluate_rules, load_rules_file, merge_diff_into_graph, DiagramLens,
};
use dcosmos_docs::{apply_managed_patches, detect_repo_framework, scan_docs, write_system_digest};
use dcosmos_extract::{
    build_blueprint_graph, extract_element_internals, extract_file_content, scan_workspace_incremental,
};
use dcosmos_git::{install_git_hook, list_changed_files_since, read_file_at_ref, resolve_head_oid_fast};
use dcosmos_layout::layout_graph;
use dcosmos_mermaid::{emit_mermaid, render_svg};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::ExitCode;

#[derive(Parser)]
#[command(name = "dcosmos-cli", about = "Headless living systems documentation engine & MCP server")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Benchmark indexing, cache hits, and print documentation health summary.
    Probe {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
    },
    /// Verify architecture boundary rules, managed Mermaid blocks, and broken doc references.
    Check {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
        #[arg(long)]
        ci: bool,
    },
    /// Compute structural architecture diff against a Git ref.
    Diff {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
        #[arg(long, default_value = "HEAD")]
        base: String,
        #[arg(long, default_value = "markdown")]
        format: String,
    },
    /// Surgically sync all %% @dcosmos-sync Mermaid blocks in Markdown / Astro Starlight MDX files.
    Sync {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
        #[arg(long)]
        write: bool,
        #[arg(long)]
        since_anchored: bool,
    },
    /// Generate the compact dual-audience AI digest at .dcosmos/system-digest.md.
    Digest {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
    },
    /// Export the current architecture lens as Mermaid or standalone SVG.
    Export {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
        #[arg(long, default_value = "c4-container")]
        lens: String,
        #[arg(long, default_value = "mermaid")]
        format: String,
        #[arg(long)]
        scope: Option<String>,
    },
    /// Manage local Git hooks.
    Hooks {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
        #[arg(long, default_value = "pre-push")]
        mode: String,
    },
    /// Run local JSON-RPC 2.0 stdio MCP server for coding agents.
    Mcp {
        #[arg(long, default_value = ".")]
        repo: PathBuf,
    },
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match cli.command {
        Commands::Probe { repo } => {
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let mut graph = build_blueprint_graph(
                &repo.to_string_lossy(),
                &scan.facts,
                DiagramLens::C4Container,
                None,
            );
            layout_graph(&mut graph, &BTreeMap::new());
            let docs = scan_docs(&repo, &scan.facts, Some(&graph));
            let fw = detect_repo_framework(&repo);
            let broken: usize = docs.iter().map(|d| d.broken_refs.len()).sum();
            let rules = load_rules_file(&repo);
            let violations = evaluate_rules(&mut graph, &rules);
            println!("sCosmos Probe Report");
            println!("  Repo:           {}", repo.display());
            println!("  Docs Framework: {:?}", fw);
            println!("  Files Indexed:  {} (hits: {}, misses: {})", scan.facts.len(), scan.cache_hits, scan.cache_misses);
            println!("  Scan Time:      {:.1} ms", scan.duration_ms);
            println!("  Container Nodes:{} | Edges: {}", graph.nodes.len(), graph.edges.len());
            println!("  Doc Files:      {} | Broken Refs: {} | Rule Violations: {}", docs.len(), broken, violations);
            ExitCode::SUCCESS
        }
        Commands::Check { repo, ci } => {
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let mut graph = build_blueprint_graph(
                &repo.to_string_lossy(),
                &scan.facts,
                DiagramLens::C4Container,
                None,
            );
            layout_graph(&mut graph, &BTreeMap::new());
            let rules = load_rules_file(&repo);
            let violations = evaluate_rules(&mut graph, &rules);
            let docs = scan_docs(&repo, &scan.facts, Some(&graph));
            let drifted: u32 = docs.iter().map(|d| d.drifted_block_count).sum();
            let broken: usize = docs.iter().map(|d| d.broken_refs.len()).sum();

            println!("check: violations={violations} drifted_blocks={drifted} broken_refs={broken}");
            if ci && (violations > 0 || drifted > 0) {
                ExitCode::from(1)
            } else {
                ExitCode::SUCCESS
            }
        }
        Commands::Diff { repo, base, format } => {
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let changed = list_changed_files_since(&repo, &base);
            let mut base_facts = scan.facts.clone();
            for rel in &changed {
                base_facts.retain(|f| f.rel_path != *rel);
                if let Some(old_text) = read_file_at_ref(&repo, &base, rel) {
                    if let Some(old_f) = extract_file_content(rel, &old_text) {
                        base_facts.push(old_f);
                    }
                }
            }
            let diff = compute_blueprint_diff(&base, &base_facts, &scan.facts);
            let mut graph = build_blueprint_graph(
                &repo.to_string_lossy(),
                &scan.facts,
                DiagramLens::C4Container,
                None,
            );
            merge_diff_into_graph(&mut graph, &diff);
            layout_graph(&mut graph, &BTreeMap::new());

            match format.as_str() {
                "json" => println!("{}", serde_json::to_string_pretty(&diff).unwrap_or_default()),
                "mermaid" => println!("{}", emit_mermaid(&graph, "pr-diff")),
                "svg" => println!("{}", render_svg(&graph, true)),
                _ => {
                    println!("### sCosmos Architecture Diff (`{base}` → working tree)");
                    println!(
                        "- **Added nodes:** {} · **Modified nodes:** {} · **Removed nodes:** {}",
                        diff.added_node_ids.len(),
                        diff.modified_node_ids.len(),
                        diff.removed_nodes.len()
                    );
                    println!("\n```mermaid\n{}\n```", emit_mermaid(&graph, "pr-diff"));
                }
            }
            ExitCode::SUCCESS
        }
        Commands::Sync { repo, write, since_anchored } => {
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let docs = scan_docs(&repo, &scan.facts, None);
            let mut total = 0u32;
            for doc in &docs {
                if doc.managed_block_count == 0 {
                    continue;
                }
                if write {
                    if let Ok(n) = apply_managed_patches(&repo, &doc.rel_path, |sync| {
                        let mut g = build_blueprint_graph(
                            &repo.to_string_lossy(),
                            &scan.facts,
                            sync.lens,
                            sync.scope.as_deref(),
                        );
                        layout_graph(&mut g, &BTreeMap::new());
                        g
                    }) {
                        total += n;
                        if n > 0 {
                            println!("updated {} ({n} block(s))", doc.rel_path);
                        }
                    }
                } else {
                    println!("managed: {} ({} block(s))", doc.rel_path, doc.managed_block_count);
                }
            }
            if write && since_anchored {
                let name = repo.file_name().and_then(|n| n.to_str()).unwrap_or("project").to_string();
                let mut commits = BTreeMap::new();
                if let Some(oid) = resolve_head_oid_fast(&repo) {
                    commits.insert(name.clone(), oid);
                }
                let internals = extract_element_internals(&repo, &name, None);
                if let Ok(rel) = write_system_digest(&repo, &commits, &[internals], &scan.facts, &chrono::Utc::now().to_rfc3339()) {
                    println!("updated digest: {rel}");
                }
            }
            println!("sync complete: updated_blocks={total} write={write}");
            ExitCode::SUCCESS
        }
        Commands::Digest { repo } => {
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let name = repo.file_name().and_then(|n| n.to_str()).unwrap_or("project").to_string();
            let mut commits = BTreeMap::new();
            if let Some(oid) = resolve_head_oid_fast(&repo) {
                commits.insert(name.clone(), oid);
            }
            let internals = extract_element_internals(&repo, &name, None);
            match write_system_digest(&repo, &commits, &[internals], &scan.facts, &chrono::Utc::now().to_rfc3339()) {
                Ok(rel) => {
                    println!("wrote {rel}");
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("digest error: {e}");
                    ExitCode::from(1)
                }
            }
        }
        Commands::Export {
            repo,
            lens,
            format,
            scope,
        } => {
            let parsed_lens = DiagramLens::from_directive_str(&lens).unwrap_or(DiagramLens::C4Container);
            let mut cache = SymbolCache::load(&repo);
            let scan = scan_workspace_incremental(&repo, &mut cache);
            let mut graph = build_blueprint_graph(
                &repo.to_string_lossy(),
                &scan.facts,
                parsed_lens,
                scope.as_deref(),
            );
            layout_graph(&mut graph, &BTreeMap::new());
            if format == "svg" {
                println!("{}", render_svg(&graph, true));
            } else {
                println!("{}", emit_mermaid(&graph, "export"));
            }
            ExitCode::SUCCESS
        }
        Commands::Hooks { repo, mode } => match install_git_hook(&repo, &mode) {
            Ok(p) => {
                println!("installed hook: {}", p.display());
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("error: {e}");
                ExitCode::from(1)
            }
        },
        Commands::Mcp { repo } => {
            if let Err(e) = dcosmos_mcp::run_stdio_server(&repo) {
                eprintln!("mcp error: {e}");
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
    }
}
