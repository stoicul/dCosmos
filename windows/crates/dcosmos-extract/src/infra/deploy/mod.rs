//! Where a project runs and how it gets there, read from CI/CD files, hosting configs, infrastructure code
//! and scripts. Nothing is asked from a cloud account, and values of secrets and variables are never copied.

mod commands;
mod hosting;
mod pipelines;
mod platforms;

use super::{is_test_dir, normalize_rel_path, push_evidence, repo_root_of, scan_system_inventory};
use commands::{environment_name, script_key, Scripts};
use dcosmos_core::{DeployItem, DeployRoute, DeployTarget, Deployment, InfraEvidence, Pipeline, ProjectCloud, SystemInventory};
use ignore::WalkBuilder;
use platforms::platform;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 1500;
const MAX_BYTES: u64 = 512 * 1024;
const MAX_ITEMS: usize = 60;

#[derive(Default)]
pub(super) struct Found {
    targets: BTreeMap<&'static str, DeployTarget>,
    pipelines: Vec<Pipeline>,
    /// Pipeline that calls another one, the called one, and the condition.
    calls: Vec<(String, String, Option<String>)>,
    images: Vec<DeployItem>,
    environments: BTreeSet<String>,
}

fn add_unique(list: &mut Vec<String>, item: String) {
    if !item.is_empty() && !list.contains(&item) {
        list.push(item);
    }
}

impl Found {
    fn target(&mut self, id: &'static str) -> &mut DeployTarget {
        self.targets.entry(id).or_insert_with(|| {
            let p = platform(id);
            DeployTarget {
                id: id.to_string(),
                name: p.name.to_string(),
                kind: p.kind.to_string(),
                provider: p.provider.to_string(),
                items: Vec::new(),
                environments: Vec::new(),
                facts: Vec::new(),
                routes: Vec::new(),
                evidence: Vec::new(),
            }
        })
    }

    pub(super) fn item(&mut self, id: &'static str, name: &str, evidence: InfraEvidence) {
        let t = self.target(id);
        push_evidence(&mut t.evidence, evidence.clone());
        let usable = !name.is_empty() && !name.contains("{{") && !name.contains('$');
        if usable && t.items.len() < MAX_ITEMS && !t.items.iter().any(|i| i.name == name) {
            t.items.push(DeployItem { name: name.to_string(), evidence });
        }
    }

    pub(super) fn fact(&mut self, id: &'static str, fact: String) {
        let t = self.target(id);
        if t.facts.len() < 12 && !fact.contains('$') {
            add_unique(&mut t.facts, fact);
        }
    }

    pub(super) fn environment(&mut self, id: Option<&'static str>, raw: &str) {
        let Some(name) = environment_name(raw) else { return };
        if let Some(id) = id {
            add_unique(&mut self.target(id).environments, name.clone());
        }
        self.environments.insert(name);
    }

    #[allow(clippy::too_many_arguments)]
    fn route(
        &mut self, f: &pipelines::File, id: &'static str, p: &Pipeline, job: Option<&str>, label: &str, only: Option<String>,
        environment: Option<String>, evidence: InfraEvidence,
    ) {
        // Pipelines of other projects in the repository say nothing about this one.
        if !f.related {
            return;
        }
        self.add_route(id, DeployRoute {
            kind: "pipeline".into(),
            pipeline: Some(p.id.clone()),
            job: job.map(str::to_string),
            label: label.to_string(),
            triggers: only.into_iter().collect(),
            environment,
            evidence,
        });
    }

    fn add_route(&mut self, id: &'static str, route: DeployRoute) {
        if let Some(env) = &route.environment {
            self.environment(Some(id), &env.clone());
        }
        let t = self.target(id);
        let same = |r: &DeployRoute| {
            (&r.kind, &r.pipeline, &r.job, &r.environment, &r.triggers) == (&route.kind, &route.pipeline, &route.job, &route.environment, &route.triggers)
                && (r.pipeline.is_some() || r.label == route.label)
        };
        if t.routes.len() < 40 && !t.routes.iter().any(same) {
            push_evidence(&mut t.evidence, route.evidence.clone());
            t.routes.push(route);
        }
    }
}

/// The opened project inside its repository, and how files outside of it can name it.
struct Project<'a> {
    path: &'a Path,
    root: PathBuf,
    rel: String,
    packages: Vec<String>,
}

impl Project<'_> {
    fn has(&self, path: &Path) -> bool {
        path.starts_with(self.path)
    }

    /// Whether a shared file of the repository is about this project.
    fn is_named_in(&self, text: &str) -> bool {
        let boundary = |c: Option<char>| !c.is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'));
        let whole = |needle: &str| {
            text.match_indices(needle).any(|(at, _)| {
                boundary(text[..at].chars().next_back()) && boundary(text[at + needle.len()..].chars().next())
            })
        };
        let dir = self.rel.rsplit('/').next().unwrap_or("");
        let is_item = |l: &str| {
            let l = l.trim();
            let list = l.split_once(": ").map_or(l.strip_prefix("- "), |(_, v)| Some(v)).unwrap_or("");
            list.trim_matches(['[', ']']).split(',').any(|v| v.trim().trim_matches(['"', '\'']) == dir)
        };
        self.rel.is_empty() || whole(&self.rel) || self.packages.iter().any(|p| whole(p)) || text.lines().any(is_item)
    }

    fn evidence(&self, path: &Path, line: u32, note: impl Into<String>) -> InfraEvidence {
        let base = if self.has(path) { self.path } else { &self.root };
        InfraEvidence {
            repo_path: base.to_string_lossy().to_string(),
            file: normalize_rel_path(&path.strip_prefix(base).unwrap_or(path).to_string_lossy()),
            line,
            note: note.into(),
        }
    }
}

fn is_script(name: &str) -> bool {
    name.ends_with(".sh") || name.ends_with(".ps1") || matches!(name, "makefile" | "justfile")
}

fn files_of(root: &Path) -> (Vec<PathBuf>, bool) {
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_exclude(true)
        .filter_entry(|e| {
            e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) || !e.file_name().to_str().is_some_and(is_test_dir)
        })
        .build();
    let mut files = Vec::new();
    for entry in walker.flatten() {
        let path = entry.path();
        let rel = normalize_rel_path(&path.strip_prefix(root).unwrap_or(path).to_string_lossy());
        let low = entry.file_name().to_string_lossy().to_ascii_lowercase();
        let wanted = pipelines::system_of(&rel).is_some() || hosting::is_hosting(&low) || is_script(&low) || low == "package.json";
        if !entry.file_type().is_some_and(|t| t.is_file()) || !wanted || entry.metadata().is_ok_and(|m| m.len() > MAX_BYTES) {
            continue;
        }
        if files.len() >= MAX_FILES {
            return (files, true);
        }
        files.push(entry.into_path());
    }
    files.sort();
    (files, false)
}

fn package_json(path: &Path) -> Value {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// Commands that someone runs on their own computer: package scripts, Makefile targets and script files.
fn read_manual(p: &Project, files: &[PathBuf], scripts: &Scripts, found: &mut Found) {
    let used = scripts.used.borrow().clone();
    let mut add = |path: &Path, line: u32, label: String, cwd: &Path, text: &str| {
        for h in scripts.hits(cwd, text, text) {
            found.add_route(h.platform, DeployRoute {
                kind: "command".into(),
                pipeline: None,
                job: None,
                label: label.clone(),
                triggers: Vec::new(),
                environment: h.environment,
                evidence: p.evidence(path, line, h.label),
            });
        }
    };
    for path in files.iter().filter(|f| p.has(f)) {
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
        let dir = path.parent().unwrap_or(path);
        if name == "package.json" {
            let text = fs::read_to_string(path).unwrap_or_default();
            for (script, body) in scripts.packages.get(dir).into_iter().flatten() {
                if !used.contains(&script_key(dir, script)) {
                    let line = super::text::line_of(&text, &format!("\"{script}\":"));
                    add(path, line, format!("npm run {script}"), dir, body);
                }
            }
        } else if name == "makefile" || name == "justfile" {
            let text = fs::read_to_string(path).unwrap_or_default();
            let tool = if name == "makefile" { "make" } else { "just" };
            let mut recipe = (0u32, String::new(), String::new());
            for (i, line) in text.lines().chain(["end:"]).enumerate() {
                if line.starts_with(['\t', ' ']) {
                    recipe.2.push_str(line.trim().trim_start_matches('@'));
                    recipe.2.push('\n');
                } else if let Some((head, _)) = line.split_once(':').filter(|(h, r)| !h.is_empty() && !h.starts_with(['#', '.']) && !r.starts_with('=')) {
                    if !recipe.2.is_empty() {
                        add(path, recipe.0, format!("{tool} {}", recipe.1), dir, &recipe.2);
                    }
                    recipe = (i as u32 + 1, head.split_whitespace().next().unwrap_or("").to_string(), String::new());
                }
            }
        } else if is_script(&name) && !used.contains(&path.display().to_string()) {
            let text = fs::read_to_string(path).unwrap_or_default();
            let label = p.evidence(path, 1, "").file;
            add(path, 1, label, dir, &text);
        }
    }
}

/// Keeps what the project uses or declares itself, out of everything its repository has.
fn own_inventory(project: &Path, rel: &str, mut inv: SystemInventory) -> SystemInventory {
    inv.components.retain(|c| c.kind != "ci");
    if !rel.is_empty() {
        let mut keep: BTreeSet<String> = inv.units.iter().map(|u| u.id.clone()).collect();
        let own = project.to_string_lossy();
        keep.extend(inv.components.iter().filter(|c| c.evidence.iter().any(|e| e.repo_path == own)).map(|c| c.id.clone()));
        loop {
            let before = keep.len();
            for l in &inv.links {
                if keep.contains(&l.from) || keep.contains(&l.to) {
                    keep.insert(l.from.clone());
                    keep.insert(l.to.clone());
                }
            }
            if keep.len() == before {
                break;
            }
        }
        inv.components.retain(|c| keep.contains(&c.id));
    }
    let ids: BTreeSet<String> = inv.units.iter().map(|u| u.id.clone()).chain(inv.components.iter().map(|c| c.id.clone())).collect();
    inv.links.retain(|l| ids.contains(&l.from) && ids.contains(&l.to));
    inv
}

/// Order in which a change usually passes the environments.
fn environment_rank(name: &str) -> u8 {
    match name {
        "development" => 0,
        "test" | "testing" | "qa" => 1,
        "preview" => 2,
        "staging" => 4,
        "production" => 5,
        _ => 3,
    }
}

/// The cloud services of one project, its pipelines and the places it is deployed to.
pub fn scan_project_cloud(project: &Path) -> ProjectCloud {
    if !project.is_dir() {
        return ProjectCloud::default();
    }
    let root = repo_root_of(project);
    let (files, cut) = files_of(&root);
    let cloud = read_deployment(project, root, &files);
    let inventory = own_inventory(project, &cloud.0, scan_system_inventory(&[project.to_path_buf()]));
    ProjectCloud { truncated: cut || inventory.truncated, inventory, ..cloud.1 }
}

/// Where each of the folders is deployed to. Folders can be parts of the same repository.
pub fn scan_deployments(projects: &[PathBuf]) -> Vec<Deployment> {
    let mut repos: BTreeMap<PathBuf, Vec<PathBuf>> = BTreeMap::new();
    projects
        .iter()
        .map(|project| {
            let targets = if project.is_dir() {
                let root = repo_root_of(project);
                let files = repos.entry(root.clone()).or_insert_with(|| files_of(&root).0);
                read_deployment(project, root, files).1.targets
            } else {
                Vec::new()
            };
            Deployment { path: project.to_string_lossy().to_string(), targets }
        })
        .collect()
}

/// Everything except the cloud services, with the path of the project inside its repository.
fn read_deployment(project: &Path, root: PathBuf, files: &[PathBuf]) -> (String, ProjectCloud) {
    let rel = normalize_rel_path(&project.strip_prefix(&root).unwrap_or(Path::new("")).to_string_lossy());
    let mut scripts = Scripts { root: root.clone(), ..Default::default() };
    let mut packages = Vec::new();
    for f in files.iter().filter(|f| f.ends_with("package.json")) {
        let v = package_json(f);
        let dir = f.parent().unwrap_or(f).to_path_buf();
        if dir.starts_with(project) {
            packages.extend(v["name"].as_str().filter(|n| n.len() > 2).map(str::to_string));
        }
        let own = v["scripts"].as_object().into_iter().flatten().filter_map(|(k, s)| Some((k.clone(), s.as_str()?.to_string())));
        scripts.packages.insert(dir, own.collect());
    }
    let p = Project { path: project, root, rel, packages };

    let mut found = Found::default();
    for path in files {
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
        let root_rel = normalize_rel_path(&path.strip_prefix(&p.root).unwrap_or(path).to_string_lossy());
        let system = pipelines::system_of(&root_rel);
        if system.is_none() && !hosting::is_hosting(&name) {
            continue;
        }
        let Ok(bytes) = fs::read(path) else { continue };
        let text = String::from_utf8_lossy(&bytes);
        let related = p.has(path) || p.is_named_in(&text);
        if let Some(system) = system {
            let evidence = p.evidence(path, 1, system);
            let file = pipelines::File { text: &text, rel: &root_rel, root: &p.root, system, related, evidence };
            match system {
                "GitHub Actions" => pipelines::read_github(&file, &scripts, &mut found),
                "GitLab CI" => pipelines::read_gitlab(&file, &scripts, &mut found),
                _ => pipelines::read_plain(&file, &scripts, &mut found),
            }
        } else if related {
            hosting::read_hosting(&p, path, &name, &text, &mut found);
        }
    }

    // A pipeline that others call runs when they do.
    for (from, to, only) in std::mem::take(&mut found.calls) {
        let Some(caller) = found.pipelines.iter().find(|x| x.id == from).map(|x| x.triggers.clone()) else { continue };
        if let Some(called) = found.pipelines.iter_mut().find(|x| x.id == to) {
            only.map_or(caller, |o| vec![o]).into_iter().for_each(|t| add_unique(&mut called.triggers, t));
        }
    }
    read_manual(&p, files, &scripts, &mut found);

    let triggers: BTreeMap<String, Vec<String>> = found.pipelines.iter().map(|x| (x.id.clone(), x.triggers.clone())).collect();
    let mut targets: Vec<DeployTarget> = found.targets.into_values().collect();
    for t in &mut targets {
        for r in t.routes.iter_mut().filter(|r| r.triggers.is_empty()) {
            r.triggers = r.pipeline.as_ref().and_then(|id| triggers.get(id)).cloned().unwrap_or_default();
        }
        t.environments.sort_by_key(|e| environment_rank(e));
    }
    let mut pipelines = found.pipelines;
    pipelines.sort_by_key(|x| !x.related);
    for env in pipelines.iter().filter(|x| x.related).flat_map(|x| &x.jobs).filter_map(|j| j.environment.clone()) {
        found.environments.insert(env);
    }
    let mut environments: Vec<String> = found.environments.into_iter().collect();
    environments.sort_by_key(|e| environment_rank(e));
    (p.rel, ProjectCloud { targets, pipelines, images: found.images, environments, ..Default::default() })
}

#[cfg(test)]
mod tests;
