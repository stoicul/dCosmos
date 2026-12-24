use crate::directives::{parse_bind_directive, parse_sync_directive, SyncDirective};
use dcosmos_core::{
    BlueprintEdge, BlueprintGraph, BlueprintNode, DiagramLens, EdgeKind, NodeKind, SequenceStep,
};
use std::collections::BTreeMap;

pub struct ParsedMermaid {
    pub graph: BlueprintGraph,
    pub sync_directive: Option<SyncDirective>,
}

/// Hand-rolled zero-regex-backtracking Mermaid parser supporting `flowchart`/`graph`,
/// `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`, and `C4*`, plus `%% @dcosmos-*` comments.
pub fn parse_mermaid(repo_root: &str, src: &str) -> ParsedMermaid {
    let mut sync_directive: Option<SyncDirective> = None;
    let mut nodes: BTreeMap<String, BlueprintNode> = BTreeMap::new();
    let mut edges: Vec<BlueprintEdge> = Vec::new();
    let mut seq_steps: Vec<SequenceStep> = Vec::new();
    let mut detected_lens = DiagramLens::Dataflow;
    let mut binds = Vec::new();
    let mut step_idx = 1u32;

    for raw in src.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("%%") {
            if let Some(sd) = parse_sync_directive(line) {
                detected_lens = sd.lens;
                sync_directive = Some(sd);
            } else if let Some(bd) = parse_bind_directive(line) {
                binds.push(bd);
            }
            continue;
        }
        if line.starts_with("flowchart") || line.starts_with("graph ") {
            if sync_directive.is_none() {
                detected_lens = DiagramLens::C4Container;
            }
            continue;
        }
        if line.starts_with("sequenceDiagram") {
            detected_lens = DiagramLens::Sequence;
            continue;
        }
        if line.starts_with("erDiagram") {
            detected_lens = DiagramLens::EntityRelation;
            continue;
        }
        if line.starts_with("stateDiagram") {
            detected_lens = DiagramLens::StateMachine;
            continue;
        }
        if line.starts_with("C4Context") {
            detected_lens = DiagramLens::C4Context;
            continue;
        }
        if line.starts_with("C4Container") {
            detected_lens = DiagramLens::C4Container;
            continue;
        }
        if line.starts_with("C4Component") {
            detected_lens = DiagramLens::C4Component;
            continue;
        }
        if line.starts_with("subgraph ") || line == "end" || line.starts_with("classDef ") || line.starts_with("style ") {
            continue;
        }

        // Sequence message: A->>B: message
        if detected_lens == DiagramLens::Sequence {
            if let Some(rest) = line.strip_prefix("participant ") {
                let id = rest.split_whitespace().next().unwrap_or("").trim();
                if !id.is_empty() {
                    let label = rest
                        .split(" as ")
                        .nth(1)
                        .map(|s| s.trim().trim_matches('"').to_string())
                        .unwrap_or_else(|| id.to_string());
                    nodes
                        .entry(id.to_string())
                        .or_insert_with(|| BlueprintNode::new(id, NodeKind::Container, label));
                }
                continue;
            }
            for arrow in ["-->>", "->>", "-->", "->"] {
                if let Some((lhs, rhs_all)) = line.split_once(arrow) {
                    let from = lhs.trim();
                    let (to, msg) = rhs_all
                        .split_once(':')
                        .map(|(t, m)| (t.trim(), m.trim().to_string()))
                        .unwrap_or((rhs_all.trim(), String::new()));
                    if !from.is_empty() && !to.is_empty() {
                        nodes
                            .entry(from.to_string())
                            .or_insert_with(|| BlueprintNode::new(from, NodeKind::Container, from));
                        nodes
                            .entry(to.to_string())
                            .or_insert_with(|| BlueprintNode::new(to, NodeKind::Container, to));
                        seq_steps.push(SequenceStep {
                            index: step_idx,
                            from_node_id: from.to_string(),
                            to_node_id: to.to_string(),
                            message: msg.clone(),
                            protocol: "IPC".to_string(),
                            source_path: None,
                            diff_state: dcosmos_core::DiffState::Unchanged,
                        });
                        step_idx += 1;
                        let mut e = BlueprintEdge::new(from, to, EdgeKind::Calls);
                        if !msg.is_empty() {
                            e.label = Some(msg);
                        }
                        edges.push(e);
                        break;
                    }
                }
            }
            continue;
        }

        // ER relationship: A ||--o{ B : label
        if detected_lens == DiagramLens::EntityRelation {
            for arrow in ["||--o{", "||--|{", "}o--||", "}|--||", "--"] {
                if let Some((lhs, rhs_all)) = line.split_once(arrow) {
                    let from = lhs.trim();
                    let (to, lbl) = rhs_all
                        .split_once(':')
                        .map(|(t, m)| (t.trim(), m.trim().trim_matches('"').to_string()))
                        .unwrap_or((rhs_all.trim(), String::new()));
                    if !from.is_empty() && !to.is_empty() {
                        nodes
                            .entry(from.to_string())
                            .or_insert_with(|| BlueprintNode::new(from, NodeKind::DbTable, from));
                        nodes
                            .entry(to.to_string())
                            .or_insert_with(|| BlueprintNode::new(to, NodeKind::DbTable, to));
                        let mut e = BlueprintEdge::new(from, to, EdgeKind::ForeignKey);
                        if !lbl.is_empty() {
                            e.label = Some(lbl);
                        }
                        edges.push(e);
                        break;
                    }
                }
            }
            continue;
        }

        // Flowchart / stateDiagram edge parsing
        let mut matched_edge = false;
        for arrow in ["-->", "==>", "-.->", "->"] {
            if let Some((lhs, rhs_all)) = line.split_once(arrow) {
                let (src_id, src_label, src_kind) = parse_node_token(lhs.trim());
                let (edge_lbl, rhs_clean) = extract_pipe_label(rhs_all.trim());
                let (dst_id, dst_label, dst_kind) = parse_node_token(rhs_clean);
                if !src_id.is_empty() && !dst_id.is_empty() {
                    let s_node = nodes
                        .entry(src_id.clone())
                        .or_insert_with(|| BlueprintNode::new(src_id.clone(), src_kind, src_label.clone()));
                    if s_node.label == s_node.id && src_label != src_id {
                        s_node.label = src_label;
                    }
                    let d_node = nodes
                        .entry(dst_id.clone())
                        .or_insert_with(|| BlueprintNode::new(dst_id.clone(), dst_kind, dst_label.clone()));
                    if d_node.label == d_node.id && dst_label != dst_id {
                        d_node.label = dst_label;
                    }
                    let mut e = BlueprintEdge::new(
                        src_id,
                        dst_id,
                        if detected_lens == DiagramLens::StateMachine {
                            EdgeKind::TransitionsTo
                        } else {
                            EdgeKind::Calls
                        },
                    );
                    e.label = edge_lbl;
                    edges.push(e);
                    matched_edge = true;
                    break;
                }
            }
        }
        if !matched_edge {
            let (id, label, kind) = parse_node_token(line);
            if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') && label != id {
                nodes
                    .entry(id.clone())
                    .or_insert_with(|| BlueprintNode::new(id, kind, label));
            }
        }
    }

    // Apply `%% @dcosmos-bind` directives
    for bd in binds {
        if let Some(node) = nodes.get_mut(&bd.node_id) {
            if let Some(p) = bd.path {
                if !node.bound_paths.contains(&p) {
                    node.bound_paths.push(p);
                }
            }
            if let Some(sym) = bd.symbol {
                node.symbol_name = Some(sym);
            }
            if let Some(k) = bd.kind {
                node.kind = k;
            }
            if let Some((x, y)) = bd.anchor {
                node.x = x;
                node.y = y;
                node.pinned = bd.pinned;
            }
        }
    }

    let mut graph = BlueprintGraph::empty(repo_root, detected_lens);
    graph.nodes = nodes.into_values().collect();
    graph.edges = edges;
    graph.sequence_steps = seq_steps;
    if let Some(sd) = &sync_directive {
        graph.scope = sd.scope.clone();
    }

    ParsedMermaid {
        graph,
        sync_directive,
    }
}

fn extract_pipe_label(rhs: &str) -> (Option<String>, &str) {
    if let Some(rest) = rhs.strip_prefix('|') {
        if let Some(end) = rest.find('|') {
            return (Some(rest[..end].trim().to_string()), rest[end + 1..].trim());
        }
    }
    if let Some((node_part, lbl)) = rhs.split_once(':') {
        return (Some(lbl.trim().to_string()), node_part.trim());
    }
    (None, rhs)
}

fn parse_node_token(raw: &str) -> (String, String, NodeKind) {
    let s = raw.trim();
    if let Some(idx) = s.find("[(") {
        let id = s[..idx].trim().to_string();
        let lbl = s[idx + 2..]
            .trim_end_matches(")]")
            .trim()
            .trim_matches('"')
            .to_string();
        return (id, lbl, NodeKind::DbTable);
    }
    for (open, close, kind) in [
        ('[', ']', NodeKind::Module),
        ('(', ')', NodeKind::Container),
        ('{', '}', NodeKind::StateNode),
    ] {
        if let Some(idx) = s.find(open) {
            let id = s[..idx].trim().to_string();
            let lbl = s[idx + 1..]
                .trim_end_matches(close)
                .trim()
                .trim_matches('"')
                .to_string();
            return (id, lbl, kind);
        }
    }
    (s.to_string(), s.to_string(), NodeKind::Module)
}
