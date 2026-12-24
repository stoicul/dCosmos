use dcosmos_core::{BlueprintGraph, DiagramLens, NodeKind};

/// Emits 100% valid, sorted, GitHub- and Astro-Starlight-compatible Mermaid
/// with non-breaking `%% @dcosmos-sync` and `%% @dcosmos-bind` comments.
pub fn emit_mermaid(graph: &BlueprintGraph, sync_id: &str) -> String {
    let mut out = String::new();
    let scope_attr = graph
        .scope
        .as_deref()
        .map(|s| format!(" scope=\"{s}\""))
        .unwrap_or_default();

    match graph.lens {
        DiagramLens::Sequence => {
            out.push_str("sequenceDiagram\n");
            out.push_str(&format!(
                "    %% @dcosmos-sync id=\"{sync_id}\" lens=\"sequence\"{scope_attr}\n"
            ));
            let mut nodes: Vec<_> = graph.nodes.iter().collect();
            nodes.sort_by(|a, b| a.id.cmp(&b.id));
            for n in nodes {
                out.push_str(&format!("    participant {} as \"{}\"\n", n.id, escape_label(&n.label)));
            }
            for step in &graph.sequence_steps {
                out.push_str(&format!(
                    "    {}->>{}: {}\n",
                    step.from_node_id,
                    step.to_node_id,
                    escape_label(&step.message)
                ));
            }
        }
        DiagramLens::EntityRelation => {
            out.push_str("erDiagram\n");
            out.push_str(&format!(
                "    %% @dcosmos-sync id=\"{sync_id}\" lens=\"er\"{scope_attr}\n"
            ));
            let mut nodes: Vec<_> = graph.nodes.iter().collect();
            nodes.sort_by(|a, b| a.id.cmp(&b.id));
            for n in &nodes {
                out.push_str(&format!("    {} {{\n", n.id));
                if let Some(cols) = graph.er_columns.get(&n.id) {
                    for c in cols {
                        let key = if c.is_primary {
                            " PK"
                        } else if c.is_foreign_key {
                            " FK"
                        } else {
                            ""
                        };
                        out.push_str(&format!("        {} {}{}\n", sanitize_type(&c.col_type), c.name, key));
                    }
                }
                out.push_str("    }\n");
            }
            let mut edges: Vec<_> = graph.edges.iter().collect();
            edges.sort_by(|a, b| a.id.cmp(&b.id));
            for e in edges {
                let lbl = e.label.as_deref().unwrap_or("fk");
                out.push_str(&format!("    {} ||--o{{ {} : \"{}\"\n", e.source_id, e.target_id, lbl));
            }
        }
        DiagramLens::StateMachine => {
            out.push_str("stateDiagram-v2\n");
            out.push_str(&format!(
                "    %% @dcosmos-sync id=\"{sync_id}\" lens=\"state\"{scope_attr}\n"
            ));
            let mut edges: Vec<_> = graph.edges.iter().collect();
            edges.sort_by(|a, b| a.id.cmp(&b.id));
            for e in edges {
                if let Some(lbl) = &e.label {
                    out.push_str(&format!("    {} --> {}: {}\n", e.source_id, e.target_id, escape_label(lbl)));
                } else {
                    out.push_str(&format!("    {} --> {}\n", e.source_id, e.target_id));
                }
            }
        }
        _ => {
            out.push_str("flowchart LR\n");
            out.push_str(&format!(
                "    %% @dcosmos-sync id=\"{sync_id}\" lens=\"{}\"{scope_attr}\n",
                graph.lens.as_directive_str()
            ));
            let mut nodes: Vec<_> = graph.nodes.iter().collect();
            nodes.sort_by(|a, b| a.id.cmp(&b.id));
            for n in &nodes {
                let lbl = escape_label(&n.label);
                let decl = match n.kind {
                    NodeKind::DbTable => format!("{}[(\"{}\")]", n.id, lbl),
                    NodeKind::StateNode => format!("{}{{\"{}\"}}", n.id, lbl),
                    NodeKind::Container | NodeKind::Actor => format!("{}(\"{}\")", n.id, lbl),
                    _ => format!("{}[\"{}\"]", n.id, lbl),
                };
                out.push_str(&format!("    {decl}\n"));
            }
            let mut edges: Vec<_> = graph.edges.iter().collect();
            edges.sort_by(|a, b| a.id.cmp(&b.id));
            for e in &edges {
                if let Some(lbl) = &e.label {
                    out.push_str(&format!(
                        "    {} -->|{}| {}\n",
                        e.source_id,
                        escape_label(lbl),
                        e.target_id
                    ));
                } else {
                    out.push_str(&format!("    {} --> {}\n", e.source_id, e.target_id));
                }
            }
            for n in &nodes {
                let path_attr = n
                    .bound_paths
                    .first()
                    .map(|p| format!(" path=\"{p}\""))
                    .unwrap_or_default();
                let anchor_attr = if n.x != 0.0 || n.y != 0.0 || n.pinned {
                    format!(" anchor=\"{:.1},{:.1}\" pinned=\"{}\"", n.x, n.y, n.pinned)
                } else {
                    String::new()
                };
                out.push_str(&format!(
                    "    %% @dcosmos-bind {} kind=\"{}\"{path_attr}{anchor_attr}\n",
                    n.id,
                    n.kind.as_directive_str()
                ));
            }
        }
    }

    out.trim_end().to_string()
}

fn escape_label(s: &str) -> String {
    s.replace('"', "'").replace('\n', " ")
}

fn sanitize_type(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' })
        .collect();
    if cleaned.is_empty() {
        "text".to_string()
    } else {
        cleaned
    }
}
