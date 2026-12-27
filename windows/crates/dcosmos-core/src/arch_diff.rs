use crate::models::{BlueprintDiff, BlueprintEdge, BlueprintGraph, DiffState, ExtractedFileFacts};
use std::collections::{BTreeMap, BTreeSet};

/// Compares baseline extracted file facts (e.g., at `HEAD`) against current working-tree facts.
pub fn compute_blueprint_diff(
    base_ref: &str,
    base_facts: &[ExtractedFileFacts],
    current_facts: &[ExtractedFileFacts],
) -> BlueprintDiff {
    let base_map: BTreeMap<&str, &ExtractedFileFacts> = base_facts
        .iter()
        .map(|f| (f.rel_path.as_str(), f))
        .collect();
    let curr_map: BTreeMap<&str, &ExtractedFileFacts> = current_facts
        .iter()
        .map(|f| (f.rel_path.as_str(), f))
        .collect();

    let mut added_node_ids = Vec::new();
    let mut modified_node_ids = Vec::new();
    let mut contract_deltas = BTreeMap::new();

    for (path, curr) in &curr_map {
        let node_id = crate::models::slug_id(path);
        match base_map.get(path) {
            None => {
                added_node_ids.push(node_id.clone());
                let pub_syms = curr.symbols.iter().filter(|s| s.is_public).count();
                if pub_syms > 0 {
                    contract_deltas.insert(node_id, format!("+new file ({pub_syms} public symbols)"));
                } else {
                    contract_deltas.insert(node_id, "+new file".to_string());
                }
            }
            Some(base) => {
                let base_syms: BTreeSet<&str> = base.symbols.iter().map(|s| s.name.as_str()).collect();
                let curr_syms: BTreeSet<&str> = curr.symbols.iter().map(|s| s.name.as_str()).collect();
                let added_s = curr_syms.difference(&base_syms).count();
                let removed_s = base_syms.difference(&curr_syms).count();

                let base_tables: BTreeSet<&str> = base.tables.iter().map(|t| t.name.as_str()).collect();
                let curr_tables: BTreeSet<&str> = curr.tables.iter().map(|t| t.name.as_str()).collect();
                let table_delta = curr_tables.difference(&base_tables).count()
                    + base_tables.difference(&curr_tables).count();

                let base_imp: BTreeSet<&str> = base.imports.iter().map(|s| s.as_str()).collect();
                let curr_imp: BTreeSet<&str> = curr.imports.iter().map(|s| s.as_str()).collect();
                let imp_changed = base_imp != curr_imp;

                if added_s > 0 || removed_s > 0 || table_delta > 0 || imp_changed {
                    modified_node_ids.push(node_id.clone());
                    let mut parts = Vec::new();
                    if added_s > 0 {
                        parts.push(format!("+{added_s} sym"));
                    }
                    if removed_s > 0 {
                        parts.push(format!("-{removed_s} sym"));
                    }
                    if table_delta > 0 {
                        parts.push(format!("~{table_delta} table"));
                    }
                    if imp_changed {
                        parts.push("~imports".to_string());
                    }
                    contract_deltas.insert(node_id, parts.join(", "));
                }
            }
        }
    }

    let mut removed_nodes = Vec::new();
    for path in base_map.keys() {
        if !curr_map.contains_key(path) {
            let mut n = crate::models::BlueprintNode::new(
                crate::models::slug_id(path),
                crate::models::NodeKind::Module,
                *path,
            );
            n.bound_paths = vec![(*path).to_string()];
            n.diff_state = DiffState::Removed;
            n.contract_delta_summary = Some("-removed".to_string());
            removed_nodes.push(n);
        }
    }

    BlueprintDiff {
        base_ref: base_ref.to_string(),
        added_node_ids,
        modified_node_ids,
        removed_nodes,
        added_edge_ids: Vec::new(),
        removed_edges: Vec::new(),
        contract_deltas,
        rule_violation_count: 0,
    }
}

/// Applies computed `BlueprintDiff` markers directly onto a `BlueprintGraph`.
pub fn merge_diff_into_graph(graph: &mut BlueprintGraph, diff: &BlueprintDiff) {
    let added: BTreeSet<&str> = diff.added_node_ids.iter().map(|s| s.as_str()).collect();
    let modified: BTreeSet<&str> = diff.modified_node_ids.iter().map(|s| s.as_str()).collect();

    for node in &mut graph.nodes {
        let mut node_state = DiffState::Unchanged;
        let mut deltas = Vec::new();

        for path in &node.bound_paths {
            let slug = crate::models::slug_id(path);
            if added.contains(slug.as_str()) {
                node_state = node_state.combine(DiffState::Added);
                if let Some(d) = diff.contract_deltas.get(&slug) {
                    deltas.push(d.clone());
                }
            } else if modified.contains(slug.as_str()) {
                node_state = node_state.combine(DiffState::Modified);
                if let Some(d) = diff.contract_deltas.get(&slug) {
                    deltas.push(d.clone());
                }
            }
        }

        if added.contains(node.id.as_str()) {
            node_state = node_state.combine(DiffState::Added);
        } else if modified.contains(node.id.as_str()) {
            node_state = node_state.combine(DiffState::Modified);
        }

        node.diff_state = node_state;
        if !deltas.is_empty() {
            deltas.dedup();
            node.contract_delta_summary = Some(deltas.into_iter().take(2).collect::<Vec<_>>().join(" · "));
        }
    }

    // Surface deleted nodes from baseline as ghost nodes so broken callers are visible during WIP preview.
    let existing_ids: BTreeSet<String> = graph.nodes.iter().map(|n| n.id.clone()).collect();
    for rem in diff.removed_nodes.iter().take(12) {
        if !existing_ids.contains(&rem.id) {
            graph.nodes.push(rem.clone());
        }
    }

    let node_states: BTreeMap<String, DiffState> = graph
        .nodes
        .iter()
        .map(|n| (n.id.clone(), n.diff_state))
        .collect();
    for edge in &mut graph.edges {
        let s = node_states.get(&edge.source_id).copied().unwrap_or(DiffState::Unchanged);
        let t = node_states.get(&edge.target_id).copied().unwrap_or(DiffState::Unchanged);
        if s == DiffState::Added || t == DiffState::Added {
            edge.diff_state = DiffState::Added;
        } else if s == DiffState::Modified && t == DiffState::Modified {
            edge.diff_state = DiffState::Modified;
        }
    }
    graph.base_ref = diff.base_ref.clone();

    let _unused: Option<BlueprintEdge> = None;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DiagramLens, ExtractedSymbol, NodeKind};

    #[test]
    fn merge_diff_surfaces_removed_ghost_nodes() {
        let base = vec![
            ExtractedFileFacts {
                rel_path: "src/old.rs".into(),
                language: "rust".into(),
                package_or_crate: None,
                imports: vec![],
                symbols: vec![ExtractedSymbol {
                    name: "legacy".into(),
                    kind: "fn".into(),
                    line: 1,
                    is_public: true,
                    detail: None,
                }],
                tables: vec![],
                edges: vec![],
                state_transitions: vec![],
            },
        ];
        let curr: Vec<ExtractedFileFacts> = vec![];
        let diff = compute_blueprint_diff("HEAD", &base, &curr);
        let mut graph = BlueprintGraph::empty("/repo", DiagramLens::C4Component);
        merge_diff_into_graph(&mut graph, &diff);
        assert_eq!(graph.nodes.len(), 1);
        assert_eq!(graph.nodes[0].diff_state, DiffState::Removed);
        assert_eq!(graph.nodes[0].kind, NodeKind::Module);
    }
}
