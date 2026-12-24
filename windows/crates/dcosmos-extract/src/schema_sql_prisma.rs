use dcosmos_core::{
    DiffState, EdgeKind, ErColumnSpec, ExtractedEdge, ExtractedFileFacts, ExtractedSymbol,
    ExtractedTable,
};

pub fn extract_sql(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "sql".to_string(),
        package_or_crate: Some("database".to_string()),
        ..Default::default()
    };

    let mut current: Option<ExtractedTable> = None;
    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if line.is_empty() || line.starts_with("--") {
            continue;
        }
        let upper = line.to_ascii_uppercase();
        if upper.starts_with("CREATE TABLE") {
            let after = line
                .split_whitespace()
                .filter(|w| {
                    let wu = w.to_ascii_uppercase();
                    wu != "CREATE" && wu != "TABLE" && wu != "IF" && wu != "NOT" && wu != "EXISTS"
                })
                .next()
                .unwrap_or("table");
            let name = after
                .trim_matches(['`', '"', '\'', '(', ';'])
                .split('(')
                .next()
                .unwrap_or("table")
                .to_string();
            facts.symbols.push(ExtractedSymbol {
                name: name.clone(),
                kind: "table".to_string(),
                is_public: true,
                line: line_no,
                detail: Some("SQL Table".to_string()),
            });
            current = Some(ExtractedTable {
                name,
                columns: Vec::new(),
                foreign_keys: Vec::new(),
                line: line_no,
            });
            continue;
        }

        if let Some(table) = current.as_mut() {
            if line.starts_with(");") || line == ")" {
                let done = current.take().unwrap();
                for fk in &done.foreign_keys {
                    facts.edges.push(ExtractedEdge {
                        target: format!("table::{fk}"),
                        kind: EdgeKind::ForeignKey,
                        label: Some("fk".to_string()),
                        line: done.line,
                    });
                }
                facts.tables.push(done);
                continue;
            }
            if let Some(ref_pos) = upper.find("REFERENCES ") {
                let tail = &line[ref_pos + 11..];
                let ref_tbl: String = tail
                    .trim_start_matches(['`', '"'])
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                    .collect();
                if !ref_tbl.is_empty() && !table.foreign_keys.contains(&ref_tbl) {
                    table.foreign_keys.push(ref_tbl);
                }
            }
            let parts: Vec<&str> = line.trim_end_matches(',').split_whitespace().collect();
            if parts.len() >= 2 {
                let col_name = parts[0].trim_matches(['`', '"']);
                let cu = col_name.to_ascii_uppercase();
                if !matches!(cu.as_str(), "PRIMARY" | "FOREIGN" | "UNIQUE" | "CONSTRAINT" | "CHECK" | "INDEX") {
                    table.columns.push(ErColumnSpec {
                        name: col_name.to_string(),
                        col_type: parts[1].trim_matches([',', ';']).to_string(),
                        is_primary: upper.contains("PRIMARY KEY"),
                        is_foreign_key: upper.contains("REFERENCES "),
                        nullable: !upper.contains("NOT NULL") && !upper.contains("PRIMARY KEY"),
                        diff_state: DiffState::Unchanged,
                    });
                }
            }
        }
    }
    if let Some(done) = current.take() {
        facts.tables.push(done);
    }
    facts
}

pub fn extract_prisma(rel_path: &str, content: &str) -> ExtractedFileFacts {
    let mut facts = ExtractedFileFacts {
        rel_path: rel_path.to_string(),
        language: "prisma".to_string(),
        package_or_crate: Some("database".to_string()),
        ..Default::default()
    };

    let mut current: Option<ExtractedTable> = None;
    for (idx, raw) in content.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = raw.trim();
        if line.is_empty() || line.starts_with("//") {
            continue;
        }
        if let Some(rest) = line.strip_prefix("model ") {
            let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if !name.is_empty() {
                facts.symbols.push(ExtractedSymbol {
                    name: name.clone(),
                    kind: "table".to_string(),
                    is_public: true,
                    line: line_no,
                    detail: Some("Prisma Model".to_string()),
                });
                current = Some(ExtractedTable {
                    name,
                    columns: Vec::new(),
                    foreign_keys: Vec::new(),
                    line: line_no,
                });
            }
            continue;
        }
        if let Some(table) = current.as_mut() {
            if line.starts_with('}') {
                let done = current.take().unwrap();
                for fk in &done.foreign_keys {
                    facts.edges.push(ExtractedEdge {
                        target: format!("table::{fk}"),
                        kind: EdgeKind::ForeignKey,
                        label: Some("relation".to_string()),
                        line: done.line,
                    });
                }
                facts.tables.push(done);
                continue;
            }
            if line.starts_with("@@") {
                continue;
            }
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() >= 2 {
                let raw_type = parts[1];
                let nullable = raw_type.ends_with('?');
                let clean_type = raw_type.trim_end_matches(['?', '[', ']']);
                let is_rel = line.contains("@relation");
                if is_rel && !table.foreign_keys.contains(&clean_type.to_string()) {
                    table.foreign_keys.push(clean_type.to_string());
                }
                table.columns.push(ErColumnSpec {
                    name: parts[0].to_string(),
                    col_type: clean_type.to_string(),
                    is_primary: line.contains("@id"),
                    is_foreign_key: is_rel,
                    nullable,
                    diff_state: DiffState::Unchanged,
                });
            }
        }
    }
    facts
}
