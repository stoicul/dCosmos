use crate::text_metrics::compute_node_size;
use dcosmos_core::{BlueprintGraph, DiagramLens};
use std::collections::{BTreeMap, HashMap};

/// Saved position anchor for layout stability across live edits.
#[derive(Debug, Clone, Copy)]
pub struct NodeAnchor {
    pub x: f64,
    pub y: f64,
    pub pinned: bool,
}

/// Incremental Anchored Sugiyama layout:
/// - Assigns hierarchical layers (ranks) left-to-right or top-to-bottom.
/// - Blends neighbor barycenters (0.65) with previous/pinned coordinates (0.35 / 1.0)
///   so inserting one new node minimally disturbs existing siblings.
pub fn apply_anchored_sugiyama(
    graph: &mut BlueprintGraph,
    anchors: &BTreeMap<String, NodeAnchor>,
) {
    if graph.nodes.is_empty() {
        return;
    }

    // 1. Measure nodes deterministically
    for node in &mut graph.nodes {
        let er_cols = graph
            .er_columns
            .get(&node.id)
            .map(|c| c.len())
            .unwrap_or(0);
        let (w, h) = compute_node_size(&node.label, node.subtitle.as_deref(), er_cols);
        node.width = w;
        node.height = h;
        if let Some(a) = anchors.get(&node.id) {
            node.x = a.x;
            node.y = a.y;
            node.pinned = a.pinned;
        }
    }

    if graph.lens == DiagramLens::Sequence {
        layout_sequence_participants(graph);
        return;
    }

    let n = graph.nodes.len();
    let idx_by_id: HashMap<&str, usize> = graph
        .nodes
        .iter()
        .enumerate()
        .map(|(i, node)| (node.id.as_str(), i))
        .collect();

    let mut outgoing: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut incoming: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut indeg: Vec<usize> = vec![0; n];

    for edge in &graph.edges {
        let Some(&u) = idx_by_id.get(edge.source_id.as_str()) else {
            continue;
        };
        let Some(&v) = idx_by_id.get(edge.target_id.as_str()) else {
            continue;
        };
        if u == v {
            continue;
        }
        outgoing[u].push(v);
        incoming[v].push(u);
        indeg[v] += 1;
    }

    // 2. Kahn-style longest-path rank assignment (cycle-safe fallback)
    let mut rank = vec![0usize; n];
    let mut queue = std::collections::VecDeque::new();
    for (i, &d) in indeg.iter().enumerate() {
        if d == 0 {
            queue.push_back(i);
        }
    }
    let mut visited = 0usize;
    let mut order = Vec::with_capacity(n);
    while let Some(u) = queue.pop_front() {
        order.push(u);
        visited += 1;
        for &v in &outgoing[u] {
            if rank[v] < rank[u] + 1 {
                rank[v] = rank[u] + 1;
            }
            indeg[v] = indeg[v].saturating_sub(1);
            if indeg[v] == 0 {
                queue.push_back(v);
            }
        }
    }
    if visited < n {
        for i in 0..n {
            if !order.contains(&i) {
                order.push(i);
            }
        }
    }

    // Keep anchored rank hints for un-moved nodes when possible
    let max_rank = rank.iter().copied().max().unwrap_or(0);
    let mut layers: Vec<Vec<usize>> = vec![Vec::new(); max_rank + 1];
    for i in 0..n {
        layers[rank[i]].push(i);
    }

    // Deterministic initial ordering (honoring prior Y anchor when present)
    for layer in &mut layers {
        layer.sort_by(|&a, &b| {
            let na = &graph.nodes[a];
            let nb = &graph.nodes[b];
            match (anchors.contains_key(&na.id), anchors.contains_key(&nb.id)) {
                (true, true) => na.y.partial_cmp(&nb.y).unwrap_or(std::cmp::Ordering::Equal),
                (true, false) => std::cmp::Ordering::Less,
                (false, true) => std::cmp::Ordering::Greater,
                (false, false) => na.id.cmp(&nb.id),
            }
        });
    }

    // 3. Anchored Barycenter Crossing Minimization (3 fast passes)
    let mut pos_in_layer = vec![0.0f64; n];
    for layer in &layers {
        for (idx, &u) in layer.iter().enumerate() {
            pos_in_layer[u] = idx as f64;
        }
    }

    for _ in 0..3 {
        for r in 0..layers.len() {
            let mut scores: Vec<(usize, f64)> = layers[r]
                .iter()
                .map(|&u| {
                    let node = &graph.nodes[u];
                    if node.pinned {
                        return (u, pos_in_layer[u]);
                    }
                    let mut sum = 0.0;
                    let mut cnt = 0.0;
                    for &p in &incoming[u] {
                        sum += pos_in_layer[p];
                        cnt += 1.0;
                    }
                    for &c in &outgoing[u] {
                        sum += pos_in_layer[c];
                        cnt += 1.0;
                    }
                    let bary = if cnt > 0.0 { sum / cnt } else { pos_in_layer[u] };
                    let blended = if anchors.contains_key(&node.id) {
                        pos_in_layer[u] * 0.70 + bary * 0.30
                    } else {
                        bary
                    };
                    (u, blended)
                })
                .collect();
            scores.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
            layers[r] = scores.iter().map(|(u, _)| *u).collect();
            for (idx, &u) in layers[r].iter().enumerate() {
                pos_in_layer[u] = idx as f64;
            }
        }
    }

    // 4. Assign coordinates (horizontal left-to-right flow; pinned nodes keep exact x,y)
    let col_gap = 110.0;
    let row_gap = 40.0;
    let mut x_cursor = 64.0;
    for layer in &layers {
        if layer.is_empty() {
            continue;
        }
        let col_w = layer
            .iter()
            .map(|&u| graph.nodes[u].width)
            .fold(160.0f64, f64::max);
        let mut y_cursor = 64.0;
        for &u in layer {
            let node = &mut graph.nodes[u];
            if !node.pinned {
                if let Some(prev) = anchors.get(&node.id) {
                    // Blend strongly toward previous position for spatial stability
                    node.x = prev.x * 0.85 + x_cursor * 0.15;
                    node.y = prev.y * 0.85 + y_cursor * 0.15;
                } else {
                    node.x = x_cursor;
                    node.y = y_cursor;
                }
            }
            y_cursor += node.height + row_gap;
        }
        x_cursor += col_w + col_gap;
    }
}

fn layout_sequence_participants(graph: &mut BlueprintGraph) {
    let mut x_cursor = 80.0;
    for node in &mut graph.nodes {
        if !node.pinned {
            node.x = x_cursor;
            node.y = 48.0;
        }
        x_cursor += node.width.max(170.0) + 90.0;
    }
}
