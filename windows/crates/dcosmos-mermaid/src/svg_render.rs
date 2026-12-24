use dcosmos_core::{BlueprintGraph, DiffState};

/// Pure-Rust deterministic standalone `<svg>` renderer (zero headless browser required)
/// used for GitHub PR diff artifacts and static documentation snapshots.
pub fn render_svg(graph: &BlueprintGraph, dark_mode: bool) -> String {
    let (bg, card, text, muted, edge_col, accent) = if dark_mode {
        ("#0c111d", "#151d30", "#f1f5f9", "#94a3b8", "#475569", "#6366f1")
    } else {
        ("#f8fafc", "#ffffff", "#0f172a", "#475569", "#94a3b8", "#4f46e5")
    };

    let max_x = graph
        .nodes
        .iter()
        .map(|n| n.x + n.width + 64.0)
        .fold(640.0f64, f64::max);
    let max_y = graph
        .nodes
        .iter()
        .map(|n| n.y + n.height + 64.0)
        .fold(320.0f64, f64::max);

    let mut svg = String::new();
    svg.push_str(&format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {max_x:.0} {max_y:.0}\" width=\"{max_x:.0}\" height=\"{max_y:.0}\">\n"
    ));
    svg.push_str(&format!("<rect width=\"100%\" height=\"100%\" fill=\"{bg}\" rx=\"12\"/>\n"));
    svg.push_str(&format!(
        "<defs><marker id=\"arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\"><path d=\"M 0 0 L 10 5 L 0 10 z\" fill=\"{edge_col}\"/></marker></defs>\n"
    ));

    for e in &graph.edges {
        if e.points.len() < 2 {
            continue;
        }
        let d: Vec<String> = e
            .points
            .iter()
            .enumerate()
            .map(|(i, p)| {
                if i == 0 {
                    format!("M {:.1} {:.1}", p[0], p[1])
                } else {
                    format!("L {:.1} {:.1}", p[0], p[1])
                }
            })
            .collect();
        let stroke = if e.violates_rule_id.is_some() {
            "#f43f5e"
        } else {
            match e.diff_state {
                DiffState::Added => "#34d399",
                DiffState::Modified => "#facc15",
                DiffState::Removed => "#fb7185",
                DiffState::Unchanged => edge_col,
            }
        };
        svg.push_str(&format!(
            "<path d=\"{}\" fill=\"none\" stroke=\"{stroke}\" stroke-width=\"1.8\" marker-end=\"url(#arrow)\"/>\n",
            d.join(" ")
        ));
    }

    for n in &graph.nodes {
        let stroke = if !n.active_agent_ids.is_empty() {
            "#facc15"
        } else {
            match n.diff_state {
                DiffState::Added => "#34d399",
                DiffState::Modified => "#facc15",
                DiffState::Removed => "#fb7185",
                DiffState::Unchanged => accent,
            }
        };
        svg.push_str(&format!(
            "<rect x=\"{:.1}\" y=\"{:.1}\" width=\"{:.1}\" height=\"{:.1}\" rx=\"8\" fill=\"{card}\" stroke=\"{stroke}\" stroke-width=\"1.6\"/>\n",
            n.x, n.y, n.width, n.height
        ));
        svg.push_str(&format!(
            "<text x=\"{:.1}\" y=\"{:.1}\" fill=\"{text}\" font-family=\"Inter,system-ui,sans-serif\" font-size=\"13\" font-weight=\"600\">{}</text>\n",
            n.x + 14.0,
            n.y + 24.0,
            xml_escape(&n.label)
        ));
        if let Some(sub) = &n.subtitle {
            svg.push_str(&format!(
                "<text x=\"{:.1}\" y=\"{:.1}\" fill=\"{muted}\" font-family=\"monospace\" font-size=\"10.5\">{}</text>\n",
                n.x + 14.0,
                n.y + 44.0,
                xml_escape(sub)
            ));
        }
    }

    svg.push_str("</svg>\n");
    svg
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
