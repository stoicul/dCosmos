use dcosmos_core::{EdgeKind, ExtractedEdge, ExtractedFileFacts, ExtractedSymbol};

/// Fast pure-Rust structural extractor for TypeScript, TSX, JavaScript, JSX, and Astro files.
pub fn extract_ts_js(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let lang = if rel_path.ends_with(".astro") {
        "astro"
    } else if rel_path.ends_with(".ts") || rel_path.ends_with(".tsx") {
        "typescript"
    } else {
        "javascript"
    };
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: lang.to_string(),
        package_or_crate: derive_package_name(rel_path),
        ..Default::default()
    };

    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if line.is_empty() || line.starts_with("//") || line.starts_with("/*") || line.starts_with('*') {
            continue;
        }

        // ES imports
        if line.starts_with("import ") || line.starts_with("export ") && line.contains(" from ") {
            if let Some(target) = extract_from_module(line) {
                facts.imports.push(target.clone());
                facts.edges.push(ExtractedEdge {
                    target,
                    kind: EdgeKind::Imports,
                    label: None,
                    line: line_no,
                });
            }
        }

        // Tauri `invoke("cmd_name")` cross-language edge!
        if let Some(cmd) = extract_invoke_command(line) {
            facts.symbols.push(ExtractedSymbol {
                name: cmd.clone(),
                kind: "ipc".to_string(),
                is_public: false,
                line: line_no,
                detail: Some("Tauri invoke()".to_string()),
            });
            facts.edges.push(ExtractedEdge {
                target: format!("ipc::{cmd}"),
                kind: EdgeKind::Ipc,
                label: Some(cmd),
                line: line_no,
            });
        }

        // Express / Fastify / Hono route definitions
        if let Some(route) = extract_http_route(line) {
            facts.symbols.push(ExtractedSymbol {
                name: route.clone(),
                kind: "route".to_string(),
                is_public: true,
                line: line_no,
                detail: Some("HTTP Route".to_string()),
            });
            facts.edges.push(ExtractedEdge {
                target: route,
                kind: EdgeKind::Http,
                label: Some("route".to_string()),
                line: line_no,
            });
        }

        // Exported symbols
        if let Some(rest) = line.strip_prefix("export ") {
            let is_default = rest.starts_with("default ");
            let body = rest.strip_prefix("default ").unwrap_or(rest);
            for (kw, kind) in [
                ("interface ", "interface"),
                ("type ", "type"),
                ("class ", "class"),
                ("async function ", "fn"),
                ("function ", "fn"),
                ("const ", "const"),
                ("enum ", "enum"),
            ] {
                if let Some(after) = body.strip_prefix(kw) {
                    let ident: String = after
                        .chars()
                        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '$')
                        .collect();
                    if !ident.is_empty() {
                        facts.symbols.push(ExtractedSymbol {
                            name: ident,
                            kind: kind.to_string(),
                            is_public: true,
                            line: line_no,
                            detail: if is_default {
                                Some("default export".to_string())
                            } else {
                                None
                            },
                        });
                        break;
                    }
                }
            }
        }
    }

    facts
}

fn derive_package_name(rel_path: &str) -> Option<String> {
    let segs: Vec<&str> = rel_path.split('/').collect();
    if let Some(pos) = segs.iter().position(|&s| s == "apps" || s == "packages") {
        if let Some(name) = segs.get(pos + 1) {
            return Some((*name).to_string());
        }
    }
    segs.first().map(|s| (*s).to_string())
}

fn extract_from_module(line: &str) -> Option<String> {
    let from_idx = line.find(" from ")?;
    let tail = &line[from_idx + 6..];
    extract_single_or_double_quoted(tail)
}

fn extract_invoke_command(line: &str) -> Option<String> {
    for pat in ["invoke<", "invoke("] {
        if let Some(idx) = line.find(pat) {
            let tail = &line[idx..];
            let paren = tail.find('(')?;
            let args = &tail[paren + 1..];
            if let Some(cmd) = extract_single_or_double_quoted(args) {
                if !cmd.is_empty() && cmd.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
                    return Some(cmd);
                }
            }
        }
    }
    None
}

fn extract_http_route(line: &str) -> Option<String> {
    for pat in [".get(", ".post(", ".put(", ".delete(", ".patch("] {
        if let Some(idx) = line.find(pat) {
            let after = &line[idx + pat.len()..];
            if let Some(r) = extract_single_or_double_quoted(after) {
                if r.starts_with('/') {
                    return Some(r);
                }
            }
        }
    }
    None
}

fn extract_single_or_double_quoted(s: &str) -> Option<String> {
    let mut chars = s.char_indices();
    let (quote_idx, quote_ch) = chars.find(|(_, c)| *c == '"' || *c == '\'')?;
    let rest = &s[quote_idx + 1..];
    let end = rest.find(quote_ch)?;
    Some(rest[..end].to_string())
}
