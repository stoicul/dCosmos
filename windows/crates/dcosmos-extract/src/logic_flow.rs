use dcosmos_core::{
    normalize_rel_path, slug_id, ElementHandlerSummary, ElementInternals, ExecutionZone,
    ImpactedJourneySummary, LogicFlowEdge, LogicFlowGraph, LogicFlowNode, LogicNodeRole,
    LogicParamSpec, ModifiedLineHunk, ModifiedLogicNodeHit, RuntimeBinding,
    WorkspaceEndpointSummary,
};
use ignore::WalkBuilder;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::is_ignored_dir_name;

/// Lists ranked entrypoints/routes across multiple workspace repositories for the Journey Launcher.
pub fn list_workspace_endpoints(
    repo_roots: &[PathBuf],
    query: Option<&str>,
) -> Vec<WorkspaceEndpointSummary> {
    let q = query
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();

    for root in repo_roots.iter().take(24) {
        if !root.is_dir() {
            continue;
        }
        let el_name = root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("project")
            .to_string();
        let internals = extract_element_internals(root, &el_name, None);
        let root_str = root.to_string_lossy().to_string();
        for h in internals.handlers {
            let key = format!("{}::{}", root_str.to_ascii_lowercase(), h.id);
            if !seen.insert(key) {
                continue;
            }
            if let Some(ref needle) = q {
                let hay = format!(
                    "{} {} {} {} {} {}",
                    el_name,
                    h.name,
                    h.trigger_kind,
                    h.file_path,
                    h.summary,
                    h.bindings.join(" ")
                )
                .to_ascii_lowercase();
                if !hay.contains(needle) {
                    continue;
                }
            }
            out.push(WorkspaceEndpointSummary {
                id: slug_id(&format!("ep_{el_name}_{}", h.id)),
                repo_path: root_str.clone(),
                element_name: el_name.clone(),
                handler_id: h.id,
                name: h.name,
                trigger_kind: h.trigger_kind,
                file_path: h.file_path,
                line_start: h.line_start,
                line_end: h.line_end,
                summary: h.summary,
                bindings: h.bindings,
                zone: internals.zone.clone().unwrap_or(ExecutionZone::Local),
            });
        }
    }

    out.sort_by(|a, b| {
        trigger_priority(&a.trigger_kind)
            .cmp(&trigger_priority(&b.trigger_kind))
            .then_with(|| a.element_name.cmp(&b.element_name))
            .then_with(|| a.name.cmp(&b.name))
    });
    out.truncate(120);
    out
}

fn hunk_overlaps(h: &ModifiedLineHunk, start: u32, end: u32) -> bool {
    let h_lo = h.new_start.max(1);
    let h_hi = if h.new_lines == 0 {
        h_lo
    } else {
        h_lo.saturating_add(h.new_lines.saturating_sub(1))
    };
    let r_lo = start.max(1);
    let r_hi = end.max(r_lo);
    h_lo <= r_hi && h_hi >= r_lo
}

/// The part of a hunk inside `start..=end`: added lines, removed lines and patch text.
/// A new file arrives as one hunk, so without this every function in it would
/// report the size of the whole file. The patch is empty when the preview was cut
/// off before this range.
fn clip_hunk(h: &ModifiedLineHunk, start: u32, end: u32) -> (u32, u32, String) {
    let h_lo = h.new_start.max(1);
    let h_hi = h_lo.saturating_add(h.new_lines.saturating_sub(1));
    if h.new_lines == 0 || (h_lo >= start && h_hi <= end) || h.added != h.new_lines {
        return (h.added, h.removed, h.preview_patch.clone());
    }
    let lo = h_lo.max(start);
    let hi = h_hi.min(end);
    let added = (hi + 1).saturating_sub(lo);
    let lines: Vec<&str> = h
        .preview_patch
        .lines()
        .filter(|l| l.starts_with('+'))
        .skip((lo - h_lo) as usize)
        .take(added as usize)
        .collect();
    (added, h.removed, lines.join("\n"))
}

fn solve_branches_to_targets(
    nodes: &[LogicFlowNode],
    edges: &[LogicFlowEdge],
    start_id: &str,
    targets: &BTreeSet<String>,
) -> BTreeMap<String, String> {
    let mut choices = BTreeMap::new();
    if targets.is_empty() {
        return choices;
    }
    let out_map: BTreeMap<&str, Vec<&LogicFlowEdge>> = {
        let mut m: BTreeMap<&str, Vec<&LogicFlowEdge>> = BTreeMap::new();
        for e in edges {
            m.entry(e.from.as_str()).or_default().push(e);
        }
        m
    };
    let _ = nodes;

    fn dfs<'a>(
        cur: &'a str,
        out_map: &BTreeMap<&'a str, Vec<&'a LogicFlowEdge>>,
        targets: &BTreeSet<String>,
        visited: &mut BTreeSet<&'a str>,
        path: &mut Vec<(&'a str, &'a str)>,
        best_score: &mut usize,
        best_path: &mut Vec<(&'a str, &'a str)>,
        score: usize,
        budget: &mut usize,
    ) {
        if *budget == 0 {
            return;
        }
        *budget -= 1;
        let next_score = score + usize::from(targets.contains(cur));
        if next_score > *best_score || (next_score == *best_score && path.len() < best_path.len()) {
            *best_score = next_score;
            *best_path = path.clone();
        }
        if let Some(outs) = out_map.get(cur) {
            for e in outs {
                if !visited.contains(e.to.as_str()) {
                    visited.insert(e.to.as_str());
                    path.push((cur, e.id.as_str()));
                    dfs(
                        e.to.as_str(),
                        out_map,
                        targets,
                        visited,
                        path,
                        best_score,
                        best_path,
                        next_score,
                        budget,
                    );
                    path.pop();
                    visited.remove(e.to.as_str());
                }
            }
        }
    }

    let mut visited = BTreeSet::new();
    visited.insert(start_id);
    let mut path = Vec::new();
    let mut best_score = 0usize;
    let mut best_path = Vec::new();
    let mut budget = 600usize;
    dfs(
        start_id,
        &out_map,
        targets,
        &mut visited,
        &mut path,
        &mut best_score,
        &mut best_path,
        0,
        &mut budget,
    );
    for (from_id, edge_id) in best_path {
        if out_map.get(from_id).is_some_and(|v| v.len() > 1) {
            choices.insert(from_id.to_string(), edge_id.to_string());
        }
    }
    choices
}

fn collect_downstream_bindings(
    nodes: &[LogicFlowNode],
    edges: &[LogicFlowEdge],
    start_ids: &[String],
) -> Vec<String> {
    let node_map: BTreeMap<&str, &LogicFlowNode> =
        nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut out_map: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for e in edges {
        out_map.entry(e.from.as_str()).or_default().push(e.to.as_str());
    }
    let mut queue: Vec<&str> = start_ids.iter().map(|s| s.as_str()).collect();
    let mut seen: BTreeSet<&str> = queue.iter().copied().collect();
    let mut bindings = Vec::new();
    while let Some(cur) = queue.pop() {
        if let Some(n) = node_map.get(cur) {
            for b in &n.bindings {
                if !bindings.contains(b) {
                    bindings.push(b.clone());
                }
            }
        }
        if let Some(nexts) = out_map.get(cur) {
            for nxt in nexts {
                if seen.insert(nxt) {
                    queue.push(nxt);
                }
            }
        }
    }
    bindings
}

/// Maps per-file Git line hunks onto L1 handlers and L2 logic nodes (direct or via
/// 1-hop imported helper files), returning pre-solved Impacted Journeys.
pub fn list_impacted_journeys_for_repo(
    repo_root: &Path,
    diff_scope: &str,
    hunks_by_file: &BTreeMap<String, Vec<ModifiedLineHunk>>,
) -> Vec<ImpactedJourneySummary> {
    if !repo_root.is_dir() || hunks_by_file.is_empty() {
        return Vec::new();
    }
    let el_name = repo_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project")
        .to_string();
    let root_str = repo_root.to_string_lossy().to_string();
    let internals = extract_element_internals(repo_root, &el_name, None);
    let zone = internals.zone.clone().unwrap_or(ExecutionZone::Local);

    // Precompute stem tokens for modified files to detect 1-hop helper imports.
    let modified_stems: Vec<(String, String)> = hunks_by_file
        .keys()
        .filter_map(|p| {
            let file = Path::new(p).file_stem()?.to_str()?;
            if file.len() < 3 || matches!(file, "index" | "main" | "mod" | "lib" | "app") {
                return None;
            }
            Some((p.clone(), file.to_ascii_lowercase()))
        })
        .collect();

    // The internals overview keeps only the top handlers of a repository. Read every
    // changed file directly so a change in a large repository is not dropped.
    let mut handlers = internals.handlers;
    let mut known: BTreeSet<String> = handlers.iter().map(|h| h.id.clone()).collect();
    let mut bindings = internals.bindings;
    let mut binding_names: BTreeSet<String> = bindings.iter().map(|b| b.name.clone()).collect();
    for rel in hunks_by_file.keys().filter(|p| is_scannable_source(p)).take(200) {
        let Ok(content) = fs::read_to_string(repo_root.join(rel)) else {
            continue;
        };
        for h in discover_handlers_in_file(rel, &content, &mut bindings, &mut binding_names) {
            if known.insert(h.id.clone()) {
                handlers.push(h);
            }
        }
    }

    let mut out = Vec::new();
    for h in handlers {
        let handler_norm = normalize_rel_path(&h.file_path);
        let direct_hunks = hunks_by_file.get(&handler_norm);
        let mut matched_helper_files: Vec<String> = Vec::new();

        if direct_hunks.is_none() {
            let abs = repo_root.join(&handler_norm);
            if let Ok(content) = fs::read_to_string(&abs) {
                let low = content.to_ascii_lowercase();
                for (mod_file, stem) in &modified_stems {
                    if mod_file != &handler_norm && low.contains(stem) {
                        matched_helper_files.push(mod_file.clone());
                    }
                }
            }
        }

        let overlaps_handler = direct_hunks.is_some_and(|hs| {
            hs.iter().any(|hk| {
                hunk_overlaps(hk, h.line_start.saturating_sub(2), h.line_end.saturating_add(2))
            })
        });
        if !overlaps_handler && matched_helper_files.is_empty() {
            continue;
        }

        let Ok(flow) = extract_handler_logic_flow(repo_root, &el_name, &h.id) else {
            continue;
        };

        let mut modified_nodes: Vec<ModifiedLogicNodeHit> = Vec::new();
        let mut total_added = 0u32;
        let mut total_removed = 0u32;
        let mut changed_files = Vec::new();

        if let Some(hs) = direct_hunks.filter(|_| overlaps_handler) {
            changed_files.push(handler_norm.clone());
            for hk in hs {
                let (lo, hi) = (h.line_start.saturating_sub(2), h.line_end.saturating_add(2));
                if hunk_overlaps(hk, lo, hi) {
                    let (added, removed, _) = if hunk_overlaps(hk, h.line_start, h.line_end) {
                        clip_hunk(hk, h.line_start, h.line_end)
                    } else {
                        clip_hunk(hk, lo, hi)
                    };
                    total_added = total_added.saturating_add(added);
                    total_removed = total_removed.saturating_add(removed);
                }
            }
            for n in &flow.nodes {
                let ns = n.line_start.unwrap_or(h.line_start);
                let ne = n.line_end.unwrap_or(ns);
                let matching: Vec<&ModifiedLineHunk> =
                    hs.iter().filter(|hk| hunk_overlaps(hk, ns, ne)).collect();
                if !matching.is_empty() {
                    let parts: Vec<(u32, u32, String)> =
                        matching.iter().map(|hk| clip_hunk(hk, ns, ne)).collect();
                    let added_lines: u32 = parts.iter().map(|p| p.0).sum();
                    let removed_lines: u32 = parts.iter().map(|p| p.1).sum();
                    let patch_snippet = parts
                        .iter()
                        .map(|p| p.2.as_str())
                        .filter(|p| !p.is_empty())
                        .collect::<Vec<_>>()
                        .join("\n");
                    let state = if matching.iter().all(|hk| hk.old_lines == 0 && hk.removed == 0) {
                        "added"
                    } else {
                        "modified"
                    };
                    modified_nodes.push(ModifiedLogicNodeHit {
                        node_id: n.id.clone(),
                        node_label: n.label.clone(),
                        role: format!("{:?}", n.role).to_ascii_lowercase(),
                        state: state.to_string(),
                        added_lines,
                        removed_lines,
                        patch_snippet,
                        attribution: "direct".to_string(),
                    });
                }
            }
            // If the hunk overlapped the handler bounds but no single inner node matched, flag the trigger/first step.
            if modified_nodes.is_empty() {
                if let Some(first) = flow.nodes.first() {
                    let patch_snippet = hs
                        .iter()
                        .filter(|hk| {
                            hunk_overlaps(
                                hk,
                                h.line_start.saturating_sub(2),
                                h.line_end.saturating_add(2),
                            )
                        })
                        .map(|hk| hk.preview_patch.as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    modified_nodes.push(ModifiedLogicNodeHit {
                        node_id: first.id.clone(),
                        node_label: first.label.clone(),
                        role: format!("{:?}", first.role).to_ascii_lowercase(),
                        state: "modified".to_string(),
                        added_lines: total_added,
                        removed_lines: total_removed,
                        patch_snippet,
                        attribution: "direct".to_string(),
                    });
                }
            }
        } else {
            for hf in &matched_helper_files {
                changed_files.push(hf.clone());
                if let Some(hs) = hunks_by_file.get(hf) {
                    for hk in hs {
                        total_added = total_added.saturating_add(hk.added);
                        total_removed = total_removed.saturating_add(hk.removed);
                    }
                    let stem = Path::new(hf)
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let patch_snippet = hs
                        .iter()
                        .take(2)
                        .map(|hk| hk.preview_patch.as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    if let Some(n) = flow.nodes.iter().find(|n| {
                        n.label.to_ascii_lowercase().contains(&stem)
                            || n.detail.to_ascii_lowercase().contains(&stem)
                    }) {
                        modified_nodes.push(ModifiedLogicNodeHit {
                            node_id: n.id.clone(),
                            node_label: n.label.clone(),
                            role: format!("{:?}", n.role).to_ascii_lowercase(),
                            state: "modified".to_string(),
                            added_lines: total_added,
                            removed_lines: total_removed,
                            patch_snippet,
                            attribution: "imported-helper".to_string(),
                        });
                    }
                }
            }
        }

        if modified_nodes.is_empty() && changed_files.is_empty() {
            continue;
        }

        let start_id = flow
            .nodes
            .iter()
            .find(|n| n.role == LogicNodeRole::Trigger)
            .or_else(|| flow.nodes.first())
            .map(|n| n.id.clone())
            .unwrap_or_default();

        // Split mutually exclusive branch hits (e.g. error/guard vs normal path) into separate scenarios.
        let err_hits: Vec<ModifiedLogicNodeHit> = modified_nodes
            .iter()
            .filter(|m| m.role == "error")
            .cloned()
            .collect();
        let norm_hits: Vec<ModifiedLogicNodeHit> = modified_nodes
            .iter()
            .filter(|m| m.role != "error")
            .cloned()
            .collect();

        let scenarios: Vec<(Option<String>, Vec<ModifiedLogicNodeHit>)> =
            if !err_hits.is_empty() && !norm_hits.is_empty() {
                vec![
                    (Some("Happy Path".to_string()), norm_hits),
                    (Some("Guard / Error Branch".to_string()), err_hits),
                ]
            } else if !err_hits.is_empty() {
                vec![(Some("Guard / Error Branch".to_string()), err_hits)]
            } else {
                vec![(None, modified_nodes)]
            };

        for (variant, hits) in scenarios {
            let target_ids: BTreeSet<String> = hits.iter().map(|m| m.node_id.clone()).collect();
            let hit_vec: Vec<String> = target_ids.iter().cloned().collect();
            let precomputed_branch_choices =
                solve_branches_to_targets(&flow.nodes, &flow.edges, &start_id, &target_ids);
            let downstream_bindings_after_edit =
                collect_downstream_bindings(&flow.nodes, &flow.edges, &hit_vec);
            let v_suffix = variant
                .as_deref()
                .map(|v| format!(" — {v}"))
                .unwrap_or_default();
            let id_slug = slug_id(&format!(
                "imp_{diff_scope}_{el_name}_{}_{}",
                h.id,
                variant.as_deref().unwrap_or("main")
            ));

            out.push(ImpactedJourneySummary {
                id: id_slug,
                title: format!("{el_name} › {}{v_suffix}", h.name),
                diff_scope: diff_scope.to_string(),
                repo_path: root_str.clone(),
                element_name: el_name.clone(),
                handler_id: h.id.clone(),
                handler_name: h.name.clone(),
                trigger_kind: h.trigger_kind.clone(),
                file_path: h.file_path.clone(),
                zone: zone.clone(),
                changed_files: changed_files.clone(),
                total_added,
                total_removed,
                modified_nodes: hits,
                precomputed_branch_choices,
                downstream_bindings_after_edit,
                scenario_variant: variant,
            });
        }
    }

    out.sort_by(|a, b| {
        (b.total_added + b.total_removed)
            .cmp(&(a.total_added + a.total_removed))
            .then_with(|| a.title.cmp(&b.title))
    });
    out.truncate(80);
    out
}

/// Extracts L1 Element Internals (triggers, handlers, runtime bindings, and internal wiring)
/// for a repository or scoped subdirectory without requiring AI.
pub fn extract_element_internals(
    repo_root: &Path,
    element_name: &str,
    scope_path: Option<&str>,
) -> ElementInternals {
    let scan_root = resolve_scan_root(repo_root, element_name, scope_path);
    let mut bindings = extract_manifest_bindings(&scan_root, repo_root);
    let mut binding_names: BTreeSet<String> = bindings.iter().map(|b| b.name.clone()).collect();
    let runtime_kind = detect_runtime_kind(&scan_root, &bindings);

    let source_files = collect_candidate_source_files(&scan_root, repo_root, 80);
    let mut handlers: Vec<ElementHandlerSummary> = Vec::new();

    for (rel_path, abs_path) in &source_files {
        let Ok(content) = fs::read_to_string(abs_path) else {
            continue;
        };
        let found = discover_handlers_in_file(rel_path, &content, &mut bindings, &mut binding_names);
        handlers.extend(found);
        if handlers.len() >= 24 {
            break;
        }
    }

    // Prioritize concrete entrypoints (email, http, cron, queue, ipc) over generic helpers.
    handlers.sort_by(|a, b| {
        trigger_priority(&a.trigger_kind)
            .cmp(&trigger_priority(&b.trigger_kind))
            .then_with(|| a.file_path.cmp(&b.file_path))
            .then_with(|| a.line_start.cmp(&b.line_start))
    });
    handlers.truncate(16);
    attach_components(&scan_root, repo_root, &mut handlers, &mut bindings);

    // Build L1 graph: Layer 0 (Triggers) -> Layer 1 (Handlers) -> Layer 2 (Bindings / I/O)
    let mut nodes: Vec<LogicFlowNode> = Vec::new();
    let mut edges: Vec<LogicFlowEdge> = Vec::new();
    let mut trigger_nodes: BTreeMap<String, String> = BTreeMap::new();
    let mut binding_node_ids: BTreeMap<String, String> = BTreeMap::new();

    for h in &handlers {
        let (trig_id, trig_label, trig_detail) = trigger_node_meta(&h.trigger_kind);
        if !trigger_nodes.contains_key(&trig_id) {
            trigger_nodes.insert(trig_id.clone(), trig_label.clone());
            nodes.push(LogicFlowNode {
                id: trig_id.clone(),
                role: LogicNodeRole::Trigger,
                label: trig_label,
                detail: trig_detail,
                layer: 0,
                file_path: Some(h.file_path.clone()),
                line_start: Some(h.line_start),
                line_end: Some(h.line_end),
                code_snippet: None,
                bindings: Vec::new(),
                drill_target: None,
                condition_expr: None,
                transform_hint: None,
            });
        }

        let h_node_id = slug_id(&format!("hdl_{}_{}", h.file_path, h.name));
        let snippet = fs::read_to_string(repo_root.join(&h.file_path))
            .ok()
            .map(|c| extract_snippet(&c, h.line_start, (h.line_start + 5).min(h.line_end)));

        nodes.push(LogicFlowNode {
            id: h_node_id.clone(),
            role: LogicNodeRole::Step,
            label: h.name.clone(),
            detail: format!("{} · {}", h.trigger_kind, h.summary),
            layer: 1,
            file_path: Some(h.file_path.clone()),
            line_start: Some(h.line_start),
            line_end: Some(h.line_end),
            code_snippet: snippet,
            bindings: h.bindings.clone(),
            drill_target: Some(h.id.clone()),
            condition_expr: None,
            transform_hint: None,
        });

        edges.push(LogicFlowEdge {
            id: format!("{}->{}", trig_id, h_node_id),
            from: trig_id,
            to: h_node_id.clone(),
            label: Some(h.trigger_kind.clone()),
            kind: "flow".to_string(),
        });

        for bname in &h.bindings {
            let b_node_id = slug_id(&format!("bind_{bname}"));
            if !binding_node_ids.contains_key(&b_node_id) {
                let meta = bindings.iter().find(|b| &b.name == bname);
                let b_kind = meta.map(|m| m.kind.as_str()).unwrap_or("io");
                let b_detail = meta
                    .map(|m| m.detail.clone())
                    .unwrap_or_else(|| format!("{b_kind} binding"));
                binding_node_ids.insert(b_node_id.clone(), bname.clone());
                nodes.push(LogicFlowNode {
                    id: b_node_id.clone(),
                    role: LogicNodeRole::Io,
                    label: bname.clone(),
                    detail: b_detail,
                    layer: 2,
                    file_path: meta.and_then(|m| m.source_path.clone()),
                    line_start: None,
                    line_end: None,
                    code_snippet: None,
                    bindings: vec![bname.clone()],
                    drill_target: None,
                    condition_expr: None,
                    transform_hint: None,
                });
            }
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", h_node_id, b_node_id),
                from: h_node_id.clone(),
                to: b_node_id,
                label: Some("uses".to_string()),
                kind: "io".to_string(),
            });
        }
    }

    // Add any manifest bindings not yet shown so the user sees the complete runtime surface.
    for b in bindings.iter().take(16) {
        let b_node_id = slug_id(&format!("bind_{}", b.name));
        if !binding_node_ids.contains_key(&b_node_id) {
            binding_node_ids.insert(b_node_id.clone(), b.name.clone());
            nodes.push(LogicFlowNode {
                id: b_node_id,
                role: LogicNodeRole::Io,
                label: b.name.clone(),
                detail: b.detail.clone(),
                layer: 2,
                file_path: b.source_path.clone(),
                line_start: None,
                line_end: None,
                code_snippet: None,
                bindings: vec![b.name.clone()],
                drill_target: None,
                condition_expr: None,
                transform_hint: None,
            });
        }
    }

    // Components used by code outside the listed handlers, such as shared services and jobs.
    let linked: BTreeSet<String> = edges.iter().map(|e| e.to.clone()).collect();
    let loose: Vec<String> = bindings
        .iter()
        .filter(|b| b.kind != "env")
        .map(|b| slug_id(&format!("bind_{}", b.name)))
        .filter(|id| binding_node_ids.contains_key(id) && !linked.contains(id))
        .collect();
    if !loose.is_empty() {
        let id = "shared_code".to_string();
        nodes.push(LogicFlowNode {
            id: id.clone(),
            role: LogicNodeRole::Step,
            label: "Shared code".to_string(),
            detail: "services and jobs behind the handlers".to_string(),
            layer: 1,
            file_path: None,
            line_start: None,
            line_end: None,
            code_snippet: None,
            bindings: Vec::new(),
            drill_target: None,
            condition_expr: None,
            transform_hint: None,
        });
        for to in loose {
            edges.push(LogicFlowEdge {
                id: format!("{id}->{to}"),
                from: id.clone(),
                to,
                label: Some("uses".to_string()),
                kind: "io".to_string(),
            });
        }
    }

    let ai_flow_doc_path = find_ai_flow_doc(repo_root, element_name);
    let zone = infer_execution_zone(&scan_root, element_name, &runtime_kind, &bindings);

    ElementInternals {
        repo_root: repo_root.to_string_lossy().to_string(),
        element_name: element_name.to_string(),
        scope_path: scope_path.map(|s| s.to_string()),
        runtime_kind,
        zone: Some(zone),
        handlers,
        bindings,
        nodes,
        edges,
        ai_flow_doc_path,
    }
}

/// Adds the databases, queues and external services of the element, and links each handler to the
/// ones it uses. Imports count for the whole file, any other evidence only inside the handler.
fn attach_components(
    scan_root: &Path,
    repo_root: &Path,
    handlers: &mut [ElementHandlerSummary],
    bindings: &mut Vec<RuntimeBinding>,
) {
    let prefix = normalize_rel_path(&scan_root.strip_prefix(repo_root).unwrap_or(Path::new("")).to_string_lossy());
    let in_repo = |file: &str| {
        if prefix.is_empty() { file.to_string() } else { format!("{prefix}/{file}") }
    };
    let mut found = Vec::new();
    for c in crate::infra::scan_element_components(scan_root) {
        if c.kind == "ci" || bindings.iter().any(|b| b.name == c.name) {
            continue;
        }
        for h in handlers.iter_mut() {
            let here: Vec<_> = c.evidence.iter().filter(|e| in_repo(&e.file) == h.file_path).collect();
            let precise: Vec<_> = here.iter().filter(|e| !e.note.starts_with("imports ")).collect();
            let used = if precise.is_empty() {
                !here.is_empty()
            } else {
                precise.iter().any(|e| (h.line_start..=h.line_end).contains(&e.line))
            };
            if used && !h.bindings.contains(&c.name) {
                h.bindings.push(c.name.clone());
            }
        }
        found.push(RuntimeBinding {
            detail: std::iter::once(if c.tech == c.name { c.kind.clone() } else { c.tech.clone() }).chain(c.facts.iter().take(1).cloned()).collect::<Vec<_>>().join(" · "),
            source_path: c.evidence.first().map(|e| in_repo(&e.file)),
            name: c.name,
            kind: c.kind,
        });
    }
    // Real components come before plain environment variables, which can be many.
    found.append(bindings);
    *bindings = found;
}

/// Extracts L2 Logical Execution Flow (decisions, awaits, transforms, external I/O, errors, outputs)
/// for a specific handler or function identified by `handler_id` (`"<rel_path>::<name>::<line>"`).
pub fn extract_handler_logic_flow(
    repo_root: &Path,
    element_name: &str,
    handler_id: &str,
) -> Result<LogicFlowGraph, String> {
    let parts: Vec<&str> = handler_id.split("::").collect();
    let rel_path = normalize_rel_path(parts.first().copied().unwrap_or(handler_id));
    let target_name = parts.get(1).copied().unwrap_or("");
    let target_line: Option<u32> = parts.get(2).and_then(|s| s.parse::<u32>().ok());

    let abs_path = repo_root.join(&rel_path);
    let content = fs::read_to_string(&abs_path)
        .map_err(|e| format!("Failed to read {}: {}", rel_path, e))?;

    let lines: Vec<&str> = content.lines().collect();
    if lines.is_empty() {
        return Err(format!("File is empty: {}", rel_path));
    }

    let start_idx = resolve_handler_start_line(&lines, target_name, target_line);
    let end_idx = find_block_end(&lines, start_idx, rel_path.ends_with(".py"));
    let handler_name = if target_name.is_empty() {
        rel_path
            .rsplit('/')
            .next()
            .unwrap_or(&rel_path)
            .to_string()
    } else {
        target_name.to_string()
    };

    let manifest_bindings = extract_manifest_bindings(repo_root, repo_root);
    let local_helpers = collect_local_function_names(&lines, &rel_path);

    let mut nodes: Vec<LogicFlowNode> = Vec::new();
    let mut edges: Vec<LogicFlowEdge> = Vec::new();
    let mut discovered_bindings: BTreeMap<String, RuntimeBinding> = BTreeMap::new();

    let sig_line = lines.get(start_idx).copied().unwrap_or("").trim();
    let trigger_id = "step_0_trigger".to_string();
    nodes.push(LogicFlowNode {
        id: trigger_id.clone(),
        role: LogicNodeRole::Trigger,
        label: format!("Entry: {}", handler_name),
        detail: truncate_label(sig_line, 44),
        layer: 0,
        file_path: Some(rel_path.clone()),
        line_start: Some((start_idx + 1) as u32),
        line_end: Some(((start_idx + 2).min(end_idx) + 1) as u32),
        code_snippet: Some(extract_snippet(
            &content,
            (start_idx + 1) as u32,
            ((start_idx + 4).min(end_idx) + 1) as u32,
        )),
        bindings: Vec::new(),
        drill_target: None,
        condition_expr: None,
        transform_hint: None,
    });

    let mut prev_main_id = trigger_id.clone();
    let mut pending_main_edge_label: Option<(String, String)> = None; // (label, kind)
    let mut step_seq = 1usize;
    let mut decision_count = 0usize;
    let mut io_count = 0usize;
    let mut error_count = 0usize;
    let mut i = start_idx + 1;

    while i <= end_idx && nodes.len() < 22 {
        let raw = lines[i];
        let trimmed = raw.trim();
        let line_no = (i + 1) as u32;

        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
            || trimmed.starts_with('#')
            || trimmed == "{"
            || trimmed == "}"
            || trimmed == "});"
            || trimmed == "};"
            || trimmed == "try {"
            || trimmed == "try:"
        {
            i += 1;
            continue;
        }

        // 1. Catch / Except error handler
        if trimmed.starts_with("catch")
            || trimmed.starts_with("} catch")
            || trimmed.starts_with("except ")
            || trimmed == "except:"
        {
            let catch_end = find_block_end(&lines, i, rel_path.ends_with(".py"));
            let catch_body = join_lines(&lines, i, catch_end.min(i + 6));
            let err_label = summarize_error_block(&catch_body);
            let nid = format!("step_{}_error", step_seq);
            step_seq += 1;
            error_count += 1;

            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Error,
                label: err_label,
                detail: truncate_label(trimmed, 40),
                layer: 2,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some((catch_end + 1) as u32),
                code_snippet: Some(extract_snippet(
                    &content,
                    line_no,
                    ((catch_end + 1) as u32).min(line_no + 6),
                )),
                bindings: extract_line_bindings(&catch_body, &manifest_bindings, &mut discovered_bindings),
                drill_target: None,
                condition_expr: None,
                transform_hint: Some("error = caught exception".to_string()),
            });
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid,
                label: Some("on error".to_string()),
                kind: "error".to_string(),
            });
            i = catch_end + 1;
            continue;
        }

        // 2. Decision / Guard (`if`, `else if`, `switch`, `match`)
        if let Some(cond) = extract_decision_condition(trimmed) {
            let nid = format!("step_{}_decision", step_seq);
            step_seq += 1;
            decision_count += 1;
            let block_end = find_block_end(&lines, i, rel_path.ends_with(".py"));
            let block_text = join_lines(&lines, i, block_end.min(i + 5));
            let line_bindings =
                extract_line_bindings(&block_text, &manifest_bindings, &mut discovered_bindings);

            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Decision,
                label: humanize_condition(&cond),
                detail: truncate_label(&cond, 42),
                layer: 0,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some((block_end + 1) as u32),
                code_snippet: Some(extract_snippet(
                    &content,
                    line_no,
                    ((block_end + 1) as u32).min(line_no + 5),
                )),
                bindings: line_bindings.clone(),
                drill_target: None,
                condition_expr: Some(cond.clone()),
                transform_hint: None,
            });

            let (edge_label, edge_kind) = pending_main_edge_label
                .take()
                .unwrap_or_else(|| (String::new(), "flow".to_string()));
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid.clone(),
                label: if edge_label.is_empty() {
                    None
                } else {
                    Some(edge_label)
                },
                kind: edge_kind,
            });

            // If this is an early-exit guard (reject / throw / return inside a short block),
            // branch it off clearly as the "yes" path and continue main flow on "no"!
            let is_short_block = block_end.saturating_sub(i) <= 6;
            if is_short_block && (block_text.contains("setReject") || block_text.contains("throw ") || block_text.contains("return ") || block_text.contains("Err(")) {
                let is_err = block_text.contains("setReject")
                    || block_text.contains("throw ")
                    || block_text.contains("Err(")
                    || block_text.contains("status: 4")
                    || block_text.contains("status: 5");
                let branch_id = format!("step_{}_branch", step_seq);
                step_seq += 1;
                if is_err {
                    error_count += 1;
                }
                nodes.push(LogicFlowNode {
                    id: branch_id.clone(),
                    role: if is_err {
                        LogicNodeRole::Error
                    } else {
                        LogicNodeRole::Output
                    },
                    label: summarize_early_exit(&block_text, is_err),
                    detail: if is_err { "guard reject / error".into() } else { "early return".into() },
                    layer: 2,
                    file_path: Some(rel_path.clone()),
                    line_start: Some(line_no),
                    line_end: Some((block_end + 1) as u32),
                    code_snippet: Some(extract_snippet(&content, line_no, (block_end + 1) as u32)),
                    bindings: line_bindings,
                    drill_target: None,
                    condition_expr: None,
                    transform_hint: Some(if is_err { "rejected = true".into() } else { "returned = true".into() }),
                });
                edges.push(LogicFlowEdge {
                    id: format!("{}->{}", nid, branch_id),
                    from: nid.clone(),
                    to: branch_id,
                    label: Some("yes".to_string()),
                    kind: if is_err { "error".into() } else { "branch_true".into() },
                });
                prev_main_id = nid;
                pending_main_edge_label = Some(("no".to_string(), "branch_false".to_string()));
                i = block_end + 1;
                continue;
            }

            prev_main_id = nid;
            pending_main_edge_label = Some(("yes".to_string(), "branch_true".to_string()));
            i += 1;
            continue;
        }

        // 3. Explicit Reject / Throw
        if trimmed.contains("setReject(") || trimmed.starts_with("throw ") {
            let nid = format!("step_{}_error", step_seq);
            step_seq += 1;
            error_count += 1;
            let label = if trimmed.contains("setReject(") {
                "Reject message".to_string()
            } else {
                "Throw error".to_string()
            };
            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Error,
                label,
                detail: truncate_label(trimmed, 42),
                layer: 2,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some(line_no),
                code_snippet: Some(extract_snippet(&content, line_no, (line_no + 2).min((end_idx + 1) as u32))),
                bindings: Vec::new(),
                drill_target: None,
                condition_expr: None,
                transform_hint: Some("rejected = true".to_string()),
            });
            let (edge_label, _) = pending_main_edge_label
                .take()
                .unwrap_or_else(|| ("error".to_string(), "error".to_string()));
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid.clone(),
                label: Some(edge_label),
                kind: "error".to_string(),
            });
            prev_main_id = nid;
            i += 1;
            continue;
        }

        // 4. External I/O / Runtime Binding call
        if let Some((io_label, io_detail, io_edge_label)) = classify_io_statement(trimmed) {
            let nid = format!("step_{}_io", step_seq);
            step_seq += 1;
            io_count += 1;
            let line_bindings =
                extract_line_bindings(trimmed, &manifest_bindings, &mut discovered_bindings);

            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Io,
                label: io_label,
                detail: io_detail,
                layer: 2,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some(line_no),
                code_snippet: Some(extract_snippet(&content, line_no, (line_no + 3).min((end_idx + 1) as u32))),
                bindings: line_bindings,
                drill_target: None,
                condition_expr: None,
                transform_hint: extract_assignment_target(trimmed),
            });
            let (edge_label, edge_kind) = pending_main_edge_label
                .take()
                .unwrap_or_else(|| (io_edge_label, "io".to_string()));
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid.clone(),
                label: Some(edge_label),
                kind: edge_kind,
            });
            prev_main_id = nid;
            i += 1;
            continue;
        }

        // 5. Output / Return
        if trimmed.starts_with("return ") || trimmed == "return;" || trimmed.starts_with("Ok(") {
            let nid = format!("step_{}_out", step_seq);
            step_seq += 1;
            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Output,
                label: summarize_return_statement(trimmed),
                detail: truncate_label(trimmed, 42),
                layer: 2,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some(line_no),
                code_snippet: Some(extract_snippet(&content, line_no, (line_no + 2).min((end_idx + 1) as u32))),
                bindings: Vec::new(),
                drill_target: None,
                condition_expr: None,
                transform_hint: Some(format!("output = {}", summarize_return_statement(trimmed))),
            });
            let (edge_label, edge_kind) = pending_main_edge_label
                .take()
                .unwrap_or_else(|| ("return".to_string(), "flow".to_string()));
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid.clone(),
                label: Some(edge_label),
                kind: edge_kind,
            });
            prev_main_id = nid;
            i += 1;
            continue;
        }

        // 6. Significant processing step (`await`, helper call, parsing/transform assignment)
        if let Some((step_label, step_detail, called_helper)) =
            classify_processing_step(trimmed, &local_helpers)
        {
            let nid = format!("step_{}_proc", step_seq);
            step_seq += 1;
            let drill_target = called_helper
                .as_ref()
                .and_then(|h| local_helpers.get(h))
                .map(|line| format!("{}::{}::{}", rel_path, called_helper.as_deref().unwrap_or(""), line));
            let line_bindings =
                extract_line_bindings(trimmed, &manifest_bindings, &mut discovered_bindings);

            nodes.push(LogicFlowNode {
                id: nid.clone(),
                role: LogicNodeRole::Step,
                label: step_label,
                detail: step_detail,
                layer: 1,
                file_path: Some(rel_path.clone()),
                line_start: Some(line_no),
                line_end: Some(line_no),
                code_snippet: Some(extract_snippet(&content, line_no, (line_no + 2).min((end_idx + 1) as u32))),
                bindings: line_bindings,
                drill_target,
                condition_expr: None,
                transform_hint: extract_assignment_target(trimmed),
            });
            let (edge_label, edge_kind) = pending_main_edge_label
                .take()
                .unwrap_or_else(|| (String::new(), "flow".to_string()));
            edges.push(LogicFlowEdge {
                id: format!("{}->{}", prev_main_id, nid),
                from: prev_main_id.clone(),
                to: nid.clone(),
                label: if edge_label.is_empty() {
                    None
                } else {
                    Some(edge_label)
                },
                kind: edge_kind,
            });
            prev_main_id = nid;
        }

        i += 1;
    }

    // Ensure there's an explicit completion node if the handler ended without `return`.
    if !nodes.iter().any(|n| n.role == LogicNodeRole::Output) && nodes.len() > 1 {
        let done_id = format!("step_{}_done", step_seq);
        nodes.push(LogicFlowNode {
            id: done_id.clone(),
            role: LogicNodeRole::Output,
            label: "Complete".to_string(),
            detail: format!("{} finished", handler_name),
            layer: 2,
            file_path: Some(rel_path.clone()),
            line_start: Some((end_idx + 1) as u32),
            line_end: Some((end_idx + 1) as u32),
            code_snippet: None,
            bindings: Vec::new(),
            drill_target: None,
            condition_expr: None,
            transform_hint: Some("completed = true".to_string()),
        });
        edges.push(LogicFlowEdge {
            id: format!("{}->{}", prev_main_id, done_id),
            from: prev_main_id,
            to: done_id,
            label: Some("done".to_string()),
            kind: "flow".to_string(),
        });
    }

    let summary = format!(
        "{} steps · {} decisions · {} I/O · {} error paths",
        nodes.len(),
        decision_count,
        io_count,
        error_count
    );

    let mut params = extract_signature_params(sig_line);
    let mut param_names: BTreeSet<String> = params.iter().map(|p| p.name.clone()).collect();
    for n in &nodes {
        if let Some(cond) = &n.condition_expr {
            for ident in extract_condition_identifiers(cond) {
                if param_names.insert(ident.clone()) {
                    params.push(LogicParamSpec {
                        name: ident.clone(),
                        type_hint: Some("inferred".to_string()),
                        default_sample: default_sample_for_param(&ident, None),
                    });
                }
            }
        }
    }

    Ok(LogicFlowGraph {
        repo_root: repo_root.to_string_lossy().to_string(),
        element_name: element_name.to_string(),
        handler_id: handler_id.to_string(),
        handler_name,
        file_path: rel_path,
        line_start: (start_idx + 1) as u32,
        line_end: (end_idx + 1) as u32,
        summary,
        params,
        bindings: discovered_bindings.into_values().collect(),
        nodes,
        edges,
        ai_flow_doc_path: find_ai_flow_doc(repo_root, element_name),
    })
}

fn extract_signature_params(sig_line: &str) -> Vec<LogicParamSpec> {
    let Some(open) = sig_line.find('(') else {
        return Vec::new();
    };
    let Some(close) = sig_line[open + 1..].find(')') else {
        return Vec::new();
    };
    let inner = sig_line[open + 1..open + 1 + close].trim();
    if inner.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for part in inner.split(',') {
        let trimmed = part.trim();
        if trimmed.is_empty() || trimmed == "self" || trimmed == "&self" || trimmed == "&mut self" {
            continue;
        }
        let (raw_name, type_hint) = if let Some((n, t)) = trimmed.split_once(':') {
            (n.trim(), Some(t.trim().to_string()))
        } else {
            (trimmed, None)
        };
        let name = raw_name
            .trim_start_matches("mut ")
            .trim_end_matches('?')
            .trim()
            .to_string();
        if name.is_empty() {
            continue;
        }
        let default_sample = default_sample_for_param(&name, type_hint.as_deref());
        out.push(LogicParamSpec {
            name,
            type_hint,
            default_sample,
        });
    }
    out
}

fn default_sample_for_param(name: &str, type_hint: Option<&str>) -> String {
    let low = name.to_ascii_lowercase();
    let tlow = type_hint.unwrap_or("").to_ascii_lowercase();
    if low == "message" || low.contains("email") {
        return "{\"from\":\"alice@example.com\",\"to\":\"inbox@example.com\"}".to_string();
    }
    if low == "env" {
        return "{\"ALLOWLIST_KV\":\"ready\"}".to_string();
    }
    if low == "ctx" || low == "context" {
        return "{\"waitUntil\":true}".to_string();
    }
    if low.starts_with("is_") || low.starts_with("has_") || low == "allowed" || tlow == "bool" || tlow == "boolean" {
        return "true".to_string();
    }
    if low.contains("count") || low.contains("score") || low.contains("port") || tlow == "number" || tlow.starts_with("u") || tlow.starts_with("i") {
        return "1".to_string();
    }
    if low.contains("req") || low.contains("request") {
        return "{\"method\":\"POST\",\"url\":\"/api\"}".to_string();
    }
    format!("\"{name}_sample\"")
}

fn extract_condition_identifiers(cond: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in cond.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            cur.push(ch);
        } else {
            if !cur.is_empty() {
                if !matches!(cur.as_str(), "true" | "false" | "null" | "undefined" | "None" | "Some" | "Ok" | "Err")
                    && !cur.chars().all(|c| c.is_ascii_digit())
                    && !out.contains(&cur)
                {
                    out.push(cur.clone());
                }
                cur.clear();
            }
        }
    }
    if !cur.is_empty()
        && !matches!(cur.as_str(), "true" | "false" | "null" | "undefined" | "None" | "Some" | "Ok" | "Err")
        && !cur.chars().all(|c| c.is_ascii_digit())
        && !out.contains(&cur)
    {
        out.push(cur);
    }
    out.truncate(4);
    out
}

fn extract_assignment_target(trimmed: &str) -> Option<String> {
    if let Some((lhs, rhs)) = trimmed.split_once('=') {
        if !lhs.contains("==") && !lhs.contains("!=") {
            let var = lhs
                .replace("const ", "")
                .replace("let ", "")
                .replace("mut ", "")
                .replace("var ", "")
                .trim()
                .to_string();
            if !var.is_empty() && var.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                return Some(format!("{var} = {}", truncate_label(rhs.trim().trim_end_matches(';'), 32)));
            }
        }
    }
    Some(truncate_label(trimmed.trim_end_matches(';'), 38))
}

fn resolve_scan_root(repo_root: &Path, element_name: &str, scope_path: Option<&str>) -> PathBuf {
    if let Some(scope) = scope_path {
        let candidate = repo_root.join(scope);
        if candidate.is_dir() {
            return candidate;
        }
    }
    let slug = element_name.trim().to_ascii_lowercase();
    if !slug.is_empty() {
        for prefix in ["", "apps", "packages", "services", "workers", "crates"] {
            let cand = if prefix.is_empty() {
                repo_root.join(&slug)
            } else {
                repo_root.join(prefix).join(&slug)
            };
            if cand.is_dir() {
                return cand;
            }
        }
    }
    repo_root.to_path_buf()
}

fn find_ai_flow_doc(repo_root: &Path, element_name: &str) -> Option<String> {
    let slug = slug_id(element_name);
    let rel = format!("docs/flows/{slug}.md");
    if repo_root.join(&rel).is_file() {
        return Some(rel);
    }
    let alt = format!("docs/flows/{}.md", element_name.to_ascii_lowercase().replace(' ', "-"));
    if repo_root.join(&alt).is_file() {
        return Some(alt);
    }
    None
}

fn detect_runtime_kind(scan_root: &Path, bindings: &[RuntimeBinding]) -> String {
    if scan_root.join("wrangler.toml").is_file()
        || scan_root.join("wrangler.json").is_file()
        || scan_root.join("wrangler.jsonc").is_file()
    {
        if bindings.iter().any(|b| b.kind == "email") {
            return "Cloudflare Email Worker".to_string();
        }
        return "Cloudflare Worker".to_string();
    }
    if scan_root.join("src-tauri").is_dir() {
        return "Tauri Desktop App".to_string();
    }
    if scan_root.join("Cargo.toml").is_file() {
        return "Rust Crate / Service".to_string();
    }
    if scan_root.join("package.json").is_file() {
        return "TypeScript / Node Service".to_string();
    }
    if scan_root.join("pyproject.toml").is_file() || scan_root.join("requirements.txt").is_file() {
        return "Python Service".to_string();
    }
    if scan_root.join("go.mod").is_file() {
        return "Go Service".to_string();
    }
    "Workspace Element".to_string()
}

/// Deterministically infers the execution zone (`edge`, `cloud`, `local`, `ci`, `external`)
/// from repo manifests, runtime kind, bindings, and element name without requiring AI.
pub fn infer_execution_zone(
    scan_root: &Path,
    element_name: &str,
    runtime_kind: &str,
    bindings: &[RuntimeBinding],
) -> ExecutionZone {
    let low_name = element_name.to_ascii_lowercase();
    let low_rt = runtime_kind.to_ascii_lowercase();

    if scan_root.join("wrangler.toml").is_file()
        || scan_root.join("wrangler.json").is_file()
        || scan_root.join("wrangler.jsonc").is_file()
        || low_rt.contains("cloudflare")
        || low_name.contains("worker")
        || low_name.contains("edge")
    {
        return ExecutionZone::Edge;
    }

    if scan_root.join("src-tauri").is_dir()
        || scan_root.join("Package.swift").is_file()
        || low_rt.contains("tauri")
        || low_rt.contains("desktop")
        || low_name.contains("cli")
        || low_name.contains("desktop")
        || low_name.contains("macos")
        || low_name.contains("windows")
    {
        return ExecutionZone::Local;
    }

    if low_name.contains("github-actions")
        || low_name.contains("workflow")
        || (low_name.contains("ci") && scan_root.join(".github").join("workflows").is_dir())
    {
        return ExecutionZone::Ci;
    }

    if scan_root.join("Dockerfile").is_file()
        || scan_root.join("docker-compose.yml").is_file()
        || scan_root.join("fly.toml").is_file()
        || scan_root.join("railway.json").is_file()
        || scan_root.join("render.yaml").is_file()
        || scan_root.join("prisma").is_dir()
        || bindings.iter().any(|b| matches!(b.kind.as_str(), "d1" | "kv" | "r2" | "queue" | "db"))
        || low_name.contains("backend")
        || low_name.contains("server")
        || low_name.contains("api")
        || low_name.contains("database")
        || low_name.contains("postgres")
    {
        return ExecutionZone::Cloud;
    }

    if low_name.contains("stripe")
        || low_name.contains("resend")
        || low_name.contains("openai")
        || low_name.contains("external")
        || low_name.contains("saas")
    {
        return ExecutionZone::External;
    }

    ExecutionZone::Local
}

fn extract_manifest_bindings(scan_root: &Path, repo_root: &Path) -> Vec<RuntimeBinding> {
    let mut out: Vec<RuntimeBinding> = Vec::new();
    let mut seen = BTreeSet::new();

    // Cloudflare wrangler.toml
    let wrangler_toml = scan_root.join("wrangler.toml");
    if let Ok(text) = fs::read_to_string(&wrangler_toml) {
        let rel = normalize_rel_path(
            &wrangler_toml
                .strip_prefix(repo_root)
                .unwrap_or(&wrangler_toml)
                .to_string_lossy(),
        );
        let mut section = String::new();
        for raw in text.lines() {
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            if line.starts_with('[') {
                section = line.trim_matches(|c| c == '[' || c == ']').trim().to_string();
                if section.contains("triggers") {
                    continue;
                }
                continue;
            }
            if let Some((k, v)) = line.split_once('=') {
                let key = k.trim();
                let val = v.trim().trim_matches(|c| c == '"' || c == '\'' || c == '[' || c == ']');
                if key == "binding" && !val.is_empty() {
                    let kind = if section.contains("kv_namespaces") {
                        "kv"
                    } else if section.contains("d1_databases") {
                        "d1"
                    } else if section.contains("r2_buckets") {
                        "r2"
                    } else if section.contains("queues") {
                        "queue"
                    } else if section.contains("services") {
                        "service"
                    } else if section.contains("send_email") {
                        "email"
                    } else {
                        "env"
                    };
                    if seen.insert(val.to_string()) {
                        out.push(RuntimeBinding {
                            name: val.to_string(),
                            kind: kind.to_string(),
                            detail: format!("wrangler.toml · {}", section),
                            source_path: Some(rel.clone()),
                        });
                    }
                } else if key == "crons" && !val.is_empty() {
                    let name = format!("cron:{}", val.trim_matches('"'));
                    if seen.insert(name.clone()) {
                        out.push(RuntimeBinding {
                            name,
                            kind: "cron".to_string(),
                            detail: "wrangler.toml · scheduled trigger".to_string(),
                            source_path: Some(rel.clone()),
                        });
                    }
                } else if section == "vars" && !key.is_empty() {
                    if seen.insert(key.to_string()) {
                        out.push(RuntimeBinding {
                            name: key.to_string(),
                            kind: "env".to_string(),
                            detail: "wrangler.toml · var".to_string(),
                            source_path: Some(rel.clone()),
                        });
                    }
                }
            }
        }
    }

    // Cloudflare wrangler.json / wrangler.jsonc
    for fname in ["wrangler.json", "wrangler.jsonc"] {
        let p = scan_root.join(fname);
        if let Ok(text) = fs::read_to_string(&p) {
            let rel = normalize_rel_path(&p.strip_prefix(repo_root).unwrap_or(&p).to_string_lossy());
            for raw in text.lines() {
                let line = raw.trim();
                if let Some(idx) = line.find("\"binding\"") {
                    if let Some(colon) = line[idx..].find(':') {
                        let rest = &line[idx + colon + 1..];
                        if let Some(val) = extract_quoted(rest) {
                            if seen.insert(val.clone()) {
                                out.push(RuntimeBinding {
                                    name: val,
                                    kind: "service".to_string(),
                                    detail: format!("{fname} · binding"),
                                    source_path: Some(rel.clone()),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    out
}

fn is_scannable_source(rel_path: &str) -> bool {
    let lower = rel_path.to_ascii_lowercase();
    let is_code = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".rs", ".py", ".go", ".swift"]
        .iter()
        .any(|ext| lower.ends_with(ext));
    is_code && !lower.contains(".test.") && !lower.contains(".spec.")
}

fn collect_candidate_source_files(
    scan_root: &Path,
    repo_root: &Path,
    limit: usize,
) -> Vec<(String, PathBuf)> {
    let mut files = Vec::new();
    let walker = WalkBuilder::new(scan_root)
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
        let abs = entry.path().to_path_buf();
        let Ok(rel) = abs.strip_prefix(repo_root) else {
            continue;
        };
        let rel_str = normalize_rel_path(&rel.to_string_lossy());
        if !is_scannable_source(&rel_str) {
            continue;
        }
        files.push((rel_str, abs));
    }

    files.sort_by(|a, b| file_entrypoint_score(&a.0).cmp(&file_entrypoint_score(&b.0)).then_with(|| a.0.cmp(&b.0)));
    files.truncate(limit);
    files
}

fn file_entrypoint_score(rel_path: &str) -> u8 {
    let lower = rel_path.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    if name.starts_with("index.") || name.starts_with("worker.") || name.starts_with("main.") {
        0
    } else if name.ends_with(".controller.ts") || name.ends_with(".controller.js") {
        0
    } else if name.starts_with("server.") || name.starts_with("app.") || name == "lib.rs" {
        1
    } else if lower.contains("handler") || lower.contains("route") || lower.contains("email") || lower.contains("controller") {
        2
    } else {
        3
    }
}

fn trigger_priority(kind: &str) -> u8 {
    match kind {
        "email" => 0,
        "http" => 1,
        "queue" => 2,
        "cron" => 3,
        "ipc" => 4,
        "cli" => 5,
        _ => 6,
    }
}

fn trigger_node_meta(kind: &str) -> (String, String, String) {
    match kind {
        "email" => (
            "trig_email".into(),
            "Incoming Email".into(),
            "SMTP / Cloudflare Email".into(),
        ),
        "http" => (
            "trig_http".into(),
            "HTTP Request".into(),
            "fetch / route handler".into(),
        ),
        "cron" => (
            "trig_cron".into(),
            "Cron Schedule".into(),
            "scheduled event".into(),
        ),
        "queue" => (
            "trig_queue".into(),
            "Queue Batch".into(),
            "async message consumer".into(),
        ),
        "ipc" => (
            "trig_ipc".into(),
            "Desktop IPC".into(),
            "Tauri invoke()".into(),
        ),
        "cli" => ("trig_cli".into(), "CLI / Main".into(), "process entry".into()),
        _ => (
            "trig_fn".into(),
            "Exported API".into(),
            "callable module entry".into(),
        ),
    }
}

fn discover_handlers_in_file(
    rel_path: &str,
    content: &str,
    bindings: &mut Vec<RuntimeBinding>,
    binding_names: &mut BTreeSet<String>,
) -> Vec<ElementHandlerSummary> {
    let lines: Vec<&str> = content.lines().collect();
    let is_py = rel_path.ends_with(".py");
    let mut out = Vec::new();
    let mut next_is_tauri_cmd = false;
    let mut controller_prefix = String::new();
    let mut pending_http_route: Option<(String, String)> = None;

    for (idx, raw) in lines.iter().enumerate() {
        let trimmed = raw.trim();
        let line_no = (idx + 1) as u32;

        if trimmed.contains("#[tauri::command]") {
            next_is_tauri_cmd = true;
            continue;
        }

        // NestJS / decorator-based controller prefix: `@Controller('v1/auth')`
        if let Some(rest) = trimmed.strip_prefix("@Controller(") {
            if let Some(prefix) = extract_quoted(rest) {
                let clean = prefix.trim().trim_matches('/');
                controller_prefix = if clean.is_empty() {
                    String::new()
                } else {
                    format!("/{clean}")
                };
            }
            continue;
        }

        // NestJS HTTP method decorators: `@Get('users')`, `@Post('login')`, etc.
        let mut matched_decorator = false;
        for (dec, verb) in [
            ("@Get(", "GET"),
            ("@Post(", "POST"),
            ("@Put(", "PUT"),
            ("@Patch(", "PATCH"),
            ("@Delete(", "DELETE"),
        ] {
            if let Some(rest) = trimmed.strip_prefix(dec) {
                let sub = extract_quoted(rest).unwrap_or_default();
                let clean_sub = sub.trim().trim_matches('/');
                let full_route = match (controller_prefix.is_empty(), clean_sub.is_empty()) {
                    (true, true) => "/".to_string(),
                    (true, false) => format!("/{clean_sub}"),
                    (false, true) => controller_prefix.clone(),
                    (false, false) => format!("{controller_prefix}/{clean_sub}"),
                };
                pending_http_route = Some((verb.to_string(), full_route));
                matched_decorator = true;
                break;
            }
        }
        if matched_decorator {
            continue;
        }
        // Skip other decorators between `@Get(...)` and the method signature.
        if pending_http_route.is_some() && trimmed.starts_with('@') {
            continue;
        }

        // 1. Cloudflare Worker handlers: `async email(`, `async fetch(`, `async scheduled(`, `async queue(`
        let mut matched: Option<(String, String)> = None;
        if let Some((verb, full_route)) = pending_http_route.take() {
            if !trimmed.is_empty() && !trimmed.starts_with("//") && trimmed.contains('(') {
                matched = Some((format!("{verb} {full_route}"), "http".to_string()));
            }
        }
        if matched.is_none() {
        for (hname, tkind) in [
            ("email", "email"),
            ("fetch", "http"),
            ("scheduled", "cron"),
            ("queue", "queue"),
        ] {
            let pat1 = format!("async {hname}(");
            let pat2 = format!("{hname}(");
            if trimmed.starts_with(&pat1)
                || trimmed.starts_with(&format!("export async function {hname}("))
                || trimmed.starts_with(&format!("export function {hname}("))
                || (trimmed.starts_with(&pat2) && trimmed.contains('{'))
            {
                matched = Some((hname.to_string(), tkind.to_string()));
                break;
            }
        }
        }

        // 2. HTTP route definitions (Express / Hono / Fastify)
        if matched.is_none() {
            for pat in [".get(", ".post(", ".put(", ".delete(", ".patch("] {
                if let Some(pos) = trimmed.find(pat) {
                    if let Some(route) = extract_quoted(&trimmed[pos + pat.len()..]) {
                        if route.starts_with('/') {
                            let verb = pat.trim_matches(|c| c == '.' || c == '(').to_ascii_uppercase();
                            matched = Some((format!("{verb} {route}"), "http".to_string()));
                            break;
                        }
                    }
                }
            }
        }

        // 3. Tauri command / Rust pub fn / TS export function / Python def / Go func
        if matched.is_none() {
            if let Some(name) = extract_function_declaration_name(trimmed) {
                let kind = if next_is_tauri_cmd {
                    "ipc"
                } else if name == "main" {
                    "cli"
                } else {
                    "function"
                };
                if next_is_tauri_cmd
                    || name == "main"
                    || trimmed.starts_with("export ")
                    || trimmed.starts_with("pub ")
                    || trimmed.starts_with("async def ")
                    || trimmed.starts_with("def ")
                    || trimmed.starts_with("func ")
                {
                    matched = Some((name, kind.to_string()));
                }
            }
        }
        next_is_tauri_cmd = false;

        if let Some((name, trigger_kind)) = matched {
            let end_idx = find_block_end(&lines, idx, is_py);
            let body = join_lines(&lines, idx, end_idx);
            let mut used_bindings = Vec::new();
            let mut local_map = BTreeMap::new();
            for b in extract_line_bindings(&body, bindings, &mut local_map) {
                if !used_bindings.contains(&b) {
                    used_bindings.push(b.clone());
                }
                if binding_names.insert(b.clone()) {
                    if let Some(rb) = local_map.remove(&b) {
                        bindings.push(rb);
                    }
                }
            }
            let decisions = body.matches("if (").count() + body.matches("if ").count().min(4);
            let awaits = body.matches("await ").count();
            let summary = format!(
                "{} lines · {} awaits · {} branches",
                end_idx.saturating_sub(idx) + 1,
                awaits,
                decisions.min(12)
            );
            out.push(ElementHandlerSummary {
                id: format!("{rel_path}::{name}::{line_no}"),
                name,
                trigger_kind,
                file_path: rel_path.to_string(),
                line_start: line_no,
                line_end: (end_idx + 1) as u32,
                summary,
                bindings: used_bindings,
            });
        }
    }

    out
}

fn extract_function_declaration_name(trimmed: &str) -> Option<String> {
    for prefix in [
        "export default async function ",
        "export default function ",
        "export async function ",
        "export function ",
        "async function ",
        "function ",
        "pub async fn ",
        "pub fn ",
        "async fn ",
        "fn ",
        "async def ",
        "def ",
        "func ",
    ] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let ident: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '$')
                .collect();
            if !ident.is_empty() {
                return Some(ident);
            }
        }
    }
    None
}

fn collect_local_function_names(lines: &[&str], _rel_path: &str) -> BTreeMap<String, u32> {
    let mut map = BTreeMap::new();
    for (idx, raw) in lines.iter().enumerate() {
        if let Some(name) = extract_function_declaration_name(raw.trim()) {
            map.entry(name).or_insert((idx + 1) as u32);
        }
    }
    map
}

fn resolve_handler_start_line(lines: &[&str], target_name: &str, target_line: Option<u32>) -> usize {
    if let Some(ln) = target_line {
        let idx = ln.saturating_sub(1) as usize;
        if idx < lines.len() {
            return idx;
        }
    }
    if !target_name.is_empty() {
        for (idx, raw) in lines.iter().enumerate() {
            let trimmed = raw.trim();
            if trimmed.contains(&format!("{target_name}("))
                || extract_function_declaration_name(trimmed).as_deref() == Some(target_name)
            {
                return idx;
            }
        }
    }
    0
}

fn find_block_end(lines: &[&str], start_idx: usize, is_python: bool) -> usize {
    if start_idx >= lines.len() {
        return lines.len().saturating_sub(1);
    }
    if is_python {
        let base_indent = lines[start_idx]
            .chars()
            .take_while(|c| *c == ' ' || *c == '\t')
            .count();
        let mut end = start_idx;
        for (j, line) in lines.iter().enumerate().skip(start_idx + 1) {
            if line.trim().is_empty() {
                continue;
            }
            let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').count();
            if indent <= base_indent {
                break;
            }
            end = j;
            if j - start_idx > 160 {
                break;
            }
        }
        return end;
    }

    let mut depth: i32 = 0;
    let mut saw_open = false;
    for (j, line) in lines.iter().enumerate().skip(start_idx) {
        for ch in line.chars() {
            if ch == '{' {
                depth += 1;
                saw_open = true;
            } else if ch == '}' {
                depth -= 1;
            }
        }
        if saw_open && depth <= 0 {
            return j;
        }
        if j - start_idx > 200 {
            return j;
        }
    }
    (start_idx + 20).min(lines.len().saturating_sub(1))
}

fn join_lines(lines: &[&str], start: usize, end: usize) -> String {
    let hi = end.min(lines.len().saturating_sub(1));
    if start > hi {
        return String::new();
    }
    lines[start..=hi].join("\n")
}

fn extract_snippet(content: &str, line_start: u32, line_end: u32) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let lo = line_start.saturating_sub(1) as usize;
    let hi = (line_end.saturating_sub(1) as usize).min(lines.len().saturating_sub(1));
    if lo > hi || lo >= lines.len() {
        return String::new();
    }
    lines[lo..=hi]
        .iter()
        .enumerate()
        .map(|(offset, l)| format!("{:>4} | {}", lo + offset + 1, l))
        .collect::<Vec<_>>()
        .join("\n")
}

fn extract_decision_condition(trimmed: &str) -> Option<String> {
    for prefix in ["else if (", "if (", "switch (", "if "] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let cond = if prefix.ends_with('(') {
                rest.rsplit_once(')').map(|(c, _)| c).unwrap_or(rest)
            } else {
                rest.trim_end_matches('{').trim_end_matches(':')
            };
            let cleaned = cond.trim();
            if !cleaned.is_empty() {
                return Some(cleaned.to_string());
            }
        }
    }
    if let Some(rest) = trimmed.strip_prefix("match ") {
        let cleaned = rest.trim_end_matches('{').trim();
        if !cleaned.is_empty() {
            return Some(format!("match {cleaned}"));
        }
    }
    None
}

fn humanize_condition(cond: &str) -> String {
    let low = cond.to_ascii_lowercase();
    if low.contains("allow") || low.contains("whitelist") {
        return "Check allowlist?".to_string();
    }
    if low.contains("block") || low.contains("spam") || low.contains("deny") {
        return "Spam / block check?".to_string();
    }
    if low.contains("auth") || low.contains("token") || low.contains("secret") || low.contains("sig") {
        return "Verify auth / sig?".to_string();
    }
    if low.contains(".ok") || low.contains("status") {
        return "Response OK?".to_string();
    }
    if cond.starts_with('!') {
        let inner = cond.trim_start_matches('!').trim();
        return format!("Missing {}?", truncate_label(inner, 18));
    }
    format!("If {}?", truncate_label(cond, 20))
}

fn summarize_early_exit(block_text: &str, is_err: bool) -> String {
    if block_text.contains("setReject(") {
        if let Some(reason) = extract_quoted(block_text.split("setReject(").nth(1).unwrap_or("")) {
            return format!("Reject: {}", truncate_label(&reason, 18));
        }
        return "Reject email".to_string();
    }
    if block_text.contains("throw ") {
        return "Throw error".to_string();
    }
    if is_err {
        return "Return error".to_string();
    }
    "Early return".to_string()
}

fn summarize_error_block(block_text: &str) -> String {
    if block_text.contains("setReject") {
        return "Catch → Reject email".to_string();
    }
    if block_text.contains("forward(") {
        return "Catch → Fallback forward".to_string();
    }
    if block_text.contains("console.error") || block_text.contains("log") {
        return "Catch & log error".to_string();
    }
    "Handle error".to_string()
}

fn summarize_return_statement(trimmed: &str) -> String {
    if trimmed.contains("Response.json") || trimmed.contains("new Response") {
        return "Return HTTP Response".to_string();
    }
    if trimmed.starts_with("Ok(") {
        return "Return Ok result".to_string();
    }
    let expr = trimmed
        .trim_start_matches("return")
        .trim()
        .trim_end_matches(';');
    if expr.is_empty() {
        "Return".to_string()
    } else {
        format!("Return {}", truncate_label(expr, 18))
    }
}

fn classify_io_statement(trimmed: &str) -> Option<(String, String, String)> {
    if trimmed.contains("message.forward(") {
        let target = extract_quoted(trimmed.split("message.forward(").nth(1).unwrap_or(""))
            .unwrap_or_else(|| "destination".to_string());
        return Some((
            format!("Forward → {}", truncate_label(&target, 16)),
            "Email forward".to_string(),
            "forward".to_string(),
        ));
    }
    if trimmed.contains("env.") {
        if let Some(after) = trimmed.split("env.").nth(1) {
            let binding: String = after
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
            if !binding.is_empty() {
                let op = after
                    .strip_prefix(&binding)
                    .and_then(|s| s.strip_prefix('.'))
                    .map(|s| {
                        s.chars()
                            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                            .collect::<String>()
                    })
                    .unwrap_or_default();
                let label = if op.is_empty() {
                    format!("env.{binding}")
                } else {
                    format!("{binding}.{op}()")
                };
                return Some((label, truncate_label(trimmed, 42), "binding".to_string()));
            }
        }
    }
    if trimmed.contains("fetch(") {
        let url = extract_quoted(trimmed.split("fetch(").nth(1).unwrap_or(""))
            .unwrap_or_else(|| "external API".to_string());
        return Some((
            format!("HTTP {}", truncate_label(&url, 20)),
            "fetch() call".to_string(),
            "http".to_string(),
        ));
    }
    if trimmed.contains("invoke(") || trimmed.contains("invoke<") {
        let cmd = extract_quoted(trimmed).unwrap_or_else(|| "ipc".to_string());
        return Some((
            format!("IPC {}", truncate_label(&cmd, 20)),
            "Tauri command".to_string(),
            "ipc".to_string(),
        ));
    }
    if trimmed.contains(".prepare(") || trimmed.contains(".query(") || trimmed.contains(".execute(") {
        return Some((
            "Database Query".to_string(),
            truncate_label(trimmed, 42),
            "db".to_string(),
        ));
    }
    if trimmed.contains(".send(") || trimmed.contains(".publish(") {
        return Some((
            "Publish / Send".to_string(),
            truncate_label(trimmed, 42),
            "publish".to_string(),
        ));
    }
    None
}

fn classify_processing_step(
    trimmed: &str,
    local_helpers: &BTreeMap<String, u32>,
) -> Option<(String, String, Option<String>)> {
    // Check if this line calls a local helper function
    for helper in local_helpers.keys() {
        if trimmed.contains(&format!("{helper}(")) && !trimmed.starts_with("function ") && !trimmed.starts_with("async function ") {
            return Some((
                format!("Call {helper}()"),
                truncate_label(trimmed, 42),
                Some(helper.clone()),
            ));
        }
    }

    if trimmed.contains("await ") || trimmed.contains(".await") {
        let target = if let Some((lhs, _)) = trimmed.split_once('=') {
            lhs.replace("const ", "")
                .replace("let ", "")
                .replace("mut ", "")
                .trim()
                .to_string()
        } else {
            "async op".to_string()
        };
        return Some((
            format!("Await {}", truncate_label(&target, 18)),
            truncate_label(trimmed, 42),
            None,
        ));
    }

    if trimmed.contains("ctx.waitUntil(") {
        return Some((
            "Background waitUntil()".to_string(),
            truncate_label(trimmed, 42),
            None,
        ));
    }

    if (trimmed.starts_with("const ") || trimmed.starts_with("let "))
        && (trimmed.contains("parse")
            || trimmed.contains("Parse")
            || trimmed.contains("extract")
            || trimmed.contains("build")
            || trimmed.contains("format")
            || trimmed.contains("new "))
    {
        let lhs = trimmed
            .split('=')
            .next()
            .unwrap_or("")
            .replace("const ", "")
            .replace("let ", "")
            .trim()
            .to_string();
        if !lhs.is_empty() {
            return Some((
                format!("Build {}", truncate_label(&lhs, 18)),
                truncate_label(trimmed, 42),
                None,
            ));
        }
    }

    None
}

fn extract_line_bindings(
    text: &str,
    manifest_bindings: &[RuntimeBinding],
    discovered: &mut BTreeMap<String, RuntimeBinding>,
) -> Vec<String> {
    let mut found = Vec::new();
    let mut idx = 0;
    while let Some(pos) = text[idx..].find("env.") {
        let start = idx + pos + 4;
        let name: String = text[start..]
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect();
        if !name.is_empty() {
            if !found.contains(&name) {
                found.push(name.clone());
            }
            discovered.entry(name.clone()).or_insert_with(|| {
                manifest_bindings
                    .iter()
                    .find(|b| b.name == name)
                    .cloned()
                    .unwrap_or(RuntimeBinding {
                        name: name.clone(),
                        kind: "env".to_string(),
                        detail: "Runtime env binding".to_string(),
                        source_path: None,
                    })
            });
        }
        idx = start;
    }

    if text.contains("message.forward(") {
        let key = "email.forward".to_string();
        if !found.contains(&key) {
            found.push(key.clone());
        }
        discovered.entry(key.clone()).or_insert(RuntimeBinding {
            name: key,
            kind: "email".to_string(),
            detail: "Cloudflare Email forwarding".to_string(),
            source_path: None,
        });
    }

    if text.contains("fetch(") {
        let key = "http.fetch".to_string();
        if !found.contains(&key) {
            found.push(key.clone());
        }
        discovered.entry(key.clone()).or_insert(RuntimeBinding {
            name: key,
            kind: "http".to_string(),
            detail: "Outbound HTTP fetch".to_string(),
            source_path: None,
        });
    }

    found
}

fn extract_quoted(s: &str) -> Option<String> {
    let mut chars = s.char_indices();
    let (start, quote) = chars.find(|(_, c)| *c == '"' || *c == '\'' || *c == '`')?;
    let rest = &s[start + 1..];
    let end = rest.find(quote)?;
    Some(rest[..end].to_string())
}

fn truncate_label(s: &str, max: usize) -> String {
    let cleaned = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.chars().count() <= max {
        cleaned
    } else {
        let mut out: String = cleaned.chars().take(max.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_worker_repo() -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("dcosmos_cf_worker_{stamp}"));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(
            dir.join("wrangler.toml"),
            r#"
name = "cloudflare-email-worker"
main = "src/index.ts"

[[kv_namespaces]]
binding = "ALLOWLIST_KV"
id = "abc123"

[[d1_databases]]
binding = "MAIL_DB"
database_name = "mail-logs"

[[queues.producers]]
binding = "EMAIL_QUEUE"
queue = "inbound-mail"
"#,
        )
        .unwrap();

        fs::write(
            dir.join("src/index.ts"),
            r#"
async function parseMime(raw: ReadableStream) {
  return { subject: "hello" };
}

export default {
  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext) {
    try {
      const allowed = await env.ALLOWLIST_KV.get(message.from);
      if (!allowed) {
        message.setReject("Sender not allowed");
        return;
      }
      const parsed = await parseMime(message.raw);
      await env.MAIL_DB.prepare("INSERT INTO logs VALUES (?)").bind(parsed.subject).run();
      await env.EMAIL_QUEUE.send({ from: message.from });
      await message.forward("inbox@example.com");
    } catch (err) {
      console.error(err);
      message.setReject("Internal processing failure");
    }
  }
};
"#,
        )
        .unwrap();
        dir
    }

    #[test]
    fn extracts_cloudflare_email_worker_internals_and_logic_flow() {
        let dir = make_temp_worker_repo();
        let internals = extract_element_internals(&dir, "cloudflare-email-worker", None);

        assert_eq!(internals.runtime_kind, "Cloudflare Worker");
        assert!(internals.bindings.iter().any(|b| b.name == "ALLOWLIST_KV" && b.kind == "kv"));
        assert!(internals.bindings.iter().any(|b| b.name == "MAIL_DB" && b.kind == "d1"));
        assert!(internals.bindings.iter().any(|b| b.name == "EMAIL_QUEUE" && b.kind == "queue"));

        let email_handler = internals
            .handlers
            .iter()
            .find(|h| h.name == "email" && h.trigger_kind == "email")
            .expect("email handler should be discovered");

        let flow = extract_handler_logic_flow(&dir, "cloudflare-email-worker", &email_handler.id)
            .expect("logic flow extraction should succeed");

        assert!(flow.nodes.iter().any(|n| n.role == LogicNodeRole::Trigger));
        assert!(flow.nodes.iter().any(|n| n.role == LogicNodeRole::Decision));
        assert!(flow.nodes.iter().any(|n| n.role == LogicNodeRole::Io && n.label.contains("ALLOWLIST_KV")));
        assert!(flow.nodes.iter().any(|n| n.role == LogicNodeRole::Io && n.label.contains("Forward")));
        assert!(flow.nodes.iter().any(|n| n.role == LogicNodeRole::Error));
        assert!(flow.nodes.iter().any(|n| n.drill_target.as_deref().is_some_and(|t| t.contains("parseMime"))));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_nestjs_http_controller_routes() {
        let mut bindings = Vec::new();
        let mut names = BTreeSet::new();
        let src = r#"
@Controller('v1/auth')
export class AuthController {
  @Post('login')
  @HttpCode(200)
  async login(dto: LoginDto) {
    if (!dto.email) throw new Error('missing email');
    return await this.authService.signIn(dto);
  }

  @Get('me')
  async me() {
    return await this.authService.currentUser();
  }
}
"#;
        let handlers = discover_handlers_in_file(
            "src/modules/auth/auth.controller.ts",
            src,
            &mut bindings,
            &mut names,
        );
        assert!(handlers.iter().any(|h| h.name == "POST /v1/auth/login" && h.trigger_kind == "http"));
        assert!(handlers.iter().any(|h| h.name == "GET /v1/auth/me" && h.trigger_kind == "http"));
    }

    #[test]
    fn lists_workspace_endpoints_with_filter() {
        let dir = make_temp_worker_repo();
        let all = list_workspace_endpoints(&[dir.clone()], None);
        assert!(!all.is_empty());
        let filtered = list_workspace_endpoints(&[dir.clone()], Some("email"));
        assert!(filtered.iter().any(|e| e.name == "email" && e.trigger_kind == "email"));
        let empty = list_workspace_endpoints(&[dir.clone()], Some("zzzz_nonexistent_token"));
        assert!(empty.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn clips_a_new_file_hunk_to_the_function() {
        let whole_file = ModifiedLineHunk {
            old_start: 0,
            old_lines: 0,
            new_start: 1,
            new_lines: 100,
            added: 100,
            removed: 0,
            preview_patch: "@@ -0,0 +1,100 @@ (new file)\n+one\n+two\n+three\n+four".into(),
        };
        assert_eq!(clip_hunk(&whole_file, 2, 3), (2, 0, "+two\n+three".into()));
        assert_eq!(clip_hunk(&whole_file, 50, 59), (10, 0, String::new()));
        assert_eq!(clip_hunk(&whole_file, 1, 200).0, 100);
    }

    #[test]
    fn finds_changed_handlers_beyond_the_overview_limit() {
        let dir = make_temp_worker_repo();
        for i in 0..40 {
            fs::write(
                dir.join(format!("src/a{i:02}.ts")),
                format!("export async function GET() {{\n  return {i};\n}}\n"),
            )
            .unwrap();
        }
        let last = "src/zz_last.ts";
        fs::write(dir.join(last), "export async function POST() {\n  return 1;\n}\n").unwrap();
        assert!(!extract_element_internals(&dir, "x", None)
            .handlers
            .iter()
            .any(|h| h.file_path == last));
        let hunk = ModifiedLineHunk {
            old_start: 2,
            old_lines: 1,
            new_start: 2,
            new_lines: 1,
            added: 1,
            removed: 1,
            preview_patch: String::new(),
        };
        let hunks = BTreeMap::from([(last.to_string(), vec![hunk])]);
        let impacted = list_impacted_journeys_for_repo(&dir, "wip", &hunks);
        assert!(impacted.iter().any(|j| j.file_path == last));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn maps_line_hunks_to_impacted_journeys_and_branch_choices() {
        let dir = make_temp_worker_repo();
        let mut hunks = BTreeMap::new();
        hunks.insert(
            "src/index.ts".to_string(),
            vec![ModifiedLineHunk {
                old_start: 10,
                old_lines: 1,
                new_start: 11,
                new_lines: 2,
                added: 2,
                removed: 1,
                preview_patch: "@@ -10,1 +11,2 @@\n- message.setReject(\"old\");\n+ message.setReject(\"Sender not allowed\");".to_string(),
            }],
        );
        let impacted = list_impacted_journeys_for_repo(&dir, "wip", &hunks);
        assert!(!impacted.is_empty());
        let email_imp = impacted
            .iter()
            .find(|j| j.handler_name == "email")
            .expect("email handler should be impacted");
        assert_eq!(email_imp.total_added, 2);
        assert_eq!(email_imp.total_removed, 1);
        assert!(!email_imp.modified_nodes.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
