use dcosmos_core::{EdgeKind, ExtractedEdge, ExtractedFileFacts, ExtractedSymbol};

pub fn extract_python(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "python".to_string(),
        package_or_crate: rel_path.split('/').next().map(|s| s.to_string()),
        ..Default::default()
    };
    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(rest) = line.strip_prefix("from ") {
            if let Some(mod_name) = rest.split_whitespace().next() {
                facts.imports.push(mod_name.to_string());
                facts.edges.push(ExtractedEdge {
                    target: mod_name.to_string(),
                    kind: EdgeKind::Imports,
                    label: None,
                    line: line_no,
                });
            }
        } else if let Some(rest) = line.strip_prefix("import ") {
            if let Some(mod_name) = rest.split([',', ' ']).next() {
                let m = mod_name.trim();
                if !m.is_empty() {
                    facts.imports.push(m.to_string());
                }
            }
        } else if let Some(rest) = line.strip_prefix("class ") {
            let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if !name.is_empty() {
                facts.symbols.push(ExtractedSymbol {
                    name,
                    kind: "class".to_string(),
                    is_public: true,
                    line: line_no,
                    detail: None,
                });
            }
        } else if let Some(rest) = line.strip_prefix("async def ").or_else(|| line.strip_prefix("def ")) {
            let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if !name.is_empty() {
                facts.symbols.push(ExtractedSymbol {
                    name: name.clone(),
                    kind: "fn".to_string(),
                    is_public: !name.starts_with('_'),
                    line: line_no,
                    detail: None,
                });
            }
        } else if line.starts_with("@app.") || line.starts_with("@router.") {
            if let Some(start) = line.find(['"', '\'']) {
                let q = line.as_bytes()[start] as char;
                if let Some(end) = line[start + 1..].find(q) {
                    let route = line[start + 1..start + 1 + end].to_string();
                    if route.starts_with('/') {
                        facts.symbols.push(ExtractedSymbol {
                            name: route.clone(),
                            kind: "route".to_string(),
                            is_public: true,
                            line: line_no,
                            detail: Some("Python Route".to_string()),
                        });
                    }
                }
            }
        }
    }
    facts
}

pub fn extract_go(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "go".to_string(),
        package_or_crate: rel_path.split('/').next().map(|s| s.to_string()),
        ..Default::default()
    };
    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("func ") {
            let cleaned = if rest.starts_with('(') {
                rest.find(')').map(|i| rest[i + 1..].trim_start()).unwrap_or(rest)
            } else {
                rest
            };
            let name: String = cleaned.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if !name.is_empty() {
                let is_pub = name.chars().next().is_some_and(|c| c.is_ascii_uppercase());
                facts.symbols.push(ExtractedSymbol {
                    name,
                    kind: "fn".to_string(),
                    is_public: is_pub,
                    line: line_no,
                    detail: None,
                });
            }
        } else if let Some(rest) = line.strip_prefix("type ") {
            let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if !name.is_empty() {
                let kind = if rest.contains("interface") { "interface" } else { "struct" };
                facts.symbols.push(ExtractedSymbol {
                    name: name.clone(),
                    kind: kind.to_string(),
                    is_public: name.chars().next().is_some_and(|c| c.is_ascii_uppercase()),
                    line: line_no,
                    detail: None,
                });
            }
        }
    }
    facts
}

pub fn extract_swift(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "swift".to_string(),
        package_or_crate: rel_path.split('/').nth(2).or_else(|| rel_path.split('/').next()).map(|s| s.to_string()),
        ..Default::default()
    };
    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("import ") {
            let m = rest.trim();
            if !m.is_empty() {
                facts.imports.push(m.to_string());
                facts.edges.push(ExtractedEdge {
                    target: m.to_string(),
                    kind: EdgeKind::Imports,
                    label: None,
                    line: line_no,
                });
            }
            continue;
        }
        let is_pub = line.starts_with("public ") || line.starts_with("open ");
        let body = line
            .strip_prefix("public ")
            .or_else(|| line.strip_prefix("open "))
            .or_else(|| line.strip_prefix("final "))
            .unwrap_or(line);
        for (kw, kind) in [
            ("struct ", "struct"),
            ("class ", "class"),
            ("protocol ", "trait"),
            ("enum ", "enum"),
            ("func ", "fn"),
        ] {
            if let Some(after) = body.strip_prefix(kw) {
                let name: String = after.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
                if !name.is_empty() {
                    facts.symbols.push(ExtractedSymbol {
                        name,
                        kind: kind.to_string(),
                        is_public: is_pub || !line.starts_with("private "),
                        line: line_no,
                        detail: None,
                    });
                    break;
                }
            }
        }
    }
    facts
}
