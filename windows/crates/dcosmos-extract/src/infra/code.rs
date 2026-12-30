//! Technologies, queues, tables and calls to other services found in source code.

use super::tech::{self, tech};
use super::text::{quoted_after, words};
use super::{Builder, End, Op, Source, Usage};
use crate::schema_sql_prisma::extract_sql;

pub fn is_code(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    let known = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".swift", ".sql", ".prisma"];
    known.iter().any(|e| low.ends_with(e))
        && ![".test.", ".spec.", ".stories.", ".d.ts", ".min.js", "_test.go", "_test.py"].iter().any(|t| low.contains(t))
        && !low.starts_with("test_")
        && low != "tests.rs"
}

pub fn read_code(b: &mut Builder, src: &Source, name: &str) {
    let low = name.to_ascii_lowercase();
    if low.ends_with(".sql") {
        for s in extract_sql(&src.rel, src.text).symbols {
            if s.kind == "table" {
                let bare = s.name.rsplit('.').next().unwrap_or(&s.name).trim_matches(['"', '`', '[', ']', '\'']);
                b.table(src, None, bare);
            }
        }
        return;
    }
    if low.ends_with(".prisma") {
        read_prisma(b, src);
        return;
    }
    let Some(unit) = src.unit else { return };

    // Rust keeps its unit tests in the same file.
    let text = match src.text.find("#[cfg(test)]") {
        Some(at) if low.ends_with(".rs") => &src.text[..at],
        _ => src.text,
    };
    let lines: Vec<&str> = text.lines().collect();
    let comment = if low.ends_with(".py") { "#" } else { "//" };
    let mut techs: Vec<&'static str> = Vec::new();
    let mut is_iac = false;

    for (i, raw) in lines.iter().enumerate() {
        let line = raw.trim();
        let no = i as u32 + 1;
        if line.starts_with(comment) || line.starts_with('*') || line.starts_with("/*") {
            continue;
        }
        for module in imported_modules(line, &low) {
            is_iac |= ["aws-cdk-lib", "@aws-cdk/", "@pulumi/", "sst"].iter().any(|m| module.starts_with(m));
            if let Some(t) = tech::module_tech(&module) {
                if !techs.contains(&t) {
                    techs.push(t);
                    for op in file_ops(t, text) {
                        b.use_tech(Usage { unit, tech: t, name: None, op, ev: src.ev(no, format!("imports {module}")) });
                    }
                }
            }
        }
        for call in ["boto3.client(", "boto3.resource(", ".client(service_name="] {
            if let Some(t) = line
                .find(call)
                .and_then(|at| quoted_after(line, at))
                .and_then(|s| tech::lookup(tech::BOTO3, &s))
            {
                if !techs.contains(&t) {
                    techs.push(t);
                }
                for op in file_ops(t, text) {
                    b.use_tech(Usage { unit, tech: t, name: None, op, ev: src.ev(no, "creates the AWS client") });
                }
            }
        }
        for at in line.match_indices("https://").map(|(at, _)| at + 8) {
            if line.contains("placeholder") {
                break;
            }
            if let Some((host, t)) = tech::HOSTS.iter().find(|(h, _)| line[at..].starts_with(h)) {
                b.use_tech(Usage { unit, tech: t, name: None, op: Op::Use, ev: src.ev(no, format!("calls {host}")) });
            }
        }
        read_tables(b, src, &lines, i);
        if line.contains("env") {
            read_env_links(b, src, unit, line, no);
        }
    }

    for (i, raw) in lines.iter().enumerate() {
        let line = raw.trim();
        if line.starts_with(comment) || line.starts_with('*') {
            continue;
        }
        for t in &techs {
            read_named_use(b, src, unit, t, &lines, i, text);
        }
        if is_iac {
            read_construct(b, src, &lines, i);
        }
    }
}

fn read_prisma(b: &mut Builder, src: &Source) {
    let provider = src.text.split("datasource ").nth(1).and_then(|d| {
        let line = d.lines().find(|l| l.trim().starts_with("provider"))?;
        quoted_after(line, 0)
    });
    let t = match provider.as_deref() {
        Some("postgresql" | "postgres" | "cockroachdb") => Some("postgres"),
        Some("mysql") => Some("mysql"),
        Some("sqlite") => Some("sqlite"),
        Some("mongodb") => Some("mongodb"),
        Some("sqlserver") => Some("mssql"),
        _ => None,
    };
    if let (Some(t), Some(unit)) = (t, src.unit) {
        let line = super::text::line_of(src.text, "datasource ");
        b.use_tech(Usage { unit, tech: t, name: None, op: Op::Use, ev: src.ev(line, "Prisma datasource") });
    }
    for line in src.text.lines() {
        if let Some(model) = line.strip_prefix("model ") {
            b.table(src, t.map(|t| tech(t).family), model.trim_end_matches('{').trim());
        }
    }
}

/// Modules named on an import line, in the spelling of `tech::MODULES`.
fn imported_modules(line: &str, file: &str) -> Vec<String> {
    let ext = file.rsplit('.').next().unwrap_or("");
    match ext {
        "py" => {
            if let Some((module, names)) = line.strip_prefix("from ").and_then(|r| r.split_once(" import ")) {
                let base = module.trim();
                let mut out = vec![base.to_string()];
                out.extend(names.split(',').map(|n| format!("{base}.{}", n.trim().split(' ').next().unwrap_or(""))));
                out
            } else if let Some(rest) = line.strip_prefix("import ") {
                rest.split(',').map(|m| m.trim().split(' ').next().unwrap_or("").to_string()).collect()
            } else {
                Vec::new()
            }
        }
        "go" => {
            let quoted = line.ends_with('"') && !line.contains(['(', '=', ':', ',']);
            if quoted { quoted_after(line, 0).into_iter().collect() } else { Vec::new() }
        }
        "rs" => line
            .strip_prefix("pub use ")
            .or_else(|| line.strip_prefix("use "))
            .map(|r| r.split("::").next().unwrap_or("").trim_end_matches(';').replace('_', "-"))
            .into_iter()
            .collect(),
        "swift" => line.strip_prefix("import ").map(|m| m.trim().to_string()).into_iter().collect(),
        _ => {
            if line.starts_with("import type ") {
                return Vec::new();
            }
            [" from ", "}from", "import ", "import(", "require("]
                .iter()
                .filter_map(|k| {
                    let at = line.find(k)? + k.len();
                    let rest = line[at..].trim_start();
                    if rest.starts_with(['"', '\'']) { quoted_after(rest, 0) } else { None }
                })
                .take(1)
                .collect()
        }
    }
}

const PUBLISH: &[&str] = &[
    "SendMessage", "send_message", "PublishCommand", "PublishBatch", ".publish(", "PutEvents", "put_events", "PutRecord", "put_record",
    ".producer(", "Producer(", "new Queue(", "@InjectQueue(", "sendToQueue(", "basic_publish(", "createSender(", "createProducer(",
    ".delay(", ".apply_async(", "StartExecution", "start_execution", "createTask(",
];
const CONSUME: &[&str] = &[
    "ReceiveMessage", "receive_message", "Consumer.create(", ".consumer(", "Consumer(", "new Worker(", "@Processor(", ".consume(",
    "basic_consume(", "createReceiver(", "createProcessor(", ".subscription(", "@app.task", "@shared_task", "@MessagePattern(",
    "@EventPattern(", "@SqsMessageHandler(",
];

fn file_ops(t: &str, text: &str) -> Vec<Op> {
    if !matches!(tech(t).kind, "queue" | "topic" | "stream") {
        return vec![Op::Use];
    }
    let mut ops = Vec::new();
    if PUBLISH.iter().any(|k| text.contains(k)) {
        ops.push(Op::Publish);
    }
    if CONSUME.iter().any(|k| text.contains(k)) {
        ops.push(Op::Consume);
    }
    if ops.is_empty() { vec![Op::Use] } else { ops }
}

/// First string literal after `token`, also when the call wraps onto the next lines.
fn literal_after(lines: &[&str], i: usize, token: &str) -> Option<String> {
    let at = lines[i].find(token)? + token.len();
    if let Some(s) = quoted_after(lines[i], at) {
        return Some(s);
    }
    let open = lines[i][at..].trim();
    if !(open.is_empty() || open.ends_with('{') || open.ends_with('(')) {
        return None;
    }
    lines.iter().skip(i + 1).take(2).find_map(|l| quoted_after(l, 0))
}

/// Names of queues, topics and buckets, with the direction of the call.
fn read_named_use(b: &mut Builder, src: &Source, unit: usize, t: &'static str, lines: &[&str], i: usize, text: &str) {
    let calls: &[(&str, Op)] = match t {
        "bullmq" => &[
            ("new Queue(", Op::Publish), ("@InjectQueue(", Op::Publish), ("new Worker(", Op::Consume), ("@Processor(", Op::Consume),
        ],
        "kafka" => &[("topic: ", Op::Use), ("topics: ", Op::Consume), ("topic=", Op::Use)],
        "rabbitmq" => &[("sendToQueue(", Op::Publish), (".consume(", Op::Consume), ("routing_key=", Op::Publish), ("queue=", Op::Consume)],
        "pubsub" => &[(".topic(", Op::Publish), (".subscription(", Op::Consume)],
        "servicebus" => &[("createSender(", Op::Publish), ("createReceiver(", Op::Consume), ("queue_name=", Op::Use)],
        "sqs" => &[("QueueName: ", Op::Use), ("QueueName=", Op::Use)],
        "s3" | "gcs" => &[("Bucket: ", Op::Use), ("Bucket=", Op::Use), (".bucket(", Op::Use)],
        _ => &[],
    };
    let line = lines[i];
    let mut add = |name: String, op: Op| {
        let ops = if op == Op::Use { file_ops(t, text) } else { vec![op] };
        for op in ops {
            let ev = src.ev(i as u32 + 1, match op {
                Op::Publish => "publishes here",
                Op::Consume => "consumes here",
                Op::Use => "used here",
            });
            b.use_tech(Usage { unit, tech: t, name: Some(name.clone()), op, ev });
        }
    };
    for (token, op) in calls {
        if let Some(name) = literal_after(lines, i, token) {
            if name.len() < 80 && !name.contains([' ', '$', '{', '/']) {
                add(name, *op);
            }
        }
    }
    let marker = match t {
        "sqs" | "azurequeue" | "servicebus" => "QUEUE",
        "sns" | "kafka" | "pubsub" => "TOPIC",
        "s3" | "gcs" | "r2" => "BUCKET",
        _ => return,
    };
    if line.contains("env") {
        for id in upper_identifiers(line).filter(|id| id.contains(marker) && *id != marker) {
            let trimmed = ["_URL", "_ARN", "_NAME"].iter().fold(id, |s, x| s.strip_suffix(x).unwrap_or(s));
            add(trimmed.to_ascii_lowercase().replace('_', "-"), Op::Use);
        }
    }
}

fn upper_identifiers(line: &str) -> impl Iterator<Item = &str> {
    line.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .filter(|w| w.len() > 3 && w.contains('_') && w.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_'))
}

/// `BACKEND_API_URL` in one project points at the project called `backend`.
fn read_env_links(b: &mut Builder, src: &Source, unit: usize, line: &str, no: u32) {
    for id in upper_identifiers(line) {
        if id.ends_with("SMTP_HOST") {
            b.use_tech(Usage { unit, tech: "smtp", name: None, op: Op::Use, ev: src.ev(no, format!("reads {id}")) });
        }
        if let Some((target, label, is_async)) = service_from_env(b, unit, id) {
            b.link(End::Unit(unit), End::Unit(target), label, is_async);
        }
    }
}

/// Workspace service that an environment variable name points to.
pub(crate) fn service_from_env(b: &Builder, from: usize, id: &str) -> Option<(usize, &'static str, bool)> {
    let base = ["_URL", "_HOST", "_ORIGIN", "_ENDPOINT", "_BASE", "_URI"].iter().find_map(|s| id.strip_suffix(s))?;
    let base = ["NEXT_PUBLIC_", "EXPO_PUBLIC_", "REACT_APP_", "PUBLIC_", "VITE_"].iter().find_map(|p| base.strip_prefix(p)).unwrap_or(base);
    let parts = words(base);
    let servers = || b.units.iter().enumerate().filter(|(i, u)| *i != from && u.is_server());
    let webhook = parts.iter().any(|p| p == "webhook");
    let label = if webhook { "webhook" } else { "HTTP" };
    let named: Vec<usize> = servers()
        .filter(|(_, u)| {
            let own = words(&u.info.name);
            !own.is_empty() && parts.windows(own.len()).any(|w| w == own)
        })
        .map(|(i, _)| i)
        .collect();
    if let [only] = named[..] {
        return Some((only, label, webhook));
    }
    let apis: Vec<usize> = servers().filter(|(_, u)| u.info.kind == "api").map(|(i, _)| i).collect();
    let generic = webhook || parts.iter().any(|p| p == "api" || p == "backend");
    // `STRIPE_API_URL` names someone else's API.
    let third_party = parts.iter().any(|p| {
        tech::TECHS.iter().any(|t| t.id == p || t.provider == "saas" && words(t.name).contains(p) && p != "api")
    });
    match apis[..] {
        [only] if generic && !third_party => Some((only, label, webhook)),
        _ => None,
    }
}

fn read_tables(b: &mut Builder, src: &Source, lines: &[&str], i: usize) {
    let line = lines[i];
    for (token, family) in [
        ("pgTable(", Some("postgres")),
        ("mysqlTable(", Some("mysql")),
        ("sqliteTable(", None),
        ("@Entity(", None),
        ("__tablename__ =", None),
        ("mongoose.model(", Some("mongodb")),
        ("TableName: ", Some("dynamodb")),
        ("dynamodb.Table(", Some("dynamodb")),
    ] {
        if line.contains(token) {
            if let Some(name) = literal_after(lines, i, token) {
                b.table(src, family, &name);
            }
        }
    }
}

fn read_construct(b: &mut Builder, src: &Source, lines: &[&str], i: usize) {
    for (at, _) in lines[i].match_indices("new ") {
        let rest = &lines[i][at + 4..];
        let ctor = rest.split(['(', '<']).next().unwrap_or("").trim();
        let hit = tech::CONSTRUCTS
            .iter()
            .filter(|(k, _)| ctor == *k || ctor.strip_suffix(k).is_some_and(|p| p.ends_with('.') || p.ends_with("aws_")))
            .max_by_key(|(k, _)| k.len());
        let Some((_, t)) = hit else { continue };
        let name = literal_after(lines, i, ctor).unwrap_or_else(|| tech(t).name.to_string());
        let ev = src.ev(i as u32 + 1, format!("new {ctor}"));
        b.declare(src, t, &name, ev);
    }
}
