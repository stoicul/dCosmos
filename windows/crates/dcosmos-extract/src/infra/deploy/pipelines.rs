//! CI/CD files as pipelines, jobs and steps.

use super::commands::{environment_name, join, short_label, Scripts};
use super::platforms::{registry_of, ACTIONS};
use super::Found;
use crate::infra::text::*;
use dcosmos_core::{slug_id, InfraEvidence, Pipeline, PipelineJob, PipelineStep};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

/// The CI system a file belongs to, by its place in the repository.
pub fn system_of(rel: &str) -> Option<&'static str> {
    let low = rel.to_ascii_lowercase();
    let is_yaml = low.ends_with(".yml") || low.ends_with(".yaml");
    match low.as_str() {
        _ if is_yaml && low.starts_with(".github/workflows/") => Some("GitHub Actions"),
        ".gitlab-ci.yml" => Some("GitLab CI"),
        "bitbucket-pipelines.yml" => Some("Bitbucket Pipelines"),
        "azure-pipelines.yml" | "azure-pipelines.yaml" => Some("Azure Pipelines"),
        ".circleci/config.yml" => Some("CircleCI"),
        ".travis.yml" => Some("Travis CI"),
        "jenkinsfile" => Some("Jenkins"),
        "cloudbuild.yaml" | "cloudbuild.yml" => Some("Google Cloud Build"),
        "buildspec.yml" | "buildspec.yaml" => Some("AWS CodeBuild"),
        ".buildkite/pipeline.yml" => Some("Buildkite"),
        _ => None,
    }
}

pub struct File<'a> {
    pub text: &'a str,
    pub rel: &'a str,
    pub root: &'a Path,
    pub system: &'static str,
    pub related: bool,
    pub evidence: InfraEvidence,
}

impl File<'_> {
    fn pipeline(&self, name: String, triggers: Vec<String>) -> Pipeline {
        let mut secrets = BTreeSet::new();
        for part in self.text.split("secrets.").skip(1) {
            let name: String = part.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if name != "GITHUB_TOKEN" && name.chars().any(|c| c.is_ascii_uppercase()) {
                secrets.insert(name);
            }
        }
        Pipeline {
            id: format!("pipe_{}", slug_id(self.rel)),
            name,
            system: self.system.to_string(),
            triggers,
            jobs: Vec::new(),
            secrets: secrets.into_iter().collect(),
            evidence: self.evidence.clone(),
            related: self.related,
        }
    }

    fn at(&self, line: u32) -> InfraEvidence {
        InfraEvidence { line, ..self.evidence.clone() }
    }
}

fn add_unique(list: &mut Vec<String>, item: impl Into<String>) {
    let item = item.into();
    if !item.is_empty() && !list.contains(&item) {
        list.push(item);
    }
}

/// Values of a key that is written as one value, as `[a, b]` or as a list below it.
fn list_at(entries: &[YamlEntry], path: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    for e in entries.iter().filter(|e| e.starts_with(path)) {
        let is_item = e.path.len() == path.len() + 1 && e.key().starts_with('-');
        if e.path.len() == path.len() || is_item {
            if e.value.starts_with('[') {
                out.extend(flow_list(&e.value));
            } else if !e.value.is_empty() {
                out.push(e.value.clone());
            }
        }
    }
    out
}

fn value_at<'a>(entries: &'a [YamlEntry], path: &[&str]) -> Option<&'a str> {
    entries.iter().find(|e| e.path.len() == path.len() && e.starts_with(path)).map(|e| e.value.as_str()).filter(|v| !v.is_empty())
}

fn push_triggers(event: &str, branches: &[String], tags: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    if !branches.is_empty() {
        out.push(format!("{event} to {}", branches.join(", ")));
    }
    if !tags.is_empty() {
        out.push(format!("tag {}", tags.join(", ")));
    }
    if out.is_empty() {
        out.push(event.to_string());
    }
    out
}

fn github_triggers(entries: &[YamlEntry]) -> Vec<String> {
    let mut events: Vec<String> = list_at(entries, &["on"]);
    for e in entries.iter().filter(|e| e.path.len() >= 2 && e.path[0] == "on" && !e.path[1].starts_with('-')) {
        add_unique(&mut events, e.path[1].clone());
    }
    let mut out = Vec::new();
    for ev in &events {
        let sub = |k: &str| list_at(entries, &["on", ev, k]);
        match ev.as_str() {
            "push" => push_triggers("push", &sub("branches"), &sub("tags")).into_iter().for_each(|t| add_unique(&mut out, t)),
            "pull_request" | "pull_request_target" => add_unique(&mut out, "pull request"),
            "workflow_dispatch" | "repository_dispatch" => add_unique(&mut out, "started by hand"),
            "release" => add_unique(&mut out, "release published"),
            "workflow_run" => {
                let names = sub("workflows").join(", ");
                add_unique(&mut out, if names.is_empty() { "after another pipeline".into() } else { format!("after {names}") });
            }
            // Filled in by the pipelines that call it.
            "workflow_call" => {}
            "schedule" => {
                for c in entries.iter().filter(|e| e.starts_with(&["on", "schedule"]) && e.key() == "cron") {
                    add_unique(&mut out, format!("schedule {}", c.value));
                }
            }
            other => add_unique(&mut out, other.replace('_', " ")),
        }
    }
    out
}

/// What a condition such as `github.ref == 'refs/heads/main'` narrows the triggers to.
fn only_of(condition: &str) -> Option<String> {
    if condition.contains("!=") || condition.contains("!startsWith") {
        return None;
    }
    let name = |after: &str| -> Option<String> {
        let rest = condition.split_once(after)?.1;
        Some(rest.chars().take_while(|c| !matches!(c, '\'' | '"' | ' ' | ')')).collect())
    };
    if let Some(branch) = name("refs/heads/") {
        return Some(format!("push to {branch}"));
    }
    if condition.contains("github.ref_name ==") {
        return quoted_after(condition, condition.find("github.ref_name")?).map(|b| format!("push to {b}"));
    }
    name("refs/tags/").map(|t| if t.is_empty() { "tag".into() } else { format!("tag {t}*") })
}

fn ordered(kinds: Vec<&'static str>, deploys: bool) -> Vec<String> {
    let mut out: Vec<String> = kinds.into_iter().map(str::to_string).collect();
    if deploys {
        out.push("deploy".into());
    }
    out
}

#[derive(Default)]
struct Step {
    line: u32,
    name: String,
    uses: String,
    run: String,
    dir: String,
    condition: String,
    with: BTreeMap<String, String>,
}

/// Platforms an action deploys to, with the words shown for it.
fn action_hits(s: &Step, job_text: &str) -> Vec<(&'static str, String, Option<String>)> {
    let action = s.uses.split('@').next().unwrap_or("").to_ascii_lowercase();
    let input = |k: &str| s.with.get(k).map(String::as_str).unwrap_or("");
    let shown = action.clone();
    if action == "docker/build-push-action" {
        let pushes = !matches!(input("push"), "" | "false") || input("outputs").contains("push=true");
        return if pushes { vec![(registry_of(&format!("{} {job_text}", input("tags"))), shown, None)] } else { vec![] };
    }
    if action == "tauri-apps/tauri-action" {
        let publishes = s.with.contains_key("tagName") || s.with.contains_key("releaseId");
        return if publishes { vec![("ghrelease", shown, None)] } else { vec![] };
    }
    if action == "cloudflare/wrangler-action" {
        let command = input("command");
        let environment = environment_name(input("environment"));
        return if command.is_empty() || command.contains("deploy") && !command.starts_with("pages") || command.starts_with("publish") {
            vec![("cfworkers", "wrangler deploy".into(), environment)]
        } else if command.starts_with("pages") {
            vec![("cfpages", "wrangler pages deploy".into(), environment)]
        } else {
            vec![]
        };
    }
    if action == "pulumi/actions" {
        return if input("command") == "up" { vec![("pulumi", "pulumi up".into(), environment_name(input("stack-name")))] } else { vec![] };
    }
    ACTIONS.iter().find(|(k, _)| action.starts_with(k)).map(|(_, id)| vec![(*id, shown, None)]).unwrap_or_default()
}

pub fn read_github(f: &File, scripts: &Scripts, found: &mut Found) {
    let entries = yaml_entries(f.text);
    let lines: Vec<&str> = f.text.lines().collect();
    let file_name = f.rel.rsplit('/').next().unwrap_or(f.rel);
    let name = value_at(&entries, &["name"]).unwrap_or(file_name).to_string();
    let mut pipeline = f.pipeline(name, github_triggers(&entries));
    let root_dir = value_at(&entries, &["defaults", "run", "working-directory"]).unwrap_or("").to_string();

    let mut order: Vec<&String> = Vec::new();
    for e in entries.iter().filter(|e| e.path.len() >= 2 && e.path[0] == "jobs") {
        if order.last() != Some(&&e.path[1]) {
            order.push(&e.path[1]);
        }
    }
    for id in order {
        let own: Vec<YamlEntry> = entries.iter().filter(|e| e.starts_with(&["jobs", id])).cloned().collect();
        let Some(first) = own.first() else { continue };
        let at = |path: &[&str]| value_at(&own, &[&["jobs", id.as_str()], path].concat());
        let last_line = own.last().map_or(first.line, |e| e.line) as usize;
        let job_text = lines[first.line as usize - 1..last_line].join("\n");
        let job_dir = at(&["defaults", "run", "working-directory"]).unwrap_or(&root_dir).to_string();
        let only = at(&["if"]).and_then(only_of);
        let environment = at(&["environment"]).or_else(|| at(&["environment", "name"])).and_then(environment_name);

        let mut steps: BTreeMap<u32, Step> = BTreeMap::new();
        let mut keys: BTreeMap<&str, u32> = BTreeMap::new();
        for e in own.iter().filter(|e| e.path.len() >= 5 && e.path[2] == "steps" && e.path[3].starts_with('-')) {
            let line = *keys.entry(e.path[3].as_str()).or_insert(e.line);
            let s = steps.entry(line).or_insert_with(|| Step { line, ..Default::default() });
            let is_key = e.path.len() == 5;
            match e.path[4].as_str() {
                "name" => s.name = e.value.clone(),
                "uses" => s.uses = e.value.clone(),
                "if" => s.condition.push_str(&e.value),
                "working-directory" => s.dir = e.value.clone(),
                "with" if e.path.len() == 6 => {
                    let v = s.with.entry(e.path[5].clone()).or_default();
                    v.push_str(&e.value);
                }
                "run" => {
                    let raw = lines[e.line as usize - 1].trim();
                    let starts = is_key && raw.trim_start_matches("- ").starts_with("run:");
                    let text = if starts { e.value.as_str() } else { raw };
                    if !matches!(text, "|" | ">" | "|-" | ">-" | "|+") {
                        s.run.push_str(text);
                        s.run.push('\n');
                    }
                }
                _ => {}
            }
        }

        let mut job = PipelineJob {
            id: id.clone(),
            name: at(&["name"]).filter(|n| !n.contains("${{")).unwrap_or(id).to_string(),
            needs: list_at(&own, &["jobs", id, "needs"]),
            only: only.clone(),
            environment: environment.clone(),
            line: first.line,
            steps: Vec::new(),
        };
        if let Some(called) = at(&["uses"]) {
            let local = called.strip_prefix("./").map(|c| format!("pipe_{}", slug_id(c)));
            if let Some(target) = local {
                found.calls.push((pipeline.id.clone(), target, only.clone()));
            }
            let short = called.rsplit('/').next().unwrap_or(called).split('@').next().unwrap_or(called);
            job.steps.push(PipelineStep { kinds: Vec::new(), label: format!("runs {short}"), line: first.line, targets: Vec::new() });
        }
        for s in steps.values() {
            let dir = if s.dir.is_empty() { &job_dir } else { &s.dir };
            let cwd = join(f.root, dir);
            let mut hits = action_hits(s, &job_text);
            let mut text = s.run.clone();
            // An action of this repository is read like a script.
            if s.uses.starts_with("./") && !s.uses.contains("..") {
                let folder = join(f.root, &s.uses);
                text = ["action.yml", "action.yaml"].iter().find_map(|n| fs::read_to_string(folder.join(n)).ok()).unwrap_or_default();
            }
            hits.extend(scripts.hits(&cwd, &text, &job_text).into_iter().map(|h| (h.platform, h.label, h.environment)));
            let step_only = only_of(&s.condition).or_else(|| only.clone());
            for (platform, label, env) in &hits {
                let env = env.clone().or_else(|| environment.clone());
                found.route(f, platform, &pipeline, Some(id), label, step_only.clone(), env, f.at(s.line));
            }
            let mut kinds = scripts.kinds(&cwd, &text);
            if s.uses.starts_with("docker/build-push-action") || s.uses.starts_with("tauri-apps/tauri-action") {
                kinds.push("build");
            }
            let label = if !s.name.is_empty() {
                strip_expressions(&s.name)
            } else if !s.uses.is_empty() {
                s.uses.split('@').next().unwrap_or("").to_string()
            } else {
                short_label(&s.run)
            };
            let mut targets: Vec<String> = Vec::new();
            hits.iter().for_each(|h| add_unique(&mut targets, h.0));
            job.steps.push(PipelineStep { kinds: ordered(kinds, !hits.is_empty()), label, line: s.line, targets });
        }
        pipeline.jobs.push(job);
    }
    found.pipelines.push(pipeline);
}

fn strip_expressions(raw: &str) -> String {
    let mut out = raw.to_string();
    while let (Some(a), Some(b)) = (out.find("${{"), out.find("}}")) {
        if b < a {
            break;
        }
        out.replace_range(a..b + 2, "…");
    }
    out
}

fn gitlab_only(own: &[YamlEntry], id: &str) -> Option<String> {
    let mut out: Vec<String> = Vec::new();
    for e in own.iter().filter(|e| e.path.len() > 2 && (e.path[1] == "rules" || e.path[1] == "only") || e.path.len() == 2 && e.path[1] == "only") {
        let v = &e.value;
        if v.contains("CI_COMMIT_TAG") || e.path[1] == "only" && v == "tags" {
            add_unique(&mut out, "tag");
        } else if v.contains("CI_DEFAULT_BRANCH") {
            add_unique(&mut out, "push to the default branch");
        } else if v.contains("CI_COMMIT_BRANCH ==") {
            if let Some(b) = quoted_after(v, v.find("==").unwrap_or(0)) {
                add_unique(&mut out, format!("push to {b}"));
            }
        } else if v.contains("merge_request") {
            add_unique(&mut out, "merge request");
        } else if e.path[1] == "only" {
            flow_list(v).iter().for_each(|b| add_unique(&mut out, format!("push to {b}")));
            if !v.starts_with('[') && !v.is_empty() && !v.contains('$') {
                add_unique(&mut out, format!("push to {v}"));
            }
        }
    }
    if value_at(own, &[id, "when"]) == Some("manual") || own.iter().any(|e| e.starts_with(&[id, "rules"]) && e.key() == "when" && e.value == "manual") {
        add_unique(&mut out, "started by hand");
    }
    (!out.is_empty()).then(|| out.join(" or "))
}

pub fn read_gitlab(f: &File, scripts: &Scripts, found: &mut Found) {
    let entries = yaml_entries(f.text);
    let lines: Vec<&str> = f.text.lines().collect();
    let mut pipeline = f.pipeline("GitLab pipeline".into(), vec!["push".into()]);
    let stages = {
        let s = list_at(&entries, &["stages"]);
        if s.is_empty() { ["build", "test", "deploy"].map(str::to_string).to_vec() } else { s }
    };
    let mut names: Vec<&String> = Vec::new();
    for e in entries.iter().filter(|e| e.path.len() >= 2 && e.path[1] == "script" && !e.path[0].starts_with('.')) {
        if !names.contains(&&e.path[0]) {
            names.push(&e.path[0]);
        }
    }
    let mut staged: Vec<(usize, PipelineJob, bool)> = Vec::new();
    for id in names {
        let own: Vec<YamlEntry> = entries.iter().filter(|e| e.path[0] == *id).cloned().collect();
        let stage = value_at(&own, &[id, "stage"]).unwrap_or("test");
        let environment = value_at(&own, &[id, "environment"]).or_else(|| value_at(&own, &[id, "environment", "name"])).and_then(environment_name);
        let only = gitlab_only(&own, id);
        let (from, to) = (own[0].line, own.last().map_or(own[0].line, |e| e.line));
        let job_text = lines[from as usize - 1..to as usize].join("\n");
        let needs = list_at(&own, &[id, "needs"]);
        let has_needs = !needs.is_empty();
        let mut job = PipelineJob { id: id.clone(), name: id.clone(), needs, only: only.clone(), environment: environment.clone(), line: from, steps: vec![] };
        let mut seen = BTreeSet::new();
        for e in own.iter().filter(|e| e.path.len() >= 2 && e.path[1] == "script") {
            let raw = lines[e.line as usize - 1].trim();
            let text = raw.strip_prefix("script:").unwrap_or(raw).trim().trim_start_matches("- ");
            if matches!(text, "" | "|" | ">" | "|-" | ">-") || !seen.insert(e.line) {
                continue;
            }
            job.steps.push(plain_step(f, scripts, found, &pipeline, Some(id), text, &job_text, only.clone(), environment.clone(), e.line));
        }
        staged.push((stages.iter().position(|s| s == stage).unwrap_or(0), job, has_needs));
    }
    staged.sort_by_key(|s| s.0);
    // Without `needs`, a job waits for the stage before it.
    for i in 0..staged.len() {
        if !staged[i].2 {
            let before = staged[..i].iter().map(|s| s.0).filter(|s| *s < staged[i].0).max();
            staged[i].1.needs = staged.iter().filter(|s| Some(s.0) == before).map(|s| s.1.id.clone()).collect();
        }
    }
    pipeline.jobs = staged.into_iter().map(|s| s.1).collect();
    found.pipelines.push(pipeline);
}

#[allow(clippy::too_many_arguments)]
fn plain_step(
    f: &File, scripts: &Scripts, found: &mut Found, pipeline: &Pipeline, job: Option<&str>, text: &str, context: &str,
    only: Option<String>, environment: Option<String>, line: u32,
) -> PipelineStep {
    let hits = scripts.hits(f.root, text, context);
    let mut targets = Vec::new();
    for h in &hits {
        let env = h.environment.clone().or_else(|| environment.clone());
        found.route(f, h.platform, pipeline, job, &h.label, only.clone(), env, f.at(line));
        add_unique(&mut targets, h.platform);
    }
    PipelineStep { kinds: ordered(scripts.kinds(f.root, text), !hits.is_empty()), label: short_label(text), line, targets }
}

/// Other systems are read line by line, as one job. Only lines that do something known are kept.
pub fn read_plain(f: &File, scripts: &Scripts, found: &mut Found) {
    let mut pipeline = f.pipeline(f.system.to_string(), Vec::new());
    let mut steps = Vec::new();
    for (i, raw) in f.text.lines().enumerate() {
        let mut text = raw.trim().trim_start_matches("- ");
        for key in ["run:", "script:", "command:", "bash:", "pwsh:", "sh ", "bat "] {
            text = text.strip_prefix(key).unwrap_or(text).trim();
        }
        if text.is_empty() || text.starts_with(['#', '/']) || text.ends_with(':') {
            continue;
        }
        let step = plain_step(f, scripts, found, &pipeline, Some("all"), unquote(text), f.text, None, None, i as u32 + 1);
        if !step.kinds.is_empty() && !step.label.is_empty() {
            steps.push(step);
        }
    }
    pipeline.jobs.push(PipelineJob { id: "all".into(), name: f.system.to_string(), needs: vec![], only: None, environment: None, line: 1, steps });
    found.pipelines.push(pipeline);
}
