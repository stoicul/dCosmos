//! Compose, Kubernetes, wrangler, Terraform, CloudFormation / SAM / Serverless, Bicep, manifests and CI.

use super::code::service_from_env;
use super::tech::{self, tech};
use super::text::*;
use super::{Builder, End, Op, Source, Usage};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub(crate) struct ConfigState {
    /// Terraform resources by folder and `type.label`.
    tf_resources: BTreeMap<(PathBuf, String), String>,
    tf_blocks: Vec<TfBlock>,
}

struct TfBlock {
    dir: PathBuf,
    kind: String,
    address: String,
    /// `type.label` addresses in order, with the attribute they appear in.
    refs: Vec<(String, String)>,
}

pub fn is_config(name: &str, path: &Path) -> bool {
    let low = name.to_ascii_lowercase();
    if low.contains("lock") || path.components().any(|c| c.as_os_str() == "locales") {
        return false;
    }
    [".yml", ".yaml", ".tf", ".bicep"].iter().any(|e| low.ends_with(e))
        || matches!(low.as_str(), "wrangler.toml" | "wrangler.json" | "wrangler.jsonc" | "package.json" | "cargo.toml")
}

pub(crate) fn read_config(b: &mut Builder, state: &mut ConfigState, src: &Source, name: &str) {
    let low = name.to_ascii_lowercase();
    match low.as_str() {
        "wrangler.toml" => return read_wrangler(b, src, toml::from_str(src.text).unwrap_or(Value::Null)),
        "wrangler.json" | "wrangler.jsonc" => {
            let v = serde_json::from_str(&strip_json_comments(src.text)).unwrap_or(Value::Null);
            return read_wrangler(b, src, v);
        }
        "package.json" => return read_package_json(b, src),
        "cargo.toml" => return read_cargo(b, src),
        _ => {}
    }
    if low.ends_with(".tf") {
        read_terraform(b, state, src);
    } else if low.ends_with(".bicep") {
        read_bicep(b, src);
    } else if src.dir.ends_with(".github/workflows") {
        read_workflow(b, src, name);
    } else if low.contains("compose") {
        if !low.contains("test") {
            read_compose(b, src);
        }
    } else if low.starts_with("serverless") || src.text.contains("AWS::") {
        read_cloudformation(b, src);
    } else if src.text.contains("apiVersion:") {
        read_kubernetes(b, src);
    }
}

/// Image name without registry, namespace, tag or digest, and the tag.
fn split_image(image: &str) -> (String, Option<String>) {
    let last = image.rsplit('/').next().unwrap_or(image);
    let (name, tag) = match last.split_once(':') {
        Some((n, t)) => (n, (!t.contains('$')).then(|| t.to_string())),
        None => (last, None),
    };
    (name.split('@').next().unwrap_or(name).to_ascii_lowercase(), tag)
}

pub(super) fn image_tech(image: &str) -> Option<&'static str> {
    let (name, _) = split_image(image);
    tech::IMAGES.iter().find(|(k, _)| name.contains(k)).map(|(_, t)| *t)
}

/// `db` running PostgreSQL is shown as PostgreSQL, `orders-db` keeps its name.
fn instance_name(service: &str, t: &'static str) -> String {
    let generic = ["db", "database", "cache", "queue", "broker", "storage", "mail", "server"];
    let own = words(service);
    let tech_words = [words(tech(t).name), words(t), words(tech(t).family)].concat();
    if own.iter().all(|w| generic.contains(&w.as_str()) || tech_words.contains(w)) {
        tech(t).name.to_string()
    } else {
        service.to_string()
    }
}

#[derive(Default)]
struct ComposeService {
    line: u32,
    image: String,
    context: String,
    dockerfile: String,
    ports: Vec<String>,
    depends_on: Vec<String>,
    env: Vec<(String, String)>,
}

fn read_compose(b: &mut Builder, src: &Source) {
    let mut services: BTreeMap<String, ComposeService> = BTreeMap::new();
    for e in yaml_entries(src.text) {
        if e.path.len() < 2 || e.path[0] != "services" {
            continue;
        }
        let s = services.entry(e.path[1].clone()).or_default();
        if e.path.len() == 2 {
            s.line = e.line;
            continue;
        }
        let leaf = e.path.get(3).map(String::as_str).unwrap_or("");
        match (e.path[2].as_str(), leaf) {
            ("image", _) => s.image = e.value,
            ("build", "") | ("build", "context") => s.context = e.value,
            ("build", "dockerfile") => s.dockerfile = e.value,
            ("ports", "") => s.ports.extend(flow_list(&e.value)),
            ("ports", _) if e.path.len() == 4 => s.ports.push(e.value),
            ("depends_on", "") => s.depends_on.extend(flow_list(&e.value)),
            ("depends_on", l) if l.starts_with('-') => s.depends_on.push(e.value),
            ("depends_on", l) if e.path.len() == 4 => s.depends_on.push(l.to_string()),
            ("environment", l) if l.starts_with('-') => {
                if let Some((k, v)) = e.value.split_once('=') {
                    s.env.push((k.to_string(), v.to_string()));
                }
            }
            ("environment", l) if !l.is_empty() => s.env.push((l.to_string(), e.value)),
            _ => {}
        }
    }

    let mut ends: BTreeMap<&String, End> = BTreeMap::new();
    for (name, s) in &services {
        let ev = src.ev(s.line, format!("Compose service {name}"));
        let end = match image_tech(&s.image) {
            Some(t) => {
                let shown = instance_name(name, t);
                let key = b.declare_keyed(src, t, &format!("{}_r{}", match_name(&shown), src.root), &shown, ev);
                b.mark_compose(&key, src.root);
                if let Some(tag) = split_image(&s.image).1 {
                    b.fact(&key, format!("Version {tag}"));
                }
                End::Comp(key)
            }
            None => match compose_unit(b, src, name, s) {
                Some(u) => End::Unit(u),
                None => {
                    let key = b.declare_keyed(src, "container", &format!("{name}_r{}", src.root), name, ev);
                    b.mark_compose(&key, src.root);
                    let (image, _) = split_image(&s.image);
                    if !image.is_empty() {
                        b.fact(&key, format!("Image {image}"));
                    }
                    End::Comp(key)
                }
            },
        };
        if let End::Comp(key) = &end {
            for p in s.ports.iter().filter(|p| !p.contains('$')) {
                b.fact(key, format!("Port {p}"));
            }
        }
        ends.insert(name, end);
    }
    for (name, s) in &services {
        let from = &ends[name];
        let called = s.env.iter().filter_map(|(_, v)| {
            let after = v.split_once("://")?.1;
            let host = after.rsplit('@').next()?.split([':', '/', '?']).next()?;
            services.get_key_value(host).map(|(k, _)| k)
        });
        for target in called.chain(s.depends_on.iter().filter_map(|d| services.get_key_value(d).map(|(k, _)| k))) {
            match &ends[target] {
                End::Comp(key) => {
                    let gateway = matches!(from, End::Comp(k) if k == key);
                    if !gateway {
                        b.link_op(from.clone(), key, Op::Use);
                    }
                }
                unit => b.link(from.clone(), unit.clone(), "HTTP", false),
            }
        }
    }
}

/// Workspace project that a Compose service runs.
fn compose_unit(b: &Builder, src: &Source, name: &str, s: &ComposeService) -> Option<usize> {
    if !s.context.is_empty() && !s.context.contains('$') {
        let mut dir = src.dir.clone();
        for part in s.context.split(['/', '\\']).chain(s.dockerfile.split(['/', '\\']).filter(|p| !p.contains("ockerfile"))) {
            match part {
                "" | "." => {}
                ".." => {
                    dir.pop();
                }
                p => dir.push(p),
            }
        }
        if let Some(i) = b.units.iter().position(|u| u.dir == dir) {
            return Some(i);
        }
    }
    let (image, _) = split_image(&s.image);
    let same_root = |n: &str| b.units.iter().position(|u| u.root == src.root && u.is_called(n));
    (if image.is_empty() { None } else { same_root(&image) }).or_else(|| same_root(name))
}

fn read_kubernetes(b: &mut Builder, src: &Source) {
    let entries = yaml_entries(src.text);
    let named = |line: u32| {
        entries
            .iter()
            .filter(|e| e.line < line && e.path == ["metadata", "name"])
            .last()
            .map(|e| e.value.clone())
            .unwrap_or_default()
    };
    for e in &entries {
        if e.key() == "image" {
            if let Some(t) = image_tech(&e.value) {
                let shown = instance_name(&named(e.line), t);
                let id = format!("{}_r{}", match_name(&shown), src.root);
                let key = b.declare_keyed(src, t, &id, &shown, src.ev(e.line, "Kubernetes container"));
                b.mark_compose(&key, src.root);
            }
        } else if e.path == ["spec", "schedule"] {
            declare_cron(b, src, &e.value, e.line);
        }
    }
}

fn declare_cron(b: &mut Builder, src: &Source, expr: &str, line: u32) {
    let id = format!("{}_{}_{line}", src.unit.map_or(src.root + 1000, |u| u), src.rel);
    let key = b.declare_keyed(src, "cron", &id, &format!("Cron {expr}"), src.ev(line, "schedule"));
    if let Some(u) = src.unit {
        b.link_op(End::Unit(u), &key, Op::Consume);
    }
}

fn read_wrangler(b: &mut Builder, src: &Source, v: Value) {
    let Some(unit) = src.unit else { return };
    let me = End::Unit(unit);
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let text = |v: &Value, keys: &[&str]| keys.iter().find_map(|k| v[*k].as_str()).map(str::to_string);
    for (section, t, names) in [
        ("kv_namespaces", "kv", ["binding", "id"]),
        ("d1_databases", "d1", ["database_name", "binding"]),
        ("r2_buckets", "r2", ["bucket_name", "binding"]),
        ("vectorize", "vectorize", ["index_name", "binding"]),
        ("hyperdrive", "hyperdrive", ["binding", "id"]),
        ("workflows", "cfworkflow", ["name", "binding"]),
    ] {
        for item in list(&v[section]) {
            let Some(name) = text(&item, &names) else { continue };
            let key = b.declare(src, t, &name, src.ev(line_of(src.text, &name), format!("wrangler {section}")));
            if let Some(binding) = item["binding"].as_str() {
                b.fact(&key, format!("Binding {binding}"));
            }
            b.link_op(me.clone(), &key, Op::Use);
        }
    }
    for item in list(&v["durable_objects"]["bindings"]) {
        let Some(name) = text(&item, &["class_name", "name"]) else { continue };
        let key = b.declare(src, "durable-objects", &name, src.ev(line_of(src.text, &name), "wrangler durable_objects"));
        b.link_op(me.clone(), &key, Op::Use);
    }
    for (section, op) in [("producers", Op::Publish), ("consumers", Op::Consume)] {
        for item in list(&v["queues"][section]) {
            let Some(name) = text(&item, &["queue"]) else { continue };
            let key = b.declare(src, "cfqueue", &name, src.ev(line_of(src.text, &name), format!("wrangler queue {section}")));
            if let Some(binding) = item["binding"].as_str() {
                b.fact(&key, format!("Binding {binding}"));
            }
            for (field, label) in [("max_batch_size", "Batch size"), ("max_retries", "Retries")] {
                if let Some(n) = item[field].as_i64() {
                    b.fact(&key, format!("{label} {n}"));
                }
            }
            b.link_op(me.clone(), &key, op);
            if let Some(dlq) = item["dead_letter_queue"].as_str() {
                let dead = b.declare(src, "cfqueue", dlq, src.ev(line_of(src.text, dlq), "dead-letter queue"));
                b.fact(&dead, format!("Dead-letter queue of {name}"));
                b.link(End::Comp(key), End::Comp(dead), "failed messages", true);
            }
        }
    }
    for expr in list(&v["triggers"]["crons"]).iter().filter_map(Value::as_str) {
        declare_cron(b, src, expr, line_of(src.text, expr));
    }
    if v["ai"].is_object() {
        let key = b.declare(src, "workersai", "Workers AI", src.ev(line_of(src.text, "ai"), "wrangler ai"));
        b.link_op(me.clone(), &key, Op::Use);
    }
    if !list(&v["send_email"]).is_empty() {
        let key = b.declare(src, "cfemail", "Email Routing", src.ev(line_of(src.text, "send_email"), "wrangler send_email"));
        b.link_op(me.clone(), &key, Op::Use);
    }
    for item in list(&v["services"]) {
        let Some(name) = text(&item, &["service"]) else { continue };
        if let Some(target) = b.units.iter().position(|u| u.is_called(&name)) {
            b.link(me.clone(), End::Unit(target), "service binding", false);
        }
    }
    for var in v["vars"].as_object().into_iter().flat_map(|o| o.keys()) {
        if let Some((target, label, is_async)) = service_from_env(b, unit, var) {
            b.link(me.clone(), End::Unit(target), label, is_async);
        }
    }
}

fn read_package_json(b: &mut Builder, src: &Source) {
    let (Some(unit), Ok(v)) = (src.unit, serde_json::from_str::<Value>(src.text)) else { return };
    let has = |n: &str| v["dependencies"][n].is_string();
    // These load the driver by name, so no import shows it.
    if ["typeorm", "sequelize", "knex", "@mikro-orm/core"].iter().any(|o| has(o)) {
        for driver in ["pg", "mysql2", "mysql", "mssql", "better-sqlite3", "sqlite3", "mongodb"].iter().filter(|d| has(d)) {
            if let Some(t) = tech::module_tech(driver) {
                let ev = src.ev(line_of(src.text, &format!("\"{driver}\"")), format!("depends on {driver}"));
                b.use_tech(Usage { unit, tech: t, name: None, op: Op::Use, ev });
            }
        }
    }
}

fn read_cargo(b: &mut Builder, src: &Source) {
    let (Some(unit), Ok(v)) = (src.unit, toml::from_str::<Value>(src.text)) else { return };
    let Some(deps) = v["dependencies"].as_object() else { return };
    for (name, spec) in deps {
        let mut found = tech::module_tech(&name.replace('_', "-"));
        if name == "sqlx" {
            let features = spec["features"].to_string();
            found = ["postgres", "mysql", "sqlite"].into_iter().find(|f| features.contains(f));
        }
        if let Some(t) = found {
            let ev = src.ev(line_of(src.text, name), format!("depends on {name}"));
            b.use_tech(Usage { unit, tech: t, name: None, op: Op::Use, ev });
        }
    }
}

fn read_workflow(b: &mut Builder, src: &Source, name: &str) {
    let ev = src.ev(1, format!("workflow {name}"));
    let key = b.declare_keyed(src, "ghactions", &format!("r{}", src.root), "GitHub Actions", ev);
    b.item(&key, name);
    let deploys = src.text.to_ascii_lowercase().contains("deploy");
    let root = src.dir.parent().and_then(Path::parent).unwrap_or(&src.dir).to_path_buf();
    let targets: Vec<usize> = b
        .units
        .iter()
        .enumerate()
        .filter(|(_, u)| {
            u.info.kind != "library"
                && u.dir.strip_prefix(&root).is_ok_and(|rel| {
                    let rel = rel.to_string_lossy().replace('\\', "/");
                    let mentioned = |tail: &str| src.text.contains(&format!("{rel}{tail}"));
                    rel.is_empty() || mentioned("/") || src.text.contains(&format!("working-directory: {rel}"))
                })
        })
        .map(|(i, _)| i)
        .collect();
    for u in targets {
        b.link(End::Comp(key.clone()), End::Unit(u), if deploys { "deploy" } else { "build" }, true);
    }
}

fn read_bicep(b: &mut Builder, src: &Source) {
    let lines: Vec<&str> = src.text.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let Some(rest) = line.trim().strip_prefix("resource ") else { continue };
        let Some(kind) = quoted_after(rest, 0) else { continue };
        let Some(t) = tech::lookup(tech::BICEP, kind.split('@').next().unwrap_or("")) else { continue };
        let label = rest.split_whitespace().next().unwrap_or(tech(t).name);
        let name = lines[i + 1..]
            .iter()
            .take(6)
            .find_map(|l| l.trim().strip_prefix("name:"))
            .and_then(|v| quoted_after(v, 0))
            .map(|v| strip_interpolation(&v))
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| label.to_string());
        b.declare(src, t, &name, src.ev(i as u32 + 1, format!("Bicep {label}")));
    }
}

fn read_terraform(b: &mut Builder, state: &mut ConfigState, src: &Source) {
    let lines: Vec<&str> = src.text.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        let start = i;
        i += 1;
        let Some(rest) = lines[start].trim().strip_prefix("resource ") else { continue };
        let mut quoted = rest.split('"').skip(1).step_by(2);
        let (Some(kind), Some(label)) = (quoted.next(), quoted.next()) else { continue };
        let mut depth = 0i32;
        let mut attrs: BTreeMap<String, String> = BTreeMap::new();
        let mut refs = Vec::new();
        for (j, line) in lines.iter().enumerate().skip(start) {
            let code = line.split(" #").next().unwrap_or(line);
            if let Some((k, v)) = code.split_once('=') {
                let (k, v) = (k.trim().trim_matches('"').to_string(), v.trim());
                for word in v.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))) {
                    let mut parts = word.split('.');
                    if let (Some(t), Some(l)) = (parts.next(), parts.next()) {
                        if t.contains('_') && !t.starts_with("data") {
                            refs.push((k.clone(), format!("{t}.{l}")));
                        }
                    }
                }
                if depth == 1 && v.starts_with('"') {
                    attrs.entry(k).or_insert_with(|| unquote(v).to_string());
                }
            }
            depth += code.matches(['{', '[']).count() as i32 - code.matches(['}', ']']).count() as i32;
            i = j + 1;
            if depth <= 0 {
                break;
            }
        }
        let address = format!("{kind}.{label}");
        if let Some(t) = tech::lookup(tech::TERRAFORM, kind) {
            let name = ["name", "bucket", "identifier", "cluster_identifier", "function_name", "cluster_id", "replication_group_id", "queue_name"]
                .iter()
                .find_map(|k| attrs.get(*k))
                .map(|n| strip_interpolation(n))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| label.to_string());
            let key = b.declare(src, t, &name, src.ev(start as u32 + 1, format!("Terraform {address}")));
            for (attr, title) in [
                ("engine_version", "Engine version"), ("instance_class", "Instance"), ("node_type", "Node"), ("runtime", "Runtime"),
                ("billing_mode", "Billing"), ("schedule_expression", "Schedule"), ("schedule", "Schedule"),
            ] {
                if let Some(v) = attrs.get(attr).filter(|v| !v.contains("${")) {
                    b.fact(&key, format!("{title} {v}"));
                }
            }
            if let Some(engine) = attrs.get("engine") {
                b.engine(&key, engine);
            }
            state.tf_resources.insert((src.dir.clone(), address.clone()), key);
        }
        state.tf_blocks.push(TfBlock { dir: src.dir.clone(), kind: kind.to_string(), address, refs });
    }
}

/// Terraform resources refer to each other across files, so their links come last.
pub(crate) fn link_configs(b: &mut Builder, state: ConfigState) {
    for block in &state.tf_blocks {
        let find = |address: &String| state.tf_resources.get(&(block.dir.clone(), address.clone())).cloned();
        let by_attr = |names: &[&str]| {
            block.refs.iter().filter(|(a, _)| names.contains(&a.as_str())).find_map(|(_, r)| find(r))
        };
        let pair = match block.kind.as_str() {
            "aws_lambda_event_source_mapping" => Some((by_attr(&["event_source_arn"]), by_attr(&["function_name"]), "trigger")),
            "aws_sns_topic_subscription" => Some((by_attr(&["topic_arn"]), by_attr(&["endpoint"]), "subscription")),
            "aws_cloudwatch_event_target" => Some((by_attr(&["rule"]), by_attr(&["arn"]), "event")),
            "aws_s3_bucket_notification" => {
                Some((by_attr(&["bucket"]), by_attr(&["queue_arn", "lambda_function_arn", "topic_arn"]), "object event"))
            }
            _ => None,
        };
        if let Some((from, to, label)) = pair {
            if let (Some(from), Some(to)) = (from, to) {
                b.link(End::Comp(from), End::Comp(to), label, true);
            }
            continue;
        }
        let Some(own) = find(&block.address) else { continue };
        for (attr, r) in &block.refs {
            let Some(target) = find(r).filter(|t| *t != own) else { continue };
            if attr == "deadLetterTargetArn" {
                b.link(End::Comp(own.clone()), End::Comp(target), "failed messages", true);
            } else if own.starts_with("lambda|") || own.starts_with("ecs|") || own.starts_with("cloudrun|") {
                b.link_op(End::Comp(own.clone()), &target, Op::Use);
            }
        }
    }
}

fn read_cloudformation(b: &mut Builder, src: &Source) {
    let entries = yaml_entries(src.text);
    let mut logical: BTreeMap<String, String> = BTreeMap::new();
    for e in entries.iter().filter(|e| e.key() == "Type" && e.path.len() >= 2) {
        let Some(t) = tech::lookup(tech::CLOUDFORMATION, &e.value) else { continue };
        let id = &e.path[e.path.len() - 2];
        let parent: Vec<&str> = e.path[..e.path.len() - 1].iter().map(String::as_str).collect();
        let prop = |names: &[&str]| {
            entries
                .iter()
                .find(|x| x.path.len() == parent.len() + 2 && x.starts_with(&parent) && names.contains(&x.key()))
                .map(|x| strip_interpolation(&x.value))
                .filter(|v| !v.is_empty() && !v.starts_with('!'))
        };
        let name = prop(&["QueueName", "TopicName", "BucketName", "TableName", "FunctionName", "DBInstanceIdentifier", "Name"])
            .unwrap_or_else(|| id.clone());
        let key = b.declare(src, t, &name, src.ev(e.line, format!("CloudFormation {id}")));
        if let Some(engine) = prop(&["Engine"]) {
            b.engine(&key, &engine);
        }
        logical.insert(id.clone(), key);
    }

    let Some(unit) = src.unit else { return };
    for e in &entries {
        let in_events = e.path.iter().any(|p| p == "events" || p == "Events");
        if !in_events {
            continue;
        }
        let referenced = logical.iter().find(|(id, _)| {
            e.value.split(|c: char| !c.is_ascii_alphanumeric()).any(|w| w == id.as_str())
        });
        if let Some((_, key)) = referenced {
            b.link_op(End::Unit(unit), key, Op::Consume);
            continue;
        }
        let event = e.path.iter().rev().find_map(|p| match p.as_str() {
            "sqs" => Some("sqs"),
            "sns" => Some("sns"),
            "stream" => Some("kinesis"),
            "s3" => Some("s3"),
            "eventBridge" => Some("eventbridge"),
            "schedule" => Some("cron"),
            "http" | "httpApi" => Some("apigateway"),
            _ => None,
        });
        match event {
            Some("cron") if e.value.starts_with("rate(") || e.value.starts_with("cron(") => declare_cron(b, src, &e.value, e.line),
            Some("apigateway") => {
                let id = format!("{unit}_serverless");
                let key = b.declare_keyed(src, "apigateway", &id, "API Gateway", src.ev(e.line, "HTTP event"));
                b.link_op(End::Unit(unit), &key, Op::Consume);
            }
            Some(t) if t != "cron" && (e.value.starts_with("arn:") || e.key() == t && !e.value.is_empty()) => {
                let name = strip_interpolation(e.value.rsplit(':').next().unwrap_or(&e.value));
                if !name.is_empty() && !name.starts_with('!') {
                    let key = b.declare(src, t, &name, src.ev(e.line, format!("{t} event")));
                    b.link_op(End::Unit(unit), &key, Op::Consume);
                }
            }
            _ => {}
        }
    }
}
