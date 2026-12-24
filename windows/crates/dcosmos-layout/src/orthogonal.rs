use dcosmos_core::BlueprintGraph;
use std::collections::HashMap;

/// Routes edges orthogonally with clean entry/exit stubs between node bounding boxes.
pub fn route_orthogonal_edges(graph: &mut BlueprintGraph) {
    let rect_map: HashMap<&str, (f64, f64, f64, f64)> = graph
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), (n.x, n.y, n.width, n.height)))
        .collect();

    for edge in &mut graph.edges {
        let (Some(&(sx, sy, sw, sh)), Some(&(tx, ty, tw, th))) = (
            rect_map.get(edge.source_id.as_str()),
            rect_map.get(edge.target_id.as_str()),
        ) else {
            edge.points.clear();
            continue;
        };

        let s_cx = sx + sw * 0.5;
        let s_cy = sy + sh * 0.5;
        let t_cx = tx + tw * 0.5;
        let t_cy = ty + th * 0.5;

        if t_cx >= sx + sw - 4.0 {
            // Left -> Right orthogonal elbow
            let x1 = sx + sw;
            let y1 = s_cy;
            let x2 = tx;
            let y2 = t_cy;
            let mid_x = (x1 + x2) * 0.5;
            edge.points = vec![[x1, y1], [mid_x, y1], [mid_x, y2], [x2, y2]];
        } else if sx >= tx + tw - 4.0 {
            // Back-edge Right -> Left curving slightly above/below
            let x1 = sx;
            let y1 = s_cy;
            let x2 = tx + tw;
            let y2 = t_cy;
            let detour_y = (sy.min(ty)) - 28.0;
            edge.points = vec![[x1, y1], [x1 - 24.0, detour_y], [x2 + 24.0, detour_y], [x2, y2]];
        } else {
            // Vertical Top <-> Bottom
            let y1 = if t_cy >= s_cy { sy + sh } else { sy };
            let y2 = if t_cy >= s_cy { ty } else { ty + th };
            let mid_y = (y1 + y2) * 0.5;
            edge.points = vec![[s_cx, y1], [s_cx, mid_y], [t_cx, mid_y], [t_cx, y2]];
        }
    }
}
