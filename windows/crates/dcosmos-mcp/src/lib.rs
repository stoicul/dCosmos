use dcosmos_cache::SymbolCache;
use dcosmos_core::{slug_id, DiagramLens};
use dcosmos_docs::{apply_managed_patches, scan_docs};
use dcosmos_extract::{
    build_blueprint_graph, extract_element_internals, extract_handler_logic_flow,
    scan_workspace_incremental, search_repo_cached,
};
use dcosmos_git::{
    commits_ahead_count, list_committed_changed_files_between, list_dirty_files,
    resolve_head_oid_fast,
};
use dcosmos_layout::layout_graph;
use dcosmos_mermaid::emit_mermaid;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::{BufRead, Write};
use std::path::Path;

/// Handles a single JSON-RPC 2.0 MCP request line against `repo_root`.
pub fn handle_mcp_request(repo_root: &Path, raw_json: &str) -> Option<String> {
    let req: Value = serde_json::from_str(raw_json).ok()?;
    let id = req.get("id")?.clone();
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    let result = match method {
        "initialize" => json!({
            "protocolVersion": "2024-11-05",
            "serverInfo": { "name": "dcosmos-mcp", "version": "0.1.0" },
            "capabilities": { "tools": {} }
        }),
        "tools/list" => json!({
            "tools": [
                {
                    "name": "get_system_blueprint",
                    "description": "Returns a compact Mermaid architecture blueprint and node-to-path index.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "lens": { "type": "string" },
                            "scope": { "type": "string" }
                        }
                    }
                },
                {
                    "name": "get_blast_radius",
                    "description": "Returns affected modules and docs for a list of repo-relative file paths.",
                    "inputSchema": {
                        "type": "object",
                        "required": ["paths"],
                        "properties": {
                            "paths": { "type": "array", "items": { "type": "string" } }
                        }
                    }
                },
                {
                    "name": "report_agent_focus",
                    "description": "Broadcasts active coding agent focus so the dCosmos canvas highlights touched subsystems live.",
                    "inputSchema": {
                        "type": "object",
                        "required": ["agentName", "taskSummary", "targetPaths"],
                        "properties": {
                            "agentName": { "type": "string" },
                            "taskSummary": { "type": "string" },
                            "targetPaths": { "type": "array", "items": { "type": "string" } }
                        }
                    }
                },
                {
                    "name": "sync_managed_docs",
                    "description": "Surgically syncs %% @dcosmos-sync Mermaid blocks across Markdown and Astro Starlight MDX files.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "dryRun": { "type": "boolean" }
                        }
                    }
                },
                {
                    "name": "get_system_map",
                    "description": "Reads the high-level cross-project architecture Markdown file (docs/architecture.md or custom relPath).",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "relPath": { "type": "string" }
                        }
                    }
                },
                {
                    "name": "upsert_system_map",
                    "description": "Creates or updates the high-level cross-project Mermaid architecture block in docs/architecture.md (preserving surrounding human prose).",
                    "inputSchema": {
                        "type": "object",
                        "required": ["mermaid"],
                        "properties": {
                            "relPath": { "type": "string" },
                            "title": { "type": "string" },
                            "mermaid": { "type": "string" },
                            "summary": { "type": "string" }
                        }
                    }
                },
                {
                    "name": "query_system_context",
                    "description": "Zero-scan read of execution zone, runtime bindings, handler logic flow, and saved .dcosmos/notes memories for an element or handler.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "element": { "type": "string" },
                            "handlerId": { "type": "string" },
                            "depth": { "type": "string", "enum": ["overview", "internals", "logic"] },
                            "includeMemories": { "type": "boolean" }
                        }
                    }
                },
                {
                    "name": "search_system",
                    "description": "Fast ranked search across cached services, handlers, runtime bindings (KV/D1/Queue/env), tables, symbols, and screen memory notes.",
                    "inputSchema": {
                        "type": "object",
                        "required": ["query"],
                        "properties": {
                            "query": { "type": "string" },
                            "kind": { "type": "string" },
                            "limit": { "type": "integer" }
                        }
                    }
                },
                {
                    "name": "get_architecture_drift_since_commit",
                    "description": "Checks current Git HEAD and dirty files against anchoredCommit in docs/architecture.md and .dcosmos/notes/*.md to list only impacted artifacts.",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "relPath": { "type": "string" }
                        }
                    }
                }
            ]
        }),
        "tools/call" => {
            let tool = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            execute_tool(repo_root, tool, &args)
        }
        _ => json!({ "ok": true }),
    };

    let resp = json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    });
    serde_json::to_string(&resp).ok()
}

fn execute_tool(repo_root: &Path, tool: &str, args: &Value) -> Value {
    match tool {
        "get_system_blueprint" => {
            let lens = args
                .get("lens")
                .and_then(|v| v.as_str())
                .and_then(DiagramLens::from_directive_str)
                .unwrap_or(DiagramLens::C4Container);
            let scope = args.get("scope").and_then(|v| v.as_str());
            let mut cache = SymbolCache::load(repo_root);
            let scan = scan_workspace_incremental(repo_root, &mut cache);
            let mut graph = build_blueprint_graph(
                &repo_root.to_string_lossy(),
                &scan.facts,
                lens,
                scope,
            );
            layout_graph(&mut graph, &BTreeMap::new());
            let mermaid = emit_mermaid(&graph, "mcp-blueprint");
            json!({
                "content": [{ "type": "text", "text": mermaid }]
            })
        }
        "get_blast_radius" => {
            let target_paths: Vec<String> = args
                .get("paths")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();
            let mut cache = SymbolCache::load(repo_root);
            let scan = scan_workspace_incremental(repo_root, &mut cache);
            let graph = build_blueprint_graph(
                &repo_root.to_string_lossy(),
                &scan.facts,
                DiagramLens::C4Component,
                None,
            );
            let touched_ids: Vec<String> = graph
                .nodes
                .iter()
                .filter(|n| n.bound_paths.iter().any(|p| target_paths.iter().any(|t| p.contains(t))))
                .map(|n| n.id.clone())
                .collect();
            let dependents: Vec<String> = graph
                .edges
                .iter()
                .filter(|e| touched_ids.contains(&e.target_id))
                .map(|e| e.source_id.clone())
                .collect();
            let docs = scan_docs(repo_root, &scan.facts, None);
            let affected_docs: Vec<String> = docs
                .into_iter()
                .filter(|d| !d.managed_blocks.is_empty() || !d.broken_refs.is_empty())
                .map(|d| d.rel_path)
                .collect();
            json!({
                "content": [{
                    "type": "text",
                    "text": serde_json::to_string_pretty(&json!({
                        "touchedNodes": touched_ids,
                        "upstreamDependents": dependents,
                        "docsToReview": affected_docs
                    })).unwrap_or_default()
                }]
            })
        }
        "report_agent_focus" => {
            let agent_name = args
                .get("agentName")
                .and_then(|v| v.as_str())
                .unwrap_or("Coding Agent");
            let task = args
                .get("taskSummary")
                .and_then(|v| v.as_str())
                .unwrap_or("Editing codebase");
            let paths: Vec<String> = args
                .get("targetPaths")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let agent_id = format!("mcp:{}", slug_id(agent_name));
            let record = json!({
                "agentId": agent_id,
                "agentName": agent_name,
                "taskSummary": task,
                "targetPaths": paths,
                "timestampMs": chrono::Utc::now().timestamp_millis()
            });
            let dir = repo_root.join(".git").join("dcosmos");
            let _ = fs::create_dir_all(&dir);
            if let Ok(mut file) = OpenOptions::new()
                .create(true)
                .append(true)
                .open(dir.join("agent-intents.jsonl"))
            {
                let _ = writeln!(file, "{}", record);
            }
            json!({
                "content": [{ "type": "text", "text": format!("Focused {agent_name} on {} path(s)", paths.len()) }]
            })
        }
        "sync_managed_docs" => {
            let dry_run = args.get("dryRun").and_then(|v| v.as_bool()).unwrap_or(true);
            let mut cache = SymbolCache::load(repo_root);
            let scan = scan_workspace_incremental(repo_root, &mut cache);
            let docs = scan_docs(repo_root, &scan.facts, None);
            let mut updated = 0u32;
            if !dry_run {
                for doc in &docs {
                    if doc.managed_block_count == 0 {
                        continue;
                    }
                    if let Ok(n) = apply_managed_patches(repo_root, &doc.rel_path, |sync| {
                        let mut g = build_blueprint_graph(
                            &repo_root.to_string_lossy(),
                            &scan.facts,
                            sync.lens,
                            sync.scope.as_deref(),
                        );
                        layout_graph(&mut g, &BTreeMap::new());
                        g
                    }) {
                        updated += n;
                    }
                }
            }
            json!({
                "content": [{ "type": "text", "text": format!("dryRun={dry_run}, updatedBlocks={updated}") }]
            })
        }
        "get_system_map" => {
            let rel = args
                .get("relPath")
                .and_then(|v| v.as_str())
                .unwrap_or("docs/architecture.md");
            let path = repo_root.join(rel);
            match fs::read_to_string(&path) {
                Ok(text) => json!({
                    "content": [{ "type": "text", "text": text }]
                }),
                Err(_) => json!({
                    "content": [{ "type": "text", "text": format!("No system map found at {rel}. Use upsert_system_map to create one.") }]
                }),
            }
        }
        "upsert_system_map" => {
            let rel = args
                .get("relPath")
                .and_then(|v| v.as_str())
                .unwrap_or("docs/architecture.md");
            let title = args
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("System Architecture Map");
            let summary = args
                .get("summary")
                .and_then(|v| v.as_str())
                .unwrap_or("High-level cross-project architecture maintained by humans and AI agents via dcosmos-mcp.");
            let mermaid = args
                .get("mermaid")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();

            if mermaid.is_empty() {
                return json!({
                    "isError": true,
                    "content": [{ "type": "text", "text": "mermaid argument must not be empty" }]
                });
            }

            let target = repo_root.join(rel);
            if let Some(parent) = target.parent() {
                if let Err(e) = fs::create_dir_all(parent) {
                    return json!({
                        "isError": true,
                        "content": [{ "type": "text", "text": format!("Failed to create dir: {e}") }]
                    });
                }
            }

            let updated_body = if let Ok(existing) = fs::read_to_string(&target) {
                let marker = "```mermaid";
                if let Some(start_idx) = existing.find(marker) {
                    let after_open = start_idx + marker.len();
                    if let Some(end_rel) = existing[after_open..].find("```") {
                        let end_idx = after_open + end_rel;
                        let mut out = String::with_capacity(existing.len() + mermaid.len() + 32);
                        out.push_str(&existing[..after_open]);
                        out.push('\n');
                        out.push_str(mermaid);
                        out.push('\n');
                        out.push_str(&existing[end_idx..]);
                        out
                    } else {
                        format!("{existing}\n\n```mermaid\n{mermaid}\n```\n")
                    }
                } else {
                    format!("{existing}\n\n## Architecture Diagram\n\n```mermaid\n{mermaid}\n```\n")
                }
            } else {
                format!(
                    "---\ntitle: {title}\ntype: system-map\n---\n\n# {title}\n\n{summary}\n\n## Cross-Project Topology\n\n```mermaid\n%% @dcosmos-sync id=\"system-map\" lens=\"c4-context\"\n{mermaid}\n```\n\n## Notes & Decisions\n\nAdd architectural notes, environment links, and cloud service ownership here.\n"
                )
            };

            match fs::write(&target, updated_body) {
                Ok(_) => json!({
                    "content": [{ "type": "text", "text": format!("Updated system map at {rel}") }]
                }),
                Err(e) => json!({
                    "isError": true,
                    "content": [{ "type": "text", "text": format!("Failed to write {rel}: {e}") }]
                }),
            }
        }
        "query_system_context" => {
            let default_el = repo_root
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("project");
            let element = args
                .get("element")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(default_el);
            let handler_id = args.get("handlerId").and_then(|v| v.as_str());
            let depth = args
                .get("depth")
                .and_then(|v| v.as_str())
                .unwrap_or(if handler_id.is_some() { "logic" } else { "internals" });
            let include_memories = args
                .get("includeMemories")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);

            let internals = extract_element_internals(repo_root, element, None);
            let logic = if depth == "logic" {
                handler_id
                    .and_then(|hid| extract_handler_logic_flow(repo_root, element, hid).ok())
                    .or_else(|| {
                        internals
                            .handlers
                            .first()
                            .and_then(|h| extract_handler_logic_flow(repo_root, element, &h.id).ok())
                    })
            } else {
                None
            };
            let memories: Vec<Value> = if include_memories {
                let notes_dir = repo_root.join(".dcosmos").join("notes");
                fs::read_dir(&notes_dir)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
                    .filter_map(|e| {
                        let raw = fs::read_to_string(e.path()).ok()?;
                        let name = e.file_name().to_string_lossy().to_string();
                        Some(json!({ "relPath": format!(".dcosmos/notes/{name}"), "preview": raw.chars().take(1200).collect::<String>() }))
                    })
                    .take(8)
                    .collect()
            } else {
                Vec::new()
            };
            let head_oid = resolve_head_oid_fast(repo_root);
            let payload = json!({
                "element": element,
                "depth": depth,
                "headCommit": head_oid,
                "zone": internals.zone.map(|z| z.as_str()),
                "runtimeKind": internals.runtime_kind,
                "bindings": internals.bindings,
                "handlers": internals.handlers,
                "logicFlow": logic,
                "memories": memories
            });
            json!({
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&payload).unwrap_or_default() }]
            })
        }
        "search_system" => {
            let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
            let kind = args.get("kind").and_then(|v| v.as_str());
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
            let hits = search_repo_cached(repo_root, query, kind, limit);
            json!({
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&hits).unwrap_or_default() }]
            })
        }
        "get_architecture_drift_since_commit" => {
            let rel = args
                .get("relPath")
                .and_then(|v| v.as_str())
                .unwrap_or("docs/architecture.md");
            let head_oid = resolve_head_oid_fast(repo_root);
            let dirty = list_dirty_files(repo_root);
            let mut anchored: Option<String> = None;
            if let Ok(arch_md) = fs::read_to_string(repo_root.join(rel)) {
                let repo_name = repo_root
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("");
                for line in arch_md.lines().take(32) {
                    let t = line.trim();
                    if let Some((k, v)) = t.split_once(':') {
                        let key = k.trim().trim_matches('"');
                        let val = v.trim().trim_matches('"').trim_matches('\'');
                        if key == "anchoredCommit" && !val.is_empty() {
                            anchored = Some(val.to_string());
                        } else if !repo_name.is_empty() && (key == repo_name || key.ends_with(&format!("/{repo_name}"))) && val.len() >= 7 && val.chars().all(|c| c.is_ascii_hexdigit()) {
                            anchored = Some(val.to_string());
                        }
                    }
                }
            }
            let (commits_ahead, committed_changed) = match &anchored {
                Some(base) => {
                    if head_oid
                        .as_deref()
                        .is_some_and(|h| h.starts_with(base.as_str()) || base.starts_with(h))
                    {
                        (0, Vec::new())
                    } else {
                        (
                            commits_ahead_count(repo_root, base),
                            list_committed_changed_files_between(repo_root, base, "HEAD"),
                        )
                    }
                }
                None => (0, Vec::new()),
            };
            let topology_impacted = committed_changed.iter().any(|p| {
                let low = p.to_ascii_lowercase();
                low.ends_with("wrangler.toml")
                    || low.ends_with("wrangler.json")
                    || low.ends_with("wrangler.jsonc")
                    || low.ends_with("cargo.toml")
                    || low.ends_with("package.json")
                    || low.ends_with("dockerfile")
                    || low.ends_with("docker-compose.yml")
                    || low.ends_with("schema.prisma")
                    || low.ends_with(".sql")
            });
            let mut stale_notes = Vec::new();
            let notes_dir = repo_root.join(".dcosmos").join("notes");
            if commits_ahead > 0 {
                if let Ok(entries) = fs::read_dir(&notes_dir) {
                    for entry in entries.flatten() {
                        let p = entry.path();
                        if p.extension().and_then(|x| x.to_str()) != Some("md") {
                            continue;
                        }
                        if let Ok(raw) = fs::read_to_string(&p) {
                            if committed_changed.iter().any(|cf| raw.contains(cf)) {
                                stale_notes.push(format!(
                                    ".dcosmos/notes/{}",
                                    entry.file_name().to_string_lossy()
                                ));
                            }
                        }
                    }
                }
            }
            json!({
                "content": [{
                    "type": "text",
                    "text": serde_json::to_string_pretty(&json!({
                        "headCommit": head_oid,
                        "anchoredCommit": anchored,
                        "commitsAhead": commits_ahead,
                        "dirtyCount": dirty.len(),
                        "dirtyFiles": dirty,
                        "changedFiles": committed_changed,
                        "topologyImpacted": topology_impacted,
                        "staleNotes": stale_notes
                    })).unwrap_or_default()
                }]
            })
        }
        _ => json!({ "isError": true, "content": [{ "type": "text", "text": format!("Unknown tool: {tool}") }] }),
    }
}

/// Runs the stdio JSON-RPC 2.0 MCP server loop.
pub fn run_stdio_server(repo_root: &Path) -> std::io::Result<()> {
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        if let Some(resp) = handle_mcp_request(repo_root, &line) {
            writeln!(stdout, "{resp}")?;
            stdout.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_lists_tools_and_records_agent_focus() {
        let dir = std::env::temp_dir().join(format!("dcosmos_mcp_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".git")).unwrap();

        let list_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}"#,
        )
        .unwrap();
        assert!(list_resp.contains("get_system_blueprint"));
        assert!(list_resp.contains("report_agent_focus"));
        assert!(list_resp.contains("query_system_context"));
        assert!(list_resp.contains("search_system"));
        assert!(list_resp.contains("get_architecture_drift_since_commit"));

        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(
            dir.join("wrangler.toml"),
            "name = \"email-worker\"\n[[kv_namespaces]]\nbinding = \"ALLOWLIST_KV\"\nid = \"1\"\n",
        )
        .unwrap();
        fs::write(
            dir.join("src/index.ts"),
            "export default {\n  async email(message: any, env: any) {\n    return env.ALLOWLIST_KV.get(message.from);\n  }\n};\n",
        )
        .unwrap();
        let ctx_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"query_system_context","arguments":{"depth":"logic"}}}"#,
        )
        .unwrap();
        assert!(ctx_resp.contains("edge"));
        assert!(ctx_resp.contains("ALLOWLIST_KV"));

        let search_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"search_system","arguments":{"query":"ALLOWLIST_KV"}}}"#,
        )
        .unwrap();
        assert!(search_resp.contains("ALLOWLIST_KV"));

        let focus_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"report_agent_focus","arguments":{"agentName":"TestAgent","taskSummary":"Refactor auth","targetPaths":["src/auth.rs"]}}}"#,
        )
        .unwrap();
        assert!(focus_resp.contains("Focused TestAgent"));
        let log = fs::read_to_string(dir.join(".git/dcosmos/agent-intents.jsonl")).unwrap();
        assert!(log.contains("Refactor auth"));

        let upsert_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"upsert_system_map","arguments":{"title":"Cloud Map","mermaid":"flowchart LR\n  api[API] --> db[(Postgres)]"}}}"#,
        )
        .unwrap();
        assert!(upsert_resp.contains("Updated system map"));

        let get_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_system_map","arguments":{}}}"#,
        )
        .unwrap();
        assert!(get_resp.contains("Cloud Map"));
        assert!(get_resp.contains("Postgres"));

        // Re-upsert preserves human notes outside the mermaid block.
        let _ = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"upsert_system_map","arguments":{"mermaid":"flowchart LR\n  api[API] --> cache[(Redis)]"}}}"#,
        );
        let updated = fs::read_to_string(dir.join("docs/architecture.md")).unwrap();
        assert!(updated.contains("Redis"));
        assert!(updated.contains("Notes & Decisions"));

        let _ = fs::remove_dir_all(&dir);
    }
}
