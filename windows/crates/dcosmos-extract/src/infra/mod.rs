//! Reads the system design out of a workspace without AI: which services exist, which databases,
//! queues, buckets and external APIs they use, and how data moves between them.
//!
//! Sources are Compose files, wrangler, Terraform, CloudFormation / SAM / Serverless, CDK / Pulumi / SST,
//! Bicep, package manifests and the imports and API hosts in code. Values of environment variables are
//! never copied into the result.

mod code;
mod config;
pub mod deploy;
pub mod flow;
mod tech;
mod text;
mod units;

use crate::is_ignored_dir_name;
use dcosmos_core::{
    normalize_rel_path, slug_id, ExecutionZone, InfraComponent, InfraEvidence, InfraLink, SystemInventory,
};
use ignore::WalkBuilder;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use tech::{tech, Tech};
use text::match_name;
use units::Unit;

const MAX_FILES_PER_ROOT: usize = 8000;
const MAX_FILE_BYTES: u64 = 512 * 1024;
const MAX_EVIDENCE: usize = 14;
const MAX_ITEMS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Op {
    Use,
    Publish,
    Consume,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum End {
    Unit(usize),
    Comp(String),
}

/// A file being read, with the project it is reported under.
pub(crate) struct Source<'a> {
    pub text: &'a str,
    pub rel: String,
    pub dir: PathBuf,
    pub root: usize,
    pub unit: Option<usize>,
    pub repo_path: String,
}

impl Source<'_> {
    pub fn ev(&self, line: u32, note: impl Into<String>) -> InfraEvidence {
        InfraEvidence { repo_path: self.repo_path.clone(), file: self.rel.clone(), line, note: note.into() }
    }
}

struct Component {
    tech: &'static Tech,
    /// Narrows `tech.family` once the engine is known, e.g. RDS running PostgreSQL.
    family: String,
    name: String,
    declared: bool,
    /// Repository whose Compose or Kubernetes file runs it. Such instances are private to that repository.
    compose_root: Option<usize>,
    facts: Vec<String>,
    items: BTreeSet<String>,
    evidence: Vec<InfraEvidence>,
}

/// Code uses a technology, but which instance is only known after every file was read.
pub(crate) struct Usage {
    pub unit: usize,
    pub tech: &'static str,
    pub name: Option<String>,
    pub op: Op,
    pub ev: InfraEvidence,
}

struct TableRef {
    unit: Option<usize>,
    root: usize,
    family: Option<&'static str>,
    name: String,
}

#[derive(Default)]
pub(crate) struct Builder {
    pub units: Vec<Unit>,
    components: BTreeMap<String, Component>,
    links: BTreeMap<(End, End), (BTreeSet<String>, bool)>,
    usages: Vec<Usage>,
    tables: Vec<TableRef>,
    /// Unit that declares a component, used when nothing else connects it.
    declared_by: BTreeMap<String, usize>,
}

impl Builder {
    /// Adds a component that a config or infrastructure file declares. Same tech and name means same component.
    pub fn declare(&mut self, src: &Source, tech_id: &'static str, name: &str, ev: InfraEvidence) -> String {
        self.declare_keyed(src, tech_id, &match_name(name), name, ev)
    }

    /// Like `declare`, for names that only mean something inside one file or repository.
    pub fn declare_keyed(&mut self, src: &Source, tech_id: &'static str, id: &str, name: &str, ev: InfraEvidence) -> String {
        let key = self.component(tech_id, id, name, true, ev);
        if let Some(u) = src.unit {
            self.declared_by.entry(key.clone()).or_insert(u);
        }
        key
    }

    fn component(&mut self, tech_id: &'static str, id: &str, name: &str, declared: bool, ev: InfraEvidence) -> String {
        let t = tech(tech_id);
        let key = format!("{tech_id}|{id}");
        let c = self.components.entry(key.clone()).or_insert_with(|| Component {
            tech: t,
            family: t.family.to_string(),
            name: name.to_string(),
            declared,
            compose_root: None,
            facts: Vec::new(),
            items: BTreeSet::new(),
            evidence: Vec::new(),
        });
        c.declared |= declared;
        push_evidence(&mut c.evidence, ev);
        key
    }

    pub fn mark_compose(&mut self, key: &str, root: usize) {
        if let Some(c) = self.components.get_mut(key) {
            c.compose_root = Some(root);
        }
    }

    pub fn item(&mut self, key: &str, item: &str) {
        if let Some(c) = self.components.get_mut(key) {
            if c.items.len() < MAX_ITEMS {
                c.items.insert(item.to_string());
            }
        }
    }

    pub fn fact(&mut self, key: &str, fact: String) {
        if let Some(c) = self.components.get_mut(key) {
            if !c.facts.contains(&fact) && c.facts.len() < 10 {
                c.facts.push(fact);
            }
        }
    }

    pub fn engine(&mut self, key: &str, engine: &str) {
        let low = engine.to_ascii_lowercase();
        let family = if low.contains("postgres") {
            "postgres"
        } else if low.contains("mysql") || low.contains("mariadb") {
            "mysql"
        } else if low.contains("sqlserver") {
            "mssql"
        } else {
            return;
        };
        if let Some(c) = self.components.get_mut(key) {
            c.family = family.to_string();
        }
        self.fact(key, format!("Engine {engine}"));
    }

    pub fn use_tech(&mut self, usage: Usage) {
        self.usages.push(usage);
    }

    pub fn table(&mut self, src: &Source, family: Option<&'static str>, name: &str) {
        if !name.is_empty() && name.len() < 80 {
            self.tables.push(TableRef { unit: src.unit, root: src.root, family, name: name.to_string() });
        }
    }

    pub fn link(&mut self, from: End, to: End, label: &str, is_async: bool) {
        if from != to {
            let entry = self.links.entry((from, to)).or_default();
            if !label.is_empty() {
                entry.0.insert(label.to_string());
            }
            entry.1 |= is_async;
        }
    }

    /// Connects a user of a component in the direction the data or the trigger moves.
    pub fn link_op(&mut self, user: End, key: &str, op: Op) {
        let Some(c) = self.components.get(key) else { return };
        let (kind, family) = (c.tech.kind, c.family.clone());
        let comp = End::Comp(key.to_string());
        match op {
            Op::Consume => {
                let label = match kind {
                    "cron" => "schedule",
                    "email" => "incoming mail",
                    "gateway" => "HTTP",
                    "storage" => "object event",
                    _ => "consume",
                };
                self.link(comp, user, label, kind != "gateway");
            }
            Op::Publish => self.link(user, comp, "publish", true),
            Op::Use => {
                let (label, is_async) = match kind {
                    "database" => match family.as_str() {
                        "postgres" | "mysql" | "mssql" | "sqlite" | "sql" | "d1" | "clickhouse" | "hyperdrive" => ("SQL", false),
                        _ => ("read / write", false),
                    },
                    "cache" | "storage" | "secrets" => ("read / write", false),
                    "search" => ("query", false),
                    "queue" | "topic" | "stream" => ("messages", true),
                    "email" => ("send mail", false),
                    "monitoring" => ("telemetry", true),
                    _ => ("HTTPS", false),
                };
                self.link(user, comp, label, is_async);
            }
        }
    }

    /// Finds the instance a use in code talks to, or adds one that is only known from code.
    fn resolve_usage(&mut self, u: &Usage) -> String {
        let t = tech(u.tech);
        let same_family = |c: &Component| {
            c.tech.id == t.id
                || c.family == t.family
                || (c.family == "sql" && matches!(t.family, "postgres" | "mysql" | "mssql"))
        };
        if let Some(name) = &u.name {
            let wanted = match_name(name);
            let hit = self
                .components
                .iter()
                .find(|(_, c)| same_family(c) && match_name(&c.name) == wanted)
                .map(|(k, _)| k.clone());
            return match hit {
                Some(k) => {
                    push_evidence(&mut self.components.get_mut(&k).unwrap().evidence, u.ev.clone());
                    k
                }
                None => self.component(u.tech, &wanted, name, false, u.ev.clone()),
            };
        }
        let mut hits: Vec<&String> = Vec::new();
        let root = self.units[u.unit].root;
        // A cloud instance wins over the Compose one, which usually stands in for it during development.
        for wanted in [None, Some(root)] {
            hits = self
                .components
                .iter()
                .filter(|(_, c)| same_family(c) && c.compose_root == wanted && (c.declared || t.provider == "saas"))
                .map(|(k, _)| k)
                .collect();
            if !hits.is_empty() {
                break;
            }
        }
        if let [only] = hits[..] {
            let key = only.clone();
            push_evidence(&mut self.components.get_mut(&key).unwrap().evidence, u.ev.clone());
            return key;
        }
        // Separate repositories do not share a self-hosted instance just because both use the technology.
        let id = if t.provider == "saas" { String::new() } else { format!("r{root}") };
        self.component(u.tech, &id, t.name, false, u.ev.clone())
    }

    fn resolve(&mut self) {
        let mut usages = std::mem::take(&mut self.usages);
        // Named uses first: a plain import adds nothing once the project's queue is known by name.
        usages.sort_by_key(|u| u.name.is_none());
        let mut named: BTreeSet<(usize, &'static str)> = BTreeSet::new();
        for u in &usages {
            if u.name.is_some() {
                named.insert((u.unit, u.tech));
            } else if named.contains(&(u.unit, u.tech)) {
                continue;
            }
            let key = self.resolve_usage(u);
            let messaging = matches!(self.components[&key].tech.kind, "queue" | "topic" | "stream");
            let end = End::Unit(u.unit);
            if messaging && u.op == Op::Use {
                let comp = End::Comp(key.clone());
                let known = self.links.contains_key(&(end.clone(), comp.clone())) || self.links.contains_key(&(comp, end.clone()));
                if known {
                    continue;
                }
            }
            self.link_op(end, &key, u.op);
        }
        self.drop_vague_message_links();

        for t in std::mem::take(&mut self.tables) {
            let is_db = |k: &String| {
                self.components.get(k).is_some_and(|c| {
                    c.tech.kind == "database"
                        && match t.family {
                            Some(f) => c.family == f || (c.family == "sql" && matches!(f, "postgres" | "mysql")),
                            None => matches!(c.family.as_str(), "postgres" | "mysql" | "mssql" | "sqlite" | "sql" | "d1"),
                        }
                })
            };
            let in_scope = |u: usize| match t.unit {
                Some(own) => own == u,
                None => self.units[u].root == t.root,
            };
            let hits: BTreeSet<String> = self
                .links
                .keys()
                .filter_map(|(f, to)| match (f, to) {
                    (End::Unit(u), End::Comp(k)) if in_scope(*u) && is_db(k) => Some(k.clone()),
                    _ => None,
                })
                .collect();
            if hits.len() == 1 {
                self.item(hits.first().unwrap(), &t.name);
            }
        }

        let linked: BTreeSet<&String> = self
            .links
            .keys()
            .flat_map(|(a, b)| [a, b])
            .filter_map(|e| if let End::Comp(k) = e { Some(k) } else { None })
            .collect();
        let orphans: Vec<(String, usize)> = self
            .declared_by
            .iter()
            .filter(|(k, _)| !linked.contains(k))
            .map(|(k, u)| (k.clone(), *u))
            .collect();
        for (key, unit) in orphans {
            self.link(End::Unit(unit), End::Comp(key), "declares", true);
        }
        self.reduce_package_links();
    }

    /// A direction (publish or consume) replaces a plain "messages" link found earlier.
    fn drop_vague_message_links(&mut self) {
        let vague: Vec<(End, End)> = self
            .links
            .iter()
            .filter(|(k, v)| v.0.len() == 1 && v.0.contains("messages") && self.links.contains_key(&(k.1.clone(), k.0.clone())))
            .map(|(k, _)| k.clone())
            .collect();
        for k in vague {
            self.links.remove(&k);
        }
        for v in self.links.values_mut() {
            if v.0.len() > 1 {
                v.0.remove("messages");
            }
        }
    }

    /// Drops `a imports c` when `a imports b imports c` already says it.
    fn reduce_package_links(&mut self) {
        let is_import = |v: &(BTreeSet<String>, bool)| v.0.len() == 1 && v.0.contains(units::IMPORTS);
        let mut out: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (k, v) in &self.links {
            if let ((End::Unit(a), End::Unit(b)), true) = (k, is_import(v)) {
                out.entry(*a).or_default().push(*b);
            }
        }
        let reaches = |from: usize, to: usize| {
            let mut seen = BTreeSet::from([from]);
            let mut stack: Vec<usize> = out.get(&from).into_iter().flatten().copied().filter(|n| *n != to).collect();
            while let Some(n) = stack.pop() {
                if n == to {
                    return true;
                }
                if seen.insert(n) {
                    stack.extend(out.get(&n).into_iter().flatten());
                }
            }
            false
        };
        let redundant: Vec<(End, End)> = out
            .iter()
            .flat_map(|(a, list)| list.iter().map(move |b| (*a, *b)))
            .filter(|(a, b)| reaches(*a, *b) && !reaches(*b, *a))
            .map(|(a, b)| (End::Unit(a), End::Unit(b)))
            .collect();
        for k in redundant {
            self.links.remove(&k);
        }
    }

    fn finish(self, truncated: bool) -> SystemInventory {
        let comp_id = |key: &str| format!("infra_{}", slug_id(key));
        let end_id = |e: &End| match e {
            End::Unit(i) => self.units[*i].info.id.clone(),
            End::Comp(k) => comp_id(k),
        };
        let links = self
            .links
            .iter()
            .map(|((from, to), (labels, is_async))| {
                let (from, to) = (end_id(from), end_id(to));
                InfraLink {
                    id: format!("{from}->{to}"),
                    from,
                    to,
                    label: labels.iter().cloned().collect::<Vec<_>>().join(", "),
                    kind: if *is_async { "async" } else { "flow" }.to_string(),
                }
            })
            .collect();
        let components = self
            .components
            .iter()
            .map(|(key, c)| InfraComponent {
                id: comp_id(key),
                name: c.name.clone(),
                tech: c.tech.name.to_string(),
                kind: c.tech.kind.to_string(),
                provider: c.tech.provider.to_string(),
                zone: component_zone(c),
                declared: c.declared,
                facts: c.facts.clone(),
                items: c.items.iter().cloned().collect(),
                evidence: c.evidence.clone(),
            })
            .collect();
        SystemInventory { units: self.units.into_iter().map(|u| u.info).collect(), components, links, truncated }
    }
}

fn component_zone(c: &Component) -> ExecutionZone {
    match (c.tech.kind, c.tech.provider) {
        ("ci", _) => ExecutionZone::Ci,
        (_, "saas") => ExecutionZone::External,
        (_, "cloudflare") => ExecutionZone::Edge,
        (_, "embedded") => ExecutionZone::Local,
        _ => ExecutionZone::Cloud,
    }
}

fn push_evidence(list: &mut Vec<InfraEvidence>, ev: InfraEvidence) {
    let same_place = |e: &InfraEvidence| e.repo_path == ev.repo_path && e.file == ev.file && (e.line == ev.line || e.note == ev.note);
    if list.len() < MAX_EVIDENCE && !list.iter().any(same_place) {
        list.push(ev);
    }
}

/// Nearest folder above `p` that holds a Git repository, so a Compose file next to the projects is read too.
fn repo_root_of(p: &Path) -> PathBuf {
    p.ancestors().take(6).find(|a| a.join(".git").exists()).unwrap_or(p).to_path_buf()
}

pub(crate) fn is_test_dir(name: &str) -> bool {
    matches!(
        name,
        "test" | "tests" | "Tests" | "__tests__" | "__mocks__" | "spec" | "e2e" | "fixtures" | "test-fixtures" | "examples" | "venv" | ".venv"
            | "vendor" | "coverage" | "__pycache__" | ".terraform" | "cdk.out" | ".wrangler" | ".next-dev" | "Pods"
    ) || is_ignored_dir_name(name)
}

/// Text files below `root` that can say something about the system, and whether the limit was reached.
pub(crate) fn relevant_files(root: &Path) -> (Vec<PathBuf>, bool) {
    let mut files = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_exclude(true)
        .filter_entry(|e| {
            e.depth() == 0
                || !e.file_type().is_some_and(|t| t.is_dir())
                || !e.file_name().to_str().is_some_and(is_test_dir)
        })
        .build();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if !(config::is_config(&name, entry.path()) || code::is_code(&name)) {
            continue;
        }
        if entry.metadata().is_ok_and(|m| m.len() > MAX_FILE_BYTES) {
            continue;
        }
        if files.len() >= MAX_FILES_PER_ROOT {
            return (files, true);
        }
        files.push(entry.into_path());
    }
    files.sort();
    (files, false)
}

/// Reads the whole system behind a set of projects.
pub fn scan_system_inventory(project_paths: &[PathBuf]) -> SystemInventory {
    let projects: Vec<PathBuf> = project_paths.iter().filter(|p| p.is_dir()).cloned().collect();
    let mut roots: Vec<PathBuf> = Vec::new();
    for p in &projects {
        let r = repo_root_of(p);
        if !roots.contains(&r) {
            roots.push(r);
        }
    }
    // A repository inside another one is already covered by the outer walk.
    let all = roots.clone();
    roots.retain(|r| !all.iter().any(|o| o != r && r.starts_with(o)));

    let mut truncated = false;
    let mut b = Builder::default();
    let mut by_root: Vec<Vec<PathBuf>> = Vec::new();
    for root in &roots {
        let (files, cut) = relevant_files(root);
        truncated |= cut;
        by_root.push(files);
    }
    b.units = units::find_units(&projects, &roots, &by_root);

    let mut configs = config::ConfigState::default();
    for (ri, files) in by_root.iter().enumerate() {
        for path in files {
            let unit = b.unit_for(path);
            let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            let is_config = config::is_config(&name, path);
            // Code outside the workspace's projects belongs to something the user did not add.
            if !is_config && unit.is_none() && !name.ends_with(".sql") && !name.ends_with(".prisma") {
                continue;
            }
            let Ok(bytes) = fs::read(path) else { continue };
            let text = String::from_utf8_lossy(&bytes);
            let repo = projects
                .iter()
                .filter(|p| path.starts_with(p))
                .max_by_key(|p| p.components().count())
                .unwrap_or(&roots[ri]);
            let src = Source {
                text: &text,
                rel: normalize_rel_path(&path.strip_prefix(repo).unwrap_or(path).to_string_lossy()),
                dir: path.parent().unwrap_or(path).to_path_buf(),
                root: ri,
                unit,
                repo_path: repo.to_string_lossy().to_string(),
            };
            if is_config {
                config::read_config(&mut b, &mut configs, &src, &name);
            } else {
                code::read_code(&mut b, &src, &name);
            }
        }
    }
    config::link_configs(&mut b, configs);
    units::link_packages(&mut b);
    b.resolve();
    b.finish(truncated)
}

/// Components used by one element, for its internals view.
pub fn scan_element_components(scan_root: &Path) -> Vec<InfraComponent> {
    let (files, _) = relevant_files(scan_root);
    let root = scan_root.to_path_buf();
    let projects = std::slice::from_ref(&root);
    let mut b = Builder { units: units::single_unit(&root), ..Default::default() };
    let mut configs = config::ConfigState::default();
    for path in &files {
        let Ok(bytes) = fs::read(path) else { continue };
        let text = String::from_utf8_lossy(&bytes);
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        let src = Source {
            text: &text,
            rel: normalize_rel_path(&path.strip_prefix(&projects[0]).unwrap_or(path).to_string_lossy()),
            dir: path.parent().unwrap_or(path).to_path_buf(),
            root: 0,
            unit: Some(0),
            repo_path: scan_root.to_string_lossy().to_string(),
        };
        if config::is_config(&name, path) {
            // wrangler bindings have their own, name-based path in the internals view.
            if !name.starts_with("wrangler") {
                config::read_config(&mut b, &mut configs, &src, &name);
            }
        } else {
            code::read_code(&mut b, &src, &name);
        }
    }
    config::link_configs(&mut b, configs);
    b.resolve();
    b.finish(false).components
}

#[cfg(test)]
mod tests;
