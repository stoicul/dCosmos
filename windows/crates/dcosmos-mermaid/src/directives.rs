use dcosmos_core::{DiagramLens, NodeKind};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq)]
pub struct SyncDirective {
    pub id: String,
    pub lens: DiagramLens,
    pub scope: Option<String>,
    pub mode: String, // "auto" | "curated"
}

#[derive(Debug, Clone, PartialEq)]
pub struct BindDirective {
    pub node_id: String,
    pub path: Option<String>,
    pub symbol: Option<String>,
    pub kind: Option<NodeKind>,
    pub anchor: Option<(f64, f64)>,
    pub pinned: bool,
}

/// Parses `%% @dcosmos-sync key="value" ...` from a Mermaid comment line.
pub fn parse_sync_directive(line: &str) -> Option<SyncDirective> {
    let trimmed = line.trim();
    let rest = trimmed
        .strip_prefix("%%")?
        .trim()
        .strip_prefix("@dcosmos-sync")?;
    let attrs = parse_kv_attrs(rest);
    let id = attrs.get("id").cloned().unwrap_or_else(|| "default".to_string());
    let lens = attrs
        .get("lens")
        .and_then(|s| DiagramLens::from_directive_str(s))
        .unwrap_or(DiagramLens::C4Container);
    let scope = attrs.get("scope").cloned().filter(|s| !s.is_empty());
    let mode = attrs.get("mode").cloned().unwrap_or_else(|| "auto".to_string());
    Some(SyncDirective {
        id,
        lens,
        scope,
        mode,
    })
}

/// Parses `%% @dcosmos-bind <nodeId> key="value" ...` from a Mermaid comment line.
pub fn parse_bind_directive(line: &str) -> Option<BindDirective> {
    let trimmed = line.trim();
    let rest = trimmed
        .strip_prefix("%%")?
        .trim()
        .strip_prefix("@dcosmos-bind")?
        .trim();
    let mut parts = rest.splitn(2, char::is_whitespace);
    let node_id = parts.next()?.trim().to_string();
    if node_id.is_empty() {
        return None;
    }
    let attrs = parts.next().map(parse_kv_attrs).unwrap_or_default();
    let anchor = attrs.get("anchor").and_then(|raw| {
        let (xs, ys) = raw.split_once(',')?;
        let x = xs.trim().parse::<f64>().ok()?;
        let y = ys.trim().parse::<f64>().ok()?;
        Some((x, y))
    });
    let pinned = attrs
        .get("pinned")
        .map(|s| s.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    Some(BindDirective {
        node_id,
        path: attrs.get("path").cloned(),
        symbol: attrs.get("symbol").cloned(),
        kind: attrs.get("kind").map(|s| NodeKind::from_str_loose(s)),
        anchor,
        pinned,
    })
}

fn parse_kv_attrs(raw: &str) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let k_start = i;
        while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_' || bytes[i] == b'-') {
            i += 1;
        }
        let key = raw[k_start..i].to_string();
        if key.is_empty() {
            i += 1;
            continue;
        }
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            continue;
        }
        i += 1;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let val = if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
            let quote = bytes[i];
            i += 1;
            let v_start = i;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            let v = raw[v_start..i].to_string();
            if i < bytes.len() {
                i += 1;
            }
            v
        } else {
            let v_start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            raw[v_start..i].to_string()
        };
        out.insert(key, val);
    }
    out
}
