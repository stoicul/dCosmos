use dcosmos_cache::SymbolCache;
use dcosmos_core::{slug_id, ExtractedFileFacts, SystemSearchHit};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use crate::extract_element_internals;

/// Scores `query` against `candidate` using case-insensitive exact, prefix, word-boundary,
/// camelCase/snake_case token, and substring matching.
fn score_match(query_low: &str, candidate: &str) -> u32 {
    if query_low.is_empty() {
        return 0;
    }
    let low = candidate.to_ascii_lowercase();
    if low == query_low {
        return 100;
    }
    if low.starts_with(query_low) {
        return 75;
    }
    // Check word-boundary tokens split on non-alphanumeric separators
    for tok in low.split(|c: char| !c.is_ascii_alphanumeric()) {
        if tok == query_low {
            return 65;
        }
        if tok.starts_with(query_low) {
            return 55;
        }
    }
    if low.contains(query_low) {
        return 30;
    }
    0
}

/// Fast pure-Rust system omni-search across warm `SymbolCache`, discovered handlers & runtime
/// bindings, `docs/architecture.md` nodes, and `.dcosmos/notes/*.md` screen memories.
pub fn search_system_index(
    repo_root: &Path,
    element_name: &str,
    facts: &[ExtractedFileFacts],
    query: &str,
    kind_filter: Option<&str>,
    limit: usize,
) -> Vec<SystemSearchHit> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let want_kind = kind_filter
        .map(|k| k.trim().to_ascii_lowercase())
        .filter(|k| !k.is_empty() && k != "all");
    let repo_str = repo_root.to_string_lossy().to_string();
    let max_hits = limit.clamp(1, 100);

    let mut hits: Vec<SystemSearchHit> = Vec::new();
    let mut seen_ids = BTreeSet::new();

    // 1. Element internals (zone, runtime handlers, manifest/env bindings)
    let internals = extract_element_internals(repo_root, element_name, None);
    let zone_str = internals
        .zone
        .map(|z| z.as_str().to_string())
        .unwrap_or_else(|| "local".to_string());

    let svc_score = score_match(&q, element_name)
        .max(score_match(&q, &internals.runtime_kind));
    if svc_score > 0 && want_kind.as_deref().is_none_or(|k| k == "service") {
        let id = slug_id(&format!("svc_{element_name}"));
        if seen_ids.insert(id.clone()) {
            hits.push(SystemSearchHit {
                id,
                kind: "service".to_string(),
                title: element_name.to_string(),
                subtitle: format!("{} · {}", internals.runtime_kind, zone_str.to_uppercase()),
                repo_path: repo_str.clone(),
                element_name: element_name.to_string(),
                zone: zone_str.clone(),
                handler_id: None,
                file_path: None,
                line: None,
                score: svc_score + 10,
            });
        }
    }

    if want_kind.as_deref().is_none_or(|k| k == "handler") {
        for h in &internals.handlers {
            let s = score_match(&q, &h.name)
                .max(score_match(&q, &h.trigger_kind))
                .max(score_match(&q, &h.file_path));
            if s > 0 {
                let id = slug_id(&format!("hdl_{}", h.id));
                if seen_ids.insert(id.clone()) {
                    hits.push(SystemSearchHit {
                        id,
                        kind: "handler".to_string(),
                        title: format!("{}()", h.name),
                        subtitle: format!("{} · {}:{}", h.trigger_kind, h.file_path, h.line_start),
                        repo_path: repo_str.clone(),
                        element_name: element_name.to_string(),
                        zone: zone_str.clone(),
                        handler_id: Some(h.id.clone()),
                        file_path: Some(h.file_path.clone()),
                        line: Some(h.line_start),
                        score: s + 8,
                    });
                }
            }
        }
    }

    if want_kind.as_deref().is_none_or(|k| k == "binding") {
        for b in &internals.bindings {
            let s = score_match(&q, &b.name)
                .max(score_match(&q, &b.kind))
                .max(score_match(&q, &b.detail));
            if s > 0 {
                let id = slug_id(&format!("bnd_{element_name}_{}", b.name));
                if seen_ids.insert(id.clone()) {
                    hits.push(SystemSearchHit {
                        id,
                        kind: "binding".to_string(),
                        title: b.name.clone(),
                        subtitle: format!("{} · {}", b.kind.to_uppercase(), b.detail),
                        repo_path: repo_str.clone(),
                        element_name: element_name.to_string(),
                        zone: zone_str.clone(),
                        handler_id: None,
                        file_path: b.source_path.clone(),
                        line: None,
                        score: s + 6,
                    });
                }
            }
        }
    }

    // 2. Cached extracted symbols & tables (zero disk re-read)
    for f in facts {
        if want_kind.as_deref().is_none_or(|k| k == "table") {
            for t in &f.tables {
                let s = score_match(&q, &t.name);
                if s > 0 {
                    let id = slug_id(&format!("tbl_{}_{}", f.rel_path, t.name));
                    if seen_ids.insert(id.clone()) {
                        hits.push(SystemSearchHit {
                            id,
                            kind: "table".to_string(),
                            title: t.name.clone(),
                            subtitle: format!("table · {} cols · {}", t.columns.len(), f.rel_path),
                            repo_path: repo_str.clone(),
                            element_name: element_name.to_string(),
                            zone: "cloud".to_string(),
                            handler_id: None,
                            file_path: Some(f.rel_path.clone()),
                            line: Some(t.line),
                            score: s + 5,
                        });
                    }
                }
            }
        }
        if want_kind.as_deref().is_none_or(|k| k == "symbol") {
            for sym in &f.symbols {
                let s = score_match(&q, &sym.name);
                if s > 0 {
                    let id = slug_id(&format!("sym_{}_{}_{}", f.rel_path, sym.name, sym.line));
                    if seen_ids.insert(id.clone()) {
                        hits.push(SystemSearchHit {
                            id,
                            kind: "symbol".to_string(),
                            title: sym.name.clone(),
                            subtitle: format!("{} · {}:{}", sym.kind, f.rel_path, sym.line),
                            repo_path: repo_str.clone(),
                            element_name: element_name.to_string(),
                            zone: zone_str.clone(),
                            handler_id: if matches!(sym.kind.as_str(), "fn" | "ipc" | "route") {
                                Some(format!("{}::{}::{}", f.rel_path, sym.name, sym.line))
                            } else {
                                None
                            },
                            file_path: Some(f.rel_path.clone()),
                            line: Some(sym.line),
                            score: s,
                        });
                    }
                }
            }
        }
    }

    // 3. Screen Memory Notes (`.dcosmos/notes/*.md`)
    if want_kind.as_deref().is_none_or(|k| k == "note") {
        let notes_dir = repo_root.join(".dcosmos").join("notes");
        if let Ok(entries) = fs::read_dir(&notes_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|e| e.to_str()) != Some("md") {
                    continue;
                }
                let Ok(raw) = fs::read_to_string(&p) else {
                    continue;
                };
                let fname = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("note.md");
                let rel = format!(".dcosmos/notes/{fname}");
                let mut title = fname.trim_end_matches(".md").to_string();
                let mut mode = "summary".to_string();
                for line in raw.lines().take(12) {
                    if let Some((k, v)) = line.split_once(':') {
                        let val = v.trim().trim_matches('"').trim_matches('\'');
                        match k.trim() {
                            "title" => title = val.to_string(),
                            "mode" => mode = val.to_string(),
                            _ => {}
                        }
                    }
                }
                let title_score = score_match(&q, &title);
                let body_score = if raw.to_ascii_lowercase().contains(&q) {
                    15
                } else {
                    0
                };
                let best = title_score.max(body_score);
                if best > 0 {
                    let id = slug_id(&format!("note_{fname}"));
                    if seen_ids.insert(id.clone()) {
                        hits.push(SystemSearchHit {
                            id,
                            kind: "note".to_string(),
                            title,
                            subtitle: format!("memory ({mode}) · {rel}"),
                            repo_path: repo_str.clone(),
                            element_name: element_name.to_string(),
                            zone: zone_str.clone(),
                            handler_id: None,
                            file_path: Some(rel),
                            line: None,
                            score: best,
                        });
                    }
                }
            }
        }
    }

    hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
    hits.truncate(max_hits);
    hits
}

/// Convenience helper loading the warm `SymbolCache` for a repository (no full re-walk).
pub fn search_repo_cached(
    repo_root: &Path,
    query: &str,
    kind_filter: Option<&str>,
    limit: usize,
) -> Vec<SystemSearchHit> {
    let cache = SymbolCache::load(repo_root);
    let facts = cache.all_facts();
    let el_name = repo_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project");
    search_system_index(repo_root, el_name, &facts, query, kind_filter, limit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn searches_handlers_bindings_and_memory_notes_fast() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("dcosmos_search_test_{stamp}"));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::create_dir_all(dir.join(".dcosmos/notes")).unwrap();

        fs::write(
            dir.join("wrangler.toml"),
            "name = \"cloudflare-email-worker\"\n[[kv_namespaces]]\nbinding = \"ALLOWLIST_KV\"\nid = \"123\"\n",
        )
        .unwrap();
        fs::write(
            dir.join("src/index.ts"),
            "export default {\n  async email(message: any, env: any) {\n    return env.ALLOWLIST_KV.get(message.from);\n  }\n};\n",
        )
        .unwrap();
        fs::write(
            dir.join(".dcosmos/notes/email-summary.md"),
            "---\ntitle: \"Email Allowlist Gate\"\nmode: \"summary\"\n---\nChecks ALLOWLIST_KV before forwarding.\n",
        )
        .unwrap();

        let kv_hits = search_system_index(&dir, "cloudflare-email-worker", &[], "ALLOWLIST_KV", None, 10);
        assert!(kv_hits.iter().any(|h| h.kind == "binding" && h.title == "ALLOWLIST_KV" && h.zone == "edge"));
        assert!(kv_hits.iter().any(|h| h.kind == "note" && h.title == "Email Allowlist Gate"));

        let hdl_hits = search_system_index(&dir, "cloudflare-email-worker", &[], "email", Some("handler"), 10);
        assert!(hdl_hits.iter().any(|h| h.kind == "handler" && h.title == "email()"));

        let _ = fs::remove_dir_all(&dir);
    }
}
