use super::text::*;
use super::*;

pub(super) struct Repo(pub PathBuf);

impl Repo {
    pub fn new(name: &str, files: &[(&str, &str)]) -> Self {
        let dir = std::env::temp_dir().join(format!("dcosmos_infra_{name}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".git")).unwrap();
        for (rel, text) in files {
            let p = dir.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        Self(dir)
    }

    fn scan(&self, projects: &[&str]) -> SystemInventory {
        scan_system_inventory(&projects.iter().map(|p| self.0.join(p)).collect::<Vec<_>>())
    }
}

impl Drop for Repo {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn name_of<'a>(inv: &'a SystemInventory, id: &str) -> &'a str {
    let unit = inv.units.iter().find(|u| u.id == id).map(|u| u.name.as_str());
    unit.or_else(|| inv.components.iter().find(|c| c.id == id).map(|c| c.name.as_str())).expect("link end exists")
}

/// Links as `from -label-> to`, with `~` for asynchronous ones.
fn links(inv: &SystemInventory) -> Vec<String> {
    let arrow = |l: &InfraLink| if l.kind == "async" { "~" } else { "-" };
    let mut out: Vec<String> = inv
        .links
        .iter()
        .map(|l| format!("{} {}{}> {}", name_of(inv, &l.from), arrow(l), l.label, name_of(inv, &l.to)))
        .collect();
    out.sort();
    out
}

fn comp<'a>(inv: &'a SystemInventory, name: &str) -> &'a InfraComponent {
    inv.components.iter().find(|c| c.name == name).unwrap_or_else(|| {
        panic!("no {name} in {:?}", inv.components.iter().map(|c| &c.name).collect::<Vec<_>>())
    })
}

#[test]
fn reads_yaml_paths_and_lines() {
    let e = yaml_entries("a:\n  b: 1 # note\n  list:\n  - x: 2\n    y: 3\n  - plain\nurl: http://h:1\n");
    let flat: Vec<(String, &str, u32)> = e.iter().map(|e| (e.path.join("."), e.value.as_str(), e.line)).collect();
    assert_eq!(flat[1], ("a.b".into(), "1", 2));
    assert_eq!(flat[3], ("a.list.-0.x".into(), "2", 4));
    assert_eq!(flat[4], ("a.list.-0.y".into(), "3", 5));
    assert_eq!(flat[5], ("a.list.-1".into(), "plain", 6));
    assert_eq!(flat[6], ("url".into(), "http://h:1", 7));
}

#[test]
fn names_meet_across_spellings() {
    assert_eq!(match_name("ORDERS_QUEUE_URL"), match_name("orders-queue"));
    assert_eq!(match_name("OrdersQueue"), "orders");
    assert_eq!(strip_interpolation("${var.env}-jobs"), "jobs");
}

#[test]
fn reads_compose_above_the_projects_with_tables_and_calls() {
    let repo = Repo::new("compose", &[
        ("docker-compose.prod.yml", "services:\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: hunter2\n    ports:\n      - \"5433:5432\"\n  api:\n    image: ghcr.io/acme/shop-backend:latest\n    depends_on:\n      db:\n        condition: service_healthy\n  web:\n    image: ghcr.io/acme/shop-web:latest\n    environment:\n      BACKEND_API_URL: \"http://api:4000\"\n  redis:\n    image: redis:7\n"),
        ("backend/package.json", r#"{"name":"@shop/backend","dependencies":{"@nestjs/core":"1","@shop/domain":"*"}}"#),
        ("backend/src/db.ts", "import postgres from 'postgres';\nimport { Queue } from \"bullmq\";\nconst q = new Queue('emails');\nfetch('https://api.stripe.com/v1/charges');\n"),
        ("backend/src/schema.ts", "import { pgTable } from 'drizzle-orm/pg-core';\nexport const a = pgTable('orders', {});\nexport const b = pgTable(\n  'customers',\n  {});\n"),
        ("backend/src/mail.worker.ts", "import { Worker } from 'bullmq';\nnew Worker('emails', run);\n"),
        ("backend/src/db.spec.ts", "import { MongoClient } from 'mongodb';\n"),
        ("backend/Tests/fixture.ts", "import { MongoClient } from 'mongodb';\n"),
        ("web/package.json", r#"{"name":"@shop/web","dependencies":{"next":"15"}}"#),
        ("web/lib.ts", "const field = { placeholder: 'https://api.twilio.com/x' };\nconst api = process.env.NEXT_PUBLIC_API_URL;\n"),
        ("mobile/package.json", r#"{"dependencies":{"expo":"52"}}"#),
        ("mobile/api.ts", "const api = process.env.EXPO_PUBLIC_API_URL;\nconst pay = process.env.STRIPE_API_URL;\n"),
        ("domain/package.json", r#"{"name":"@shop/domain"}"#),
        ("other/src/x.ts", "import Redis from 'ioredis';\n"),
    ]);
    let inv = repo.scan(&["backend", "web", "mobile", "domain"]);
    assert_eq!(links(&inv), [
        "backend -HTTPS> Stripe",
        "backend -SQL> PostgreSQL",
        "backend -imports> domain",
        "backend ~publish> emails",
        "emails ~consume> backend",
        "mobile -HTTP> backend",
        "web -HTTP> backend",
    ]);
    let db = comp(&inv, "PostgreSQL");
    assert_eq!(db.items, ["customers", "orders"]);
    assert_eq!(db.facts, ["Version 16-alpine", "Port 5433:5432"]);
    assert!(db.declared && db.evidence.iter().any(|e| e.file == "docker-compose.prod.yml" && e.line == 2));
    assert_eq!(comp(&inv, "Redis").kind, "cache");
    assert!(!inv.components.iter().any(|c| c.tech == "MongoDB"), "test files are not part of the system");
    assert!(!serde_json::to_string(&inv).unwrap().contains("hunter2"), "configuration values stay out");
}

#[test]
fn reads_wrangler_bindings_queues_and_dead_letters() {
    let repo = Repo::new("wrangler", &[
        ("intake/wrangler.jsonc", "{\n  // worker\n  \"name\": \"intake\",\n  \"kv_namespaces\": [{ \"binding\": \"SESSIONS\", \"id\": \"abc\" }],\n  \"d1_databases\": [{ \"binding\": \"DB\", \"database_name\": \"shop\" }],\n  \"queues\": { \"producers\": [{ \"queue\": \"jobs\", \"binding\": \"JOBS\" }] },\n  \"triggers\": { \"crons\": [\"*/5 * * * *\"] },\n}"),
        ("runner/wrangler.toml", "name = \"runner\"\n[[queues.consumers]]\nqueue = \"jobs\"\ndead_letter_queue = \"jobs-dlq\"\n[vars]\nBACKEND_WEBHOOK_URL = \"https://x.dev/hook\"\n"),
        ("backend/package.json", r#"{"dependencies":{"hono":"4"}}"#),
    ]);
    let inv = repo.scan(&["intake", "runner", "backend"]);
    assert_eq!(links(&inv), [
        "Cron */5 * * * * ~schedule> intake",
        "intake -SQL> shop",
        "intake -read / write> SESSIONS",
        "intake ~publish> jobs",
        "jobs ~consume> runner",
        "jobs ~failed messages> jobs-dlq",
        "runner ~webhook> backend",
    ]);
    assert_eq!(comp(&inv, "jobs").tech, "Cloudflare Queues");
}

#[test]
fn joins_terraform_resources_with_their_use_in_code() {
    let repo = Repo::new("terraform", &[
        ("infra/main.tf", "resource \"aws_sqs_queue\" \"orders\" {\n  name = \"${var.env}-orders-queue\"\n  redrive_policy = jsonencode({\n    deadLetterTargetArn = aws_sqs_queue.dead.arn\n  })\n}\nresource \"aws_sqs_queue\" \"dead\" {\n  name = \"orders-dlq\"\n}\nresource \"aws_db_instance\" \"main\" {\n  identifier = \"shop-db\"\n  engine = \"postgres\"\n  instance_class = \"db.t4g.micro\"\n}\n"),
        ("infra/fn.tf", "resource \"aws_lambda_function\" \"ship\" {\n  function_name = \"ship\"\n}\nresource \"aws_lambda_event_source_mapping\" \"m\" {\n  event_source_arn = aws_sqs_queue.orders.arn\n  function_name = aws_lambda_function.ship.arn\n}\n"),
        ("api/package.json", r#"{"dependencies":{"express":"4"}}"#),
        ("api/src/a.ts", "import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';\nimport { Pool } from 'pg';\nconst url = process.env.ORDERS_QUEUE_URL;\n"),
    ]);
    let inv = repo.scan(&["api"]);
    assert_eq!(links(&inv), [
        "api -SQL> shop-db",
        "api ~publish> orders-queue",
        "orders-queue ~failed messages> orders-dlq",
        "orders-queue ~trigger> ship",
    ]);
    assert_eq!(comp(&inv, "shop-db").facts, ["Instance db.t4g.micro", "Engine postgres"]);
}

#[test]
fn reads_serverless_events_and_resources() {
    let repo = Repo::new("serverless", &[
        ("svc/serverless.yml", "service: s\nfunctions:\n  handle:\n    handler: a.b\n    events:\n      - sqs:\n          arn:\n            Fn::GetAtt: [Jobs, Arn]\n      - schedule: rate(5 minutes)\n      - httpApi: '*'\nresources:\n  Resources:\n    Jobs:\n      Type: AWS::SQS::Queue\n      Properties:\n        QueueName: jobs-${sls:stage}\n"),
        ("svc/app.py", "import boto3\ntable = boto3.resource('dynamodb').Table('orders')\n"),
    ]);
    let inv = repo.scan(&["svc"]);
    assert_eq!(links(&inv), [
        "API Gateway -HTTP> svc",
        "Cron rate(5 minutes) ~schedule> svc",
        "jobs ~consume> svc",
        "svc -read / write> Amazon DynamoDB",
    ]);
}

#[test]
fn splits_a_single_repository_into_its_packages() {
    let repo = Repo::new("mono", &[
        ("package.json", r#"{"workspaces":["a","b","c"]}"#),
        ("a/package.json", r#"{"name":"a","dependencies":{"react-dom":"1","b":"*","c":"*"}}"#),
        ("b/package.json", r#"{"name":"b","dependencies":{"c":"*"}}"#),
        ("c/package.json", r#"{"name":"c"}"#),
    ]);
    let inv = repo.scan(&["."]);
    assert_eq!(links(&inv), ["a -imports> b", "b -imports> c"], "a reaches c through b");
    assert_eq!(inv.units[0].scope_path.as_deref(), Some("a"));
}

#[test]
fn tech_tables_only_name_known_technologies() {
    let tables = [
        tech::MODULES, tech::HOSTS, tech::IMAGES, tech::TERRAFORM, tech::CLOUDFORMATION, tech::CONSTRUCTS, tech::BICEP, tech::BOTO3,
    ];
    for (_, id) in tables.into_iter().flatten() {
        tech::tech(id);
    }
}
