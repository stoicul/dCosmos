use dcosmos_core::{EdgeKind, ExtractedEdge, ExtractedFileFacts, ExtractedSymbol};

/// Fast pure-Rust structural extractor for Rust source files and `Cargo.toml`.
pub fn extract_rust(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "rust".to_string(),
        package_or_crate: derive_crate_name(rel_path),
        ..Default::default()
    };

    let mut next_is_tauri_command = false;
    let mut in_enum_name: Option<String> = None;
    let mut prev_enum_variant: Option<String> = None;

    for (idx, raw_line) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with("//") {
            continue;
        }

        if line.starts_with("#[tauri::command") || line.starts_with("#[command") {
            next_is_tauri_command = true;
            continue;
        }

        // Imports: `use foo::bar;` or `mod foo;`
        if let Some(rest) = line.strip_prefix("use ").or_else(|| line.strip_prefix("pub use ")) {
            let target = rest.trim_end_matches(';').trim();
            if !target.is_empty() {
                facts.imports.push(target.to_string());
                if let Some(crate_root) = target.split("::").next() {
                    let clean = crate_root.trim_start_matches("crate").trim();
                    if !clean.is_empty() && clean != "std" && clean != "core" && clean != "self" && clean != "super" {
                        facts.edges.push(ExtractedEdge {
                            target: clean.to_string(),
                            kind: EdgeKind::Imports,
                            label: None,
                            line: line_no,
                        });
                    }
                }
            }
            continue;
        }

        if let Some(rest) = line.strip_prefix("mod ").or_else(|| line.strip_prefix("pub mod ")) {
            if let Some(name) = rest.split([';', '{', ' ']).next() {
                let n = name.trim();
                if !n.is_empty() {
                    facts.imports.push(format!("mod::{n}"));
                }
            }
            continue;
        }

        // Axum / Actix routes
        if let Some(route_path) = extract_route_macro_or_call(line) {
            facts.symbols.push(ExtractedSymbol {
                name: route_path.clone(),
                kind: "route".to_string(),
                is_public: true,
                line: line_no,
                detail: Some("HTTP Route".to_string()),
            });
            facts.edges.push(ExtractedEdge {
                target: route_path,
                kind: EdgeKind::Http,
                label: Some("route".to_string()),
                line: line_no,
            });
        }

        // Public & structural symbols
        let is_pub = line.starts_with("pub ") || line.starts_with("pub(");
        let stripped = strip_pub_prefix(line);

        if let Some(name) = after_keyword(stripped, "struct ") {
            facts.symbols.push(ExtractedSymbol {
                name,
                kind: "struct".to_string(),
                is_public: is_pub,
                line: line_no,
                detail: None,
            });
        } else if let Some(name) = after_keyword(stripped, "trait ") {
            facts.symbols.push(ExtractedSymbol {
                name,
                kind: "trait".to_string(),
                is_public: is_pub,
                line: line_no,
                detail: None,
            });
        } else if let Some(name) = after_keyword(stripped, "enum ") {
            if name.to_ascii_lowercase().contains("state")
                || name.to_ascii_lowercase().contains("status")
                || name.to_ascii_lowercase().contains("phase")
            {
                in_enum_name = Some(name.clone());
                prev_enum_variant = None;
            }
            facts.symbols.push(ExtractedSymbol {
                name,
                kind: "enum".to_string(),
                is_public: is_pub,
                line: line_no,
                detail: None,
            });
        } else if let Some(name) = after_keyword(stripped, "async fn ").or_else(|| after_keyword(stripped, "fn ")) {
            let kind = if next_is_tauri_command { "ipc" } else { "fn" };
            facts.symbols.push(ExtractedSymbol {
                name: name.clone(),
                kind: kind.to_string(),
                is_public: is_pub || next_is_tauri_command,
                line: line_no,
                detail: if next_is_tauri_command {
                    Some("Tauri IPC Command".to_string())
                } else {
                    None
                },
            });
            if next_is_tauri_command {
                facts.edges.push(ExtractedEdge {
                    target: format!("ipc::{name}"),
                    kind: EdgeKind::Ipc,
                    label: Some(name),
                    line: line_no,
                });
            }
            next_is_tauri_command = false;
        } else if let Some(enum_name) = in_enum_name.clone() {
            if line.starts_with('}') {
                in_enum_name = None;
                prev_enum_variant = None;
            } else if !line.starts_with('#') {
                if let Some(variant) = line.split([',', '(', '{', '=']).next().map(str::trim) {
                    if !variant.is_empty() && variant.chars().next().is_some_and(|c| c.is_ascii_uppercase()) {
                        let full = format!("{enum_name}::{variant}");
                        if let Some(prev) = prev_enum_variant.replace(full.clone()) {
                            facts.state_transitions.push((prev, full, Some("next".to_string())));
                        }
                    }
                }
            }
        }

        // Heuristic SQL table reference in Rust strings (e.g., FROM users / INTO sessions)
        if let Some(tbl) = extract_sql_ref_in_string(line) {
            facts.edges.push(ExtractedEdge {
                target: format!("table::{tbl}"),
                kind: EdgeKind::ReadsWrites,
                label: Some("sql".to_string()),
                line: line_no,
            });
        }
    }

    facts
}

pub fn extract_cargo_toml(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "toml".to_string(),
        package_or_crate: derive_crate_name(rel_path),
        ..Default::default()
    };
    let mut in_deps = false;
    for (idx, raw) in content.lines().enumerate() {
        let line = raw.trim();
        if line.starts_with('[') && line.ends_with(']') {
            in_deps = line.contains("dependencies");
            continue;
        }
        if line.starts_with("name =") && facts.package_or_crate.is_none() {
            if let Some(name) = extract_quoted(line) {
                facts.package_or_crate = Some(name);
            }
        }
        if in_deps {
            if let Some((dep, _)) = line.split_once('=') {
                let d = dep.trim().trim_matches('"');
                if !d.is_empty() && !d.starts_with('#') {
                    facts.imports.push(d.to_string());
                    facts.edges.push(ExtractedEdge {
                        target: d.replace('-', "_"),
                        kind: EdgeKind::Imports,
                        label: None,
                        line: (idx + 1) as u32,
                    });
                }
            }
        }
    }
    facts
}

fn derive_crate_name(rel_path: &str) -> Option<String> {
    let segs: Vec<&str> = rel_path.split('/').collect();
    if let Some(pos) = segs.iter().position(|&s| s == "crates") {
        if let Some(name) = segs.get(pos + 1) {
            return Some((*name).to_string());
        }
    }
    segs.first().map(|s| (*s).to_string())
}

fn strip_pub_prefix(line: &str) -> &str {
    if let Some(rest) = line.strip_prefix("pub ") {
        return rest.trim_start();
    }
    if line.starts_with("pub(") {
        if let Some(end) = line.find(')') {
            return line[end + 1..].trim_start();
        }
    }
    line
}

fn after_keyword(line: &str, kw: &str) -> Option<String> {
    let rest = line.strip_prefix(kw)?;
    let ident: String = rest
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if ident.is_empty() {
        None
    } else {
        Some(ident)
    }
}

fn extract_route_macro_or_call(line: &str) -> Option<String> {
    for pat in [".route(", "#[get(", "#[post(", "#[put(", "#[delete("] {
        if let Some(idx) = line.find(pat) {
            let after = &line[idx + pat.len()..];
            if let Some(q) = extract_quoted(after) {
                if q.starts_with('/') {
                    return Some(q);
                }
            }
        }
    }
    None
}

fn extract_sql_ref_in_string(line: &str) -> Option<String> {
    let upper = line.to_ascii_uppercase();
    for kw in ["FROM ", "INTO ", "UPDATE "] {
        if let Some(pos) = upper.find(kw) {
            let tail = &line[pos + kw.len()..];
            let tbl: String = tail
                .trim_start_matches(['`', '"', '\''])
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
            if tbl.len() >= 2 && tbl.chars().all(|c| c.is_ascii_lowercase() || c == '_' || c.is_ascii_digit()) {
                return Some(tbl);
            }
        }
    }
    None
}

fn extract_quoted(s: &str) -> Option<String> {
    let start = s.find('"')?;
    let rest = &s[start + 1..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}
