mod updater;

use dcosmos_cache::SymbolCache;
use dcosmos_core::{
    compute_blueprint_diff, evaluate_rules, load_rules_file, merge_diff_into_graph, slug_id,
    AgentStreamOverlay, AppSettings, BlueprintGraph, DiagramLens, DocTargetSummary,
    DoctorCheckItem, DoctorReport, ManagedBlockPatch, SubprojectEntry, WorkspaceEntry,
};
use dcosmos_docs::{
    apply_managed_patches, detect_repo_framework, preview_managed_patches, scan_docs,
};
use dcosmos_extract::{
    build_blueprint_graph, extract_file_content, is_supported_source_file,
    scan_workspace_incremental, ScanResult,
};
use dcosmos_git::{
    current_branch, install_git_hook, is_git_repo, list_changed_files_since, list_dirty_files_split,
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
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

static NEXT_CANVAS_WINDOW_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
struct CachedScanSnapshot {
    facts: Vec<dcosmos_core::ExtractedFileFacts>,
    cache_hits: u32,
    cache_misses: u32,
    duration_ms: f64,
}

#[derive(Default)]
struct ObservatoryState {
    anchors_by_repo: Mutex<BTreeMap<String, BTreeMap<String, NodeAnchor>>>,
    scan_cache: Mutex<BTreeMap<String, CachedScanSnapshot>>,
    internals_cache: Mutex<BTreeMap<String, (std::time::Instant, dcosmos_core::ElementInternals)>>,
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
            let mod_count = wt.modified_paths.len();
            let unt_count = wt.untracked_paths.len();
            let intent = match (mod_count, unt_count) {
                (0, 0) => "Clean working tree".to_string(),
                (m, 0) => format!("{m} modified file(s)"),
                (0, u) => format!("{u} untracked file(s)"),
                (m, u) => format!("{m} modified · {u} untracked"),
            };
            let mut labeled_files: Vec<String> = wt
                .modified_paths
                .iter()
                .map(|p| format!("M {p}"))
                .collect();
            labeled_files.extend(wt.untracked_paths.iter().map(|p| format!("?? {p}")));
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
                declared_intent: Some(intent),
                touched_node_ids: touched,
                dirty_file_count: mod_count as u32,
                dirty_files: labeled_files,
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
    include_ports: bool,
    cached_scan: Option<CachedScanSnapshot>,
) -> (OpenWorkspacePayload, CachedScanSnapshot) {
    let scan = if let Some(hit) = cached_scan {
        ScanResult {
            facts: hit.facts,
            cache_hits: hit.cache_hits,
            cache_misses: hit.cache_misses,
            duration_ms: hit.duration_ms,
        }
    } else {
        let mut cache = SymbolCache::load(repo_root);
        scan_workspace_incremental(repo_root, &mut cache)
    };
    let snapshot = CachedScanSnapshot {
        facts: scan.facts.clone(),
        cache_hits: scan.cache_hits,
        cache_misses: scan.cache_misses,
        duration_ms: scan.duration_ms,
    };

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

    if include_ports || lens == DiagramLens::Runtime {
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

    (
        OpenWorkspacePayload {
            repo_root: repo_root.to_string_lossy().to_string(),
            graph,
            docs,
            agents,
            doctor,
            mermaid_preview,
        },
        snapshot,
    )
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
        if let Some(state) = handle_app.try_state::<ObservatoryState>() {
            if let Ok(mut guard) = state.scan_cache.lock() {
                guard.remove(&repo_owned);
            }
        }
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
    include_ports: Option<bool>,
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
    let cached_scan = state
        .scan_cache
        .lock()
        .unwrap()
        .get(&repo_path)
        .cloned();

    let use_lens = lens.unwrap_or(DiagramLens::C4Container);
    let use_base = base_ref.unwrap_or_else(|| "HEAD".to_string());
    let show_ports = include_ports.unwrap_or(false);
    let (payload, snapshot) = tauri::async_runtime::spawn_blocking(move || {
        assemble_workspace(
            &root,
            use_lens,
            scope.as_deref(),
            &use_base,
            &anchors,
            show_ports,
            cached_scan,
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut guard) = state.scan_cache.lock() {
        guard.insert(repo_path, snapshot);
    }

    Ok(payload)
}

fn is_ignored_subproject_dir(name: &str) -> bool {
    if name.starts_with('.') {
        return true;
    }
    matches!(
        name.to_ascii_lowercase().as_str(),
        "node_modules"
            | "target"
            | "dist"
            | "build"
            | "out"
            | "coverage"
            | "__pycache__"
            | "vendor"
            | "venv"
            | "bin"
            | "obj"
            | "pods"
            | "deriveddata"
            | "public"
            | "assets"
            | "static"
            | "scripts"
            | "docs"
            | "doc"
            | "test"
            | "tests"
            | "__tests__"
            | "fixtures"
    )
}

fn classify_project_dir(dir: &Path) -> Option<&'static str> {
    if dir.join("wrangler.toml").is_file() || dir.join("wrangler.jsonc").is_file() {
        return Some("worker");
    }
    if dir.join("Cargo.toml").is_file() {
        return Some("rust");
    }
    if dir.join("Package.swift").is_file() {
        return Some("swift");
    }
    if dir.join("package.json").is_file() {
        return Some("node");
    }
    if dir.join("go.mod").is_file() {
        return Some("go");
    }
    if dir.join("pyproject.toml").is_file() || dir.join("setup.py").is_file() {
        return Some("python");
    }
    if dir.join("astro.config.mjs").is_file()
        || dir.join("astro.config.ts").is_file()
        || dir.join("docusaurus.config.js").is_file()
        || dir.join("mkdocs.yml").is_file()
    {
        return Some("docs");
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    if ext.eq_ignore_ascii_case("csproj") || ext.eq_ignore_ascii_case("fsproj") {
                        return Some("dotnet");
                    }
                }
            }
        }
    }
    None
}

fn expand_workspace_pattern(root: &Path, raw_pattern: &str) -> Vec<PathBuf> {
    let pat = raw_pattern.trim().trim_matches('"').trim_matches('\'');
    if pat.is_empty() || pat.starts_with('!') {
        return Vec::new();
    }
    let normalized = pat.replace('\\', "/").trim_matches('/').to_string();
    if normalized.is_empty() {
        return Vec::new();
    }
    if let Some(prefix) = normalized.strip_suffix("/*") {
        let base = if prefix.is_empty() {
            root.to_path_buf()
        } else {
            root.join(prefix)
        };
        let mut out = Vec::new();
        if let Ok(read) = fs::read_dir(&base) {
            for item in read.flatten() {
                let p = item.path();
                if p.is_dir() {
                    let name = item.file_name().to_string_lossy().to_string();
                    if !is_ignored_subproject_dir(&name) {
                        out.push(p);
                    }
                }
            }
        }
        return out;
    }
    if !normalized.contains('*') {
        let candidate = root.join(&normalized);
        if candidate.is_dir() {
            return vec![candidate];
        }
    }
    Vec::new()
}

fn parse_package_json_workspaces(root: &Path) -> Vec<PathBuf> {
    let pkg_path = root.join("package.json");
    let Ok(text) = fs::read_to_string(&pkg_path) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let patterns: Vec<String> = match val.get("workspaces") {
        Some(serde_json::Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| v.as_str().map(|s| s.to_string()))
            .collect(),
        Some(serde_json::Value::Object(obj)) => obj
            .get("packages")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    let mut out = Vec::new();
    for pat in patterns {
        out.extend(expand_workspace_pattern(root, &pat));
    }
    out
}

fn parse_pnpm_workspaces(root: &Path) -> Vec<PathBuf> {
    let path = root.join("pnpm-workspace.yaml");
    let Ok(text) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let mut in_packages = false;
    let mut out = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with("packages:") {
            in_packages = true;
            continue;
        }
        if !line.starts_with(' ') && !line.starts_with('\t') && !trimmed.starts_with('-') {
            in_packages = false;
            continue;
        }
        if in_packages {
            if let Some(rest) = trimmed.strip_prefix('-') {
                out.extend(expand_workspace_pattern(root, rest));
            }
        }
    }
    out
}

fn parse_cargo_workspace_members(root: &Path) -> Vec<PathBuf> {
    let path = root.join("Cargo.toml");
    let Ok(text) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let Ok(val) = text.parse::<toml::Value>() else {
        return Vec::new();
    };
    let Some(members) = val
        .get("workspace")
        .and_then(|w| w.get("members"))
        .and_then(|m| m.as_array())
    else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for m in members {
        if let Some(pat) = m.as_str() {
            out.extend(expand_workspace_pattern(root, pat));
        }
    }
    out
}

fn detect_subprojects(root: &Path) -> Vec<SubprojectEntry> {
    let mut found: Vec<SubprojectEntry> = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    let root_key = canonical_path_key(&root.to_string_lossy());
    seen.insert(root_key);

    let mut push_if_valid = |dir: &Path, fallback_kind: Option<&str>| {
        if !dir.is_dir() {
            return;
        }
        let key = canonical_path_key(&dir.to_string_lossy());
        if seen.contains(&key) {
            return;
        }
        let kind = match classify_project_dir(dir).or(fallback_kind) {
            Some(k) => k,
            None => return,
        };
        let rel = dir
            .strip_prefix(root)
            .ok()
            .map(|r| r.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if rel.is_empty() {
            return;
        }
        let name = dir
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| rel.clone());
        seen.insert(key);
        found.push(SubprojectEntry {
            path: dir.to_string_lossy().to_string(),
            rel_path: rel,
            name,
            kind: kind.to_string(),
        });
    };

    // 1. Explicit monorepo workspace manifests at root
    for dir in parse_package_json_workspaces(root) {
        push_if_valid(&dir, Some("node"));
    }
    for dir in parse_pnpm_workspaces(root) {
        push_if_valid(&dir, Some("node"));
    }
    for dir in parse_cargo_workspace_members(root) {
        push_if_valid(&dir, Some("rust"));
    }

    // 2. Depth 1 & 2 standalone subprojects (e.g. infra/cloudflare-email-worker, windows/, macos/)
    if let Ok(level1) = fs::read_dir(root) {
        for item1 in level1.flatten() {
            let p1 = item1.path();
            if !p1.is_dir() {
                continue;
            }
            let n1 = item1.file_name().to_string_lossy().to_string();
            if is_ignored_subproject_dir(&n1) {
                continue;
            }
            let p1_is_project = classify_project_dir(&p1).is_some();
            if p1_is_project {
                push_if_valid(&p1, None);
                // If depth-1 dir is itself a nested Cargo/npm workspace (e.g. dCosmos/windows), also check its members.
                for nested in parse_package_json_workspaces(&p1) {
                    push_if_valid(&nested, Some("node"));
                }
                for nested in parse_cargo_workspace_members(&p1) {
                    push_if_valid(&nested, Some("rust"));
                }
                continue;
            }
            // Depth-1 is a grouping folder (e.g. frontend/, infra/, packages/, apps/): inspect depth-2 children.
            if let Ok(level2) = fs::read_dir(&p1) {
                for item2 in level2.flatten() {
                    let p2 = item2.path();
                    if !p2.is_dir() {
                        continue;
                    }
                    let n2 = item2.file_name().to_string_lossy().to_string();
                    if is_ignored_subproject_dir(&n2) {
                        continue;
                    }
                    push_if_valid(&p2, None);
                }
            }
        }
    }

    found.sort_by(|a, b| a.rel_path.to_lowercase().cmp(&b.rel_path.to_lowercase()));
    found.truncate(60);
    found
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
    // Avoid spawning `git worktree list` (which re-runs `git status` per worktree) during workspace scan.
    let dirty = if has_git { list_dirty_files_split(p).0.len() as u32 } else { 0 };
    let wts = if has_git {
        fs::read_dir(p.join(".git").join("worktrees"))
            .map(|rd| 1 + rd.flatten().count() as u32)
            .unwrap_or(1)
    } else {
        1
    };
    let subprojects = detect_subprojects(p);
    Some(WorkspaceEntry {
        path: p.to_string_lossy().to_string(),
        name,
        doc_framework: detect_repo_framework(p),
        branch: if has_git { current_branch(p) } else { None },
        dirty_count: dirty,
        worktree_count: wts,
        drift_count: 0,
        active_agent_count: if dirty > 0 { 1 } else { 0 },
        subprojects,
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

fn find_cosmos_executable(app_kind: &str) -> Option<PathBuf> {
    let dir_name = match app_kind {
        "tcosmos" => "tCosmos",
        "gcosmos" => "gCosmos",
        _ => return None,
    };
    let bin_name = format!("{app_kind}-desktop.exe");
    let mut candidates = Vec::<PathBuf>::new();

    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        candidates.push(base.join("Programs").join(dir_name).join(format!("{dir_name}.exe")));
        candidates.push(base.join("Programs").join(dir_name).join(&bin_name));
        candidates.push(base.join(dir_name).join(format!("{dir_name}.exe")));
        candidates.push(base.join(dir_name).join(&bin_name));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        for ancestor in exe_path.ancestors().take(6) {
            candidates.push(
                ancestor
                    .join(dir_name)
                    .join("windows")
                    .join("target")
                    .join("release")
                    .join(&bin_name),
            );
            candidates.push(
                ancestor
                    .join(dir_name)
                    .join("windows")
                    .join("target")
                    .join("debug")
                    .join(&bin_name),
            );
        }
    }

    candidates.push(
        PathBuf::from(r"D:\development")
            .join(dir_name)
            .join("windows")
            .join("target")
            .join("release")
            .join(&bin_name),
    );
    candidates.push(
        PathBuf::from(r"D:\development")
            .join(dir_name)
            .join("windows")
            .join("target")
            .join("debug")
            .join(&bin_name),
    );

    candidates.into_iter().find(|p| p.is_file())
}

#[tauri::command]
async fn list_workspace_endpoints(
    repo_paths: Vec<String>,
    query: Option<String>,
) -> Result<Vec<dcosmos_core::WorkspaceEndpointSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let roots: Vec<PathBuf> = repo_paths.into_iter().map(PathBuf::from).collect();
        Ok(dcosmos_extract::list_workspace_endpoints(
            &roots,
            query.as_deref(),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_impacted_journeys(
    repo_paths: Vec<String>,
    diff_scope: Option<String>,
) -> Result<Vec<dcosmos_core::ImpactedJourneySummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let scope = match diff_scope.as_deref().unwrap_or("wip") {
            "head" => "head",
            "branch" => "branch",
            _ => "wip",
        };
        let mut out = Vec::new();
        for p in repo_paths.into_iter().take(24) {
            let root = PathBuf::from(&p);
            if !root.is_dir() {
                continue;
            }
            let hunks = dcosmos_git::diff_file_line_hunks(&root, scope);
            if hunks.is_empty() {
                continue;
            }
            out.extend(dcosmos_extract::list_impacted_journeys_for_repo(
                &root, scope, &hunks,
            ));
        }
        out.sort_by(|a, b| {
            (b.total_added + b.total_removed)
                .cmp(&(a.total_added + a.total_removed))
                .then_with(|| a.title.cmp(&b.title))
        });
        out.truncate(80);
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn parse_saved_journey_md(
    repo_root: &Path,
    abs_path: &Path,
    raw: &str,
) -> Option<dcosmos_core::SavedJourneyDoc> {
    let rel = dcosmos_core::normalize_rel_path(
        &abs_path
            .strip_prefix(repo_root)
            .ok()?
            .to_string_lossy(),
    );
    let fallback_id = abs_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("journey")
        .to_string();

    let mut id = fallback_id.clone();
    let mut title = fallback_id;
    let mut entry_repo: Option<String> = None;
    let mut entry_handler: Option<String> = None;
    let mut steps: Vec<dcosmos_core::SavedJourneyStep> = Vec::new();
    let mut body = raw.to_string();

    let normalized = raw.replace("\r\n", "\n");
    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---") {
            let fm = &rest[..end_idx];
            body = rest[end_idx + 4..].trim_start_matches('\n').to_string();

            let unquote = |s: &str| {
                let t = s.trim();
                if (t.starts_with('"') && t.ends_with('"'))
                    || (t.starts_with('\'') && t.ends_with('\''))
                {
                    t[1..t.len() - 1].replace("\\\"", "\"")
                } else {
                    t.to_string()
                }
            };

            let mut in_steps = false;
            let mut cur_step: Option<dcosmos_core::SavedJourneyStep> = None;
            for line in fm.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed == "steps:" {
                    in_steps = true;
                    continue;
                }
                if !in_steps {
                    if let Some(v) = trimmed.strip_prefix("id:") {
                        id = unquote(v);
                    } else if let Some(v) = trimmed.strip_prefix("title:") {
                        title = unquote(v);
                    } else if let Some(v) = trimmed.strip_prefix("entryRepo:") {
                        entry_repo = Some(unquote(v));
                    } else if let Some(v) = trimmed.strip_prefix("entryHandler:") {
                        entry_handler = Some(unquote(v));
                    }
                } else if let Some(v) = trimmed.strip_prefix("- depth:") {
                    if let Some(prev) = cur_step.take() {
                        steps.push(prev);
                    }
                    cur_step = Some(dcosmos_core::SavedJourneyStep {
                        depth: unquote(v),
                        node: String::new(),
                        via: None,
                        handler: None,
                        note: String::new(),
                    });
                } else if let Some(ref mut st) = cur_step {
                    if let Some(v) = trimmed.strip_prefix("node:") {
                        st.node = unquote(v);
                    } else if let Some(v) = trimmed.strip_prefix("via:") {
                        st.via = Some(unquote(v));
                    } else if let Some(v) = trimmed.strip_prefix("handler:") {
                        st.handler = Some(unquote(v));
                    } else if let Some(v) = trimmed.strip_prefix("note:") {
                        st.note = unquote(v);
                    }
                }
            }
            if let Some(last) = cur_step.take() {
                steps.push(last);
            }
        }
    }

    Some(dcosmos_core::SavedJourneyDoc {
        id,
        title,
        rel_path: rel,
        repo_path: repo_root.to_string_lossy().to_string(),
        entry_repo,
        entry_handler,
        steps,
        body,
    })
}

#[tauri::command]
async fn list_saved_journeys(repo_path: String) -> Result<Vec<dcosmos_core::SavedJourneyDoc>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        let dir = root.join(".dcosmos").join("journeys");
        if !dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut docs = Vec::new();
        let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Some(doc) = parse_saved_journey_md(&root, &p, &raw) {
                    docs.push(doc);
                }
            }
        }
        docs.sort_by(|a, b| a.title.cmp(&b.title));
        Ok(docs)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_journey_doc(
    repo_path: String,
    id: String,
    content: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() {
            return Err(format!("Directory does not exist: {repo_path}"));
        }
        let safe_slug: String = id
            .to_ascii_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
            .collect::<String>()
            .trim_matches('-')
            .to_string();
        if safe_slug.is_empty() {
            return Err("Invalid journey id.".to_string());
        }
        let dir = root.join(".dcosmos").join("journeys");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let target = dir.join(format!("{safe_slug}.md"));
        fs::write(&target, content).map_err(|e| e.to_string())?;
        Ok(format!(".dcosmos/journeys/{safe_slug}.md"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external_app(target_path: String, app_kind: String) -> Result<(), String> {
    let target = Path::new(&target_path);
    match app_kind.as_str() {
        "explorer" => {
            #[cfg(windows)]
            Command::new("explorer")
                .arg(&target_path)
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        }
        "tcosmos" | "gcosmos" => {
            #[cfg(windows)]
            {
                let exe = find_cosmos_executable(&app_kind)
                    .unwrap_or_else(|| PathBuf::from(format!("{app_kind}-desktop.exe")));
                let mut cmd = Command::new(&exe);
                if target.is_dir() {
                    cmd.current_dir(target);
                }
                cmd.arg(&target_path).spawn().map_err(|e| {
                    format!(
                        "Could not launch {} ({}): {e}",
                        if app_kind == "tcosmos" { "tCosmos" } else { "gCosmos" },
                        exe.display()
                    )
                })?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn dcosmos_docs_root_path() -> PathBuf {
    settings_file_path()
        .parent()
        .map(|p| p.join("docs"))
        .unwrap_or_else(|| PathBuf::from(".").join("dCosmos").join("docs"))
}

#[tauri::command]
fn get_dcosmos_docs_root() -> String {
    dcosmos_docs_root_path().to_string_lossy().to_string()
}

#[tauri::command]
fn open_docs_folder(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    fs::create_dir_all(target).map_err(|e| format!("Failed to create folder: {e}"))?;
    #[cfg(windows)]
    Command::new("explorer")
        .arg(target)
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    #[cfg(target_os = "macos")]
    Command::new("open")
        .arg(target)
        .spawn()
        .map_err(|e| format!("Failed to open Finder: {e}"))?;
    #[cfg(all(not(windows), not(target_os = "macos")))]
    Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiCli {
    pub id: String,
    pub label: String,
    pub executable: String,
    pub available: bool,
}

fn emit_debug_log(app: &AppHandle, source: &str, level: &str, message: impl Into<String>) {
    let _ = app.emit(
        "dcosmos://debug-log",
        serde_json::json!({
            "timestampMs": chrono::Utc::now().timestamp_millis(),
            "source": source,
            "level": level,
            "message": message.into(),
        }),
    );
}

fn locate_cli_executable(cmd_name: &str) -> Option<String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(out) = Command::new("where")
            .arg(cmd_name)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
                // Prefer real Windows executables (.exe), then .cmd/.bat, then .ps1 — never extensionless shims.
                for ext in [".exe", ".cmd", ".bat", ".ps1"] {
                    if let Some(found) = lines.iter().find(|l| l.to_ascii_lowercase().ends_with(ext)) {
                        return Some((*found).to_string());
                    }
                }
                if let Some(first) = lines.first() {
                    return Some((*first).to_string());
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(out) = Command::new("which").arg(cmd_name).output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                if let Some(first) = text.lines().map(str::trim).find(|l| !l.is_empty()) {
                    return Some(first.to_string());
                }
            }
        }
    }
    None
}

#[tauri::command]
async fn detect_local_ai_clis() -> Vec<LocalAiCli> {
    tauri::async_runtime::spawn_blocking(|| {
        let specs = [
            ("codex", "Codex CLI (ChatGPT sub)", "codex"),
            ("claude", "Claude Code (Claude sub)", "claude"),
            ("gemini", "Gemini CLI (Google sub)", "gemini"),
            ("agy", "Antigravity CLI (agy)", "agy"),
        ];
        specs
            .into_iter()
            .map(|(id, label, exe)| {
                let found = locate_cli_executable(exe);
                LocalAiCli {
                    id: id.to_string(),
                    label: label.to_string(),
                    executable: found.clone().unwrap_or_else(|| exe.to_string()),
                    available: found.is_some(),
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

fn append_cli_model_arg(args: &mut Vec<String>, model: Option<&str>) {
    if let Some(m) = model.map(str::trim).filter(|m| !m.is_empty()) {
        args.push("--model".into());
        args.push(m.to_string());
    }
}

fn collect_workspace_infra_dossier(paths: &[String]) -> String {
    use std::collections::BTreeSet;
    let skip_dirs = [
        "node_modules", ".git", "dist", "build", "target", ".build", ".next", ".turbo", ".astro",
        "coverage", "tmp", "__pycache__", ".venv", "venv",
    ];
    let tech_deps = [
        ("@aws-sdk/client-sqs", "AWS SQS"),
        ("@aws-sdk/client-sns", "AWS SNS"),
        ("@aws-sdk/client-s3", "AWS S3"),
        ("@aws-sdk/client-dynamodb", "DynamoDB"),
        ("@aws-sdk/client-eventbridge", "EventBridge"),
        ("@aws-sdk/client-lambda", "AWS Lambda"),
        ("@aws-sdk/client-ses", "AWS SES"),
        ("@aws-sdk/client-kinesis", "Kinesis"),
        ("@aws-sdk/client-ecs", "AWS ECS"),
        ("@aws-sdk/client-rds", "AWS RDS"),
        ("@aws-sdk/client-step-functions", "Step Functions"),
        ("@aws-sdk/client-sfn", "Step Functions"),
        ("@aws-sdk/client-cloudfront", "CloudFront"),
        ("@aws-sdk/client-cognito", "Cognito"),
        ("@pulumi/aws", "Pulumi AWS"),
        ("@pulumi/azure", "Pulumi Azure"),
        ("@pulumi/cloudflare", "Pulumi Cloudflare"),
        ("@azure/service-bus", "Azure Service Bus"),
        ("@azure/storage-blob", "Azure Blob Storage"),
        ("@azure/storage-queue", "Azure Queue Storage"),
        ("@azure/cosmos", "Azure Cosmos DB"),
        ("@azure/functions", "Azure Functions"),
        ("clickhouse", "ClickHouse"),
        ("ioredis", "Redis"),
        ("redis", "Redis"),
        ("kafkajs", "Kafka"),
        ("amqplib", "RabbitMQ"),
        ("bullmq", "BullMQ"),
        ("drizzle-orm", "Drizzle ORM"),
        ("prisma", "Prisma"),
        ("typeorm", "TypeORM"),
        ("sequelize", "Sequelize"),
        ("mongoose", "MongoDB"),
        ("mongodb", "MongoDB"),
        ("\"pg\"", "PostgreSQL"),
        ("postgres", "PostgreSQL"),
        ("psycopg", "PostgreSQL"),
        ("sqlalchemy", "SQLAlchemy"),
        ("mysql2", "MySQL"),
        ("better-sqlite3", "SQLite"),
        ("serverless", "Serverless Framework"),
        ("hono", "Hono"),
        ("express", "Express"),
        ("fastify", "Fastify"),
        ("@nestjs/core", "NestJS"),
        ("react", "React"),
        ("next", "Next.js"),
        ("vite", "Vite"),
        ("astro", "Astro"),
        ("stripe", "Stripe"),
        ("resend", "Resend"),
        ("nodemailer", "SMTP/Email"),
        ("openai", "OpenAI"),
        ("@anthropic-ai", "Anthropic"),
        ("boto3", "AWS Boto3"),
        ("azure-functions", "Azure Functions"),
        ("fastapi", "FastAPI"),
        ("graphql", "GraphQL"),
        ("opensearch", "OpenSearch"),
        ("elasticsearch", "Elasticsearch"),
    ];
    let compose_services = [
        ("postgres", "PostgreSQL"),
        ("clickhouse", "ClickHouse"),
        ("redis", "Redis"),
        ("rabbitmq", "RabbitMQ"),
        ("kafka", "Kafka"),
        ("localstack", "LocalStack/AWS"),
        ("minio", "MinIO/S3"),
        ("azurite", "Azurite/Azure"),
        ("mongo", "MongoDB"),
        ("mysql", "MySQL"),
        ("opensearch", "OpenSearch"),
        ("elastic", "Elasticsearch"),
    ];

    fn walk_files(root: &Path, dir: &Path, depth: usize, skip: &[&str], out: &mut Vec<(String, PathBuf)>) {
        if depth > 2 || out.len() >= 28 {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let low = name.to_ascii_lowercase();
            if path.is_dir() {
                if skip.contains(&name.as_str()) {
                    continue;
                }
                if name == ".github" || depth < 2 {
                    walk_files(root, &path, depth + 1, skip, out);
                }
                continue;
            }
            let in_workflows = dir
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n == "workflows")
                .unwrap_or(false);
            let is_match = (low.starts_with("serverless") && (low.ends_with(".yml") || low.ends_with(".yaml")))
                || (low.starts_with("pulumi") && (low.ends_with(".yaml") || low.ends_with(".yml")))
                || (low.starts_with("ecs-") && low.ends_with(".json"))
                || low == "container.template.json"
                || (low.starts_with("docker-compose") && (low.ends_with(".yml") || low.ends_with(".yaml")))
                || low == "dockerfile"
                || low == "wrangler.toml"
                || low == "wrangler.json"
                || low == "wrangler.jsonc"
                || low == "host.json"
                || low == "local.settings.json"
                || low.ends_with(".tf")
                || low == "cdk.json"
                || low == "sam.yaml"
                || low == "template.yaml"
                || low == "vercel.json"
                || low == "fly.toml"
                || low == "package.json"
                || low == "pyproject.toml"
                || low == "requirements.txt"
                || low == "cargo.toml"
                || low == "go.mod"
                || low == "bun.lock"
                || low == "bunfig.toml"
                || (in_workflows && (low.ends_with(".yml") || low.ends_with(".yaml")));
            if is_match {
                let rel = path
                    .strip_prefix(root)
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .unwrap_or(name);
                out.push((rel, path));
            }
        }
    }

    let mut lines = Vec::new();
    for p in paths {
        let root = Path::new(p);
        if !root.is_dir() {
            continue;
        }
        let name = root.file_name().and_then(|n| n.to_str()).unwrap_or("repo");
        let mut files = Vec::new();
        walk_files(root, root, 0, &skip_dirs, &mut files);
        files.sort_by(|a, b| a.0.cmp(&b.0));

        let mut infra_files = Vec::new();
        let mut tech: BTreeSet<String> = BTreeSet::new();
        let mut resources: BTreeSet<String> = BTreeSet::new();

        for (rel, full) in &files {
            let low = rel.to_ascii_lowercase();
            let is_manifest = low.ends_with("package.json")
                || low.ends_with("pyproject.toml")
                || low.ends_with("requirements.txt")
                || low.ends_with("cargo.toml")
                || low.ends_with("go.mod");
            if !is_manifest {
                infra_files.push(rel.clone());
            }
            let Ok(bytes) = fs::read(full) else { continue };
            let cap = bytes.len().min(24_000);
            let raw_low = String::from_utf8_lossy(&bytes[..cap]).to_ascii_lowercase();

            if low.ends_with("bun.lock") || low.ends_with("bunfig.toml") {
                tech.insert("Bun".into());
            }
            if low == "dockerfile" || low.starts_with("dockerfile") {
                tech.insert("Docker".into());
            }
            if low.contains("ecs-") || low.contains("container.template.json") {
                tech.insert("AWS ECS".into());
                if raw_low.contains("fargate") {
                    tech.insert("Fargate".into());
                }
            }
            if low.contains("serverless") {
                tech.insert("Serverless Framework".into());
                if raw_low.contains("name: aws") || raw_low.contains("aws:") {
                    tech.insert("AWS".into());
                }
                if raw_low.contains("azure") {
                    tech.insert("Azure".into());
                }
                if raw_low.contains("sqs:") {
                    tech.insert("AWS SQS".into());
                }
                if raw_low.contains("sns:") {
                    tech.insert("AWS SNS".into());
                }
                if raw_low.contains("eventbridge:") {
                    tech.insert("EventBridge".into());
                }
                if raw_low.contains("s3:") {
                    tech.insert("AWS S3".into());
                }
                if raw_low.contains("schedule:") {
                    tech.insert("Cron/Schedule".into());
                }
                if raw_low.contains("httpapi:") || raw_low.contains("http:") {
                    tech.insert("API Gateway".into());
                }
                if raw_low.contains("servicebus") {
                    tech.insert("Azure Service Bus".into());
                }
                if raw_low.contains("python") {
                    tech.insert("Python".into());
                }
            }
            if low.contains("pulumi") {
                tech.insert("Pulumi IaC".into());
                if raw_low.contains("aws") {
                    tech.insert("AWS".into());
                }
                if raw_low.contains("azure") {
                    tech.insert("Azure".into());
                }
                if raw_low.contains("cloudflare") {
                    tech.insert("Cloudflare".into());
                }
            }
            if low.contains("docker-compose") {
                tech.insert("Docker Compose".into());
                for (tok, lbl) in &compose_services {
                    if raw_low.contains(tok) {
                        tech.insert((*lbl).into());
                        resources.insert(format!("svc:{lbl}"));
                    }
                }
            }
            if low.contains("wrangler.") {
                tech.insert("Cloudflare Workers".into());
                if raw_low.contains("kv_namespaces") {
                    tech.insert("Cloudflare KV".into());
                }
                if raw_low.contains("d1_databases") {
                    tech.insert("Cloudflare D1".into());
                }
                if raw_low.contains("r2_buckets") {
                    tech.insert("Cloudflare R2".into());
                }
                if raw_low.contains("queues") {
                    tech.insert("Cloudflare Queues".into());
                }
            }
            if low == "host.json" || low == "local.settings.json" {
                tech.insert("Azure Functions".into());
            }
            if low.ends_with(".tf") {
                tech.insert("Terraform".into());
            }
            if low == "cdk.json" {
                tech.insert("AWS CDK".into());
            }
            if low.contains("workflows/") {
                tech.insert("GitHub Actions".into());
            }
            if is_manifest {
                for (tok, lbl) in &tech_deps {
                    if raw_low.contains(tok) {
                        tech.insert((*lbl).into());
                    }
                }
            }
        }

        let infra_str = infra_files.into_iter().take(10).collect::<Vec<_>>().join(", ");
        let tech_str = tech.into_iter().take(14).collect::<Vec<_>>().join(", ");
        let res_str = resources.into_iter().take(10).collect::<Vec<_>>().join(", ");
        lines.push(format!(
            "- {name} ({p}) | infra: [{infra_str}] | tech: [{tech_str}] | resources: [{res_str}]"
        ));
    }
    lines.join("\n")
}

#[tauri::command]
async fn generate_system_map_with_cli(
    app: AppHandle,
    repo_path: String,
    cli_id: String,
    workspace_paths: Option<Vec<String>>,
    model: Option<String>,
) -> Result<String, String> {
    let app_for_log = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{BufRead, BufReader};
        use std::process::Stdio;
        use std::time::Instant;

        let started = Instant::now();
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() {
            let msg = format!("Directory does not exist: {repo_path}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }
        let exe = locate_cli_executable(&cli_id).ok_or_else(|| {
            let msg = format!("CLI '{cli_id}' is not installed or not in PATH.");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let repo_name = root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Project");
        let target_file = root.join("docs").join("architecture.md");
        let before_content = fs::read_to_string(&target_file).ok();

        let extra_projects: Vec<String> = workspace_paths
            .unwrap_or_default()
            .into_iter()
            .filter(|p| {
                let pb = PathBuf::from(p);
                pb.is_dir() && pb != root
            })
            .take(12)
            .collect();
        let all_scan_paths: Vec<String> = {
            let mut v = vec![repo_path.clone()];
            for p in &extra_projects {
                v.push(p.clone());
            }
            v
        };
        let dossier = collect_workspace_infra_dossier(&all_scan_paths);
        let prompt = format!(
            "You are a principal cloud & systems architect producing a detailed, publication-grade system architecture diagram for dCosmos.\n\n\
            IMPORTANT: First inspect the actual infrastructure and config files across the workspace repositories listed below (e.g. `serverless*.yml`, `Pulumi*.yaml`, `infra/src/*`, `ecs-*.json`, `docker-compose*.yml`, `Dockerfile`, `wrangler.*`, `host.json`, `*.tf`, `package.json`, `pyproject.toml`, `README.md`). Use ONLY technologies, queues, databases, caches, buckets, cloud providers, and integrations confirmed by the workspace files — do NOT invent services.\n\n\
            Show the **ACTUAL TECHNOLOGY & CLOUD ARCHITECTURE** and how everything fits together — NOT code flow, NOT function names, NOT a flat list of repository folder names, and NOT env-var dumps.\n\n\
            Target file: {repo_path}/docs/architecture.md (also return the clean Markdown starting with YAML frontmatter `---`).\n\n\
            Workspace repositories & pre-scanned infra signals:\n{dossier}\n\n\
            Requirements:\n\
            1. YAML frontmatter with `title`, `type: system-map`, and `updated`.\n\
            2. A single ```mermaid flowchart LR block with **12-28 well-chosen architectural nodes**:\n\
               - Clients, portals & edge/CDN: stadium `([\"Name<br/>Actual Tech\"])`\n\
               - API gateways, containers, microservices & serverless compute: rectangle `[\"Name<br/>Actual Tech\"]`\n\
               - Queues, topics, streams & event buses (AWS SQS, SNS, EventBridge, Azure Service Bus, Kafka, RabbitMQ, BullMQ, DLQs): hexagon `{{\"Name<br/>Actual Tech\"}}`\n\
               - Databases, OLAP warehouses, caches & object storage (PostgreSQL/RDS, ClickHouse, DynamoDB, CosmosDB, Redis, S3, R2, Blob): cylinder `[(\"Name<br/>Actual Tech\")]`\n\
               - IaC, CI/CD & external SaaS: rectangle `[\"Name<br/>Actual Tech\"]`\n\
            3. Node labels MUST be two lines separated by `<br/>` ONLY: `\"Clear System Name<br/>Actual Tech Stack\"`. No `<small>`, `<b>`, `<i>`, emoji, or other HTML tags.\n\
            4. Group nodes into clean architectural `subgraph` blocks (Clients & Edge, Compute & APIs, Messaging & Queues, Data & Analytics, External SaaS, IaC & CI/CD). No `classDef`, `class`, or `style` statements.\n\
            5. Include dCosmos metadata directives inside the Mermaid block:\n\
               - `%% @dcosmos-zone id=\"<subgraphId>\" kind=\"local|edge|cloud|ci|external\" label=\"<Clean Zone Label>\"`\n\
               - `%% @dcosmos-icon id=\"<nodeId>\" icon=\"web|api|worker|queue|database|kv|storage|cloud|auth|mail|cron|ai|billing|docs|git|cli|desktop|mobile|service\"`\n\
               - `%% @dcosmos-bind <nodeId> path=\"<repoFolderName>\"` for compute/portal nodes backed by a workspace repo.\n\
            6. Label EVERY edge with the real protocol or transport (`HTTPS / REST`, `SQS Publish`, `SQS Trigger`, `EventBridge`, `SQL`, `OLAP / HTTP`, `Redis`, `S3 Read/Write`, `Webhook`, `Pulumi Deploy`). Use solid `-->` for sync calls and dotted `-.->` for async queues/events/CI.\n\
            7. Follow the Mermaid block with concise Markdown tables: **Architecture Layers & Tech Stack**, **Data, Storage & Messaging Infrastructure**, and **Key End-to-End Flows**."
        );

        let agy_prompt = format!(
            "{prompt} Use file read/list/write tools directly rather than shell commands so headless mode can complete without permission prompts."
        );

        let cli_args: Vec<String> = match cli_id.as_str() {
            "codex" => {
                let mut args = vec![
                    "exec".into(),
                    "--approve-for-me".into(),
                    "--skip-git-repo-check".into(),
                    "-C".into(),
                    repo_path.clone(),
                ];
                append_cli_model_arg(&mut args, model.as_deref());
                for p in &extra_projects {
                    args.push("--add-dir".into());
                    args.push(p.clone());
                }
                args.push(prompt.clone());
                args
            }
            "agy" => {
                let mut args = vec!["--add-dir".into(), repo_path.clone()];
                for p in &extra_projects {
                    args.push("--add-dir".into());
                    args.push(p.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args.extend([
                    "--mode".into(),
                    "accept-edits".into(),
                    "--print-timeout".into(),
                    "180s".into(),
                    "-p".into(),
                    agy_prompt,
                ]);
                args
            }
            "claude" => {
                let mut args = vec![
                    "-p".into(),
                    prompt.clone(),
                    "--allowedTools".into(),
                    "Read,Glob,Grep".into(),
                    "--add-dir".into(),
                    repo_path.clone(),
                ];
                for p in &extra_projects {
                    args.push("--add-dir".into());
                    args.push(p.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            "gemini" => {
                let mut args = vec!["-p".into(), prompt.clone()];
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            _ => {
                let msg = format!("Unsupported CLI id: {cli_id}");
                emit_debug_log(&app_for_log, "agent", "error", &msg);
                return Err(msg);
            }
        };

        let lower_exe = exe.to_ascii_lowercase();
        let mut cmd = if cfg!(windows) && (lower_exe.ends_with(".cmd") || lower_exe.ends_with(".bat")) {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&exe).args(&cli_args);
            c
        } else if cfg!(windows) && lower_exe.ends_with(".ps1") {
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &exe])
                .args(&cli_args);
            c
        } else {
            let mut c = Command::new(&exe);
            c.args(&cli_args);
            c
        };

        cmd.current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        emit_debug_log(
            &app_for_log,
            "agent",
            "info",
            format!("Starting {cli_id} ({exe}) in {repo_path}"),
        );
        emit_debug_log(
            &app_for_log,
            "agent",
            "info",
            format!("Target file: {}", target_file.display()),
        );

        let mut child = cmd.spawn().map_err(|e| {
            let msg = format!("Failed to spawn {cli_id} ({exe}): {e}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let stdout_app = app_for_log.clone();
        let stdout_handle = child.stdout.take().map(|out| {
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stdout_app, "agent", "stdout", line);
                    }
                }
            })
        });

        let stderr_app = app_for_log.clone();
        let stderr_handle = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stderr_app, "agent", "stderr", line);
                    }
                }
            })
        });

        let status = child.wait().map_err(|e| {
            let msg = format!("Failed waiting for {cli_id}: {e}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        if let Some(h) = stdout_handle {
            let _ = h.join();
        }
        if let Some(h) = stderr_handle {
            let _ = h.join();
        }

        let elapsed = started.elapsed().as_secs_f32();
        if !status.success() {
            let msg = format!("{cli_id} exited with {status} after {elapsed:.1}s");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }

        let after_content = fs::read_to_string(&target_file).ok();
        match (before_content.as_deref(), after_content.as_deref()) {
            (None, Some(after)) => {
                if let Some(oid) = dcosmos_git::resolve_head_oid_fast(&root) {
                    let mut m = std::collections::BTreeMap::new();
                    m.insert(repo_name.to_string(), oid);
                    let _ = stamp_project_commits_in_arch_md(&target_file, &m, &chrono::Utc::now().to_rfc3339());
                }
                emit_debug_log(
                    &app_for_log,
                    "agent",
                    "info",
                    format!(
                        "{cli_id} finished in {elapsed:.1}s — created docs/architecture.md ({} bytes).",
                        after.len()
                    ),
                );
                Ok("docs/architecture.md".to_string())
            }
            (Some(before), Some(after)) if before != after => {
                if let Some(oid) = dcosmos_git::resolve_head_oid_fast(&root) {
                    let mut m = parse_project_commits_from_arch_md(after);
                    m.insert(repo_name.to_string(), oid);
                    let _ = stamp_project_commits_in_arch_md(&target_file, &m, &chrono::Utc::now().to_rfc3339());
                }
                emit_debug_log(
                    &app_for_log,
                    "agent",
                    "info",
                    format!(
                        "{cli_id} finished in {elapsed:.1}s — updated docs/architecture.md ({} -> {} bytes).",
                        before.len(),
                        after.len()
                    ),
                );
                Ok("docs/architecture.md".to_string())
            }
            _ => {
                let msg = format!(
                    "{cli_id} exited OK in {elapsed:.1}s, but docs/architecture.md was NOT modified. Check stdout/stderr above."
                );
                emit_debug_log(&app_for_log, "agent", "warn", &msg);
                Err(msg)
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn inspect_element_internals(
    state: State<'_, ObservatoryState>,
    repo_path: String,
    element_name: String,
    scope_path: Option<String>,
) -> Result<dcosmos_core::ElementInternals, String> {
    let cache_key = format!("{}::{}::{}", repo_path, element_name, scope_path.as_deref().unwrap_or(""));
    if let Ok(guard) = state.internals_cache.lock() {
        if let Some((ts, cached)) = guard.get(&cache_key) {
            if ts.elapsed().as_secs() < 5 {
                return Ok(cached.clone());
            }
        }
    }
    let repo_clone = repo_path.clone();
    let el_clone = element_name.clone();
    let scope_clone = scope_path.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_clone);
        if !root.is_dir() {
            return Err(format!("Directory does not exist: {repo_clone}"));
        }
        Ok(dcosmos_extract::extract_element_internals(
            &root,
            &el_clone,
            scope_clone.as_deref(),
        ))
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(mut guard) = state.internals_cache.lock() {
        guard.insert(cache_key, (std::time::Instant::now(), result.clone()));
    }
    Ok(result)
}

#[tauri::command]
async fn inspect_element_logic(
    repo_path: String,
    element_name: String,
    handler_id: String,
) -> Result<dcosmos_core::LogicFlowGraph, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() {
            return Err(format!("Directory does not exist: {repo_path}"));
        }
        dcosmos_extract::extract_handler_logic_flow(&root, &element_name, &handler_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn generate_element_logic_with_cli(
    app: AppHandle,
    repo_path: String,
    element_name: String,
    scope_path: Option<String>,
    cli_id: String,
    docs_repo_path: Option<String>,
    model: Option<String>,
) -> Result<String, String> {
    let app_for_log = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{BufRead, BufReader};
        use std::process::Stdio;
        use std::time::Instant;

        let started = Instant::now();
        let code_root = PathBuf::from(&repo_path);
        if !code_root.is_dir() {
            let msg = format!("Directory does not exist: {repo_path}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }
        let docs_root_str = docs_repo_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&repo_path)
            .to_string();
        let docs_root = PathBuf::from(&docs_root_str);
        if !docs_root.is_dir() {
            let msg = format!("Docs repository does not exist: {docs_root_str}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }
        let exe = locate_cli_executable(&cli_id).ok_or_else(|| {
            let msg = format!("CLI '{cli_id}' is not installed or not in PATH.");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let slug = dcosmos_core::slug_id(&element_name);
        let rel_target = format!("docs/flows/{slug}.md");
        let target_file = docs_root.join(&rel_target);
        if let Some(parent) = target_file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let before_content = fs::read_to_string(&target_file).ok();
        let scope_hint = scope_path
            .as_deref()
            .map(|s| format!(" focusing on '{s}'"))
            .unwrap_or_default();
        let write_dest = if docs_root != code_root {
            target_file.to_string_lossy().to_string()
        } else {
            rel_target.clone()
        };

        let prompt = format!(
            "Analyze how '{element_name}' works logically inside this repository ({repo_path}){scope_hint}. Create or update {write_dest} with YAML frontmatter (title, type: logic-flow, element: {element_name}) and a single ```mermaid flowchart TD block showing the exact step-by-step logical execution flow: triggers/entrypoints (pill `([...])`), decision branches (diamond `{{...}}` with `|yes|` / `|no|` labels), processing steps (`[...]`), external I/O and runtime bindings (`[(...)]`), and error/reject paths. Follow with concise bullet points citing key files and line numbers."
        );
        let agy_prompt = format!(
            "{prompt} Use file read/list/write tools directly rather than shell commands so headless mode can complete without permission prompts."
        );

        let cli_args: Vec<String> = match cli_id.as_str() {
            "codex" => {
                let mut args = vec![
                    "exec".into(),
                    "--approve-for-me".into(),
                    "--skip-git-repo-check".into(),
                    "-C".into(),
                    repo_path.clone(),
                ];
                append_cli_model_arg(&mut args, model.as_deref());
                if docs_root != code_root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                args.push(prompt.clone());
                args
            }
            "agy" => {
                let mut args = vec!["--add-dir".into(), repo_path.clone()];
                if docs_root != code_root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args.extend([
                    "--mode".into(),
                    "accept-edits".into(),
                    "--print-timeout".into(),
                    "180s".into(),
                    "-p".into(),
                    agy_prompt,
                ]);
                args
            }
            "claude" => {
                let mut args = vec![
                    "-p".into(),
                    prompt.clone(),
                    "--allowedTools".into(),
                    "Read,Glob,Grep".into(),
                    "--add-dir".into(),
                    repo_path.clone(),
                ];
                if docs_root != code_root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            "gemini" => {
                let mut args = vec!["-p".into(), prompt.clone()];
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            _ => {
                let msg = format!("Unsupported CLI id: {cli_id}");
                emit_debug_log(&app_for_log, "agent", "error", &msg);
                return Err(msg);
            }
        };

        let lower_exe = exe.to_ascii_lowercase();
        let mut cmd = if cfg!(windows) && (lower_exe.ends_with(".cmd") || lower_exe.ends_with(".bat")) {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&exe).args(&cli_args);
            c
        } else if cfg!(windows) && lower_exe.ends_with(".ps1") {
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &exe])
                .args(&cli_args);
            c
        } else {
            let mut c = Command::new(&exe);
            c.args(&cli_args);
            c
        };

        cmd.current_dir(&code_root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        emit_debug_log(
            &app_for_log,
            "agent",
            "info",
            format!("Explaining logic for '{element_name}' via {cli_id} -> {}", target_file.display()),
        );

        let mut child = cmd.spawn().map_err(|e| {
            let msg = format!("Failed to spawn {cli_id} ({exe}): {e}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let stdout_app = app_for_log.clone();
        let stdout_handle = child.stdout.take().map(|out| {
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stdout_app, "agent", "stdout", line);
                    }
                }
            })
        });

        let stderr_app = app_for_log.clone();
        let stderr_handle = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stderr_app, "agent", "stderr", line);
                    }
                }
            })
        });

        let status = child.wait().map_err(|e| {
            let msg = format!("Failed waiting for {cli_id}: {e}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;
        if let Some(h) = stdout_handle {
            let _ = h.join();
        }
        if let Some(h) = stderr_handle {
            let _ = h.join();
        }

        let elapsed = started.elapsed().as_secs_f32();
        if !status.success() {
            let msg = format!("{cli_id} exited with {status} after {elapsed:.1}s");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }

        let after_content = fs::read_to_string(&target_file).ok();
        match (before_content.as_deref(), after_content.as_deref()) {
            (None, Some(after)) => {
                emit_debug_log(
                    &app_for_log,
                    "agent",
                    "info",
                    format!("{cli_id} finished in {elapsed:.1}s — created {rel_target} ({} bytes).", after.len()),
                );
                Ok(rel_target)
            }
            (Some(before), Some(after)) if before != after => {
                emit_debug_log(
                    &app_for_log,
                    "agent",
                    "info",
                    format!("{cli_id} finished in {elapsed:.1}s — updated {rel_target}."),
                );
                Ok(rel_target)
            }
            _ => {
                let msg = format!(
                    "{cli_id} exited OK in {elapsed:.1}s, but {rel_target} was NOT modified."
                );
                emit_debug_log(&app_for_log, "agent", "warn", &msg);
                Err(msg)
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn compute_source_files_hash(root: &Path, source_files: &[String]) -> Option<String> {
    if source_files.is_empty() {
        return None;
    }
    let mut buf = Vec::new();
    let mut sorted = source_files.to_vec();
    sorted.sort();
    sorted.dedup();
    let mut found_any = false;
    for rel in sorted {
        let p = root.join(&rel);
        if let Ok(bytes) = fs::read(&p) {
            found_any = true;
            buf.extend_from_slice(rel.as_bytes());
            buf.push(0);
            buf.extend_from_slice(&bytes);
            buf.push(0);
        }
    }
    if !found_any {
        return None;
    }
    Some(dcosmos_cache::SymbolCache::hash_bytes(&buf))
}

fn parse_frontmatter_note(
    raw: &str,
    default_screen_key: &str,
    rel_path: &str,
    current_hash: Option<String>,
) -> dcosmos_core::ScreenMemoryNote {
    let mut screen_key = default_screen_key.to_string();
    let mut title = default_screen_key.to_string();
    let mut mode = "summary".to_string();
    let mut source_files: Vec<String> = Vec::new();
    let mut source_hash: Option<String> = None;
    let mut anchored_commit: Option<String> = None;
    let mut updated_at = String::new();
    let mut body = raw.to_string();

    if let Some(after_start) = raw.strip_prefix("---\n").or_else(|| raw.strip_prefix("---\r\n")) {
        if let Some(end_idx) = after_start.find("\n---").or_else(|| after_start.find("\r\n---")) {
            let fm = &after_start[..end_idx];
            let rest = &after_start[end_idx..];
            body = rest
                .trim_start_matches('\r')
                .trim_start_matches('\n')
                .trim_start_matches("---")
                .trim_start_matches('\r')
                .trim_start_matches('\n')
                .to_string();
            for line in fm.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    let key = k.trim();
                    let val = v.trim().trim_matches('"').trim_matches('\'');
                    match key {
                        "screenKey" => screen_key = val.to_string(),
                        "title" => title = val.to_string(),
                        "mode" => mode = val.to_string(),
                        "sourceHash" if !val.is_empty() => source_hash = Some(val.to_string()),
                        "anchoredCommit" if !val.is_empty() => anchored_commit = Some(val.to_string()),
                        "updatedAt" => updated_at = val.to_string(),
                        "sourceFiles" => {
                            let inner = val.trim_matches(|c| c == '[' || c == ']');
                            source_files = inner
                                .split(',')
                                .map(|s| s.trim().trim_matches('"').trim_matches('\'').to_string())
                                .filter(|s| !s.is_empty())
                                .collect();
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    let is_stale = match (&source_hash, &current_hash) {
        (Some(saved), Some(cur)) => saved != cur,
        _ => false,
    };

    dcosmos_core::ScreenMemoryNote {
        screen_key,
        title,
        mode,
        rel_path: rel_path.to_string(),
        source_files,
        source_hash,
        current_hash,
        anchored_commit,
        is_stale,
        updated_at,
        body,
    }
}

fn format_frontmatter_note(note: &dcosmos_core::ScreenMemoryNote) -> String {
    let files_list = note
        .source_files
        .iter()
        .map(|f| format!("\"{}\"", f.replace('"', "\\\"")))
        .collect::<Vec<_>>()
        .join(", ");
    let hash_line = note.source_hash.as_deref().unwrap_or("");
    let commit_line = note.anchored_commit.as_deref().unwrap_or("");
    format!(
        "---\nscreenKey: \"{}\"\ntitle: \"{}\"\nmode: \"{}\"\nsourceFiles: [{}]\nsourceHash: \"{}\"\nanchoredCommit: \"{}\"\nupdatedAt: \"{}\"\n---\n\n{}\n",
        note.screen_key.replace('"', "\\\""),
        note.title.replace('"', "\\\""),
        note.mode.replace('"', "\\\""),
        files_list,
        hash_line,
        commit_line,
        note.updated_at,
        note.body.trim()
    )
}

fn is_topology_manifest(rel_path: &str) -> bool {
    let low = rel_path.to_ascii_lowercase();
    low.ends_with("wrangler.toml")
        || low.ends_with("wrangler.json")
        || low.ends_with("wrangler.jsonc")
        || low.ends_with("cargo.toml")
        || low.ends_with("package.json")
        || low.ends_with("dockerfile")
        || low.ends_with("docker-compose.yml")
        || low.ends_with("fly.toml")
        || low.ends_with("schema.prisma")
        || low.ends_with(".sql")
}

fn parse_project_commits_from_arch_md(raw: &str) -> std::collections::BTreeMap<String, String> {
    let mut map = std::collections::BTreeMap::new();
    let Some(after_start) = raw.strip_prefix("---\n").or_else(|| raw.strip_prefix("---\r\n")) else {
        return map;
    };
    let Some(end_idx) = after_start.find("\n---").or_else(|| after_start.find("\r\n---")) else {
        return map;
    };
    let fm = &after_start[..end_idx];
    let mut in_commits = false;
    for line in fm.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("projectCommits:") {
            in_commits = true;
            continue;
        }
        if in_commits {
            if !line.starts_with(' ') && !line.starts_with('\t') && !trimmed.is_empty() {
                in_commits = false;
                continue;
            }
            if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim().trim_matches('"').trim_matches('\'').to_string();
                let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                if !key.is_empty() && val.len() >= 7 && val.chars().all(|c| c.is_ascii_hexdigit()) {
                    map.insert(key, val);
                }
            }
        } else if let Some((k, v)) = trimmed.split_once(':') {
            if k.trim() == "anchoredCommit" {
                let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                if val.len() >= 7 && val.chars().all(|c| c.is_ascii_hexdigit()) {
                    map.insert("*".to_string(), val);
                }
            }
        }
    }
    map
}

fn stamp_project_commits_in_arch_md(
    arch_path: &Path,
    commits: &std::collections::BTreeMap<String, String>,
    now_iso: &str,
) -> Result<(), String> {
    if !arch_path.is_file() {
        return Ok(());
    }
    let raw = fs::read_to_string(arch_path).map_err(|e| e.to_string())?;
    let mut commits_block = String::from("projectCommits:\n");
    for (k, v) in commits {
        let short = if v.len() > 12 { &v[..12] } else { v.as_str() };
        commits_block.push_str(&format!("  \"{}\": \"{}\"\n", k.replace('"', "\\\""), short));
    }

    let updated = if let Some(after_start) = raw.strip_prefix("---\n").or_else(|| raw.strip_prefix("---\r\n")) {
        if let Some(end_idx) = after_start.find("\n---").or_else(|| after_start.find("\r\n---")) {
            let fm = &after_start[..end_idx];
            let tail = &after_start[end_idx..];
            let mut kept = Vec::new();
            let mut skipping_commits = false;
            for line in fm.lines() {
                let t = line.trim();
                if t.starts_with("projectCommits:") {
                    skipping_commits = true;
                    continue;
                }
                if t.starts_with("anchoredAt:") {
                    continue;
                }
                if skipping_commits {
                    if !line.starts_with(' ') && !line.starts_with('\t') && !t.is_empty() {
                        skipping_commits = false;
                        kept.push(line.to_string());
                    }
                    continue;
                }
                kept.push(line.to_string());
            }
            format!(
                "---\n{}\nanchoredAt: \"{}\"\n{}{}",
                kept.join("\n"),
                now_iso,
                commits_block,
                tail.trim_start_matches('\r').trim_start_matches('\n')
            )
        } else {
            raw
        }
    } else {
        format!("---\ntitle: System Architecture\ntype: system-map\nanchoredAt: \"{now_iso}\"\n{commits_block}---\n\n{raw}")
    };
    fs::write(arch_path, updated).map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_system(
    project_paths: Vec<String>,
    query: String,
    kind: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<dcosmos_core::SystemSearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let max_hits = limit.unwrap_or(24).clamp(1, 100);
        let mut all_hits = Vec::new();
        for p in project_paths.iter().take(20) {
            let root = PathBuf::from(p);
            if !root.is_dir() {
                continue;
            }
            let mut hits = dcosmos_extract::search_repo_cached(&root, q, kind.as_deref(), max_hits);
            all_hits.append(&mut hits);
        }
        all_hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        all_hits.truncate(max_hits);
        Ok(all_hits)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_workspace_commit_drift(
    project_paths: Vec<String>,
    arch_repo_path: Option<String>,
) -> Result<dcosmos_core::ImpactedArtifactReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        get_workspace_commit_drift_blocking(project_paths, arch_repo_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn get_workspace_commit_drift_blocking(
    project_paths: Vec<String>,
    arch_repo_path: Option<String>,
) -> Result<dcosmos_core::ImpactedArtifactReport, String> {
    let arch_root = arch_repo_path
        .as_deref()
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| project_paths.first().map(PathBuf::from).filter(|p| p.is_dir()));
    let anchored_map = arch_root
        .as_ref()
        .and_then(|r| fs::read_to_string(r.join("docs/architecture.md")).ok())
        .map(|s| parse_project_commits_from_arch_md(&s))
        .unwrap_or_default();

    let mut statuses = Vec::new();
    let mut total_ahead = 0u32;
    let mut total_dirty = 0u32;
    let mut total_impacted = 0u32;

    for p in project_paths.iter().take(24) {
        let root = PathBuf::from(p);
        if !root.is_dir() {
            continue;
        }
        let name = root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("project")
            .to_string();
        let head_oid = dcosmos_git::resolve_head_oid_fast(&root);
        let (dirty, _) = dcosmos_git::list_dirty_files_split(&root);
        let anchored_commit = anchored_map
            .get(&name)
            .or_else(|| anchored_map.get("*"))
            .cloned();

        // Strictly separate committed changes (anchored..HEAD) from uncommitted WIP edits.
        let (commits_ahead, committed_changed) = match &anchored_commit {
            Some(base) => {
                if head_oid
                    .as_deref()
                    .is_some_and(|h| h.starts_with(base.as_str()) || base.starts_with(h))
                {
                    (0, Vec::new())
                } else {
                    (
                        dcosmos_git::commits_ahead_count(&root, base),
                        dcosmos_git::list_committed_changed_files_between(&root, base, "HEAD"),
                    )
                }
            }
            None => (0, Vec::new()),
        };

        let topology_impacted =
            commits_ahead > 0 && committed_changed.iter().any(|f| is_topology_manifest(f));
        let mut stale_notes = Vec::new();
        if commits_ahead > 0 {
            let notes_dir = root.join(".dcosmos").join("notes");
            if let Ok(entries) = fs::read_dir(&notes_dir) {
                for entry in entries.flatten() {
                    let np = entry.path();
                    if np.extension().and_then(|e| e.to_str()) != Some("md") {
                        continue;
                    }
                    if let Ok(raw) = fs::read_to_string(&np) {
                        let note = parse_frontmatter_note(&raw, "", "", None);
                        let touched = note
                            .source_files
                            .iter()
                            .any(|sf| committed_changed.contains(sf));
                        let commit_moved = note
                            .anchored_commit
                            .as_deref()
                            .zip(head_oid.as_deref())
                            .is_some_and(|(a, h)| !h.starts_with(a) && !a.starts_with(h));
                        if touched || commit_moved {
                            stale_notes.push(format!(
                                ".dcosmos/notes/{}",
                                entry.file_name().to_string_lossy()
                            ));
                        }
                    }
                }
            }
        }
        let mut impacted_docs = Vec::new();
        if topology_impacted {
            impacted_docs.push("docs/architecture.md".to_string());
        }
        total_ahead = total_ahead.saturating_add(commits_ahead);
        total_dirty = total_dirty.saturating_add(dirty.len() as u32);
        total_impacted = total_impacted
            .saturating_add(stale_notes.len() as u32)
            .saturating_add(impacted_docs.len() as u32);

        statuses.push(dcosmos_core::ProjectCommitStatus {
            repo_path: p.clone(),
            name,
            head_oid,
            anchored_commit,
            commits_ahead,
            dirty_count: dirty.len() as u32,
            dirty_files: dirty,
            changed_files: committed_changed.clone(),
            committed_changed_files: committed_changed,
            topology_impacted,
            stale_notes,
            impacted_docs,
        });
    }

    let message = if total_impacted > 0 {
        format!("{total_impacted} committed doc(s) impacted across {total_ahead} commit(s) ahead")
    } else if total_ahead > 0 {
        format!("{total_ahead} commit(s) ahead — no topology manifests impacted")
    } else if total_dirty > 0 {
        format!("{total_dirty} uncommitted file(s) — Live WIP Preview active (docs sync on commit)")
    } else {
        "All anchored architecture docs are up to date".to_string()
    };

    Ok(dcosmos_core::ImpactedArtifactReport {
        projects: statuses,
        total_commits_ahead: total_ahead,
        total_dirty_files: total_dirty,
        total_impacted_artifacts: total_impacted,
        digest_path: arch_root
            .as_ref()
            .filter(|r| r.join(".dcosmos/system-digest.md").is_file())
            .map(|_| ".dcosmos/system-digest.md".to_string()),
        synced_files: Vec::new(),
        message,
    })
}

fn summarize_handler_logic_delta(
    root: &Path,
    element_name: &str,
    rel_path: &str,
    old_text: &str,
    new_text: &str,
) -> Vec<dcosmos_core::WorkingTreeNodeDelta> {
    let mut deltas = Vec::new();
    let old_facts = extract_file_content(rel_path, old_text);
    let new_facts = extract_file_content(rel_path, new_text);
    let old_syms: std::collections::BTreeMap<String, &str> = old_facts
        .as_ref()
        .map(|f| f.symbols.iter().map(|s| (s.name.clone(), s.kind.as_str())).collect())
        .unwrap_or_default();
    let new_syms: std::collections::BTreeMap<String, (&str, u32)> = new_facts
        .as_ref()
        .map(|f| f.symbols.iter().map(|s| (s.name.clone(), (s.kind.as_str(), s.line))).collect())
        .unwrap_or_default();

    for (name, (kind, line)) in &new_syms {
        if !old_syms.contains_key(name) {
            deltas.push(dcosmos_core::WorkingTreeNodeDelta {
                id: slug_id(&format!("wip_add_{rel_path}_{name}")),
                kind: if *kind == "ipc" || *kind == "route" { "handler".into() } else { "module".into() },
                label: name.clone(),
                state: "added".into(),
                detail: format!("+new {kind} at {rel_path}:{line}"),
                repo_path: root.to_string_lossy().to_string(),
                element_name: element_name.to_string(),
                file_path: Some(rel_path.to_string()),
                line: Some(*line),
                handler_id: if matches!(*kind, "fn" | "ipc" | "route") {
                    Some(format!("{rel_path}::{name}::{line}"))
                } else {
                    None
                },
            });
        }
    }
    for (name, kind) in &old_syms {
        if !new_syms.contains_key(name) {
            deltas.push(dcosmos_core::WorkingTreeNodeDelta {
                id: slug_id(&format!("wip_rem_{rel_path}_{name}")),
                kind: if *kind == "ipc" || *kind == "route" { "handler".into() } else { "module".into() },
                label: name.clone(),
                state: "removed".into(),
                detail: format!("-removed {kind} from {rel_path}"),
                repo_path: root.to_string_lossy().to_string(),
                element_name: element_name.to_string(),
                file_path: Some(rel_path.to_string()),
                line: None,
                handler_id: None,
            });
        }
    }

    // Count high-signal control-flow shifts (guards, catches, awaits, rejects) without writing to disk.
    let count_kw = |text: &str, needle: &str| text.matches(needle).count() as i32;
    let d_if = count_kw(new_text, "if ") + count_kw(new_text, "if(") - count_kw(old_text, "if ") - count_kw(old_text, "if(");
    let d_catch = count_kw(new_text, "catch") + count_kw(new_text, "setReject") + count_kw(new_text, "Err(")
        - count_kw(old_text, "catch") - count_kw(old_text, "setReject") - count_kw(old_text, "Err(");
    let d_await = count_kw(new_text, "await ") - count_kw(old_text, "await ");
    let mut flow_parts = Vec::new();
    if d_if != 0 {
        flow_parts.push(format!("{:+} branch(es)", d_if));
    }
    if d_catch != 0 {
        flow_parts.push(format!("{:+} error/guard path(s)", d_catch));
    }
    if d_await != 0 {
        flow_parts.push(format!("{:+} async/I/O call(s)", d_await));
    }
    if !flow_parts.is_empty() {
        let first_handler = new_syms
            .iter()
            .find(|(_, (k, _))| matches!(*k, "fn" | "ipc" | "route"))
            .map(|(n, (_, l))| (n.clone(), *l));
        deltas.push(dcosmos_core::WorkingTreeNodeDelta {
            id: slug_id(&format!("wip_flow_{rel_path}")),
            kind: "logic".into(),
            label: rel_path.rsplit('/').next().unwrap_or(rel_path).to_string(),
            state: "modified".into(),
            detail: flow_parts.join(" · "),
            repo_path: root.to_string_lossy().to_string(),
            element_name: element_name.to_string(),
            file_path: Some(rel_path.to_string()),
            line: first_handler.as_ref().map(|(_, l)| *l),
            handler_id: first_handler.map(|(n, l)| format!("{rel_path}::{n}::{l}")),
        });
    }

    deltas
}

#[tauri::command]
async fn preview_working_tree_impact(
    project_paths: Vec<String>,
) -> Result<dcosmos_core::WorkingTreeImpactReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview_working_tree_impact_blocking(project_paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn preview_working_tree_impact_blocking(
    project_paths: Vec<String>,
) -> Result<dcosmos_core::WorkingTreeImpactReport, String> {
    let mut all_dirty = Vec::new();
    let mut node_deltas = Vec::new();
    let mut logic_deltas = Vec::new();
    let mut stale_notes = Vec::new();
    let mut draft_doc_previews = Vec::new();
    let mut rule_violation_count = 0u32;
    let mut ai_wip_summary: Option<String> = None;

    for p in project_paths.iter().take(16) {
        let root = PathBuf::from(p);
        if !root.is_dir() || !is_git_repo(&root) {
            continue;
        }
        let el_name = root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("project")
            .to_string();
        let (dirty, _) = dcosmos_git::list_dirty_files_split(&root);
        if dirty.is_empty() {
            continue;
        }

        if ai_wip_summary.is_none() {
            let wip_md = root.join(".git").join("dcosmos").join("wip-preview.md");
            if let Ok(raw) = fs::read_to_string(&wip_md) {
                let trimmed = raw.trim().to_string();
                if !trimmed.is_empty() {
                    ai_wip_summary = Some(trimmed);
                }
            }
        }

        for rel in &dirty {
            all_dirty.push(format!("{el_name}/{rel}"));
            let old_text = read_file_at_ref(&root, "HEAD", rel).unwrap_or_default();
            let new_text = fs::read_to_string(root.join(rel)).unwrap_or_default();

            if new_text.is_empty() && !old_text.is_empty() {
                node_deltas.push(dcosmos_core::WorkingTreeNodeDelta {
                    id: slug_id(&format!("wip_del_file_{el_name}_{rel}")),
                    kind: if is_topology_manifest(rel) { "binding".into() } else { "module".into() },
                    label: rel.clone(),
                    state: "removed".into(),
                    detail: "Deleted in working tree (exists in HEAD)".into(),
                    repo_path: p.clone(),
                    element_name: el_name.clone(),
                    file_path: Some(rel.clone()),
                    line: None,
                    handler_id: None,
                });
                continue;
            }

            if is_topology_manifest(rel) {
                node_deltas.push(dcosmos_core::WorkingTreeNodeDelta {
                    id: slug_id(&format!("wip_manifest_{el_name}_{rel}")),
                    kind: "binding".into(),
                    label: rel.clone(),
                    state: if old_text.is_empty() { "added".into() } else { "modified".into() },
                    detail: "Manifest / runtime bindings modified (previewing live)".into(),
                    repo_path: p.clone(),
                    element_name: el_name.clone(),
                    file_path: Some(rel.clone()),
                    line: Some(1),
                    handler_id: None,
                });
                continue;
            }

            if !is_supported_source_file(rel) {
                continue;
            }
            let file_deltas = summarize_handler_logic_delta(&root, &el_name, rel, &old_text, &new_text);
            for d in file_deltas {
                if d.kind == "logic" {
                    logic_deltas.push(d);
                } else {
                    node_deltas.push(d);
                }
            }
        }

        // Read-only rule check & draft doc patch preview (zero disk writes)
        let mut cache = SymbolCache::load(&root);
        let scan = scan_workspace_incremental(&root, &mut cache);
        let mut graph = build_blueprint_graph(&root.to_string_lossy(), &scan.facts, DiagramLens::C4Component, None);
        let rules = load_rules_file(&root);
        rule_violation_count = rule_violation_count.saturating_add(evaluate_rules(&mut graph, &rules));

        let docs = dcosmos_docs::scan_docs(&root, &scan.facts, Some(&graph));
        for doc in docs.iter().filter(|d| d.managed_block_count > 0).take(8) {
            if let Ok(patches) = dcosmos_docs::preview_managed_patches(&root, &doc.rel_path, |sync| {
                let mut g = build_blueprint_graph(
                    &root.to_string_lossy(),
                    &scan.facts,
                    sync.lens,
                    sync.scope.as_deref(),
                );
                layout_graph(&mut g, &std::collections::BTreeMap::new());
                g
            }) {
                for patch in patches.into_iter().filter(|pt| pt.changed) {
                    let summary = format!("Block `{}` would update on commit", patch.block_id);
                    draft_doc_previews.push(dcosmos_core::DraftDocPreview {
                        repo_path: p.clone(),
                        rel_path: patch.rel_path,
                        block_id: patch.block_id,
                        changed: true,
                        summary,
                        old_content: patch.old_content,
                        new_content: patch.new_content,
                    });
                }
            }
        }

        let notes_dir = root.join(".dcosmos").join("notes");
        if let Ok(entries) = fs::read_dir(&notes_dir) {
            for entry in entries.flatten() {
                let np = entry.path();
                if np.extension().and_then(|e| e.to_str()) != Some("md") {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&np) {
                    let note = parse_frontmatter_note(&raw, "", "", None);
                    if note.source_files.iter().any(|sf| dirty.contains(sf)) {
                        stale_notes.push(format!("{el_name}/.dcosmos/notes/{}", entry.file_name().to_string_lossy()));
                    }
                }
            }
        }
    }

    let total_dirty_files = all_dirty.len() as u32;
    let has_uncommitted_changes = total_dirty_files > 0;
    let message = if has_uncommitted_changes {
        format!(
            "Previewing {total_dirty_files} uncommitted file(s) · {} contract delta(s) · {} logic shift(s)",
            node_deltas.len(),
            logic_deltas.len()
        )
    } else {
        "Working tree is clean — canvas matches committed HEAD".to_string()
    };

    Ok(dcosmos_core::WorkingTreeImpactReport {
        total_dirty_files,
        dirty_files: all_dirty,
        node_deltas,
        logic_deltas,
        stale_notes_if_committed: stale_notes,
        draft_doc_previews,
        rule_violation_count,
        has_uncommitted_changes,
        ai_wip_summary,
        message,
    })
}

#[tauri::command]
async fn explain_wip_with_cli(
    repo_path: String,
    cli_id: String,
    model: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() || !is_git_repo(&root) {
            return Err("Not a valid Git repository".to_string());
        }
        let (dirty, _) = dcosmos_git::list_dirty_files_split(&root);
        if dirty.is_empty() {
            return Err("Working tree is clean — no uncommitted diff to explain.".to_string());
        }
        let exe = locate_cli_executable(&cli_id)
            .ok_or_else(|| format!("AI CLI '{cli_id}' not found on PATH"))?;
        let diff_text = dcosmos_git::diff_between_for_files(&root, "HEAD", &dirty, 6000);
        let prompt = format!(
            "Summarize these UNCOMMITTED working-tree changes concisely in Markdown (3 sections: What Changed, Architecture & Contract Impact, Risks to Double-Check Before Committing). Do NOT modify any files.\n\nDirty files: {}\n\n```diff\n{diff_text}\n```",
            dirty.join(", ")
        );
        let cli_args: Vec<String> = match cli_id.as_str() {
            "codex" => {
                let mut args = vec!["exec".into(), "--skip-git-repo-check".into()];
                append_cli_model_arg(&mut args, model.as_deref());
                args.push(prompt);
                args
            }
            "claude" | "gemini" | "agy" => {
                let mut args = vec!["-p".into(), prompt];
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            _ => return Err(format!("Unsupported CLI: {cli_id}")),
        };
        let lower_exe = exe.to_ascii_lowercase();
        let mut cmd = if cfg!(windows) && (lower_exe.ends_with(".cmd") || lower_exe.ends_with(".bat")) {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&exe).args(&cli_args);
            c
        } else {
            let mut c = Command::new(&exe);
            c.args(&cli_args);
            c
        };
        cmd.current_dir(&root);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let out = cmd.output().map_err(|e| format!("Failed to run {cli_id}: {e}"))?;
        let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !out.status.success() || text.is_empty() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        // Save strictly inside `.git/dcosmos/` so it never pollutes the tracked working tree.
        let dir = root.join(".git").join("dcosmos");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        fs::write(dir.join("wip-preview.md"), &text).map_err(|e| e.to_string())?;
        Ok(text)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sync_impacted_artifacts(
    app: AppHandle,
    project_paths: Vec<String>,
    arch_repo_path: Option<String>,
    cli_id: Option<String>,
) -> Result<dcosmos_core::ImpactedArtifactReport, String> {
    let app_log = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let now_iso = chrono::Utc::now().to_rfc3339();
        let mut commits_map = std::collections::BTreeMap::new();
        let mut elements = Vec::new();
        let mut all_facts = Vec::new();
        let mut synced_files = Vec::new();
        let mut diff_context = String::new();

        for p in project_paths.iter().take(24) {
            let root = PathBuf::from(p);
            if !root.is_dir() {
                continue;
            }
            let name = root
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("project")
                .to_string();
            let head_oid = dcosmos_git::resolve_head_oid_fast(&root);
            if let Some(oid) = &head_oid {
                commits_map.insert(name.clone(), oid.clone());
            }
            let mut cache = SymbolCache::load(&root);
            let scan = scan_workspace_incremental(&root, &mut cache);
            let internals = dcosmos_extract::extract_element_internals(&root, &name, None);
            elements.push(internals);
            all_facts.extend(scan.facts.clone());

            // Tier-1 instant Rust sync of @dcosmos-sync Mermaid blocks
            let docs = dcosmos_docs::scan_docs(&root, &scan.facts, None);
            for doc in &docs {
                if doc.managed_block_count == 0 {
                    continue;
                }
                if let Ok(n) = dcosmos_docs::apply_managed_patches(&root, &doc.rel_path, |sync| {
                    let mut g = build_blueprint_graph(
                        &root.to_string_lossy(),
                        &scan.facts,
                        sync.lens,
                        sync.scope.as_deref(),
                    );
                    layout_graph(&mut g, &std::collections::BTreeMap::new());
                    g
                }) {
                    if n > 0 {
                        synced_files.push(format!("{name}/{}", doc.rel_path));
                    }
                }
            }

            if cli_id.is_some() {
                let anchored_base = arch_repo_path
                    .as_deref()
                    .map(PathBuf::from)
                    .and_then(|r| fs::read_to_string(r.join("docs/architecture.md")).ok())
                    .map(|s| parse_project_commits_from_arch_md(&s))
                    .and_then(|m| m.get(&name).or_else(|| m.get("*")).cloned());
                // Strictly diff committed range (anchored..HEAD) so uncommitted WIP does not leak into canonical docs.
                let changed = if let Some(base) = &anchored_base {
                    dcosmos_git::list_committed_changed_files_between(&root, base, "HEAD")
                } else {
                    Vec::new()
                };
                if !changed.is_empty() {
                    let base_ref = anchored_base.as_deref().unwrap_or("HEAD");
                    let snippet = dcosmos_git::diff_between_for_files(&root, &format!("{base_ref}..HEAD"), &changed, 2500);
                    if !snippet.trim().is_empty() {
                        diff_context.push_str(&format!("\n### {name} (changed: {})\n```diff\n{snippet}\n```\n", changed.join(", ")));
                    } else {
                        diff_context.push_str(&format!("\n### {name} (changed files: {})\n", changed.join(", ")));
                    }
                }
            }
        }

        let target_root = arch_repo_path
            .as_deref()
            .map(PathBuf::from)
            .filter(|p| p.is_dir())
            .or_else(|| project_paths.first().map(PathBuf::from).filter(|p| p.is_dir()));

        let mut ai_updated = false;
        if let (Some(cid), Some(root)) = (cli_id.as_deref(), target_root.as_ref()) {
            if let Some(exe) = locate_cli_executable(cid) {
                use std::io::{BufRead, BufReader};
                use std::process::Stdio;
                let prompt = format!(
                    "Incremental architecture update request for docs/architecture.md (and any stale .dcosmos/notes/*.md). Only update sections impacted by the changes below — do NOT rewrite unrelated parts. Preserve Mermaid `subgraph` zones, `%% @dcosmos-zone`, and `%% @dcosmos-icon` directives. Also ensure .dcosmos/system-digest.md remains accurate.\n\nChanges since anchored commit:\n{diff_context}"
                );
                let agy_prompt = format!(
                    "{prompt}\nUse file read/list/write tools directly rather than shell commands so headless mode can complete without permission prompts."
                );
                let cli_args: Vec<String> = match cid {
                    "codex" => vec![
                        "exec".into(),
                        "--approve-for-me".into(),
                        "--skip-git-repo-check".into(),
                        "-C".into(),
                        root.to_string_lossy().to_string(),
                        prompt,
                    ],
                    "agy" => vec![
                        "--add-dir".into(),
                        root.to_string_lossy().to_string(),
                        "--mode".into(),
                        "accept-edits".into(),
                        "--print-timeout".into(),
                        "180s".into(),
                        "-p".into(),
                        agy_prompt,
                    ],
                    "claude" | "gemini" => vec!["-p".into(), prompt],
                    _ => Vec::new(),
                };
                if !cli_args.is_empty() {
                    let lower_exe = exe.to_ascii_lowercase();
                    let mut cmd = if cfg!(windows) && (lower_exe.ends_with(".cmd") || lower_exe.ends_with(".bat")) {
                        let mut c = Command::new("cmd");
                        c.arg("/C").arg(&exe).args(&cli_args);
                        c
                    } else if cfg!(windows) && lower_exe.ends_with(".ps1") {
                        let mut c = Command::new("powershell");
                        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &exe])
                            .args(&cli_args);
                        c
                    } else {
                        let mut c = Command::new(&exe);
                        c.args(&cli_args);
                        c
                    };
                    cmd.current_dir(root)
                        .stdin(Stdio::null())
                        .stdout(Stdio::piped())
                        .stderr(Stdio::piped());
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        const CREATE_NO_WINDOW: u32 = 0x08000000;
                        cmd.creation_flags(CREATE_NO_WINDOW);
                    }
                    emit_debug_log(
                        &app_log,
                        "agent",
                        "info",
                        format!("Running targeted AI delta update via {cid} for impacted docs"),
                    );
                    if let Ok(mut child) = cmd.spawn() {
                        let out_app = app_log.clone();
                        let h1 = child.stdout.take().map(|out| {
                            std::thread::spawn(move || {
                                for line in BufReader::new(out).lines().map_while(Result::ok) {
                                    if !line.trim().is_empty() {
                                        emit_debug_log(&out_app, "agent", "stdout", line);
                                    }
                                }
                            })
                        });
                        let err_app = app_log.clone();
                        let h2 = child.stderr.take().map(|err| {
                            std::thread::spawn(move || {
                                for line in BufReader::new(err).lines().map_while(Result::ok) {
                                    if !line.trim().is_empty() {
                                        emit_debug_log(&err_app, "agent", "stderr", line);
                                    }
                                }
                            })
                        });
                        let status = child.wait();
                        if let Some(h) = h1 { let _ = h.join(); }
                        if let Some(h) = h2 { let _ = h.join(); }
                        if status.is_ok_and(|s| s.success()) {
                            ai_updated = true;
                            synced_files.push(format!("docs/architecture.md (AI delta via {cid})"));
                        }
                    }
                }
            }
        }

        let mut digest_path = None;
        if let Some(root) = &target_root {
            if let Ok(rel) = dcosmos_docs::write_system_digest(root, &commits_map, &elements, &all_facts, &now_iso) {
                synced_files.push(rel.clone());
                digest_path = Some(rel);
            }
            let arch_file = root.join("docs/architecture.md");
            if arch_file.is_file() {
                let _ = stamp_project_commits_in_arch_md(&arch_file, &commits_map, &now_iso);
                synced_files.push("docs/architecture.md (commit anchor)".to_string());
            }
        }

        emit_debug_log(
            &app_log,
            "system",
            "info",
            format!(
                "Incremental sync complete (ai_updated={ai_updated}): {} file(s) updated across {} project(s)",
                synced_files.len(),
                commits_map.len()
            ),
        );

        let mut report = get_workspace_commit_drift_blocking(project_paths, arch_repo_path)?;
        report.digest_path = digest_path;
        report.synced_files = synced_files;
        report.message = if ai_updated {
            format!("Updated {} artifact(s) with AI delta & stamped commit anchors", report.synced_files.len())
        } else {
            format!("Synced {} artifact(s) and updated commit anchors", report.synced_files.len())
        };
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_screen_memory(
    repo_path: String,
    screen_key: String,
    source_files: Vec<String>,
    docs_repo_path: Option<String>,
) -> Result<Option<dcosmos_core::ScreenMemoryNote>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        load_screen_memory_blocking(repo_path, screen_key, source_files, docs_repo_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn load_screen_memory_blocking(
    repo_path: String,
    screen_key: String,
    source_files: Vec<String>,
    docs_repo_path: Option<String>,
) -> Result<Option<dcosmos_core::ScreenMemoryNote>, String> {
    let code_root = PathBuf::from(&repo_path);
    if !code_root.is_dir() {
        return Err(format!("Directory does not exist: {repo_path}"));
    }
    let docs_root = docs_repo_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| code_root.clone());
    if !docs_root.is_dir() {
        return Ok(None);
    }
    let slug = dcosmos_core::slug_id(&screen_key);
    let rel_path = format!(".dcosmos/notes/{slug}.md");
    let full = docs_root.join(&rel_path);
    if !full.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&full).map_err(|e| e.to_string())?;
    let current_hash = compute_source_files_hash(&code_root, &source_files);
    let mut note = parse_frontmatter_note(&raw, &screen_key, &rel_path, current_hash);
    if note.source_files.is_empty() && !source_files.is_empty() {
        note.source_files = source_files;
    }
    Ok(Some(note))
}

#[tauri::command]
async fn save_screen_memory(
    repo_path: String,
    screen_key: String,
    title: String,
    mode: String,
    source_files: Vec<String>,
    body: String,
    docs_repo_path: Option<String>,
) -> Result<dcosmos_core::ScreenMemoryNote, String> {
    tauri::async_runtime::spawn_blocking(move || {
        save_screen_memory_blocking(repo_path, screen_key, title, mode, source_files, body, docs_repo_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn save_screen_memory_blocking(
    repo_path: String,
    screen_key: String,
    title: String,
    mode: String,
    source_files: Vec<String>,
    body: String,
    docs_repo_path: Option<String>,
) -> Result<dcosmos_core::ScreenMemoryNote, String> {
    let code_root = PathBuf::from(&repo_path);
    if !code_root.is_dir() {
        return Err(format!("Directory does not exist: {repo_path}"));
    }
    let docs_root = docs_repo_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| code_root.clone());
    if !docs_root.is_dir() {
        return Err(format!("Docs repository does not exist: {}", docs_root.display()));
    }
    let slug = dcosmos_core::slug_id(&screen_key);
    let rel_path = format!(".dcosmos/notes/{slug}.md");
    let full = docs_root.join(&rel_path);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let hash = compute_source_files_hash(&code_root, &source_files);
    let anchored_commit = dcosmos_git::resolve_head_oid_fast(&code_root);
    let now = chrono::Utc::now().to_rfc3339();
    let note = dcosmos_core::ScreenMemoryNote {
        screen_key,
        title,
        mode,
        rel_path,
        source_files,
        source_hash: hash.clone(),
        current_hash: hash,
        anchored_commit,
        is_stale: false,
        updated_at: now,
        body: body.trim().to_string(),
    };
    fs::write(&full, format_frontmatter_note(&note)).map_err(|e| e.to_string())?;
    Ok(note)
}

#[tauri::command]
async fn explain_screen_with_cli(
    app: AppHandle,
    repo_path: String,
    screen_key: String,
    element_name: String,
    scope_path: Option<String>,
    mode: String,
    source_files: Vec<String>,
    cli_id: String,
    docs_repo_path: Option<String>,
    model: Option<String>,
) -> Result<dcosmos_core::ScreenMemoryNote, String> {
    let app_for_log = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{BufRead, BufReader};
        use std::process::Stdio;
        use std::time::Instant;

        let started = Instant::now();
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() {
            let msg = format!("Directory does not exist: {repo_path}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }
        let docs_root_str = docs_repo_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&repo_path)
            .to_string();
        let docs_root = PathBuf::from(&docs_root_str);
        if !docs_root.is_dir() {
            let msg = format!("Docs repository does not exist: {docs_root_str}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }
        let exe = locate_cli_executable(&cli_id).ok_or_else(|| {
            let msg = format!("CLI '{cli_id}' is not installed or not in PATH.");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let slug = dcosmos_core::slug_id(&screen_key);
        let rel_target = format!(".dcosmos/notes/{slug}.md");
        let target_file = docs_root.join(&rel_target);
        if let Some(parent) = target_file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let scope_hint = scope_path
            .as_deref()
            .map(|s| format!(" focusing on '{s}'"))
            .unwrap_or_default();
        let write_dest = if docs_root != root {
            target_file.to_string_lossy().to_string()
        } else {
            rel_target.clone()
        };

        let mode_instruction = match mode.as_str() {
            "audit" => "Write a concise Failure & Edge-Case Audit: list what can fail, missing validation/retries, auth/security risks, and how errors/rejects are handled, citing exact files and line numbers.",
            "contracts" => "Write a concise Data & Contract Map: list input parameters/payloads, runtime bindings (KV/D1/R2/Queue/HTTP/env), and step-by-step payload transformations from entry to output.",
            "walkthrough" => "Write a concise Guided Onboarding Walkthrough: numbered steps explaining how a developer should read this logic from entry to completion, citing exact file:line anchors.",
            "logic-flow" => "Include a single ```mermaid flowchart TD block showing triggers (`([...])`), decisions (`{...}` with `|yes|`/`|no|`), processing steps (`[...]`), external I/O (`[(...)]`), and error paths, followed by brief bullets.",
            _ => "Write a crisp Executive Summary (under 200 words): what this element/handler does, why it exists, key inputs/outputs, and side effects.",
        };

        let prompt = format!(
            "Analyze '{element_name}' (context: '{screen_key}') in this repository ({repo_path}){scope_hint}. Write clean Markdown to {write_dest} (no YAML frontmatter needed; dCosmos will stamp frontmatter). {mode_instruction}"
        );
        let agy_prompt = format!(
            "{prompt} Use file read/list/write tools directly rather than shell commands so headless mode can complete without permission prompts."
        );

        let cli_args: Vec<String> = match cli_id.as_str() {
            "codex" => {
                let mut args = vec![
                    "exec".into(),
                    "--approve-for-me".into(),
                    "--skip-git-repo-check".into(),
                    "-C".into(),
                    repo_path.clone(),
                ];
                append_cli_model_arg(&mut args, model.as_deref());
                if docs_root != root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                args.push(prompt.clone());
                args
            }
            "agy" => {
                let mut args = vec!["--add-dir".into(), repo_path.clone()];
                if docs_root != root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args.extend([
                    "--mode".into(),
                    "accept-edits".into(),
                    "--print-timeout".into(),
                    "180s".into(),
                    "-p".into(),
                    agy_prompt,
                ]);
                args
            }
            "claude" => {
                let mut args = vec![
                    "-p".into(),
                    prompt.clone(),
                    "--allowedTools".into(),
                    "Read,Glob,Grep".into(),
                    "--add-dir".into(),
                    repo_path.clone(),
                ];
                if docs_root != root {
                    args.push("--add-dir".into());
                    args.push(docs_root_str.clone());
                }
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            "gemini" => {
                let mut args = vec!["-p".into(), prompt.clone()];
                append_cli_model_arg(&mut args, model.as_deref());
                args
            }
            _ => {
                let msg = format!("Unsupported CLI id: {cli_id}");
                emit_debug_log(&app_for_log, "agent", "error", &msg);
                return Err(msg);
            }
        };

        let lower_exe = exe.to_ascii_lowercase();
        let mut cmd = if cfg!(windows) && (lower_exe.ends_with(".cmd") || lower_exe.ends_with(".bat")) {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&exe).args(&cli_args);
            c
        } else if cfg!(windows) && lower_exe.ends_with(".ps1") {
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &exe])
                .args(&cli_args);
            c
        } else {
            let mut c = Command::new(&exe);
            c.args(&cli_args);
            c
        };

        cmd.current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        emit_debug_log(
            &app_for_log,
            "agent",
            "info",
            format!("Explaining '{element_name}' ({mode}) via {cli_id} -> {rel_target}"),
        );

        let mut child = cmd.spawn().map_err(|e| {
            let msg = format!("Failed to spawn {cli_id} ({exe}): {e}");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            msg
        })?;

        let stdout_app = app_for_log.clone();
        let stdout_handle = child.stdout.take().map(|out| {
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stdout_app, "agent", "stdout", line);
                    }
                }
            })
        });
        let stderr_app = app_for_log.clone();
        let stderr_handle = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        emit_debug_log(&stderr_app, "agent", "stderr", line);
                    }
                }
            })
        });

        let status = child.wait().map_err(|e| e.to_string())?;
        if let Some(h) = stdout_handle {
            let _ = h.join();
        }
        if let Some(h) = stderr_handle {
            let _ = h.join();
        }

        let elapsed = started.elapsed().as_secs_f32();
        if !status.success() {
            let msg = format!("{cli_id} exited with {status} after {elapsed:.1}s");
            emit_debug_log(&app_for_log, "agent", "error", &msg);
            return Err(msg);
        }

        let raw = fs::read_to_string(&target_file).map_err(|_| {
            format!("{cli_id} finished in {elapsed:.1}s but did not write {rel_target}")
        })?;
        let current_hash = compute_source_files_hash(&root, &source_files);
        let anchored_commit = dcosmos_git::resolve_head_oid_fast(&root);
        let parsed = parse_frontmatter_note(&raw, &screen_key, &rel_target, current_hash.clone());
        let note = dcosmos_core::ScreenMemoryNote {
            screen_key,
            title: element_name,
            mode,
            rel_path: rel_target,
            source_files,
            source_hash: current_hash.clone(),
            current_hash,
            anchored_commit,
            is_stale: false,
            updated_at: chrono::Utc::now().to_rfc3339(),
            body: parsed.body.trim().to_string(),
        };
        fs::write(&target_file, format_frontmatter_note(&note)).map_err(|e| e.to_string())?;
        emit_debug_log(
            &app_for_log,
            "agent",
            "info",
            format!("Saved memory note {} in {elapsed:.1}s", note.rel_path),
        );
        Ok(note)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_system_map(repo_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&repo_path);
        if !root.is_dir() {
            return Err(format!("Directory does not exist: {repo_path}"));
        }
        let docs_dir = root.join("docs");
        fs::create_dir_all(&docs_dir).map_err(|e| e.to_string())?;
        let rel = "docs/architecture.md".to_string();
        let target = root.join(&rel);
        if !target.exists() {
            let repo_name = root
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Project");
            let starter = format!(
                "---\ntitle: {repo_name} System Architecture\ntype: system-map\n---\n\n# {repo_name} System Architecture\n\nHigh-level cross-project architecture map maintained by humans and AI agents via `dcosmos-cli mcp` (`upsert_system_map`).\n\n## Cross-Project Topology\n\n```mermaid\n%% @dcosmos-sync id=\"system-map\" lens=\"c4-context\"\nflowchart LR\n    user([\"User\"]) --> app[\"{repo_name}\"]\n    app --> db[(\"Database / Cloud\")]\n    app --> ext[\"External Services / Peer Repos\"]\n```\n\n## Environments & Integrations\n\n- **Local**: Add dev commands, ports, and local dependencies here.\n- **Cloud / Staging / Prod**: Document services, databases, queues, and cross-project links here.\n"
            );
            fs::write(&target, starter).map_err(|e| e.to_string())?;
        }
        Ok(rel)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_doc_file(repo_path: String, doc_rel_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = fs::canonicalize(&repo_path).map_err(|e| format!("Invalid repo path: {e}"))?;
        let candidate = root.join(&doc_rel_path);
        let canonical = fs::canonicalize(&candidate).map_err(|e| format!("Could not open doc: {e}"))?;
        if !canonical.starts_with(&root) {
            return Err("Refused to read file outside repository root".to_string());
        }
        fs::read_to_string(&canonical).map_err(|e| format!("Failed to read doc: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_journey_window(
    app: AppHandle,
    repo_path: Option<String>,
    workspace_paths: Option<Vec<String>>,
    entry_node_id: Option<String>,
    entry_handler_id: Option<String>,
    initial_tab: Option<String>,
    diff_scope: Option<String>,
) -> Result<String, String> {
    let seq = NEXT_CANVAS_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let label = format!("journey-{seq}");
    let init_payload = serde_json::json!({
        "detachedJourney": true,
        "repo": repo_path,
        "workspacePaths": workspace_paths.unwrap_or_default(),
        "entryNodeId": entry_node_id,
        "entryHandlerId": entry_handler_id,
        "initialTab": initial_tab,
        "diffScope": diff_scope,
    });
    let init_script = format!("window.__DCOSMOS_DETACHED_JOURNEY__ = {init_payload};");

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Documentation Cosmos — Request Journey Studio")
        .inner_size(1280.0, 820.0)
        .min_inner_size(760.0, 520.0)
        .resizable(true)
        .transparent(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| e.to_string())?;

    let settings = load_settings_from_disk();
    let _ = apply_backdrop_effect(window, settings.backdrop_effect);
    Ok(label)
}

#[tauri::command]
async fn open_system_window(
    app: AppHandle,
    repo_path: Option<String>,
) -> Result<String, String> {
    let seq = NEXT_CANVAS_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let label = format!("system-{seq}");
    let init_payload = serde_json::json!({
        "detachedSystem": true,
        "repo": repo_path,
    });
    let init_script = format!("window.__DCOSMOS_DETACHED_SYSTEM__ = {init_payload};");

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Documentation Cosmos — System Architecture")
        .inner_size(1160.0, 780.0)
        .min_inner_size(560.0, 400.0)
        .resizable(true)
        .transparent(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| e.to_string())?;

    let settings = load_settings_from_disk();
    let _ = apply_backdrop_effect(window, settings.backdrop_effect);
    Ok(label)
}

#[tauri::command]
async fn open_doc_window(
    app: AppHandle,
    repo_path: String,
    doc_rel_path: String,
) -> Result<String, String> {
    let seq = NEXT_CANVAS_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let label = format!("doc-{seq}");
    let doc_name = Path::new(&doc_rel_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Document");
    let window_title = format!("Documentation Cosmos — {doc_name}");

    let init_payload = serde_json::json!({
        "detachedDoc": true,
        "repo": repo_path,
        "docRelPath": doc_rel_path,
    });
    let init_script = format!("window.__DCOSMOS_DETACHED_DOC__ = {init_payload};");

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(window_title)
        .inner_size(860.0, 740.0)
        .min_inner_size(460.0, 360.0)
        .resizable(true)
        .transparent(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| e.to_string())?;

    let settings = load_settings_from_disk();
    let _ = apply_backdrop_effect(window, settings.backdrop_effect);
    Ok(label)
}

#[tauri::command]
async fn open_canvas_window(
    app: AppHandle,
    repo_path: String,
    lens: Option<String>,
    scope: Option<String>,
    title: Option<String>,
) -> Result<String, String> {
    let seq = NEXT_CANVAS_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let label = format!("canvas-{seq}");
    let use_lens = lens.unwrap_or_else(|| "c4Container".to_string());
    let use_scope = scope.filter(|s| !s.trim().is_empty());

    let repo_name = Path::new(&repo_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Project");
    let window_title =
        title.unwrap_or_else(|| format!("Documentation Cosmos — {repo_name} ({use_lens})"));

    let init_payload = serde_json::json!({
        "detached": true,
        "repo": repo_path,
        "lens": use_lens,
        "scope": use_scope,
    });
    let init_script = format!("window.__DCOSMOS_DETACHED__ = {init_payload};");

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(window_title)
        .inner_size(1040.0, 720.0)
        .min_inner_size(520.0, 380.0)
        .resizable(true)
        .transparent(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| e.to_string())?;

    let settings = load_settings_from_disk();
    let _ = apply_backdrop_effect(window, settings.backdrop_effect);
    Ok(label)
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
        .manage(updater::UpdaterState::default())
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "Open dCosmos", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit dCosmos", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("dCosmos — Living Systems Docs");
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder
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
            get_dcosmos_docs_root,
            open_docs_folder,
            load_settings,
            save_settings,
            apply_backdrop_effect,
            open_canvas_window,
            read_doc_file,
            open_doc_window,
            open_system_window,
            open_journey_window,
            create_system_map,
            detect_local_ai_clis,
            generate_system_map_with_cli,
            inspect_element_internals,
            inspect_element_logic,
            list_workspace_endpoints,
            list_impacted_journeys,
            list_saved_journeys,
            save_journey_doc,
            generate_element_logic_with_cli,
            load_screen_memory,
            save_screen_memory,
            explain_screen_with_cli,
            search_system,
            get_workspace_commit_drift,
            sync_impacted_artifacts,
            preview_working_tree_impact,
            explain_wip_with_cli,
            updater::updater_app_version,
            updater::updater_check,
            updater::updater_install_and_restart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running dCosmos");
}
