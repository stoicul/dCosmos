use dcosmos_cache::SymbolCache;
use dcosmos_core::{
    compute_blueprint_diff, evaluate_rules, load_rules_file, merge_diff_into_graph, slug_id,
    AgentStreamOverlay, AppSettings, BlueprintGraph, DiagramLens, DocTargetSummary,
    DoctorCheckItem, DoctorReport, ManagedBlockPatch, WorkspaceEntry,
};
use dcosmos_docs::{
    apply_managed_patches, detect_repo_framework, preview_managed_patches, scan_docs,
};
use dcosmos_extract::{build_blueprint_graph, extract_file_content, scan_workspace_incremental};
use dcosmos_git::{
    current_branch, install_git_hook, is_git_repo, list_changed_files_since, list_dirty_files,
    list_worktrees, read_file_at_ref, run_git,
};
use dcosmos_layout::{layout_graph, NodeAnchor};
use dcosmos_mermaid::emit_mermaid;
use dcosmos_watcher::{
    read_mcp_agent_intents, snapshot_listening_ports, start_workspace_watcher,
    WorkspaceWatcherHandle,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct ObservatoryState {
    anchors_by_repo: Mutex<BTreeMap<String, BTreeMap<String, NodeAnchor>>>,
    active_watcher: Mutex<Option<(String, WorkspaceWatcherHandle)>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWorkspacePayload {
    pub repo_root: String,
    pub graph: BlueprintGraph,
    pub docs: Vec<DocTargetSummary>,
    pub agents: Vec<AgentStreamOverlay>,
    pub doctor: DoctorReport,
    pub mermaid_preview: String,
}

fn settings_file_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("dCosmos").join("settings.json")
}

fn load_settings_from_disk() -> AppSettings {
    let p = settings_file_path();
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings_to_disk(settings: &AppSettings) -> Result<(), String> {
    let p = settings_file_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(p, json).map_err(|e| e.to_string())
}

fn build_agents(repo_root: &Path, graph: &mut BlueprintGraph) -> Vec<AgentStreamOverlay> {
    let mut agents = Vec::new();
    let now_ms = chrono::Utc::now().timestamp_millis();

    for wt in list_worktrees(repo_root) {
        if wt.dirty_paths.is_empty() && !wt.is_primary {
            continue;
        }
        let agent_id = format!("wt:{}", slug_id(wt.branch.as_deref().unwrap_or("main")));
        let touched: Vec<String> = graph
            .nodes
            .iter()
            .filter(|n| {
                n.bound_paths
                    .iter()
                    .any(|p| wt.dirty_paths.iter().any(|d| d.starts_with(p) || p.starts_with(d)))
            })
            .map(|n| n.id.clone())
            .collect();
        for n in &mut graph.nodes {
            if touched.contains(&n.id) && !n.active_agent_ids.contains(&agent_id) {
                n.active_agent_ids.push(agent_id.clone());
            }
        }
        if !wt.dirty_paths.is_empty() || wt.is_primary {
            agents.push(AgentStreamOverlay {
                agent_id,
                label: wt
                    .branch
                    .clone()
                    .map(|b| format!("Branch {b}"))
                    .unwrap_or_else(|| "Primary Worktree".to_string()),
                source: "worktree".to_string(),
                worktree_path: wt.path,
                branch_name: wt.branch,
                declared_intent: if wt.dirty_paths.is_empty() {
                    Some("Clean working tree".to_string())
                } else {
                    Some(format!("{} modified file(s)", wt.dirty_paths.len()))
                },
                touched_node_ids: touched,
                dirty_file_count: wt.dirty_paths.len() as u32,
                last_activity_at_ms: now_ms,
            });
        }
    }

    for mut mcp in read_mcp_agent_intents(repo_root) {
        let touched_ids: Vec<String> = graph
            .nodes
            .iter()
            .filter(|n| {
                n.bound_paths.iter().any(|bp| {
                    mcp.touched_node_ids
                        .iter()
                        .any(|tp| bp.contains(tp) || tp.contains(bp))
                })
            })
            .map(|n| n.id.clone())
            .collect();
        for n in &mut graph.nodes {
            if touched_ids.contains(&n.id) && !n.active_agent_ids.contains(&mcp.agent_id) {
                n.active_agent_ids.push(mcp.agent_id.clone());
            }
        }
        mcp.touched_node_ids = touched_ids;
        agents.push(mcp);
    }

    agents
}

fn build_doctor_report(
    repo_root: &Path,
    cache_hits: u32,
    cache_misses: u32,
    indexed_files: u32,
    index_ms: f64,
    docs: &[DocTargetSummary],
    rule_violations: u32,
) -> DoctorReport {
    let managed_blocks: u32 = docs.iter().map(|d| d.managed_block_count).sum();
    let drifted_blocks: u32 = docs.iter().map(|d| d.drifted_block_count).sum();
    let broken_refs: u32 = docs.iter().map(|d| d.broken_refs.len() as u32).sum();

    let penalty = (drifted_blocks * 6) + (broken_refs * 4) + (rule_violations * 10);
    let score = 100u32.saturating_sub(penalty.min(85));

    let fw = detect_repo_framework(repo_root);
    let checks = vec![
        DoctorCheckItem {
            id: "framework".into(),
            label: "Docs Framework Detection".into(),
            status: if fw.is_some() { "ok" } else { "warn" }.into(),
            detail: fw
                .map(|f| format!("{f:?}"))
                .unwrap_or_else(|| "No docs/ or README.md detected".into()),
        },
        DoctorCheckItem {
            id: "cache".into(),
            label: "SIMD blake3 Symbol Cache".into(),
            status: "ok".into(),
            detail: format!("{indexed_files} files ({cache_hits} hits / {cache_misses} misses) in {index_ms:.1} ms"),
        },
        DoctorCheckItem {
            id: "drift".into(),
            label: "Managed Mermaid Blueprints".into(),
            status: if drifted_blocks == 0 { "ok" } else { "warn" }.into(),
            detail: format!("{managed_blocks} managed block(s), {drifted_blocks} drifted"),
        },
        DoctorCheckItem {
            id: "refs".into(),
            label: "Code & Link References".into(),
            status: if broken_refs == 0 { "ok" } else { "warn" }.into(),
            detail: format!("{broken_refs} broken file/link reference(s)"),
        },
        DoctorCheckItem {
            id: "rules".into(),
            label: "Architecture Boundary Rules".into(),
            status: if rule_violations == 0 { "ok" } else { "error" }.into(),
            detail: format!("{rule_violations} violation(s) against .dcosmos/rules.toml"),
        },
    ];

    DoctorReport {
        repo_root: repo_root.to_string_lossy().to_string(),
        health_score: score,
        total_files_indexed: indexed_files,
        cache_hit_count: cache_hits,
        cache_miss_count: cache_misses,
        index_duration_ms: index_ms,
        total_doc_files: docs.len() as u32,
        managed_blocks,
        drifted_blocks,
        broken_ref_count: broken_refs,
        rule_violation_count: rule_violations,
        checks,
        undocumented_hot_dirs: Vec::new(),
    }
}

fn assemble_workspace(
    repo_root: &Path,
    lens: DiagramLens,
    scope: Option<&str>,
    base_ref: &str,
    anchors: &BTreeMap<String, NodeAnchor>,
) -> OpenWorkspacePayload {
    let mut cache = SymbolCache::load(repo_root);
    let scan = scan_workspace_incremental(repo_root, &mut cache);

    let changed = if is_git_repo(repo_root) {
        list_changed_files_since(repo_root, base_ref)
    } else {
        Vec::new()
    };
    let mut base_facts = scan.facts.clone();
    for rel in &changed {
        base_facts.retain(|f| f.rel_path != *rel);
        if let Some(old_text) = read_file_at_ref(repo_root, base_ref, rel) {
            if let Some(old_f) = extract_file_content(rel, &old_text) {
                base_facts.push(old_f);
            }
        }
    }
    let diff = compute_blueprint_diff(base_ref, &base_facts, &scan.facts);

    let mut graph = build_blueprint_graph(
        &repo_root.to_string_lossy(),
        &scan.facts,
        lens,
        scope,
    );
    merge_diff_into_graph(&mut graph, &diff);

    let rules = load_rules_file(repo_root);
    let rule_violations = evaluate_rules(&mut graph, &rules);
    let agents = build_agents(repo_root, &mut graph);

    if lens == DiagramLens::Runtime {
        let ports = snapshot_listening_ports();
        if let Some(first_port) = ports.first() {
            if let Some(node) = graph.nodes.first_mut() {
                node.active_runtime_port = Some(first_port.port);
            }
        }
    }

    layout_graph(&mut graph, anchors);

    let docs = scan_docs(repo_root, &scan.facts, Some(&graph));
    for doc in &docs {
        if !doc.broken_refs.is_empty() || doc.drifted_block_count > 0 {
            if let Some(n) = graph
                .nodes
                .iter_mut()
                .find(|n| n.bound_paths.iter().any(|p| doc.rel_path.starts_with(p)))
            {
                n.drift_warning_count = n
                    .drift_warning_count
                    .saturating_add(doc.drifted_block_count + doc.broken_refs.len() as u32);
            }
        }
    }

    let mermaid_preview = emit_mermaid(&graph, "observatory-live");
    let doctor = build_doctor_report(
        repo_root,
        scan.cache_hits,
        scan.cache_misses,
        scan.facts.len() as u32,
        scan.duration_ms,
        &docs,
        rule_violations,
    );

    OpenWorkspacePayload {
        repo_root: repo_root.to_string_lossy().to_string(),
        graph,
        docs,
        agents,
        doctor,
        mermaid_preview,
    }
}

fn ensure_watcher(app: &AppHandle, state: &ObservatoryState, repo_root: &str) {
    let mut guard = state.active_watcher.lock().unwrap();
    if let Some((existing, _)) = guard.as_ref() {
        if existing == repo_root {
            return;
        }
    }
    let handle_app = app.clone();
    let repo_owned = repo_root.to_string();
    if let Ok(watcher) = start_workspace_watcher(PathBuf::from(repo_root), move |paths| {
        let _ = handle_app.emit(
            "dcosmos://workspace-delta",
            serde_json::json!({
                "repoRoot": repo_owned,
                "changedPaths": paths,
                "timestampMs": chrono::Utc::now().timestamp_millis()
            }),
        );
    }) {
        *guard = Some((repo_root.to_string(), watcher));
    }
}

#[tauri::command]
async fn open_workspace(
    app: AppHandle,
    state: State<'_, ObservatoryState>,
    repo_path: String,
    lens: Option<DiagramLens>,
    scope: Option<String>,
    base_ref: Option<String>,
) -> Result<OpenWorkspacePayload, String> {
    let root = PathBuf::from(&repo_path);
    if !root.is_dir() {
        return Err(format!("Directory does not exist: {repo_path}"));
    }
    ensure_watcher(&app, &state, &repo_path);
    let anchors = state
        .anchors_by_repo
        .lock()
        .unwrap()
        .get(&repo_path)
        .cloned()
        .unwrap_or_default();

    let use_lens = lens.unwrap_or(DiagramLens::C4Container);
    let use_base = base_ref.unwrap_or_else(|| "HEAD".to_string());
    let payload = tauri::async_runtime::spawn_blocking(move || {
        assemble_workspace(&root, use_lens, scope.as_deref(), &use_base, &anchors)
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(payload)
}

fn make_workspace_entry(p: &Path) -> Option<WorkspaceEntry> {
    if !p.is_dir() {
        return None;
    }
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| p.to_string_lossy().to_string());
    let has_git = p.join(".git").exists();
    let dirty = if has_git { list_dirty_files(p).len() as u32 } else { 0 };
    let wts = if has_git { list_worktrees(p).len() as u32 } else { 1 };
    Some(WorkspaceEntry {
        path: p.to_string_lossy().to_string(),
        name,
        doc_framework: detect_repo_framework(p),
        branch: if has_git { current_branch(p) } else { None },
        dirty_count: dirty,
        worktree_count: wts,
        drift_count: 0,
        active_agent_count: if dirty > 0 { 1 } else { 0 },
    })
}

fn canonical_path_key(raw: &str) -> String {
    let trimmed = raw.trim().replace('/', "\\").trim_end_matches('\\').to_string();
    #[cfg(windows)]
    {
        trimmed.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        trimmed
    }
}

#[tauri::command]
async fn scan_workspaces(
    roots: Vec<String>,
    pinned_repos: Option<Vec<String>>,
) -> Result<Vec<WorkspaceEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries = Vec::new();
        let mut seen = std::collections::BTreeSet::new();

        // Always include explicitly pinned / recent projects (even without .git or docs/ yet).
        if let Some(pinned) = pinned_repos {
            for repo_s in pinned {
                let p = PathBuf::from(&repo_s);
                let key = canonical_path_key(&repo_s);
                if seen.contains(&key) {
                    continue;
                }
                if let Some(entry) = make_workspace_entry(&p) {
                    seen.insert(key);
                    entries.push(entry);
                }
            }
        }

        for root_s in roots {
            let root = PathBuf::from(&root_s);
            if !root.is_dir() {
                continue;
            }
            if let Ok(read) = fs::read_dir(&root) {
                for item in read.flatten() {
                    let p = item.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let name = item.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') {
                        continue;
                    }
                    let key = canonical_path_key(&p.to_string_lossy());
                    if seen.contains(&key) {
                        continue;
                    }
                    let has_git = p.join(".git").exists();
                    let has_docs = p.join("docs").is_dir()
                        || p.join("src/content/docs").is_dir()
                        || p.join(".dcosmos").is_dir();
                    if !has_git && !has_docs {
                        continue;
                    }
                    if let Some(entry) = make_workspace_entry(&p) {
                        seen.insert(key);
                        entries.push(entry);
                    }
                }
            }
        }
        entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_folder_dialog(
    initial_path: Option<String>,
    description: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let init = initial_path.unwrap_or_default().replace('\'', "''");
            let desc = description
                .unwrap_or_else(|| "Select Project or Workspace Folder for dCosmos".to_string())
                .replace('\'', "''");
            let script = format!(
                r#"Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '{desc}'
$dlg.ShowNewFolderButton = $true
$initPath = '{init}'
if ($initPath -and (Test-Path -LiteralPath $initPath)) {{ $dlg.SelectedPath = $initPath }}
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{
  Write-Output $dlg.SelectedPath
}}"#
            );
            let out = Command::new("powershell.exe")
                .creation_flags(0x0800_0000)
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &script])
                .output()
                .map_err(|e| format!("Failed to open folder dialog: {e}"))?;
            let chosen = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if chosen.is_empty() {
                Ok(None)
            } else {
                Ok(Some(chosen))
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (initial_path, description);
            Ok(None)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn write_if_absent(path: &Path, content: &str) -> Result<(), String> {
    if !path.exists() {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(path, content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn create_project(
    parent_dir: String,
    name: String,
    template: String,
    init_git: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed_parent = parent_dir.trim();
        if trimmed_parent.is_empty() {
            return Err("Please select a target directory.".to_string());
        }

        let target = if template == "init-existing" {
            let p = PathBuf::from(trimmed_parent);
            if !p.is_dir() {
                return Err(format!("Existing directory not found: {trimmed_parent}"));
            }
            p
        } else {
            let clean_name = name.trim();
            if clean_name.is_empty() {
                return Err("Project name cannot be empty.".to_string());
            }
            if clean_name.contains("..")
                || clean_name.contains('/')
                || clean_name.contains('\\')
                || clean_name.contains(':')
            {
                return Err("Project name cannot contain path separators or '..'.".to_string());
            }
            let p = PathBuf::from(trimmed_parent).join(clean_name);
            fs::create_dir_all(&p)
                .map_err(|e| format!("Failed to create directory {}: {e}", p.display()))?;
            p
        };

        let project_title = target
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "System".to_string());

        let dcosmos_config = r#"version = 1
anchor_storage = "inline"
docs_roots = ["docs", "src/content/docs", "README.md", "ARCHITECTURE.md"]
ignore_globs = ["**/fixtures/**", "**/generated/**", "**/*.min.js"]

[sync]
auto_write_on_quiet_ms = 0
git_hook = "none"
"#;

        let dcosmos_rules = r#"# Define architectural boundary rules below.
# Example:
# [[forbid_dependency]]
# id = "no-ui-to-db"
# from = "src/ui/**"
# to = "src/db/**"
# reason = "UI must go through service or IPC boundaries."
"#;

        let markdown_arch = format!(
            r#"# {project_title} — System Architecture

This document is tracked by **dCosmos**. Managed Mermaid blocks carry `%% @dcosmos-sync` directives and stay compatible with GitHub, GitLab, and Markdown previewers.

## Container Overview

```mermaid
flowchart LR
    %% @dcosmos-sync id="overview" lens="c4-container"
    client("Client App") --> core["Core Engine"]
    core --> store[("Data Store")]
```

## Notes

Write human architectural context here — dCosmos splices only inside managed Mermaid blocks.
"#
        );

        match template.as_str() {
            "astro-starlight" => {
                let pkg = format!(
                    r#"{{
  "name": "{}",
  "type": "module",
  "version": "0.1.0",
  "scripts": {{
    "dev": "astro dev",
    "build": "astro build",
    "preview": "astro preview"
  }},
  "dependencies": {{
    "@astrojs/starlight": "^0.32.0",
    "astro": "^5.0.0"
  }}
}}
"#,
                    slug_id(&project_title)
                );
                let astro_cfg = format!(
                    r#"import {{ defineConfig }} from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({{
  integrations: [
    starlight({{
      title: '{project_title} Docs',
      sidebar: [
        {{ label: 'Overview', link: '/' }},
        {{ label: 'Architecture', link: '/architecture/' }},
      ],
    }}),
  ],
}});
"#
                );
                let index_mdx = format!(
                    r#"---
title: {project_title}
description: Living documentation powered by Astro Starlight and dCosmos.
---

Welcome to **{project_title}** documentation. Explore the [System Architecture](/architecture/) blueprint.
"#
                );
                let arch_mdx = format!(
                    r#"---
title: System Architecture
description: Live architecture blueprint synced by dCosmos.
sidebar:
  order: 2
---
import {{ Aside, Steps }} from '@astrojs/starlight/components';

<Aside type="tip">
  This diagram is managed by **dCosmos**. Surrounding MDX prose and components are never overwritten.
</Aside>

```mermaid
flowchart LR
    %% @dcosmos-sync id="overview" lens="c4-container"
    client("Client App") --> core["Core Engine"]
    core --> store[("Data Store")]
```

<Steps>
1. Edit your source code or run coding agents in parallel worktrees.
2. Review structural diffs and pending Mermaid patches in **dCosmos Docs Studio**.
3. Commit or push to sync deployed Astro Starlight docs automatically.
</Steps>
"#
                );
                write_if_absent(&target.join("package.json"), &pkg)?;
                write_if_absent(&target.join("astro.config.mjs"), &astro_cfg)?;
                write_if_absent(&target.join("src/content/docs/index.mdx"), &index_mdx)?;
                write_if_absent(&target.join("src/content/docs/architecture.mdx"), &arch_mdx)?;
                write_if_absent(&target.join(".dcosmos/config.toml"), dcosmos_config)?;
                write_if_absent(&target.join(".dcosmos/rules.toml"), dcosmos_rules)?;
            }
            "init-existing" => {
                write_if_absent(&target.join("docs/architecture.md"), &markdown_arch)?;
                write_if_absent(&target.join(".dcosmos/config.toml"), dcosmos_config)?;
                write_if_absent(&target.join(".dcosmos/rules.toml"), dcosmos_rules)?;
            }
            _ => {
                let readme = format!(
                    "# {project_title}\n\nLiving systems documentation workspace managed with **dCosmos**.\n\n- [System Architecture](docs/architecture.md)\n- [ADR-001: Initial Architecture](docs/adr/ADR-001-architecture.md)\n"
                );
                let adr = format!(
                    "# ADR-001: Initial Architecture for {project_title}\n\n- **Status:** Proposed\n- **Date:** {}\n\n## Context\n\nDescribe the initial system goals, constraints, and key trade-offs.\n\n## Decision\n\nDocument the chosen components and boundaries.\n",
                    chrono::Utc::now().format("%Y-%m-%d")
                );
                write_if_absent(&target.join("README.md"), &readme)?;
                write_if_absent(&target.join("docs/architecture.md"), &markdown_arch)?;
                write_if_absent(&target.join("docs/adr/ADR-001-architecture.md"), &adr)?;
                write_if_absent(&target.join(".dcosmos/config.toml"), dcosmos_config)?;
                write_if_absent(&target.join(".dcosmos/rules.toml"), dcosmos_rules)?;
            }
        }

        if init_git && !target.join(".git").exists() {
            let _ = run_git(&target, &["init", "-b", "main"])
                .or_else(|_| run_git(&target, &["init"]));
        }

        Ok(target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn pin_node(
    state: State<'_, ObservatoryState>,
    repo_path: String,
    node_id: String,
    x: f64,
    y: f64,
    pinned: bool,
) -> Result<(), String> {
    let mut map = state.anchors_by_repo.lock().unwrap();
    let repo_anchors = map.entry(repo_path).or_default();
    repo_anchors.insert(node_id, NodeAnchor { x, y, pinned });
    Ok(())
}

#[tauri::command]
async fn preview_doc_sync(
    repo_path: String,
    doc_rel_path: String,
) -> Result<Vec<ManagedBlockPatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        let mut cache = SymbolCache::load(&root);
        let scan = scan_workspace_incremental(&root, &mut cache);
        preview_managed_patches(&root, &doc_rel_path, |sync| {
            let mut g = build_blueprint_graph(
                &repo_path,
                &scan.facts,
                sync.lens,
                sync.scope.as_deref(),
            );
            layout_graph(&mut g, &BTreeMap::new());
            g
        })
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn apply_doc_sync(repo_path: String, doc_rel_path: String) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        let mut cache = SymbolCache::load(&root);
        let scan = scan_workspace_incremental(&root, &mut cache);
        apply_managed_patches(&root, &doc_rel_path, |sync| {
            let mut g = build_blueprint_graph(
                &repo_path,
                &scan.facts,
                sync.lens,
                sync.scope.as_deref(),
            );
            layout_graph(&mut g, &BTreeMap::new());
            g
        })
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn install_repo_hook(repo_path: String, mode: String) -> Result<String, String> {
    let p = install_git_hook(Path::new(&repo_path), &mode)?;
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
fn generate_ci_workflow(repo_path: String) -> Result<String, String> {
    let wf_dir = Path::new(&repo_path).join(".github").join("workflows");
    fs::create_dir_all(&wf_dir).map_err(|e| e.to_string())?;
    let target = wf_dir.join("dcosmos-docs.yml");
    let template = include_str!("../../../../../assets/templates/github-actions-dcosmos.yml");
    fs::write(&target, template).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn open_external_app(target_path: String, app_kind: String) -> Result<(), String> {
    match app_kind.as_str() {
        "explorer" => {
            #[cfg(windows)]
            Command::new("explorer")
                .arg(&target_path)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "tcosmos" | "gcosmos" => {
            #[cfg(windows)]
            let _ = Command::new(format!("{app_kind}-desktop.exe"))
                .arg(&target_path)
                .spawn();
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
fn load_settings() -> AppSettings {
    let mut s = load_settings_from_disk();
    if s.workspace_roots.is_empty() {
        if let Some(parent) = std::env::current_dir().ok() {
            if parent.join("dCosmos").is_dir() {
                s.workspace_roots.push(parent.to_string_lossy().to_string());
            } else if let Some(gp) = parent.parent() {
                s.workspace_roots.push(gp.to_string_lossy().to_string());
            }
        }
    }
    s
}

#[tauri::command]
fn save_settings(settings: AppSettings) -> Result<(), String> {
    save_settings_to_disk(&settings)
}

#[tauri::command]
fn apply_backdrop_effect(window: tauri::WebviewWindow, effect: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_IMMERSIVE_DARK_MODE,
        };
        if let Ok(raw) = window.hwnd() {
            let hwnd = HWND(raw.0 as _);
            let dark: i32 = 1;
            let backdrop: i32 = match effect.as_str() {
                "mica" => 2,
                "acrylic" => 3,
                "tabbed" => 4,
                _ => 1,
            };
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_USE_IMMERSIVE_DARK_MODE,
                    &dark as *const _ as _,
                    std::mem::size_of::<i32>() as u32,
                );
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_SYSTEMBACKDROP_TYPE,
                    &backdrop as *const _ as _,
                    std::mem::size_of::<i32>() as u32,
                );
            }
        }
    }
    let _ = (window, effect);
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .manage(ObservatoryState::default())
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "Open dCosmos", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit dCosmos", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;
            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("dCosmos — Living Systems Docs")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;

            if let Some(w) = app.get_webview_window("main") {
                let settings = load_settings_from_disk();
                let _ = apply_backdrop_effect(w, settings.backdrop_effect);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_workspace,
            scan_workspaces,
            pick_folder_dialog,
            create_project,
            pin_node,
            preview_doc_sync,
            apply_doc_sync,
            install_repo_hook,
            generate_ci_workflow,
            open_external_app,
            load_settings,
            save_settings,
            apply_backdrop_effect,
        ])
        .run(tauri::generate_context!())
        .expect("error while running dCosmos");
}
