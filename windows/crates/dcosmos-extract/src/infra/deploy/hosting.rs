//! Files that describe where something runs: hosting configs, infrastructure code, Kubernetes and Compose.

use super::{Found, Project};
use crate::infra::config::image_tech;
use crate::infra::text::*;
use dcosmos_core::{DeployItem, DeployRoute};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;

/// `name` is in lower case.
pub fn is_hosting(name: &str) -> bool {
    let compose = name.contains("compose") && !name.contains("test");
    matches!(
        name,
        "wrangler.toml" | "wrangler.json" | "wrangler.jsonc" | "vercel.json" | "netlify.toml" | "fly.toml" | "render.yaml" | "railway.json"
            | "railway.toml" | "heroku.yml" | "firebase.json" | "amplify.yml" | "cdk.json" | "sst.config.ts" | "azure.yaml"
            | "staticwebapp.config.json" | "cname" | "eas.json"
    ) || is_dockerfile(name)
        || name.starts_with(".env.")
        || compose && is_yaml(name)
        || [".yml", ".yaml", ".tf", ".tfvars", ".bicep"].iter().any(|e| name.ends_with(e)) && !name.contains("lock")
}

fn is_yaml(name: &str) -> bool {
    name.ends_with(".yml") || name.ends_with(".yaml")
}

fn is_dockerfile(name: &str) -> bool {
    name == "dockerfile" || name.starts_with("dockerfile.") || name.ends_with(".dockerfile")
}

fn toml_value(text: &str) -> Value {
    toml::from_str(text).unwrap_or(Value::Null)
}

fn json_value(text: &str) -> Value {
    serde_json::from_str(&strip_json_comments(text)).unwrap_or(Value::Null)
}

/// Words of an environment in a file name: `docker-compose.prod.yml`, `values-staging.yaml`, `.env.production`.
fn environment_in(name: &str) -> Option<&'static str> {
    let w = words(name);
    let has = |list: &[&str]| w.iter().any(|x| list.contains(&x.as_str()));
    if has(&["prod", "production", "live", "prd"]) {
        Some("production")
    } else if has(&["staging", "stage", "stg"]) {
        Some("staging")
    } else if has(&["preview"]) {
        Some("preview")
    } else if has(&["dev", "development", "local", "override"]) {
        Some("development")
    } else {
        None
    }
}

/// Environment named by a folder such as `overlays/prod` or `environments/staging`.
fn environment_folder(rel: &str) -> Option<&'static str> {
    rel.rsplit('/').skip(1).find_map(environment_in)
}

fn first_line(text: &str, start: &str) -> Option<(u32, String)> {
    text.lines().enumerate().find_map(|(i, l)| {
        let rest = l.trim().strip_prefix(start)?.trim_start();
        Some((i as u32 + 1, unquote(rest.strip_prefix(['=', ':'])?.trim()).to_string()))
    })
}

pub fn read_hosting(p: &Project, path: &Path, name: &str, text: &str, found: &mut Found) {
    let dir = path.parent().unwrap_or(path);
    let folder = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
    let rel = p.evidence(path, 1, "").file;
    let ev = |line: u32, note: &str| p.evidence(path, line, note);
    let str_of = |v: &Value| v.as_str().unwrap_or("").to_string();

    if is_dockerfile(name) {
        let base = text.lines().rev().find_map(|l| {
            let l = l.trim();
            l.get(..5).filter(|f| f.eq_ignore_ascii_case("FROM "))?;
            l[5..].split_whitespace().find(|w| !w.starts_with("--")).map(str::to_string)
        });
        let note = base.filter(|b| !b.contains('$')).map_or("Dockerfile".to_string(), |b| format!("runs on {b}"));
        found.images.push(DeployItem { name: if rel.contains('/') { rel.rsplit_once('/').unwrap().0.to_string() } else { folder }, evidence: ev(1, &note) });
        return;
    }
    if let Some(env) = name.strip_prefix(".env.") {
        // Only the name of the file is used, never what it holds.
        if let Some(env) = environment_in(env) {
            found.environment(None, env);
        }
        return;
    }
    match name {
        "wrangler.toml" | "wrangler.json" | "wrangler.jsonc" => {
            let v = if name.ends_with(".toml") { toml_value(text) } else { json_value(text) };
            let id = if v["pages_build_output_dir"].is_string() { "cfpages" } else { "cfworkers" };
            let worker = v["name"].as_str().unwrap_or(&folder).to_string();
            found.item(id, &worker, ev(line_of(text, "name"), "wrangler config"));
            let envs = v["env"].as_object().cloned().unwrap_or_default();
            for (env, settings) in std::iter::once((None, &v)).chain(envs.iter().map(|(k, e)| (Some(k), e))) {
                if let Some(env) = env {
                    found.environment(Some(id), env);
                }
                let one = std::iter::once(&settings["route"]).chain(settings["routes"].as_array().into_iter().flatten());
                for r in one {
                    let pattern = r.as_str().or(r["pattern"].as_str()).unwrap_or("");
                    let domain = pattern.trim_start_matches("*.").split('/').next().unwrap_or("");
                    if !domain.is_empty() {
                        found.fact(id, format!("Domain {domain}"));
                    }
                }
            }
        }
        "vercel.json" => {
            let v = json_value(text);
            found.item("vercel", &folder, ev(1, "vercel.json"));
            let regions: Vec<&str> = v["regions"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            if !regions.is_empty() {
                found.fact("vercel", format!("Region {}", regions.join(", ")));
            }
            for c in v["crons"].as_array().into_iter().flatten() {
                found.fact("vercel", format!("Schedule {} {}", str_of(&c["schedule"]), str_of(&c["path"])));
            }
        }
        "netlify.toml" => found.item("netlify", &folder, ev(1, "netlify.toml")),
        "fly.toml" => {
            let v = toml_value(text);
            found.item("fly", v["app"].as_str().unwrap_or(&folder), ev(line_of(text, "app"), "fly.toml"));
            if let Some(r) = v["primary_region"].as_str() {
                found.fact("fly", format!("Region {r}"));
            }
        }
        "render.yaml" => {
            for e in yaml_entries(text).iter().filter(|e| e.path.len() == 3 && e.path[0] == "services") {
                match e.key() {
                    "name" => found.item("render", &e.value, ev(e.line, "Render service")),
                    "region" => found.fact("render", format!("Region {}", e.value)),
                    _ => {}
                }
            }
        }
        "railway.json" | "railway.toml" => found.item("railway", &folder, ev(1, name)),
        "heroku.yml" => found.item("heroku", &folder, ev(1, name)),
        "amplify.yml" => found.item("amplify", &folder, ev(1, name)),
        "firebase.json" => {
            let v = json_value(text);
            for part in ["hosting", "functions", "firestore", "storage", "apphosting"] {
                if !v[part].is_null() {
                    found.item("firebase", part, ev(line_of(text, &format!("\"{part}\"")), "firebase.json"));
                }
            }
        }
        "cdk.json" => found.item("cdk", &folder, ev(1, name)),
        "sst.config.ts" => found.item("sst", &folder, ev(1, name)),
        "azure.yaml" => {
            let app = first_line(text, "name").map_or(folder, |(_, n)| n);
            found.item("bicep", &app, ev(1, "Azure Developer CLI"));
        }
        "staticwebapp.config.json" => found.item("staticwebapps", &folder, ev(1, name)),
        "cname" => {
            let domain = text.trim();
            if domain.contains('.') && !domain.contains(char::is_whitespace) {
                found.item("ghpages", &folder, ev(1, "CNAME"));
                found.fact("ghpages", format!("Domain {domain}"));
            }
        }
        "eas.json" => {
            found.item("eas", &folder, ev(1, name));
            let v = json_value(text);
            let profiles: Vec<String> = v["build"].as_object().into_iter().flat_map(|o| o.keys().cloned()).collect();
            if !profiles.is_empty() {
                found.fact("eas", format!("Build profiles {}", profiles.join(", ")));
            }
        }
        _ if name.ends_with(".tf") => read_terraform(p, path, &rel, &folder, text, found),
        _ if name.ends_with(".tfvars") => {
            if let Some(env) = environment_in(name).or_else(|| environment_folder(&rel)) {
                found.environment(Some("terraform"), env);
            }
        }
        _ if name.ends_with(".bicep") => {
            found.item("bicep", if folder.is_empty() { name } else { &folder }, ev(1, name));
        }
        _ if name.contains("compose") => read_compose(p, path, name, text, found),
        _ if name.starts_with("pulumi.") => {
            if let Some(stack) = name.strip_prefix("pulumi.").and_then(|n| n.rsplit_once('.')).map(|x| x.0) {
                found.environment(Some("pulumi"), stack);
                if let Some((_, region)) = first_line(text, "aws:region") {
                    found.fact("pulumi", format!("Region {region}"));
                }
            } else {
                let (line, app) = first_line(text, "name").unwrap_or((1, folder));
                found.item("pulumi", &app, ev(line, "Pulumi project"));
            }
        }
        _ => read_yaml(p, path, &rel, name, &folder, text, found),
    }
}

fn read_terraform(p: &Project, path: &Path, rel: &str, folder: &str, text: &str, found: &mut Found) {
    let env = environment_folder(rel);
    // A module is used by the folders that deploy it, so it is not one itself.
    let is_module = rel.split('/').any(|d| d == "modules");
    if let Some(at) = text.lines().position(|l| l.starts_with("resource ") || l.starts_with("module ")).filter(|_| !is_module) {
        found.item("terraform", folder, p.evidence(path, at as u32 + 1, "Terraform"));
        if let Some(env) = env {
            found.environment(Some("terraform"), env);
        }
    }
    let mut in_provider = false;
    for l in text.lines() {
        if l.starts_with("provider ") {
            in_provider = true;
        } else if l.starts_with('}') {
            in_provider = false;
        } else if let Some((k, v)) = l.split_once('=').filter(|_| in_provider) {
            if matches!(k.trim(), "region" | "location") && v.trim().starts_with('"') {
                found.fact("terraform", format!("Region {}", unquote(v)));
            }
        }
    }
}

fn read_compose(p: &Project, path: &Path, name: &str, text: &str, found: &mut Found) {
    let entries = yaml_entries(text);
    let mut services: BTreeMap<&str, (u32, String)> = BTreeMap::new();
    for e in entries.iter().filter(|e| e.path.len() >= 2 && e.path[0] == "services") {
        let s = services.entry(&e.path[1]).or_insert((e.line, String::new()));
        if e.path.len() == 3 && e.key() == "image" {
            s.1 = e.value.clone();
        }
    }
    // A file with only databases is a helper for local work and not a deployment.
    let own: Vec<_> = services.into_iter().filter(|(_, (_, image))| image_tech(image).is_none()).collect();
    for (service, (line, _)) in &own {
        found.item("compose", service, p.evidence(path, *line, format!("service in {name}")));
    }
    if let Some(env) = environment_in(name).filter(|_| !own.is_empty()) {
        found.environment(Some("compose"), env);
    }
}

fn read_yaml(p: &Project, path: &Path, rel: &str, name: &str, folder: &str, text: &str, found: &mut Found) {
    let ev = |line: u32, note: &str| p.evidence(path, line, note);
    if name.starts_with("serverless") && text.contains("provider") {
        let entries = yaml_entries(text);
        let service = entries.iter().find(|e| e.path == ["service"] || e.path == ["service", "name"]);
        found.item("serverless", service.map_or(folder, |e| &e.value), ev(service.map_or(1, |e| e.line), "Serverless Framework"));
        if let Some(r) = entries.iter().find(|e| e.path == ["provider", "region"]) {
            found.fact("serverless", format!("Region {}", r.value));
        }
        return;
    }
    if name == "chart.yaml" {
        let (line, chart) = first_line(text, "name").unwrap_or((1, folder.to_string()));
        return found.item("kubernetes", &chart, ev(line, "Helm chart"));
    }
    if name.starts_with("values") {
        // `values.yaml` also belongs to other tools, so it says nothing alone.
        if let Some(env) = environment_in(name).filter(|_| path.parent().is_some_and(|d| d.join("Chart.yaml").is_file())) {
            found.environment(Some("kubernetes"), env);
        }
        return;
    }
    if name == "app.yaml" && first_line(text, "runtime").is_some() && !text.contains("apiVersion:") {
        let runtime = first_line(text, "runtime").map(|x| x.1).unwrap_or_default();
        let service = first_line(text, "service").map_or(folder.to_string(), |x| x.1);
        found.item("appengine", &service, ev(1, "app.yaml"));
        return found.fact("appengine", format!("Runtime {runtime}"));
    }
    if rel.ends_with(".do/app.yaml") {
        return found.item("doapps", &first_line(text, "name").map_or(folder.to_string(), |x| x.1), ev(1, "app spec"));
    }
    if rel.ends_with("config/deploy.yml") && first_line(text, "service").is_some() && text.contains("servers:") {
        let (line, service) = first_line(text, "service").unwrap();
        found.item("server", &service, ev(line, "Kamal"));
        return;
    }
    if text.contains("AWS::") && text.contains("Resources:") {
        let line = line_of(text, "Resources:");
        return found.item("cloudformation", folder, ev(line, "CloudFormation template"));
    }
    if text.contains("apiVersion:") && text.contains("kind:") {
        read_kubernetes(p, path, rel, text, found);
    }
}

fn read_kubernetes(p: &Project, path: &Path, rel: &str, text: &str, found: &mut Found) {
    let mut kind = String::new();
    let mut any = false;
    for e in yaml_entries(text) {
        if e.path == ["kind"] {
            kind = e.value.clone();
            let syncs = match kind.as_str() {
                "Application" if text.contains("argoproj.io") => Some("Argo CD"),
                "Kustomization" if text.contains("fluxcd.io") => Some("Flux"),
                _ => None,
            };
            if let Some(tool) = syncs {
                found.add_route("kubernetes", DeployRoute {
                    kind: "pipeline".into(),
                    pipeline: None,
                    job: None,
                    label: tool.into(),
                    triggers: vec!["change in Git".into()],
                    environment: None,
                    evidence: p.evidence(path, e.line, tool),
                });
            }
        }
        let workload = matches!(kind.as_str(), "Deployment" | "StatefulSet" | "DaemonSet" | "CronJob" | "Rollout");
        if workload && e.path == ["metadata", "name"] {
            found.item("kubernetes", &e.value, p.evidence(path, e.line, format!("Kubernetes {kind}")));
            any = true;
        } else if workload && e.path == ["metadata", "namespace"] && !e.value.contains("{{") {
            found.fact("kubernetes", format!("Namespace {}", e.value));
        } else if kind == "Ingress" && e.key() == "host" && !e.value.contains("{{") {
            found.fact("kubernetes", format!("Domain {}", e.value));
        }
    }
    if any || kind == "Kustomization" && rel.contains("overlays/") {
        if let Some(env) = environment_folder(rel) {
            found.environment(Some("kubernetes"), env);
        }
    }
}
