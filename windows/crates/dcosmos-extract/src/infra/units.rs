//! Deployable and buildable parts of the workspace.

use super::text::words;
use super::{Builder, End};
use dcosmos_core::{normalize_rel_path, slug_id, ExecutionZone, InfraUnit};
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

pub const IMPORTS: &str = "imports";
const MAX_UNITS: usize = 18;

pub(crate) struct Unit {
    pub info: InfraUnit,
    pub dir: PathBuf,
    pub root: usize,
    packages: Vec<String>,
    deps: BTreeSet<String>,
}

impl Unit {
    pub fn is_server(&self) -> bool {
        matches!(self.info.kind.as_str(), "api" | "service" | "worker")
    }

    /// `backend` matches `familyrails-backend`, `orders-api` matches `orders-api`.
    pub fn is_called(&self, name: &str) -> bool {
        let (own, other) = (words(&self.info.name), words(name));
        !own.is_empty() && other.ends_with(&own) || self.packages.iter().any(|p| p == name)
    }
}

impl Builder {
    pub fn unit_for(&self, path: &Path) -> Option<usize> {
        self.units
            .iter()
            .enumerate()
            .filter(|(_, u)| path.starts_with(&u.dir))
            .max_by_key(|(_, u)| u.dir.components().count())
            .map(|(i, _)| i)
    }
}

fn dependency_names(v: &Value) -> BTreeSet<String> {
    v.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}

struct Manifests {
    packages: Vec<String>,
    deps: BTreeSet<String>,
    kind: &'static str,
    runtime: String,
    zone: ExecutionZone,
}

fn read_manifests(dir: &Path) -> Manifests {
    let read = |name: &str| fs::read_to_string(dir.join(name)).unwrap_or_default();
    let mut packages = Vec::new();
    let mut deps = BTreeSet::new();

    let pkg: Value = serde_json::from_str(&read("package.json")).unwrap_or(Value::Null);
    if let Some(n) = pkg["name"].as_str() {
        packages.push(n.to_string());
    }
    deps.extend(dependency_names(&pkg["dependencies"]));
    let has_node = !pkg.is_null();

    let mut has_cargo = false;
    for file in ["Cargo.toml", "src-tauri/Cargo.toml"] {
        let cargo: Value = toml::from_str(&read(file)).unwrap_or(Value::Null);
        has_cargo |= cargo["package"].is_object();
        if let Some(n) = cargo["package"]["name"].as_str() {
            packages.push(n.to_string());
        }
        deps.extend(dependency_names(&cargo["dependencies"]));
    }
    let py = format!("{}\n{}", read("pyproject.toml"), read("requirements.txt")).to_ascii_lowercase();
    let go = read("go.mod");
    if let Some(m) = go.lines().find_map(|l| l.strip_prefix("module ")) {
        packages.push(m.trim().to_string());
    }
    let swift = read("Package.swift");
    let wrangler = ["wrangler.toml", "wrangler.json", "wrangler.jsonc"].map(read).concat();
    if let Some(n) = wrangler
        .lines()
        .find(|l| l.trim_start().trim_start_matches('"').starts_with("name"))
        .and_then(|l| super::text::quoted_after(l, l.find(['=', ':'])?))
    {
        packages.push(n);
    }

    let has = |names: &[&str]| names.iter().any(|n| deps.contains(*n));
    use ExecutionZone::{Cloud, Edge, Local};
    let (kind, runtime, zone) = if !wrangler.trim().is_empty() {
        ("worker", "Cloudflare Worker", Edge)
    } else if dir.join("src-tauri").is_dir() || has(&["tauri"]) {
        ("desktop", "Tauri desktop app", Local)
    } else if has(&["electron"]) {
        ("desktop", "Electron desktop app", Local)
    } else if has(&["expo"]) {
        ("mobile", "Expo / React Native app", Local)
    } else if has(&["react-native"]) {
        ("mobile", "React Native app", Local)
    } else if has(&["@nestjs/core"]) {
        ("api", "NestJS API", Cloud)
    } else if has(&["next"]) {
        ("web", "Next.js app", Cloud)
    } else if has(&["nuxt", "@sveltejs/kit", "astro", "@remix-run/react", "@angular/core", "vue", "svelte", "react-dom"]) {
        ("web", "Web app", Cloud)
    } else if has(&["express", "fastify", "hono", "koa", "@hapi/hapi", "elysia", "@trpc/server"]) {
        ("api", "Node API", Cloud)
    } else if ["fastapi", "django", "flask", "litestar"].iter().any(|f| py.contains(f)) {
        ("api", "Python API", Cloud)
    } else if ["gin-gonic/gin", "labstack/echo", "go-chi/chi", "gofiber/fiber", "grpc"].iter().any(|f| go.contains(f)) {
        ("api", "Go API", Cloud)
    } else if has(&["axum", "actix-web", "rocket", "warp", "poem", "tonic"]) {
        ("api", "Rust API", Cloud)
    } else if swift.contains(".executableTarget") {
        ("desktop", "Swift app", Local)
    } else if has_cargo && dir.join("src/main.rs").is_file() {
        ("cli", "Rust binary", Local)
    } else if has_cargo {
        ("library", "Rust library", Local)
    } else if dir.join("Dockerfile").is_file() || dir.join("serverless.yml").is_file() || dir.join("host.json").is_file() {
        ("service", "Service", Cloud)
    } else if has_node {
        ("library", "TypeScript package", Local)
    } else if !swift.is_empty() {
        ("library", "Swift package", Local)
    } else if !go.is_empty() {
        ("service", "Go service", Cloud)
    } else if !py.trim().is_empty() {
        ("service", "Python service", Cloud)
    } else {
        ("library", "Project", Local)
    };
    Manifests { packages, deps, kind, runtime: runtime.to_string(), zone }
}

fn make_unit(project: &Path, dir: &Path, root: usize) -> Unit {
    let m = read_manifests(dir);
    let last = |p: &Path| p.file_name().unwrap_or_default().to_string_lossy().to_string();
    let scope = normalize_rel_path(&dir.strip_prefix(project).unwrap_or(Path::new("")).to_string_lossy());
    Unit {
        info: InfraUnit {
            id: format!("unit_{}", slug_id(&format!("{}_{}_{}", last(project.parent().unwrap_or(project)), last(project), scope))),
            name: last(dir),
            repo_path: project.to_string_lossy().to_string(),
            scope_path: (!scope.is_empty()).then_some(scope),
            kind: m.kind.to_string(),
            runtime: m.runtime,
            zone: m.zone,
        },
        dir: dir.to_path_buf(),
        root,
        packages: m.packages,
        deps: m.deps,
    }
}

pub fn single_unit(dir: &Path) -> Vec<Unit> {
    vec![make_unit(dir, dir, 0)]
}

/// Every project is a unit. A workspace with a single project is split into the packages inside it.
pub fn find_units(projects: &[PathBuf], roots: &[PathBuf], files: &[Vec<PathBuf>]) -> Vec<Unit> {
    let root_of = |p: &Path| roots.iter().position(|r| p.starts_with(r)).unwrap_or(0);
    if let [project] = projects {
        let mut dirs: BTreeSet<&Path> = BTreeSet::new();
        for f in files.iter().flatten().filter(|f| f.starts_with(project)) {
            let name = f.file_name().unwrap_or_default().to_string_lossy();
            let is_manifest = matches!(
                &*name,
                "package.json" | "Cargo.toml" | "pyproject.toml" | "requirements.txt" | "go.mod" | "Package.swift" | "wrangler.toml"
                    | "wrangler.json" | "wrangler.jsonc" | "serverless.yml"
            );
            let Some(dir) = f.parent() else { continue };
            // A workspace root only lists its members, and a Tauri shell belongs to its app.
            let is_shell = dir.ends_with("src-tauri");
            let is_index = match &*name {
                "package.json" | "Cargo.toml" => {
                    let raw = fs::read_to_string(f).unwrap_or_default();
                    if name == "Cargo.toml" { !raw.contains("[package]") } else { raw.contains("\"workspaces\"") }
                }
                _ => false,
            };
            if is_manifest && !is_shell && !is_index {
                dirs.insert(dir);
            }
        }
        if dirs.len() > 1 {
            let mut units: Vec<Unit> = dirs.into_iter().map(|d| make_unit(project, d, root_of(d))).collect();
            units.sort_by_key(|u| u.info.kind == "library");
            units.truncate(MAX_UNITS);
            return units;
        }
    }
    projects.iter().map(|p| make_unit(p, p, root_of(p))).collect()
}

/// Packages of the workspace that import each other.
pub fn link_packages(b: &mut Builder) {
    let mut found = Vec::new();
    for (i, u) in b.units.iter().enumerate() {
        for (j, other) in b.units.iter().enumerate() {
            if i != j && other.packages.iter().any(|p| u.deps.contains(p)) {
                found.push((i, j));
            }
        }
    }
    for (i, j) in found {
        b.link(End::Unit(i), End::Unit(j), IMPORTS, false);
    }
}
