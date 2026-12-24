use crate::models::{BlueprintEdge, BlueprintGraph, BlueprintNode, DiagramLens, NodeKind};
use std::collections::{BTreeMap, BTreeSet};

/// Aggregates a fine-grained graph into the requested C4 semantic orbit,
/// bubbling up `diff_state`, `active_agent_ids`, `drift_warning_count`,
/// and `active_runtime_port` from child nodes to parent capsules.
pub fn rollup_to_orbit(source: &BlueprintGraph, target_lens: DiagramLens) -> BlueprintGraph {
    if source.lens == target_lens {
        return source.clone();
    }

    match target_lens {
        DiagramLens::C4Context => rollup_group(source, target_lens, 1, NodeKind::Container),
        DiagramLens::C4Container => rollup_group(source, target_lens, 2, NodeKind::CrateOrPackage),
        DiagramLens::C4Component => rollup_group(source, target_lens, 3, NodeKind::Module),
        _ => source.clone(),
    }
}

fn group_key_for_node(node: &BlueprintNode, depth: usize) -> (String, String, Vec<String>) {
    if let Some(path) = node.bound_paths.first() {
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        if !segs.is_empty() {
            let take = segs.len().min(depth);
            let joined = segs[..take].join("/");
            let id = crate::models::slug_id(&format!("grp_{joined}"));
            return (id, joined.clone(), vec![joined]);
        }
    }
    if let Some(parent) = &node.parent_id {
        return (
            parent.clone(),
            parent.trim_start_matches("grp_").replace('_', "/"),
            node.bound_paths.clone(),
        );
    }
    (node.id.clone(), node.label.clone(), node.bound_paths.clone())
}

fn rollup_group(
    source: &BlueprintGraph,
    target_lens: DiagramLens,
    depth: usize,
    default_kind: NodeKind,
) -> BlueprintGraph {
    let mut node_to_group: BTreeMap<String, String> = BTreeMap::new();
    let mut groups: BTreeMap<String, BlueprintNode> = BTreeMap::new();
    let mut group_child_counts: BTreeMap<String, u32> = BTreeMap::new();
    let mut group_agents: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();

    for node in &source.nodes {
        let (gid, glabel, gpaths) = if matches!(node.kind, NodeKind::Actor | NodeKind::ExternalSystem)
        {
            (node.id.clone(), node.label.clone(), node.bound_paths.clone())
        } else {
            group_key_for_node(node, depth)
        };

        node_to_group.insert(node.id.clone(), gid.clone());
        let entry = groups.entry(gid.clone()).or_insert_with(|| {
            let kind = if matches!(node.kind, NodeKind::Actor | NodeKind::ExternalSystem) {
                node.kind
            } else {
                default_kind
            };
            let mut n = BlueprintNode::new(gid.clone(), kind, glabel.clone());
            n.bound_paths = gpaths;
            n
        });

        entry.diff_state = entry.diff_state.combine(node.diff_state);
        entry.drift_warning_count = entry.drift_warning_count.saturating_add(node.drift_warning_count);
        if entry.active_runtime_port.is_none() {
            entry.active_runtime_port = node.active_runtime_port;
        }
        for path in &node.bound_paths {
            if !entry.bound_paths.contains(path) && entry.bound_paths.len() < 16 {
                entry.bound_paths.push(path.clone());
            }
        }
        let agent_set = group_agents.entry(gid.clone()).or_default();
        for a in &node.active_agent_ids {
            agent_set.insert(a.clone());
        }
        *group_child_counts.entry(gid).or_insert(0) += 1;
    }

    let mut nodes: Vec<BlueprintNode> = groups
        .into_iter()
        .map(|(gid, mut node)| {
            if let Some(agents) = group_agents.get(&gid) {
                node.active_agent_ids = agents.iter().cloned().collect();
            }
            let count = group_child_counts.get(&gid).copied().unwrap_or(1);
            if count > 1 {
                node.subtitle = Some(format!("{count} modules"));
            }
            node
        })
        .collect();
    nodes.sort_by(|a, b| a.id.cmp(&b.id));

    let mut edge_map: BTreeMap<(String, String), BlueprintEdge> = BTreeMap::new();
    for edge in &source.edges {
        let Some(gs) = node_to_group.get(&edge.source_id) else {
            continue;
        };
        let Some(gt) = node_to_group.get(&edge.target_id) else {
            continue;
        };
        if gs == gt {
            continue;
        }
        let key = (gs.clone(), gt.clone());
        let entry = edge_map
            .entry(key)
            .or_insert_with(|| BlueprintEdge::new(gs.clone(), gt.clone(), edge.kind));
        entry.diff_state = entry.diff_state.combine(edge.diff_state);
        if entry.violates_rule_id.is_none() {
            entry.violates_rule_id = edge.violates_rule_id.clone();
        }
    }

    let mut edges: Vec<BlueprintEdge> = edge_map.into_values().collect();
    edges.sort_by(|a, b| a.id.cmp(&b.id));

    let mut out = BlueprintGraph::empty(source.repo_root.clone(), target_lens);
    out.scope = source.scope.clone();
    out.base_ref = source.base_ref.clone();
    out.generated_at_ms = source.generated_at_ms;
    out.nodes = nodes;
    out.edges = edges;
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DiffState, EdgeKind};

    #[test]
    fn rollup_bubbles_diff_and_agent_activity() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Component);
        let mut n1 = BlueprintNode::new("auth_mod", NodeKind::Module, "auth/mod.rs");
        n1.bound_paths = vec!["crates/auth/src/mod.rs".into()];
        n1.diff_state = DiffState::Modified;
        n1.active_agent_ids = vec!["mcp:claude".into()];
        n1.drift_warning_count = 2;

        let mut n2 = BlueprintNode::new("auth_tok", NodeKind::Module, "auth/token.rs");
        n2.bound_paths = vec!["crates/auth/src/token.rs".into()];

        let mut n3 = BlueprintNode::new("db_pool", NodeKind::Module, "db/pool.rs");
        n3.bound_paths = vec!["crates/db/src/pool.rs".into()];

        g.nodes = vec![n1, n2, n3];
        g.edges = vec![BlueprintEdge::new("auth_mod", "db_pool", EdgeKind::Calls)];

        let rolled = rollup_to_orbit(&g, DiagramLens::C4Container);
        assert_eq!(rolled.nodes.len(), 2);
        let auth = rolled.nodes.iter().find(|n| n.label == "crates/auth").unwrap();
        assert_eq!(auth.diff_state, DiffState::Modified);
        assert_eq!(auth.active_agent_ids, vec!["mcp:claude".to_string()]);
        assert_eq!(auth.drift_warning_count, 2);
        assert_eq!(auth.subtitle.as_deref(), Some("2 modules"));
        assert_eq!(rolled.edges.len(), 1);
    }
}
