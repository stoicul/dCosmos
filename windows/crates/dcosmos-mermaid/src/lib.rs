pub mod directives;
pub mod emitter;
pub mod parser;
pub mod svg_render;

pub use directives::{parse_bind_directive, parse_sync_directive, BindDirective, SyncDirective};
pub use emitter::emit_mermaid;
pub use parser::{parse_mermaid, ParsedMermaid};
pub use svg_render::render_svg;

#[cfg(test)]
mod tests {
    use super::*;
    use dcosmos_core::{BlueprintEdge, BlueprintGraph, BlueprintNode, DiagramLens, EdgeKind, NodeKind};
    use dcosmos_layout::layout_graph;
    use std::collections::BTreeMap;

    #[test]
    fn mermaid_round_trip_preserves_nodes_edges_and_anchors() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Container);
        let mut ui = BlueprintNode::new("ui", NodeKind::Container, "Desktop UI");
        ui.bound_paths = vec!["apps/desktop/src".into()];
        ui.x = 120.0;
        ui.y = 80.0;
        ui.pinned = true;

        let mut db = BlueprintNode::new("cache", NodeKind::DbTable, "Symbol Cache");
        db.bound_paths = vec![".git/dcosmos/symbol-cache.json".into()];
        g.nodes = vec![ui, db];
        let mut e = BlueprintEdge::new("ui", "cache", EdgeKind::ReadsWrites);
        e.label = Some("queries".into());
        g.edges = vec![e];

        let emitted = emit_mermaid(&g, "arch-main");
        assert!(emitted.contains("%% @dcosmos-sync id=\"arch-main\""));
        assert!(emitted.contains("%% @dcosmos-bind ui"));

        let parsed = parse_mermaid("/repo", &emitted);
        assert_eq!(parsed.sync_directive.unwrap().id, "arch-main");
        assert_eq!(parsed.graph.nodes.len(), 2);
        assert_eq!(parsed.graph.edges.len(), 1);
        let ui_p = parsed.graph.nodes.iter().find(|n| n.id == "ui").unwrap();
        assert!(ui_p.pinned);
        assert_eq!(ui_p.x, 120.0);
        assert_eq!(ui_p.bound_paths, vec!["apps/desktop/src".to_string()]);
    }

    #[test]
    fn svg_renderer_produces_valid_standalone_svg() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Container);
        g.nodes = vec![
            BlueprintNode::new("a", NodeKind::Container, "API"),
            BlueprintNode::new("b", NodeKind::DbTable, "Postgres"),
        ];
        g.edges = vec![BlueprintEdge::new("a", "b", EdgeKind::ReadsWrites)];
        layout_graph(&mut g, &BTreeMap::new());
        let svg = render_svg(&g, true);
        assert!(svg.starts_with("<svg "));
        assert!(svg.contains("API"));
        assert!(svg.contains("Postgres"));
        assert!(svg.trim_end().ends_with("</svg>"));
    }
}
