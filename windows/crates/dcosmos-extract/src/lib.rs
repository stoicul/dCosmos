pub mod infra;
pub mod logic_flow;
pub mod other_langs;
pub mod rust_lang;
pub mod schema_sql_prisma;
pub mod search;
pub mod ts_js_lang;

pub use infra::flow::scan_data_flow;
pub use infra::deploy::{scan_deployments, scan_project_cloud};
pub use infra::scan_system_inventory;
pub use logic_flow::{
    extract_element_internals, extract_handler_logic_flow, infer_execution_zone,
    list_impacted_journeys_for_repo, list_workspace_endpoints,
};
pub use search::{search_repo_cached, search_system_index};

use dcosmos_cache::SymbolCache;
use dcosmos_core::{
    normalize_rel_path, rollup_to_orbit, slug_id, BlueprintEdge, BlueprintGraph, BlueprintNode,
    DiagramLens, DiffState, EdgeKind, ExtractedFileFacts, NodeKind, SequenceStep,
};
use ignore::WalkBuilder;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;
use std::time::{Instant, UNIX_EPOCH};

/// Extracts structural facts from a single file's text without keeping any raw AST/tokens.
pub fn extract_file_content(rel_path: &str, content: &str) -> Option<ExtractedFileFacts> {
    let norm = normalize_rel_path(rel_path);
    let lower = norm.to_ascii_lowercase();
    if lower.ends_with("cargo.toml") {
        return Some(rust_lang::extract_cargo_toml(&norm, content));
    }
    if lower.ends_with(".rs") {
        return Some(rust_lang::extract_rust(&norm, content));
    }
    if lower.ends_with(".ts")
        || lower.ends_with(".tsx")
        || lower.ends_with(".js")
        || lower.ends_with(".jsx")
        || lower.ends_with(".mjs")
        || lower.ends_with(".astro")
    {
        return Some(ts_js_lang::extract_ts_js(&norm, content));
    }
    if lower.ends_with(".py") {
        return Some(other_langs::extract_python(&norm, content));
    }
    if lower.ends_with(".go") {
        return Some(other_langs::extract_go(&norm, content));
    }
    if lower.ends_with(".swift") {
        return Some(other_langs::extract_swift(&norm, content));
    }
    if lower.ends_with(".sql") {
        return Some(schema_sql_prisma::extract_sql(&norm, content));
    }
    if lower.ends_with(".prisma") {
        return Some(schema_sql_prisma::extract_prisma(&norm, content));
    }
    None
}

pub fn is_supported_source_file(rel_path: &str) -> bool {
    let lower = rel_path.to_ascii_lowercase();
    lower.ends_with(".rs")
        || lower.ends_with("cargo.toml")
        || lower.ends_with(".ts")
        || lower.ends_with(".tsx")
        || lower.ends_with(".js")
        || lower.ends_with(".jsx")
        || lower.ends_with(".mjs")
        || lower.ends_with(".astro")
        || lower.ends_with(".py")
        || lower.ends_with(".go")
        || lower.ends_with(".swift")
        || lower.ends_with(".sql")
        || lower.ends_with(".prisma")
}

pub fn is_ignored_dir_name(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "build" | ".astro" | ".next" | ".turbo" | ".build"
    )
}

pub struct ScanResult {
    pub facts: Vec<ExtractedFileFacts>,
    pub cache_hits: u32,
    pub cache_misses: u32,
    pub duration_ms: f64,
}

/// Incrementally scans a repository using `.gitignore` filtering and SIMD `blake3` caching.
pub fn scan_workspace_incremental(repo_root: &Path, cache: &mut SymbolCache) -> ScanResult {
    let t0 = Instant::now();
    let mut live_paths = BTreeSet::new();

    let walker = WalkBuilder::new(repo_root)
        .hidden(false)
        .git_ignore(true)
        .git_exclude(true)
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().is_some_and(|ft| ft.is_dir()) {
                if let Some(name) = entry.file_name().to_str() {
                    return !is_ignored_dir_name(name);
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
        if !is_supported_source_file(&rel_str) {
            continue;
        }
        let Ok(bytes) = fs::read(abs) else {
            continue;
        };
        if bytes.len() > 2 * 1024 * 1024 {
            continue;
        }
        live_paths.insert(rel_str.clone());
        let hash = SymbolCache::hash_bytes(&bytes);
        if cache.get_if_fresh(&rel_str, &hash).is_some() {
            continue;
        }
        let mtime_ns = fs::metadata(abs)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let text = String::from_utf8_lossy(&bytes);
        if let Some(facts) = extract_file_content(&rel_str, &text) {
            cache.put(&rel_str, hash, mtime_ns, facts);
        }
    }

    cache.prune_missing(&live_paths);
    let _ = cache.save();

    ScanResult {
        facts: cache.all_facts(),
        cache_hits: cache.hit_count,
        cache_misses: cache.miss_count,
        duration_ms: t0.elapsed().as_secs_f64() * 1000.0,
    }
}

/// Projects extracted workspace facts into any of the sCosmos Scenario Lenses.
pub fn build_blueprint_graph(
    repo_root: &str,
    facts: &[ExtractedFileFacts],
    lens: DiagramLens,
    scope: Option<&str>,
) -> BlueprintGraph {
    let t0 = Instant::now();
    let scoped: Vec<&ExtractedFileFacts> = facts
        .iter()
        .filter(|f| match scope {
            Some(s) if !s.trim().is_empty() => f.rel_path.starts_with(s.trim_end_matches('/')),
            _ => true,
        })
        .collect();

    let mut graph = match lens {
        DiagramLens::EntityRelation => build_er_graph(repo_root, &scoped),
        DiagramLens::Sequence => build_sequence_graph(repo_root, &scoped),
        DiagramLens::StateMachine => build_state_graph(repo_root, &scoped),
        DiagramLens::C4Context | DiagramLens::C4Container | DiagramLens::C4Component => {
            let component = build_module_graph(repo_root, &scoped, DiagramLens::C4Component);
            if lens == DiagramLens::C4Component {
                component
            } else {
                rollup_to_orbit(&component, lens)
            }
        }
        DiagramLens::C4Code => build_code_graph(repo_root, &scoped),
        DiagramLens::Dataflow | DiagramLens::BlastRadius | DiagramLens::Runtime => {
            let base = build_module_graph(repo_root, &scoped, lens);
            let mut rolled = rollup_to_orbit(&base, DiagramLens::C4Container);
            rolled.lens = lens;
            rolled
        }
    };

    graph.scope = scope.map(|s| s.to_string());
    graph.generated_at_ms = chrono::Utc::now().timestamp_millis();
    graph.compute_duration_ms = t0.elapsed().as_secs_f64() * 1000.0;
    graph
}

fn build_module_graph(
    repo_root: &str,
    facts: &[&ExtractedFileFacts],
    lens: DiagramLens,
) -> BlueprintGraph {
    let mut graph = BlueprintGraph::empty(repo_root, lens);
    let mut nodes: BTreeMap<String, BlueprintNode> = BTreeMap::new();
    let mut pkg_to_node: BTreeMap<String, String> = BTreeMap::new();
    let mut ipc_handlers: BTreeMap<String, String> = BTreeMap::new();
    let mut table_nodes: BTreeMap<String, String> = BTreeMap::new();

    for f in facts {
        let id = slug_id(&f.rel_path);
        let label = f
            .rel_path
            .rsplit('/')
            .next()
            .unwrap_or(&f.rel_path)
            .to_string();
        let kind = if f.tables.is_empty() {
            if f.rel_path.contains("/crates/") || f.rel_path.ends_with("Cargo.toml") {
                NodeKind::CrateOrPackage
            } else {
                NodeKind::Module
            }
        } else {
            NodeKind::DbTable
        };
        let mut node = BlueprintNode::new(id.clone(), kind, label);
        node.bound_paths = vec![f.rel_path.clone()];
        let pub_count = f.symbols.iter().filter(|s| s.is_public).count();
        node.subtitle = Some(format!("{} · {} sym", f.language, pub_count));
        node.parent_id = f.package_or_crate.as_ref().map(|p| slug_id(&format!("grp_{p}")));
        nodes.insert(id.clone(), node);

        if let Some(pkg) = &f.package_or_crate {
            pkg_to_node.entry(pkg.replace('-', "_")).or_insert_with(|| id.clone());
        }
        for sym in &f.symbols {
            if sym.kind == "ipc" && f.language == "rust" {
                ipc_handlers.insert(sym.name.clone(), id.clone());
            }
        }
        for t in &f.tables {
            table_nodes.insert(t.name.clone(), id.clone());
        }
    }

    let mut edge_set = BTreeSet::new();
    for f in facts {
        let src_id = slug_id(&f.rel_path);
        for e in &f.edges {
            let target_id = if let Some(cmd) = e.target.strip_prefix("ipc::") {
                ipc_handlers.get(cmd).cloned()
            } else if let Some(tbl) = e.target.strip_prefix("table::") {
                table_nodes.get(tbl).cloned()
            } else {
                let norm_t = e.target.replace('-', "_");
                pkg_to_node.get(&norm_t).cloned().or_else(|| {
                    let stem = e
                        .target
                        .trim_start_matches("./")
                        .trim_start_matches("../")
                        .rsplit('/')
                        .next()
                        .unwrap_or(&e.target);
                    facts
                        .iter()
                        .find(|cand| {
                            let cname = cand.rel_path.rsplit('/').next().unwrap_or("");
                            cname.starts_with(stem) && cand.rel_path != f.rel_path
                        })
                        .map(|cand| slug_id(&cand.rel_path))
                })
            };

            if let Some(tid) = target_id {
                if tid != src_id && edge_set.insert((src_id.clone(), tid.clone(), e.kind)) {
                    let mut edge = BlueprintEdge::new(src_id.clone(), tid, e.kind);
                    edge.label = e.label.clone();
                    graph.edges.push(edge);
                }
            }
        }
    }

    graph.nodes = nodes.into_values().collect();
    graph
}

fn build_code_graph(repo_root: &str, facts: &[&ExtractedFileFacts]) -> BlueprintGraph {
    let mut graph = build_module_graph(repo_root, facts, DiagramLens::C4Code);
    for f in facts {
        let file_id = slug_id(&f.rel_path);
        for sym in f.symbols.iter().filter(|s| s.is_public).take(8) {
            let sid = slug_id(&format!("{file_id}_{}", sym.name));
            if graph.nodes.iter().any(|n| n.id == sid) {
                continue;
            }
            let kind = match sym.kind.as_str() {
                "ipc" => NodeKind::IpcCommand,
                "route" => NodeKind::RouteOrEndpoint,
                "table" => NodeKind::DbTable,
                _ => NodeKind::Module,
            };
            let mut n = BlueprintNode::new(sid.clone(), kind, sym.name.clone());
            n.parent_id = Some(file_id.clone());
            n.bound_paths = vec![f.rel_path.clone()];
            n.symbol_name = Some(sym.name.clone());
            n.line_range = Some([sym.line, sym.line]);
            n.subtitle = Some(sym.kind.clone());
            graph.nodes.push(n);
            graph.edges.push(BlueprintEdge::new(file_id.clone(), sid, EdgeKind::Calls));
        }
    }
    graph
}

fn build_er_graph(repo_root: &str, facts: &[&ExtractedFileFacts]) -> BlueprintGraph {
    let mut graph = BlueprintGraph::empty(repo_root, DiagramLens::EntityRelation);
    let mut table_ids = BTreeMap::new();

    for f in facts {
        for t in &f.tables {
            let tid = slug_id(&format!("tbl_{}", t.name));
            let mut node = BlueprintNode::new(tid.clone(), NodeKind::DbTable, t.name.clone());
            node.bound_paths = vec![f.rel_path.clone()];
            node.subtitle = Some(format!("{} cols · {}", t.columns.len(), f.language));
            node.height = 44.0 + (t.columns.len().max(1) as f64) * 20.0;
            node.width = 230.0;
            graph.er_columns.insert(tid.clone(), t.columns.clone());
            table_ids.insert(t.name.clone(), tid);
            graph.nodes.push(node);
        }
    }

    for f in facts {
        for t in &f.tables {
            let Some(src) = table_ids.get(&t.name) else {
                continue;
            };
            for fk in &t.foreign_keys {
                if let Some(dst) = table_ids.get(fk) {
                    let mut edge = BlueprintEdge::new(src.clone(), dst.clone(), EdgeKind::ForeignKey);
                    edge.label = Some("fk".to_string());
                    graph.edges.push(edge);
                }
            }
        }
    }

    graph
}

fn build_sequence_graph(repo_root: &str, facts: &[&ExtractedFileFacts]) -> BlueprintGraph {
    let mut graph = BlueprintGraph::empty(repo_root, DiagramLens::Sequence);
    let mut participants: BTreeMap<String, BlueprintNode> = BTreeMap::new();
    let mut ipc_server: BTreeMap<String, (String, Vec<String>)> = BTreeMap::new();

    for f in facts {
        let mut db_targets = Vec::new();
        for e in &f.edges {
            if let Some(tbl) = e.target.strip_prefix("table::") {
                db_targets.push(tbl.to_string());
            }
        }
        for sym in &f.symbols {
            if sym.kind == "ipc" && f.language == "rust" {
                ipc_server.insert(sym.name.clone(), (f.rel_path.clone(), db_targets.clone()));
            }
        }
    }

    let mut step_idx = 1u32;
    for f in facts {
        for e in &f.edges {
            if e.kind == EdgeKind::Ipc && f.language != "rust" {
                let cmd = e.target.trim_start_matches("ipc::");
                let caller_id = slug_id(&format!("seq_{}", f.package_or_crate.as_deref().unwrap_or("ui")));
                participants.entry(caller_id.clone()).or_insert_with(|| {
                    let mut n = BlueprintNode::new(
                        caller_id.clone(),
                        NodeKind::Container,
                        f.package_or_crate.as_deref().unwrap_or("Client UI"),
                    );
                    n.bound_paths = vec![f.rel_path.clone()];
                    n
                });
                if let Some((srv_path, db_targets)) = ipc_server.get(cmd) {
                    let srv_id = slug_id("seq_backend_ipc");
                    participants.entry(srv_id.clone()).or_insert_with(|| {
                        let mut n = BlueprintNode::new(srv_id.clone(), NodeKind::IpcCommand, "Backend IPC");
                        n.bound_paths = vec![srv_path.clone()];
                        n
                    });
                    graph.sequence_steps.push(SequenceStep {
                        index: step_idx,
                        from_node_id: caller_id.clone(),
                        to_node_id: srv_id.clone(),
                        message: format!("invoke(\"{cmd}\")"),
                        protocol: "IPC".to_string(),
                        source_path: Some(f.rel_path.clone()),
                        diff_state: DiffState::Unchanged,
                    });
                    step_idx += 1;
                    graph.edges.push(BlueprintEdge::new(caller_id, srv_id.clone(), EdgeKind::Ipc));

                    for tbl in db_targets {
                        let db_id = slug_id(&format!("seq_db_{tbl}"));
                        participants.entry(db_id.clone()).or_insert_with(|| {
                            BlueprintNode::new(db_id.clone(), NodeKind::DbTable, tbl.clone())
                        });
                        graph.sequence_steps.push(SequenceStep {
                            index: step_idx,
                            from_node_id: srv_id.clone(),
                            to_node_id: db_id.clone(),
                            message: format!("query {tbl}"),
                            protocol: "SQL".to_string(),
                            source_path: Some(srv_path.clone()),
                            diff_state: DiffState::Unchanged,
                        });
                        step_idx += 1;
                        graph.edges.push(BlueprintEdge::new(srv_id.clone(), db_id, EdgeKind::ReadsWrites));
                    }
                }
            } else if e.kind == EdgeKind::Http {
                let svc_id = slug_id(&format!("seq_{}", f.package_or_crate.as_deref().unwrap_or("api")));
                participants.entry(svc_id.clone()).or_insert_with(|| {
                    let mut n = BlueprintNode::new(
                        svc_id.clone(),
                        NodeKind::Container,
                        f.package_or_crate.as_deref().unwrap_or("API Server"),
                    );
                    n.bound_paths = vec![f.rel_path.clone()];
                    n
                });
                let actor_id = "seq_client".to_string();
                participants
                    .entry(actor_id.clone())
                    .or_insert_with(|| BlueprintNode::new(actor_id.clone(), NodeKind::Actor, "Client"));
                graph.sequence_steps.push(SequenceStep {
                    index: step_idx,
                    from_node_id: actor_id.clone(),
                    to_node_id: svc_id.clone(),
                    message: e.target.clone(),
                    protocol: "HTTP".to_string(),
                    source_path: Some(f.rel_path.clone()),
                    diff_state: DiffState::Unchanged,
                });
                step_idx += 1;
                graph.edges.push(BlueprintEdge::new(actor_id, svc_id, EdgeKind::Http));
            }
        }
    }

    graph.nodes = participants.into_values().collect();
    graph
}

fn build_state_graph(repo_root: &str, facts: &[&ExtractedFileFacts]) -> BlueprintGraph {
    let mut graph = BlueprintGraph::empty(repo_root, DiagramLens::StateMachine);
    let mut nodes = BTreeMap::new();
    for f in facts {
        for (from, to, label) in &f.state_transitions {
            let fid = slug_id(from);
            let tid = slug_id(to);
            nodes.entry(fid.clone()).or_insert_with(|| {
                let mut n = BlueprintNode::new(fid.clone(), NodeKind::StateNode, from.clone());
                n.bound_paths = vec![f.rel_path.clone()];
                n
            });
            nodes.entry(tid.clone()).or_insert_with(|| {
                let mut n = BlueprintNode::new(tid.clone(), NodeKind::StateNode, to.clone());
                n.bound_paths = vec![f.rel_path.clone()];
                n
            });
            let mut e = BlueprintEdge::new(fid, tid, EdgeKind::TransitionsTo);
            e.label = label.clone();
            graph.edges.push(e);
        }
    }
    graph.nodes = nodes.into_values().collect();
    graph
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_cross_language_tauri_sequence_and_er_links() {
        let ui = extract_file_content(
            "apps/desktop/src/App.tsx",
            r#"
            import { invoke } from "@tauri-apps/api/core";
            export async function runLogin() { return invoke<string>("login_user"); }
            "#,
        )
        .unwrap();
        let rs = extract_file_content(
            "crates/auth/src/lib.rs",
            r#"
            #[tauri::command]
            pub async fn login_user() {
                let _q = "SELECT * FROM users";
            }
            pub enum SessionState {
                Idle,
                Authenticating,
                Active,
            }
            "#,
        )
        .unwrap();
        let sql = extract_file_content(
            "migrations/001.sql",
            r#"
            CREATE TABLE users (
                id TEXT PRIMARY KEY,
                email TEXT NOT NULL
            );
            CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id)
            );
            "#,
        )
        .unwrap();

        let all = vec![ui, rs, sql];
        let seq = build_blueprint_graph("/repo", &all, DiagramLens::Sequence, None);
        assert!(seq.sequence_steps.len() >= 2, "expected invoke -> sql sequence steps");
        assert!(seq.sequence_steps.iter().any(|s| s.message.contains("login_user")));
        assert!(seq.sequence_steps.iter().any(|s| s.message.contains("users")));

        let er = build_blueprint_graph("/repo", &all, DiagramLens::EntityRelation, None);
        assert_eq!(er.nodes.len(), 2);
        assert_eq!(er.edges.len(), 1);
        assert_eq!(er.edges[0].kind, EdgeKind::ForeignKey);

        let st = build_blueprint_graph("/repo", &all, DiagramLens::StateMachine, None);
        assert_eq!(st.nodes.len(), 3);
        assert_eq!(st.edges.len(), 2);
    }
}
