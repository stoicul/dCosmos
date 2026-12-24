use crate::models::BlueprintGraph;
use globset::{Glob, GlobMatcher};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForbidDependencyRule {
    pub id: String,
    pub from: String,
    pub to: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RulesConfig {
    #[serde(default)]
    pub forbid_dependency: Vec<ForbidDependencyRule>,
}

pub fn load_rules_file(repo_root: &Path) -> RulesConfig {
    let path = repo_root.join(".dcosmos").join("rules.toml");
    let Ok(raw) = std::fs::read_to_string(path) else {
        return RulesConfig::default();
    };
    toml::from_str::<RulesConfig>(&raw).unwrap_or_default()
}

struct CompiledRule {
    id: String,
    from: GlobMatcher,
    to: GlobMatcher,
}

/// Evaluates `.dcosmos/rules.toml` boundary constraints against graph edges.
/// Returns the total number of violating edges found.
pub fn evaluate_rules(graph: &mut BlueprintGraph, rules: &RulesConfig) -> u32 {
    if rules.forbid_dependency.is_empty() {
        return 0;
    }
    let compiled: Vec<CompiledRule> = rules
        .forbid_dependency
        .iter()
        .filter_map(|r| {
            let from = Glob::new(&r.from).ok()?.compile_matcher();
            let to = Glob::new(&r.to).ok()?.compile_matcher();
            Some(CompiledRule {
                id: r.id.clone(),
                from,
                to,
            })
        })
        .collect();

    let node_paths: BTreeMap<&str, &[String]> = graph
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), n.bound_paths.as_slice()))
        .collect();

    let mut violations = 0u32;
    for edge in &mut graph.edges {
        edge.violates_rule_id = None;
        let Some(src_paths) = node_paths.get(edge.source_id.as_str()) else {
            continue;
        };
        let Some(dst_paths) = node_paths.get(edge.target_id.as_str()) else {
            continue;
        };

        'rule_loop: for rule in &compiled {
            let from_hit = src_paths.iter().any(|p| rule.from.is_match(p));
            let to_hit = dst_paths.iter().any(|p| rule.to.is_match(p));
            if from_hit && to_hit {
                edge.violates_rule_id = Some(rule.id.clone());
                violations += 1;
                break 'rule_loop;
            }
        }
    }
    violations
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{BlueprintEdge, BlueprintNode, DiagramLens, EdgeKind, NodeKind};

    #[test]
    fn detects_forbidden_cross_layer_dependency() {
        let mut g = BlueprintGraph::empty("/repo", DiagramLens::C4Component);
        let mut ui = BlueprintNode::new("ui", NodeKind::Module, "UI");
        ui.bound_paths = vec!["apps/desktop/src/features/Home.tsx".into()];
        let mut db = BlueprintNode::new("db", NodeKind::CrateOrPackage, "DB");
        db.bound_paths = vec!["crates/dcosmos-cache/src/lib.rs".into()];
        g.nodes = vec![ui, db];
        g.edges = vec![BlueprintEdge::new("ui", "db", EdgeKind::Imports)];

        let rules = RulesConfig {
            forbid_dependency: vec![ForbidDependencyRule {
                id: "no-ui-to-db".into(),
                from: "apps/desktop/src/features/**".into(),
                to: "crates/dcosmos-cache/**".into(),
                reason: "Go through IPC".into(),
            }],
        };

        let count = evaluate_rules(&mut g, &rules);
        assert_eq!(count, 1);
        assert_eq!(g.edges[0].violates_rule_id.as_deref(), Some("no-ui-to-db"));
    }
}
