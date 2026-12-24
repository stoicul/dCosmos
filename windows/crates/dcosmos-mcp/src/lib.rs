use dcosmos_cache::SymbolCache;
use dcosmos_core::{slug_id, DiagramLens};
use dcosmos_docs::{apply_managed_patches, scan_docs};
use dcosmos_extract::{build_blueprint_graph, scan_workspace_incremental};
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

        let focus_resp = handle_mcp_request(
            &dir,
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"report_agent_focus","arguments":{"agentName":"TestAgent","taskSummary":"Refactor auth","targetPaths":["src/auth.rs"]}}}"#,
        )
        .unwrap();
        assert!(focus_resp.contains("Focused TestAgent"));
        let log = fs::read_to_string(dir.join(".git/dcosmos/agent-intents.jsonl")).unwrap();
        assert!(log.contains("Refactor auth"));

        let _ = fs::remove_dir_all(&dir);
    }
}
