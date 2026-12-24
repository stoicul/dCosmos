pub mod orthogonal;
pub mod sugiyama;
pub mod text_metrics;

pub use orthogonal::route_orthogonal_edges;
pub use sugiyama::{apply_anchored_sugiyama, NodeAnchor};

use dcosmos_core::BlueprintGraph;
use std::collections::BTreeMap;

/// Full deterministic layout pass (Sugiyama + orthogonal edge routing).
pub fn layout_graph(graph: &mut BlueprintGraph, anchors: &BTreeMap<String, NodeAnchor>) {
    apply_anchored_sugiyama(graph, anchors);
    route_orthogonal_edges(graph);
}

/// Captures current node coordinates as anchor constraints for incremental updates.
pub fn capture_anchors(graph: &BlueprintGraph) -> BTreeMap<String, NodeAnchor> {
    graph
        .nodes
        .iter()
        .map(|n| {
            (
                n.id.clone(),
                NodeAnchor {
                    x: n.x,
                    y: n.y,
                    pinned: n.pinned,
                },
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use dcosmos_core::{BlueprintEdge, BlueprintNode, DiagramLens, EdgeKind, NodeKind};
    use std::time::Instant;

    #[test]
    fn anchored_layout_preserves_existing_node_positions_when_adding_node() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Container);
        for i in 0..20 {
            g.nodes.push(BlueprintNode::new(format!("n{i}"), NodeKind::Module, format!("Module {i}")));
        }
        for i in 0..19 {
            g.edges.push(BlueprintEdge::new(format!("n{i}"), format!("n{}", i + 1), EdgeKind::Calls));
        }
        layout_graph(&mut g, &BTreeMap::new());
        let anchors = capture_anchors(&g);

        // Add one new leaf node
        g.nodes.push(BlueprintNode::new("n_new", NodeKind::Module, "New Module"));
        g.edges.push(BlueprintEdge::new("n5", "n_new", EdgeKind::Calls));
        layout_graph(&mut g, &anchors);

        let moved_far = g
            .nodes
            .iter()
            .filter(|n| n.id != "n_new")
            .filter(|n| {
                let a = anchors[&n.id];
                ((n.x - a.x).abs() > 25.0) || ((n.y - a.y).abs() > 25.0)
            })
            .count();
        assert!(
            moved_far <= 2,
            "expected minimal sibling drift, got {moved_far} nodes moving > 25px"
        );
    }

    #[test]
    fn layout_1000_nodes_is_fast() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Component);
        for i in 0..1000 {
            g.nodes.push(BlueprintNode::new(format!("m{i}"), NodeKind::Module, format!("Mod {i}")));
        }
        for i in 0..990 {
            g.edges.push(BlueprintEdge::new(format!("m{i}"), format!("m{}", i + 10), EdgeKind::Imports));
        }
        let t0 = Instant::now();
        layout_graph(&mut g, &BTreeMap::new());
        assert!(
            t0.elapsed().as_millis() < 500,
            "layout took {} ms",
            t0.elapsed().as_millis()
        );
    }
}
