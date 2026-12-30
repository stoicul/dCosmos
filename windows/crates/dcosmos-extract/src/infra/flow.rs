//! Reads how data moves through the code: which file calls which endpoint, which files import each
//! other and which tables they read or write. Calls are matched to endpoints by method and path, so a
//! screen in one project is linked to the exact handler in another.

use super::code::is_code;
use super::units::{find_units, single_unit};
use super::{relevant_files, repo_root_of};
use dcosmos_core::{DataFlow, FlowArea, FlowCall, FlowEndpoint, FlowFile, FlowProject, FlowTableUse};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Stands for a value that is only known at run time.
const VAR: char = '\u{1}';
const VERBS: [&str; 5] = ["get", "post", "put", "patch", "delete"];

struct Text {
    file: u32,
    path: PathBuf,
    text: String,
}

pub fn scan_data_flow(project_paths: &[PathBuf]) -> DataFlow {
    let projects: Vec<PathBuf> = project_paths.iter().filter(|p| p.is_dir()).cloned().collect();
    let mut roots: Vec<PathBuf> = Vec::new();
    for r in projects.iter().map(|p| repo_root_of(p)) {
        if !roots.contains(&r) {
            roots.push(r);
        }
    }
    let all = roots.clone();
    roots.retain(|r| !all.iter().any(|o| o != r && r.starts_with(o)));

    let mut flow = DataFlow::default();
    let mut by_root = Vec::new();
    for root in &roots {
        let (files, cut) = relevant_files(root);
        flow.truncated |= cut;
        by_root.push(files);
    }

    let mut dirs: Vec<PathBuf> = Vec::new();
    for u in find_units(&projects, &roots, &by_root) {
        flow.projects.push(FlowProject {
            name: u.info.name.clone(),
            path: slashes(&u.dir),
            kind: u.info.kind.clone(),
            runtime: u.info.runtime.clone(),
        });
        dirs.push(u.dir);
    }

    let mut areas: HashMap<(u32, String), u32> = HashMap::new();
    let mut texts: Vec<Text> = Vec::new();
    let mut tables: BTreeSet<String> = BTreeSet::new();
    for (root, files) in roots.iter().zip(&by_root) {
        for path in files {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            if !is_code(&name) {
                continue;
            }
            let Some(project) = owner(path, root, &mut dirs, &mut flow.projects) else { continue };
            let Ok(bytes) = fs::read(path) else { continue };
            let mut text = String::from_utf8_lossy(&bytes).into_owned();
            if name.ends_with(".rs") {
                if let Some(at) = text.find("#[cfg(test)]") {
                    text.truncate(at);
                }
            }
            if name.ends_with(".sql") {
                tables.extend(created_tables(&text));
            }
            let rel = slashes(path.strip_prefix(&dirs[project as usize]).unwrap_or(path));
            let is_library = flow.projects[project as usize].kind == "library";
            let area = if is_library { flow.projects[project as usize].name.clone() } else { area_name(&rel) };
            let area = *areas.entry((project, area.clone())).or_insert_with(|| {
                flow.areas.push(FlowArea { project, name: area });
                flow.areas.len() as u32 - 1
            });
            let file = flow.files.len() as u32;
            flow.files.push(FlowFile { path: slashes(path), area });
            texts.push(Text { file, path: path.clone(), text });
        }
    }

    read_imports(&mut flow, &texts, &dirs);
    for t in &texts {
        let rel = slashes(t.path.strip_prefix(&dirs[flow.areas[flow.files[t.file as usize].area as usize].project as usize]).unwrap_or(&t.path));
        let is_real = |e: &FlowEndpoint| !e.path.is_empty() && (e.method == "IPC" || e.path.starts_with('/')) && !e.path.contains([',', ' ']);
        flow.endpoints.extend(read_endpoints(t.file, &rel, &t.text).into_iter().filter(is_real));
    }
    read_calls(&mut flow, &texts);
    read_tables(&mut flow, &texts, tables);
    flow
}

fn slashes(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    s.strip_prefix("//?/").map(str::to_string).unwrap_or(s)
}

/// The project a file belongs to. Packages beside the projects are added when a file of them is seen.
fn owner(path: &Path, root: &Path, dirs: &mut Vec<PathBuf>, projects: &mut Vec<FlowProject>) -> Option<u32> {
    let known = dirs.iter().enumerate().filter(|(_, d)| path.starts_with(d)).max_by_key(|(_, d)| d.components().count());
    if let Some((i, _)) = known {
        return Some(i as u32);
    }
    let dir = path
        .ancestors()
        .skip(1)
        .take_while(|a| *a != root && a.starts_with(root))
        .find(|a| a.join("package.json").is_file() || a.join("Cargo.toml").is_file())?;
    let unit = single_unit(dir).pop()?;
    if unit.info.kind != "library" {
        // An app that is not part of the workspace.
        return None;
    }
    projects.push(FlowProject { name: unit.info.name, path: slashes(dir), kind: unit.info.kind, runtime: unit.info.runtime });
    dirs.push(dir.to_path_buf());
    Some(dirs.len() as u32 - 1)
}

/// `src/app/assets/utilities/page.tsx` is part of `assets`, `src/modules/billing/x.ts` of `billing`.
fn area_name(rel: &str) -> String {
    const HOLDERS: [&str; 30] = [
        "src", "app", "apps", "lib", "libs", "modules", "features", "packages", "crates", "internal", "pkg", "cmd", "source", "sources",
        "services", "components", "hooks", "utils", "screens", "pages", "views", "routes", "routers", "controllers", "handlers", "stores",
        "server", "client", "main", "route",
    ];
    let mut parts: Vec<&str> = rel.split('/').collect();
    let file = parts.pop().unwrap_or(rel);
    let named: Vec<&str> = parts
        .into_iter()
        .filter(|p| !HOLDERS.contains(&p.to_lowercase().as_str()) && !p.starts_with(['(', '[', '@', '_']))
        .collect();
    match named.as_slice() {
        [first, second, ..] if *first == "api" => format!("api/{second}"),
        [first, ..] => first.to_string(),
        [] => {
            let stem = file.split('.').next().unwrap_or(file);
            if matches!(stem, "page" | "index" | "layout") { "home".into() } else { stem.to_string() }
        }
    }
}

// --- Imports -------------------------------------------------------------------------------------

fn read_imports(flow: &mut DataFlow, texts: &[Text], dirs: &[PathBuf]) {
    let by_path: HashMap<&Path, u32> = texts.iter().map(|t| (t.path.as_path(), t.file)).collect();
    let mut packages: Vec<(String, u32)> = Vec::new();
    for dir in dirs {
        let Ok(raw) = fs::read_to_string(dir.join("package.json")) else { continue };
        let name = serde_json::from_str::<serde_json::Value>(&raw).ok().and_then(|v| v["name"].as_str().map(str::to_string));
        let entry = ["src/index.ts", "src/index.tsx", "index.ts", "src/index.js", "index.js"].iter().find_map(|f| by_path.get(dir.join(f).as_path()));
        if let (Some(name), Some(entry)) = (name, entry) {
            packages.push((name, *entry));
        }
    }
    let find = |base: PathBuf| -> Option<u32> {
        let base = tidy(&base);
        let text = base.to_string_lossy().to_string();
        // TypeScript sources are imported with the name of the compiled file.
        let stem = [".js", ".jsx", ".mjs"].iter().find_map(|e| text.strip_suffix(e)).unwrap_or(&text).to_string();
        let names = std::iter::once(text.clone())
            .chain([".ts", ".tsx", ".js", ".jsx", ".mjs"].iter().map(|e| format!("{stem}{e}")))
            .chain(["index.ts", "index.tsx", "index.js"].iter().map(|e| base.join(e).to_string_lossy().to_string()));
        names.into_iter().find_map(|n| by_path.get(Path::new(&n)).copied())
    };
    let mut imports = BTreeSet::new();
    for t in texts {
        let name = t.path.to_string_lossy();
        if ![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].iter().any(|e| name.ends_with(e)) {
            continue;
        }
        let dir = &dirs[flow.areas[flow.files[t.file as usize].area as usize].project as usize];
        for lit in literals(&t.text, &name) {
            let before = t.text[..lit.start].trim_end();
            let is_import = [" from", "}from", "import", "import(", "require("].iter().any(|k| before.ends_with(k)) || before.ends_with("\nfrom");
            if !is_import {
                continue;
            }
            let to = if lit.text.starts_with('.') {
                t.path.parent().and_then(|d| find(d.join(&lit.text)))
            } else if let Some(rest) = lit.text.strip_prefix("@/").or_else(|| lit.text.strip_prefix("~/")) {
                find(dir.join("src").join(rest)).or_else(|| find(dir.join(rest)))
            } else {
                packages.iter().find(|(n, _)| lit.text == *n || lit.text.starts_with(&format!("{n}/"))).map(|p| p.1)
            };
            if let Some(to) = to.filter(|to| *to != t.file) {
                imports.insert((t.file, to));
            }
        }
    }
    flow.imports = imports.into_iter().collect();
}

/// Resolves `.` and `..` without asking the file system.
fn tidy(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            c => out.push(c),
        }
    }
    out
}

// --- Strings in code -----------------------------------------------------------------------------

struct Literal {
    /// Position of the opening quote and the position after the closing one.
    start: usize,
    end: usize,
    /// The content; every inserted value is `VAR`.
    text: String,
    /// The inserted expressions, in order.
    vars: Vec<String>,
}

/// All string literals outside comments.
fn literals(text: &str, name: &str) -> Vec<Literal> {
    let b = text.as_bytes();
    let has = |exts: &[&str]| exts.iter().any(|e| name.ends_with(e));
    let is_python = has(&[".py"]);
    let is_swift = has(&[".swift"]);
    let quotes: &[u8] = if has(&[".rs", ".swift"]) { b"\"" } else if has(&[".go"]) { b"\"`" } else if is_python { b"\"'" } else { b"\"'`" };
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        if is_python && c == b'#' || !is_python && c == b'/' && b.get(i + 1) == Some(&b'/') {
            while i < b.len() && b[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if !is_python && c == b'/' && b.get(i + 1) == Some(&b'*') {
            i = text[i + 2..].find("*/").map_or(b.len(), |e| i + 2 + e + 2);
            continue;
        }
        if !quotes.contains(&c) {
            i += 1;
            continue;
        }
        let start = i;
        let takes_values = c == b'`' && !name.ends_with(".go");
        let is_format = is_python && start > 0 && matches!(b[start - 1], b'f' | b'F');
        let (mut bytes, mut vars, mut closed) = (Vec::new(), Vec::new(), false);
        i += 1;
        while i < b.len() {
            let open = if takes_values && b[i] == b'$' && b.get(i + 1) == Some(&b'{') {
                Some((2, b'{', b'}'))
            } else if is_format && b[i] == b'{' {
                Some((1, b'{', b'}'))
            } else if is_swift && b[i] == b'\\' && b.get(i + 1) == Some(&b'(') {
                Some((2, b'(', b')'))
            } else {
                None
            };
            if let Some((skip, up, down)) = open {
                let from = i + skip;
                let mut depth = 1;
                i = from;
                while i < b.len() && depth > 0 {
                    depth += (b[i] == up) as i32 - (b[i] == down) as i32;
                    i += 1;
                }
                vars.push(String::from_utf8_lossy(&b[from..i.saturating_sub(1).max(from)]).trim().to_string());
                bytes.push(VAR as u8);
                continue;
            }
            if b[i] == b'\\' {
                i += 2;
                continue;
            }
            if b[i] == c {
                closed = true;
                i += 1;
                break;
            }
            if b[i] == b'\n' && c != b'`' {
                break;
            }
            bytes.push(b[i]);
            i += 1;
        }
        if closed {
            out.push(Literal { start, end: i, text: String::from_utf8_lossy(&bytes).into_owned(), vars });
        }
        // An apostrophe in markup is not a string: go on right after it.
        if !closed && c != b'`' {
            i = start + 1;
        }
    }
    out
}

fn line_at(text: &str, at: usize) -> u32 {
    text.as_bytes()[..at].iter().filter(|b| **b == b'\n').count() as u32 + 1
}

fn last_word(s: &str) -> &str {
    let from = s.char_indices().rev().take_while(|(_, c)| c.is_alphanumeric() || *c == '_' || *c == '$').last().map_or(s.len(), |(i, _)| i);
    &s[from..]
}

fn first_word(s: &str) -> &str {
    let to = s.find(|c: char| !(c.is_alphanumeric() || c == '_')).unwrap_or(s.len());
    &s[..to]
}

// --- Endpoints -----------------------------------------------------------------------------------

/// The path given to a decorator or a routing function whose `(` is at `open`.
fn path_argument(text: &str, open: usize) -> Option<String> {
    let rest = text.get(open + 1..)?;
    let arg = rest.trim_start();
    if arg.starts_with(')') {
        return Some(String::new());
    }
    let arg = match arg.chars().next()? {
        '{' => {
            let inner = &arg[..arg.find('}')?];
            inner[inner.find("path:")? + 5..].trim_start()
        }
        '[' => arg[1..].trim_start(),
        _ => arg,
    };
    let quote = arg.chars().next().filter(|c| "\"'`".contains(*c))?;
    let inner = &arg[1..];
    Some(inner[..inner.find(quote)?].to_string())
}

fn join(prefix: &str, path: &str) -> String {
    let parts = prefix.split('/').chain(path.split('/')).filter(|s| !s.is_empty());
    format!("/{}", parts.collect::<Vec<_>>().join("/"))
}

fn read_endpoints(file: u32, rel: &str, text: &str) -> Vec<FlowEndpoint> {
    let mut out: Vec<FlowEndpoint> = Vec::new();
    let mut add = |at: usize, method: &str, path: String, handler: &str| {
        out.push(FlowEndpoint { file, line: line_at(text, at), method: method.to_uppercase(), path, handler: handler.to_string() });
    };
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let is_js = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].iter().any(|e| name.ends_with(e));

    if is_js && text.contains("@Controller(") {
        let mut prefix = String::new();
        for (at, _) in text.match_indices('@') {
            let word = first_word(&text[at + 1..]);
            let open = at + 1 + word.len();
            if text.as_bytes().get(open) != Some(&b'(') {
                continue;
            }
            if word == "Controller" {
                prefix = path_argument(text, open).unwrap_or_default();
            } else if VERBS.contains(&word.to_lowercase().as_str()) || word == "All" {
                let Some(path) = path_argument(text, open) else { continue };
                let method = if word == "All" { "ANY" } else { word };
                add(at, method, join(&prefix, &path), method_name(&text[open..]));
            }
        }
        return out;
    }

    let folders: Vec<&str> = rel.split('/').collect();
    let is_route_file = matches!(name, "route.ts" | "route.js" | "route.tsx");
    let pages_api = folders.windows(2).position(|w| w == ["pages", "api"]);
    if let Some(from) = folders.iter().position(|f| *f == "app").filter(|_| is_route_file).or(pages_api) {
        let mut parts: Vec<&str> = folders[from + 1..].to_vec();
        let last = parts.pop().unwrap_or_default();
        let stem = last.split('.').next().unwrap_or_default();
        if pages_api.is_some() && stem != "index" {
            parts.push(stem);
        }
        let path = join("", &parts.into_iter().filter(|p| !p.starts_with('(')).collect::<Vec<_>>().join("/"));
        if pages_api.is_some() {
            add(0, "ANY", path, "handler");
        } else {
            for verb in VERBS.map(str::to_uppercase) {
                let found = [format!("function {verb}("), format!("const {verb} "), format!("as {verb}"), format!("const {verb}:")];
                if let Some(at) = found.iter().find_map(|f| text.find(f.as_str())) {
                    add(at, &verb, path.clone(), &verb);
                }
            }
        }
        return out;
    }

    if is_js {
        let is_server = ["express", "hono", "fastify", "koa-router", "@koa/router", "itty-router", "elysia"]
            .iter()
            .any(|m| [format!("'{m}'"), format!("\"{m}\"")].iter().any(|q| text.contains(q.as_str())));
        if is_server {
            for verb in VERBS.iter().chain(&["all"]) {
                for (at, _) in text.match_indices(&format!(".{verb}(")) {
                    let owner = last_word(&text[..at]).to_lowercase();
                    let is_router = ["app", "router", "routes", "server", "fastify", "hono", "api"].iter().any(|r| owner.ends_with(r)) || owner.is_empty();
                    if let Some(path) = path_argument(text, at + 1 + verb.len()).filter(|p| is_router && p.starts_with('/')) {
                        add(at, if *verb == "all" { "ANY" } else { verb }, path, "");
                    }
                }
            }
        }
    } else if name.ends_with(".py") {
        let prefix = text.find("APIRouter(").and_then(|at| {
            let args = &text[at..at + text[at..].find(')')?];
            super::text::quoted_after(args, args.find("prefix")?)
        });
        for verb in VERBS.iter().chain(&["route"]) {
            for (at, _) in text.match_indices(&format!(".{verb}(")) {
                let line = &text[text[..at].rfind('\n').map_or(0, |n| n + 1)..at];
                let Some(path) = path_argument(text, at + 1 + verb.len()).filter(|_| line.trim_start().starts_with('@')) else { continue };
                let handler = text[at..].find("def ").map_or("", |d| first_word(&text[at + d + 4..]));
                add(at, if *verb == "route" { "ANY" } else { verb }, join(prefix.as_deref().unwrap_or(""), &path), handler);
            }
        }
    } else if name.ends_with(".rs") {
        for (at, m) in text.match_indices(".route(") {
            let Some(path) = path_argument(text, at + m.len() - 1) else { continue };
            let statement = &text[at..at + text[at + 1..].find(".route(").map_or(text.len() - at, |n| n + 1).min(text.len() - at)];
            for verb in VERBS {
                if let Some(v) = statement.find(&format!("{verb}(")) {
                    let handler = statement[v + verb.len() + 1..].split([')', ',']).next().unwrap_or_default();
                    add(at, verb, path.clone(), handler.rsplit("::").next().unwrap_or_default());
                }
            }
        }
        for (at, m) in text.match_indices("#[tauri::command") {
            if let Some(f) = text[at + m.len()..].find("fn ") {
                let handler = first_word(&text[at + m.len() + f + 3..]);
                add(at, "IPC", handler.to_string(), handler);
            }
        }
    } else if name.ends_with(".go") {
        for verb in ["GET", "POST", "PUT", "PATCH", "DELETE", "Get", "Post", "Put", "Patch", "Delete", "HandleFunc", "Handle"] {
            for (at, _) in text.match_indices(&format!(".{verb}(\"")) {
                let Some(path) = path_argument(text, at + 1 + verb.len()) else { continue };
                // Go 1.22 patterns carry the method: `GET /orders/{id}`.
                let (method, path) = match path.split_once(' ') {
                    Some((m, p)) => (m.to_string(), p.to_string()),
                    None => (if verb.starts_with("Handle") { "ANY".to_string() } else { verb.to_string() }, path),
                };
                if path.starts_with('/') {
                    add(at, &method, path, "");
                }
            }
        }
    }
    out
}

/// The method that follows a decorator, after any other decorators.
fn method_name(after: &str) -> &str {
    after
        .lines()
        .skip(1)
        .take(14)
        .map(|l| l.trim().trim_start_matches("public ").trim_start_matches("async "))
        .find_map(|l| {
            let w = first_word(l);
            (!w.is_empty() && l[w.len()..].starts_with('(')).then_some(w)
        })
        .unwrap_or("")
}

// --- Calls ---------------------------------------------------------------------------------------

/// Path parts that can be compared. `*` is a value that is only known at run time.
fn segments(path: &str) -> Option<Vec<String>> {
    let path = path.split(['?', '#']).next().unwrap_or_default();
    if path.contains(|c: char| c.is_whitespace() || "<>=,;|\"".contains(c)) {
        return None;
    }
    let mut out = Vec::new();
    for s in path.split('/').filter(|s| !s.is_empty()) {
        let fixed = s.trim_end_matches(VAR);
        let is_value = s.starts_with([':', VAR, '[', '<', '{']) || fixed.contains(VAR);
        // `chores${query}` is `chores`: what follows a name is a query string.
        out.push(if is_value { "*".to_string() } else { fixed.to_lowercase() });
    }
    // Gateways and proxies add or remove these in front.
    let skip = out.iter().take_while(|s| matches!(s.as_str(), "api" | "proxy")).count();
    out.drain(..skip.min(out.len().saturating_sub(1)));
    (!out.is_empty()).then_some(out)
}

fn is_version(s: &str) -> bool {
    s.strip_prefix('v').is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
}

fn is_catch_all(path: &str) -> bool {
    path.contains("[...") || path.contains("[[") || path.contains('*')
}

/// The path of a literal without the server in front of it. Calls to a public host leave the workspace.
fn request_path(literal: &str) -> Option<String> {
    let rest = match literal.split_once("://") {
        Some((_, rest)) => {
            let (host, path) = rest.split_at(rest.find('/')?);
            let is_local = ["localhost", "127.0.0.1", "0.0.0.0", "10.0.2.2"].iter().any(|h| host.starts_with(h));
            if host.contains('.') && !host.contains(VAR) && !is_local {
                return None;
            }
            path
        }
        None => literal.trim_start_matches(VAR),
    };
    let versioned = rest.starts_with("api/") || rest.strip_prefix('v').is_some_and(|r| r.starts_with(|c: char| c.is_ascii_digit()));
    (rest.starts_with('/') && !rest.starts_with("//") || versioned).then(|| rest.to_string())
}

/// Name of the function whose `(` ends `before`, without type arguments.
fn callee(before: &str) -> &str {
    let mut s = before.strip_suffix('(').unwrap_or(before).trim_end();
    if s.ends_with('>') && !s.ends_with("=>") {
        let mut depth = 0;
        for (i, c) in s.char_indices().rev() {
            match c {
                '>' if !s[..i].ends_with('=') => depth += 1,
                '<' => depth -= 1,
                _ => {}
            }
            if depth == 0 {
                s = &s[..i];
                break;
            }
        }
    }
    last_word(s)
}

/// The HTTP method of a call, or an empty string when the code does not say.
fn call_method(name: &str, after: &str) -> String {
    let low = name.to_lowercase();
    if VERBS.contains(&low.as_str()) {
        return low.to_uppercase();
    }
    if low == "del" {
        return "DELETE".into();
    }
    let mut to = after.find(';').unwrap_or(after.len()).min(600);
    while !after.is_char_boundary(to) {
        to -= 1;
    }
    for key in ["method:", "method =", "method=", "httpMethod ="] {
        if let Some(at) = after[..to].find(key) {
            if let Some(m) = super::text::quoted_after(&after[..to], at) {
                return m.to_uppercase();
            }
            return String::new();
        }
    }
    if low == "fetch" || low == "request" { "GET".into() } else { String::new() }
}

struct Found {
    line: u32,
    method: String,
    path: String,
}

fn find_calls(text: &str, name: &str) -> Vec<Found> {
    const NOT_A_REQUEST: [&str; 20] = [
        "push", "replace", "redirect", "permanentRedirect", "startsWith", "endsWith", "includes", "navigate", "link", "Link", "join", "test",
        "describe", "it", "Controller", "log", "error", "warn", "revalidatePath", "prefetch",
    ];
    let mut out = Vec::new();
    let mut consts: HashMap<String, String> = HashMap::new();
    let list = literals(text, name);
    let mut next = list.iter().peekable();
    // Walk strings and `f(NAME` in the order of the file, so a name has the value it was given last.
    let mut opens = text.match_indices('(').map(|(i, _)| i).peekable();
    loop {
        let literal_at = next.peek().map_or(usize::MAX, |l| l.start);
        let open_at = opens.peek().copied().unwrap_or(usize::MAX);
        if literal_at == usize::MAX && open_at == usize::MAX {
            break;
        }
        if open_at < literal_at {
            opens.next();
            let rest = text[open_at + 1..].trim_start();
            let word = first_word(rest);
            let Some(path) = consts.get(word).filter(|_| rest[word.len()..].trim_start().starts_with([',', ')'])) else { continue };
            let f = callee(&text[..=open_at]);
            if !f.is_empty() && !NOT_A_REQUEST.contains(&f) && f != "encodeURIComponent" {
                out.push(Found { line: line_at(text, open_at), method: call_method(f, rest), path: path.clone() });
            }
            continue;
        }
        let l = next.next().expect("peeked");
        while opens.peek().is_some_and(|o| *o < l.end) {
            opens.next();
        }
        let mut value = String::new();
        let mut vars = l.vars.iter();
        for c in l.text.chars() {
            match (c == VAR).then(|| vars.next()).flatten().and_then(|v| consts.get(v)) {
                Some(known) => value.push_str(known),
                None => value.push(c),
            }
        }
        let after = &text[l.end..];
        if value.ends_with('/') && after.trim_start().starts_with('+') {
            value.push(VAR);
        }
        let Some(path) = request_path(&value) else { continue };
        let before = text[..l.start].trim_end().trim_end_matches(['f', 'F']).trim_end();
        if let Some(target) = before.strip_suffix('=').map(str::trim_end) {
            let declared = target.rfind(['\n', ';', '{', '(']).map_or(target, |n| &target[n + 1..]).trim();
            let is_attribute = text[..l.start].ends_with('=');
            let word = declared.split([':', '=']).next().unwrap_or(declared).trim();
            if !is_attribute || !declared.contains(' ') && name.ends_with(".py") {
                consts.insert(last_word(word).to_string(), path);
            }
            continue;
        }
        let key = before.strip_suffix(':').map(last_word);
        let f = if before.ends_with('(') {
            callee(before)
        } else if key.is_some_and(|k| matches!(k, "url" | "path" | "endpoint" | "uri" | "string")) || before.ends_with('+') {
            "request-config"
        } else {
            continue;
        };
        if f.is_empty() || NOT_A_REQUEST.contains(&f) {
            continue;
        }
        out.push(Found { line: line_at(text, l.start), method: call_method(f, after), path });
    }
    out
}

fn read_calls(flow: &mut DataFlow, texts: &[Text]) {
    let project_of = |file: u32| flow.areas[flow.files[file as usize].area as usize].project;
    let mut by_length: HashMap<usize, Vec<(u32, Vec<String>)>> = HashMap::new();
    let mut commands: HashMap<&str, u32> = HashMap::new();
    let mut own: HashSet<(u32, u32)> = HashSet::new();
    for (i, e) in flow.endpoints.iter().enumerate() {
        own.insert((e.file, e.line));
        if e.method == "IPC" {
            commands.insert(&e.path, i as u32);
        } else if let Some(s) = segments(&e.path).filter(|_| !is_catch_all(&e.path)) {
            by_length.entry(s.len()).or_default().push((i as u32, s));
        }
    }
    let mut calls: BTreeSet<(u32, u32, u32)> = BTreeSet::new();
    for t in texts {
        let name = t.path.to_string_lossy();
        if !commands.is_empty() && t.text.contains("invoke") {
            for l in literals(&t.text, &name) {
                let before = t.text[..l.start].trim_end();
                if let Some(e) = commands.get(l.text.as_str()).filter(|_| before.ends_with('(') && callee(before).to_lowercase().contains("invoke")) {
                    calls.insert((t.file, line_at(&t.text, l.start), *e));
                }
            }
        }
        for c in find_calls(&t.text, &name) {
            let Some(want) = segments(&c.path).filter(|_| !own.contains(&(t.file, c.line))) else { continue };
            let best = by_length
                .get(&want.len())
                .into_iter()
                .flatten()
                .filter_map(|(i, have)| {
                    let e = &flow.endpoints[*i as usize];
                    // `/v1/forecast` and `/v1/:id` share only the version.
                    let same = want.iter().zip(have).filter(|(a, b)| a == b && *a != "*" && !is_version(a)).count();
                    let fits = want.iter().zip(have).all(|(a, b)| a == b || a == "*" || b == "*");
                    let method_fits = c.method.is_empty() || e.method == "ANY" || e.method == c.method;
                    // A handler next to the caller wins over one with the same path in another project.
                    (fits && same > 0 && method_fits).then_some(((same, project_of(e.file) == project_of(t.file)), std::cmp::Reverse(*i)))
                })
                .max();
            if let Some((_, std::cmp::Reverse(e))) = best {
                calls.insert((t.file, c.line, e));
            }
        }
    }
    flow.calls = calls.into_iter().map(|(file, line, endpoint)| FlowCall { file, line, endpoint }).collect();
}

// --- Tables --------------------------------------------------------------------------------------

fn created_tables(sql: &str) -> Vec<String> {
    super::super::schema_sql_prisma::extract_sql("schema.sql", sql)
        .symbols
        .into_iter()
        .filter(|s| s.kind == "table")
        .map(|s| s.name.rsplit('.').next().unwrap_or(&s.name).trim_matches(['"', '`', '[', ']', '\'']).to_string())
        .collect()
}

fn read_tables(flow: &mut DataFlow, texts: &[Text], mut names: BTreeSet<String>) {
    // Drizzle: `export const orders = pgTable('orders', ...)`.
    let mut by_const: HashMap<String, String> = HashMap::new();
    for t in texts {
        for f in ["pgTable(", "mysqlTable(", "sqliteTable("] {
            for (at, _) in t.text.match_indices(f) {
                let Some(name) = path_argument(&t.text, at + f.len() - 1).filter(|n| !n.is_empty()) else { continue };
                let target = t.text[..at].trim_end().trim_end_matches('=').trim_end();
                by_const.insert(last_word(target).to_string(), name.clone());
                names.insert(name);
            }
        }
    }
    flow.tables = names.into_iter().collect();
    let index: HashMap<String, u32> = flow.tables.iter().enumerate().map(|(i, n)| (n.to_lowercase(), i as u32)).collect();
    if index.is_empty() {
        return;
    }
    let mut uses: BTreeSet<(u32, u32, bool, u32)> = BTreeSet::new();
    for t in texts {
        let name = t.path.to_string_lossy();
        if name.ends_with(".sql") {
            continue;
        }
        for (f, writes) in [(".insert(", true), (".update(", true), (".delete(", true), (".from(", false), ("Join(", false), (".query.", false)] {
            for (at, _) in t.text.match_indices(f) {
                let arg = t.text[at + f.len()..].trim_start().trim_start_matches("schema.");
                let table = by_const.get(first_word(arg)).map(String::as_str);
                // Supabase and Knex name the table itself.
                let table = table.or_else(|| arg.strip_prefix(['\'', '"']).map(first_word).filter(|_| !f.contains("query")));
                if let Some(i) = table.and_then(|n| index.get(&n.to_lowercase())) {
                    uses.insert((t.file, *i, writes, line_at(&t.text, at)));
                }
            }
        }
        for l in literals(&t.text, &name) {
            for (word, writes) in [("FROM ", false), ("JOIN ", false), ("INSERT INTO ", true), ("UPDATE ", true), ("DELETE FROM ", true)] {
                for (at, _) in l.text.match_indices(word) {
                    if word == "FROM " && l.text[..at].ends_with("DELETE ") {
                        continue;
                    }
                    let rest = l.text[at + word.len()..].trim_start().trim_start_matches("public.").trim_start_matches(['"', '`']);
                    if let Some(i) = index.get(&first_word(rest).to_lowercase()) {
                        uses.insert((t.file, *i, writes, line_at(&t.text, l.start)));
                    }
                }
            }
        }
    }
    let mut seen = HashSet::new();
    flow.table_uses = uses
        .into_iter()
        .filter(|(file, table, writes, _)| seen.insert((*file, *table, *writes)))
        .map(|(file, table, writes, line)| FlowTableUse { file, line, table, writes })
        .collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Repo(PathBuf);

    impl Repo {
        fn new(name: &str, files: &[(&str, &str)]) -> Self {
            let dir = std::env::temp_dir().join(format!("dcosmos_flow_{name}_{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join(".git")).unwrap();
            for (rel, text) in files {
                let p = dir.join(rel);
                fs::create_dir_all(p.parent().unwrap()).unwrap();
                fs::write(p, text).unwrap();
            }
            Self(dir)
        }

        fn scan(&self, projects: &[&str]) -> DataFlow {
            scan_data_flow(&projects.iter().map(|p| self.0.join(p)).collect::<Vec<_>>())
        }
    }

    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn area(f: &DataFlow, file: u32) -> String {
        let a = &f.areas[f.files[file as usize].area as usize];
        format!("{}:{}", f.projects[a.project as usize].name, a.name)
    }

    fn calls(f: &DataFlow) -> Vec<String> {
        let mut out: Vec<String> = f
            .calls
            .iter()
            .map(|c| {
                let e = &f.endpoints[c.endpoint as usize];
                format!("{} > {} {} @ {}", area(f, c.file), e.method, e.path, area(f, e.file))
            })
            .collect();
        out.sort();
        out.dedup();
        out
    }

    #[test]
    fn links_screens_to_handlers_of_another_project() {
        let repo = Repo::new(
            "nest",
            &[
                ("web/package.json", r#"{"name":"web","dependencies":{"next":"1"}}"#),
                (
                    "web/src/app/assets/page.tsx",
                    "import { apiClient } from '@/lib/api-client';\nconst ASSETS = '/v1/assets';\nconst t = <p>don't</p>;\n\
                     apiClient.get<Asset[]>(`${ASSETS}/household/${encodeURIComponent(id)}`);\napiClient.post(ASSETS, values);\n\
                     const base = `${ASSETS}/${asset.id}`;\napiClient.patch(base, v);\nrouter.push('/v1/assets');\n// apiClient.delete('/v1/assets/1')\n",
                ),
                ("web/src/lib/api-client.ts", "export const apiClient = {};\nfetch('/api/auth/session', {\n  method: 'DELETE',\n});"),
                ("web/src/app/api/auth/session/route.ts", "export async function DELETE() {\n  await fetch(`${backend()}/v1/auth/logout`, { method: 'POST' });\n}"),
                ("web/src/app/api/proxy/[...path]/route.ts", "export async function GET() {}"),
                ("api/package.json", r#"{"name":"api","dependencies":{"@nestjs/core":"1"}}"#),
                (
                    "api/src/modules/assets/assets.controller.ts",
                    "import { AssetsService } from './assets.service.js';\n@Controller('v1/assets')\nexport class A {\n  @Get('household/:id')\n  list(\n  ) {}\n\
                     @Post()\n  async create() {}\n  @Patch(':id')\n  edit() {}\n  @Delete(':id')\n  drop() {}\n}",
                ),
                ("api/src/modules/assets/assets.service.ts", "import { assets } from '../../db/schema.js';\nimport { Money } from '@acme/domain';\ndb.insert(assets).values(x);\ndb.execute(`SELECT * FROM owners`);"),
                ("api/src/modules/auth/auth.controller.ts", "@Controller({ path: 'auth', version: '1' })\nclass B {}\n@Controller('v1/auth')\nclass C {\n @Post('logout')\n logout() {}\n}"),
                ("api/src/db/schema.ts", "export const assets = pgTable('family_assets', {});\nexport const owners = pgTable('owners', {});"),
                ("packages/domain/package.json", r#"{"name":"@acme/domain"}"#),
                ("packages/domain/src/index.ts", "export * from './money.js';"),
                ("packages/domain/src/money.ts", "export type Money = number;"),
            ],
        );
        let f = repo.scan(&["web", "api"]);
        assert_eq!(
            calls(&f),
            [
                "web:api-client > DELETE /api/auth/session @ web:api/auth",
                "web:api/auth > POST /v1/auth/logout @ api:auth",
                "web:assets > GET /v1/assets/household/:id @ api:assets",
                "web:assets > PATCH /v1/assets/:id @ api:assets",
                "web:assets > POST /v1/assets @ api:assets",
            ]
        );
        let handler = |p: &str| f.endpoints.iter().find(|e| e.path == p).map(|e| e.handler.clone()).unwrap();
        assert_eq!((handler("/v1/assets/household/:id"), handler("/v1/assets")), ("list".into(), "create".into()));
        let uses: Vec<_> = f.table_uses.iter().map(|u| (area(&f, u.file), f.tables[u.table as usize].as_str(), u.writes)).collect();
        assert_eq!(uses, [("api:assets".to_string(), "family_assets", true), ("api:assets".to_string(), "owners", false)]);
        let imports: Vec<_> = f.imports.iter().map(|(a, b)| (area(&f, *a), area(&f, *b))).collect();
        assert!(imports.contains(&("web:assets".into(), "web:api-client".into())), "{imports:?}");
        assert!(imports.contains(&("api:assets".into(), "domain:domain".into())), "a shared package is part of the flow");
    }

    #[test]
    fn reads_other_frameworks() {
        let repo = Repo::new(
            "mixed",
            &[
                ("desk/package.json", r#"{"name":"desk","dependencies":{"react-dom":"1"}}"#),
                ("desk/src/App.tsx", "await invoke<string>(\"open_repo\", { a });\nfetch('http://localhost:8000/orders/' + id);\nfetch('https://api.example.com/orders/1');\naxios.post('/items/');"),
                ("desk/src-tauri/src/lib.rs", "#[tauri::command]\npub async fn open_repo(a: String) {}\n"),
                ("py/requirements.txt", "fastapi"),
                ("py/orders.py", "router = APIRouter(prefix=\"/orders\")\n@router.get(\"/{order_id}\")\nasync def read_order(order_id): ...\n"),
                ("rs/Cargo.toml", "[package]\nname=\"rs\"\n[dependencies]\naxum=\"1\""),
                ("rs/src/main.rs", "Router::new().route(\"/items\", get(list).post(items::create)).route(\"/x\", get(x));"),
            ],
        );
        let f = repo.scan(&["desk", "py", "rs"]);
        assert_eq!(
            calls(&f),
            ["desk:App > GET /orders/{order_id} @ py:orders", "desk:App > IPC open_repo @ desk:src-tauri", "desk:App > POST /items @ rs:main"]
        );
    }
}
