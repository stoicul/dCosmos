@testable import dCosmosCore
import XCTest

final class InfraScannerTests: XCTestCase {
    /// Scans a temporary repository made of `files`.
    private func scan(_ files: [String: String], projects: [String]) throws -> SystemInventory {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("dcosmos_infra_\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".git"), withIntermediateDirectories: true)
        for (rel, text) in files {
            let url = root.appendingPathComponent(rel)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try text.write(to: url, atomically: true, encoding: .utf8)
        }
        return SystemInventoryScanner.scan(projectPaths: projects.map { $0.isEmpty ? root.path : root.appendingPathComponent($0).path })
    }

    /// Links as `from -label-> to`, with `~` for asynchronous ones.
    private func links(_ inventory: SystemInventory) -> [String] {
        let named = inventory.units.map { ($0.id, $0.name) } + inventory.components.map { ($0.id, $0.name) }
        let names = Dictionary(uniqueKeysWithValues: named)
        return inventory.links.map { l in
            "\(names[l.from] ?? "?") \(l.kind == "async" ? "~" : "-")\(l.label)> \(names[l.to] ?? "?")"
        }.sorted()
    }

    private func component(_ inventory: SystemInventory, _ name: String) throws -> InfraComponent {
        try XCTUnwrap(inventory.components.first { $0.name == name }, "no \(name) in \(inventory.components.map(\.name))")
    }

    func testReadsYamlPathsAndLines() {
        let entries = InfraText.yamlEntries("a:\n  b: 1 # note\n  list:\n  - x: 2\n    y: 3\n  - plain\nurl: http://h:1\r\n")
        let flat = entries.map { "\($0.path.joined(separator: ".")) = \($0.value) @\($0.line)" }
        XCTAssertEqual(flat, [
            "a =  @1", "a.b = 1 @2", "a.list =  @3", "a.list.-0.x = 2 @4", "a.list.-0.y = 3 @5", "a.list.-1 = plain @6",
            "url = http://h:1 @7",
        ])
    }

    func testReadsTomlTablesListsAndInlineValues() {
        let toml = InfraTree.toml("""
        name = "x" # note
        [dependencies]
        sqlx = { version = "0.8", features = [
          "postgres", # driver
          'tls',
        ] }
        "quoted-key" = 1_000
        [dependencies.redis]
        version = "1"
        [[queues.consumers]]
        queue = "a"
        [[queues.consumers]]
        queue = "b"
        [queues.consumers.options]
        retry = true
        """)
        XCTAssertEqual(toml["name"], .string("x"))
        XCTAssertEqual(toml["dependencies"]["sqlx"]["features"], .array([.string("postgres"), .string("tls")]))
        XCTAssertEqual(toml["dependencies"]["quoted-key"].int, 1000)
        XCTAssertEqual(toml["dependencies"]["redis"]["version"], .string("1"))
        XCTAssertEqual(toml["queues"]["consumers"].array.map { $0["queue"].string }, ["a", "b"])
        XCTAssertEqual(toml["queues"]["consumers"].array.last?["options"]["retry"], .bool(true))
    }

    func testNamesMeetAcrossSpellings() {
        XCTAssertEqual(InfraText.matchName("ORDERS_QUEUE_URL"), InfraText.matchName("orders-queue"))
        XCTAssertEqual(InfraText.matchName("OrdersQueue"), "orders")
        XCTAssertEqual(InfraText.stripInterpolation("${var.env}-jobs"), "jobs")
    }

    func testReadsComposeAboveTheProjectsWithTablesAndCalls() throws {
        let inventory = try scan([
            "docker-compose.prod.yml": "services:\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: hunter2\n    ports:\n      - \"5433:5432\"\n  api:\n    image: ghcr.io/acme/shop-backend:latest\n    depends_on:\n      db:\n        condition: service_healthy\n  web:\n    image: ghcr.io/acme/shop-web:latest\n    environment:\n      BACKEND_API_URL: \"http://api:4000\"\n  redis:\n    image: redis:7\n",
            "backend/package.json": #"{"name":"@shop/backend","dependencies":{"@nestjs/core":"1","@shop/domain":"*"}}"#,
            "backend/src/db.ts": "import postgres from 'postgres';\nimport { Queue } from \"bullmq\";\nconst q = new Queue('emails');\nfetch('https://api.stripe.com/v1/charges');\n",
            "backend/src/schema.ts": "import { pgTable } from 'drizzle-orm/pg-core';\nexport const a = pgTable('orders', {});\nexport const b = pgTable(\n  'customers',\n  {});\n",
            "backend/src/mail.worker.ts": "import { Worker } from 'bullmq';\nnew Worker('emails', run);\n",
            "backend/src/db.spec.ts": "import { MongoClient } from 'mongodb';\n",
            "backend/Tests/fixture.ts": "import { MongoClient } from 'mongodb';\n",
            "web/package.json": #"{"name":"@shop/web","dependencies":{"next":"15"}}"#,
            "web/lib.ts": "const field = { placeholder: 'https://api.twilio.com/x' };\nconst api = process.env.NEXT_PUBLIC_API_URL;\n",
            "mobile/package.json": #"{"dependencies":{"expo":"52"}}"#,
            "mobile/api.ts": "const api = process.env.EXPO_PUBLIC_API_URL;\nconst pay = process.env.STRIPE_API_URL;\n",
            "domain/package.json": #"{"name":"@shop/domain"}"#,
            "other/src/x.ts": "import Redis from 'ioredis';\n",
        ], projects: ["backend", "web", "mobile", "domain"])
        XCTAssertEqual(links(inventory), [
            "backend -HTTPS> Stripe",
            "backend -SQL> PostgreSQL",
            "backend -imports> domain",
            "backend ~publish> emails",
            "emails ~consume> backend",
            "mobile -HTTP> backend",
            "web -HTTP> backend",
        ])
        let db = try component(inventory, "PostgreSQL")
        XCTAssertEqual(db.items, ["customers", "orders"])
        XCTAssertEqual(db.facts, ["Version 16-alpine", "Port 5433:5432"])
        XCTAssertTrue(db.declared)
        XCTAssertTrue(db.evidence.contains { $0.file == "docker-compose.prod.yml" && $0.line == 2 })
        XCTAssertEqual(try component(inventory, "Redis").kind, "cache")
        XCTAssertFalse(inventory.components.contains { $0.tech == "MongoDB" }, "test files are not part of the system")
        let json = String(decoding: try JSONEncoder().encode(inventory), as: UTF8.self)
        XCTAssertFalse(json.contains("hunter2"), "configuration values stay out")
    }

    func testReadsWranglerBindingsQueuesAndDeadLetters() throws {
        let inventory = try scan([
            "intake/wrangler.jsonc": "{\n  // worker\n  \"name\": \"intake\",\n  \"kv_namespaces\": [{ \"binding\": \"SESSIONS\", \"id\": \"abc\" }],\n  \"d1_databases\": [{ \"binding\": \"DB\", \"database_name\": \"shop\" }],\n  \"queues\": { \"producers\": [{ \"queue\": \"jobs\", \"binding\": \"JOBS\" }] },\n  \"triggers\": { \"crons\": [\"*/5 * * * *\"] },\n}",
            "runner/wrangler.toml": "name = \"runner\"\n[[queues.consumers]]\nqueue = \"jobs\"\ndead_letter_queue = \"jobs-dlq\"\n[vars]\nBACKEND_WEBHOOK_URL = \"https://x.dev/hook\"\n",
            "backend/package.json": #"{"dependencies":{"hono":"4"}}"#,
        ], projects: ["intake", "runner", "backend"])
        XCTAssertEqual(links(inventory), [
            "Cron */5 * * * * ~schedule> intake",
            "intake -SQL> shop",
            "intake -read / write> SESSIONS",
            "intake ~publish> jobs",
            "jobs ~consume> runner",
            "jobs ~failed messages> jobs-dlq",
            "runner ~webhook> backend",
        ])
        XCTAssertEqual(try component(inventory, "jobs").tech, "Cloudflare Queues")
    }

    func testJoinsTerraformResourcesWithTheirUseInCode() throws {
        let inventory = try scan([
            "infra/main.tf": "resource \"aws_sqs_queue\" \"orders\" {\n  name = \"${var.env}-orders-queue\"\n  redrive_policy = jsonencode({\n    deadLetterTargetArn = aws_sqs_queue.dead.arn\n  })\n}\nresource \"aws_sqs_queue\" \"dead\" {\n  name = \"orders-dlq\"\n}\nresource \"aws_db_instance\" \"main\" {\n  identifier = \"shop-db\"\n  engine = \"postgres\"\n  instance_class = \"db.t4g.micro\"\n}\n",
            "infra/fn.tf": "resource \"aws_lambda_function\" \"ship\" {\n  function_name = \"ship\"\n}\nresource \"aws_lambda_event_source_mapping\" \"m\" {\n  event_source_arn = aws_sqs_queue.orders.arn\n  function_name = aws_lambda_function.ship.arn\n}\n",
            "api/package.json": #"{"dependencies":{"express":"4"}}"#,
            "api/src/a.ts": "import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';\nimport { Pool } from 'pg';\nconst url = process.env.ORDERS_QUEUE_URL;\n",
        ], projects: ["api"])
        XCTAssertEqual(links(inventory), [
            "api -SQL> shop-db",
            "api ~publish> orders-queue",
            "orders-queue ~failed messages> orders-dlq",
            "orders-queue ~trigger> ship",
        ])
        XCTAssertEqual(try component(inventory, "shop-db").facts, ["Instance db.t4g.micro", "Engine postgres"])
    }

    func testReadsServerlessEventsAndResources() throws {
        let inventory = try scan([
            "svc/serverless.yml": "service: s\nfunctions:\n  handle:\n    handler: a.b\n    events:\n      - sqs:\n          arn:\n            Fn::GetAtt: [Jobs, Arn]\n      - schedule: rate(5 minutes)\n      - httpApi: '*'\nresources:\n  Resources:\n    Jobs:\n      Type: AWS::SQS::Queue\n      Properties:\n        QueueName: jobs-${sls:stage}\n",
            "svc/app.py": "import boto3\ntable = boto3.resource('dynamodb').Table('orders')\n",
        ], projects: ["svc"])
        XCTAssertEqual(links(inventory), [
            "API Gateway -HTTP> svc",
            "Cron rate(5 minutes) ~schedule> svc",
            "jobs ~consume> svc",
            "svc -read / write> Amazon DynamoDB",
        ])
    }

    func testSplitsASingleRepositoryIntoItsPackages() throws {
        let inventory = try scan([
            "package.json": #"{"workspaces":["a","b","c"]}"#,
            "a/package.json": #"{"name":"a","dependencies":{"react-dom":"1","b":"*","c":"*"}}"#,
            "b/package.json": #"{"name":"b","dependencies":{"c":"*"}}"#,
            "c/package.json": #"{"name":"c"}"#,
        ], projects: [""])
        XCTAssertEqual(links(inventory), [
            "a -imports> b",
            "b -imports> c",
        ])
        XCTAssertEqual(inventory.units.first?.scopePath, "a")
    }

    func testTablesOnlyNameKnownTechnologies() {
        let tables = [
            InfraTechTables.modules, InfraTechTables.hosts, InfraTechTables.images, InfraTechTables.terraform,
            InfraTechTables.cloudFormation, InfraTechTables.constructs, InfraTechTables.bicep, InfraTechTables.boto3,
        ]
        for (key, tech) in tables.joined() { XCTAssertTrue(InfraTechTables.isKnown(tech), "\(key) names \(tech)") }
    }

    func testDrawsStoresAndQueuesAndReportsWhatADiagramMisses() throws {
        let inventory = try scan([
            "docker-compose.yml": "services:\n  db:\n    image: postgres:16\n  redis:\n    image: redis:7\n",
            "web/package.json": #"{"dependencies":{"next":"15"}}"#,
            "web/db.ts": "import postgres from 'postgres';\nimport { Queue } from 'bullmq';\nnew Queue('emails');\n",
        ], projects: ["web"])
        let built = InventoryTopology.build(inventory)
        let shown = Dictionary(uniqueKeysWithValues: built.nodes.map { ($0.label, $0) })
        XCTAssertEqual(shown["PostgreSQL"]?.style.role, .database)
        XCTAssertEqual(shown["PostgreSQL"]?.subtitle, "v16")
        XCTAssertEqual(shown["emails"]?.style.role, .queue)
        XCTAssertEqual(shown["emails"]?.subtitle, "BullMQ")
        XCTAssertEqual(shown["web"]?.style.tag, "WEB APP")
        XCTAssertTrue(built.links.contains { $0.from == InventoryTopology.usersId && $0.to == shown["web"]?.id })
        let missing = InventoryTopology.missingFromDiagram(inventory, labels: ["Orders DB Postgres 16", "Email jobs (BullMQ)"])
        XCTAssertEqual(missing.map(\.name), ["Redis"])
        XCTAssertTrue(InventoryTopology.describe(inventory, maxLength: 4000).contains("- web --> PostgreSQL (SQL)"))
        XCTAssertTrue(InventoryTopology.describe(inventory, maxLength: 60).utf8.count <= 60)
    }

    func testInternalsLinkHandlersToTheComponentsTheyUse() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("dcosmos_internals_\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try """
        export async function GET() {
          return fetch('https://api.stripe.com/v1/charges');
        }
        export async function POST() {
          return 1;
        }
        """.write(to: root.appendingPathComponent("route.ts"), atomically: true, encoding: .utf8)
        try "import Redis from 'ioredis';\nconst r = new Redis();\n"
            .write(to: root.appendingPathComponent("cache.ts"), atomically: true, encoding: .utf8)
        let internals = LogicFlowExtractor.extractElementInternals(at: root, elementName: "shop")
        XCTAssertEqual(internals.handlers.first { $0.name == "GET" }?.bindings.contains("Stripe"), true)
        XCTAssertEqual(internals.handlers.first { $0.name == "POST" }?.bindings.contains("Stripe"), false)
        XCTAssertTrue(internals.bindings.contains { $0.name == "Redis" && $0.kind == "cache" })
        XCTAssertTrue(internals.edges.contains { $0.from == "shared_code" && $0.to == "bind_redis" })
    }

    func testOlderDiagramsWithQueuesDrawnAsDiamonds() {
        XCTAssertEqual(SystemTopology.classifyRole(label: "Orders queue SQS", shapeHint: "{"), .queue)
        XCTAssertEqual(SystemTopology.classifyRole(label: "Queue empty?", shapeHint: "{"), .decision)
        let parsed = MermaidCodec.parseTopology(from: "flowchart LR\n  a[(\"Orders (prod)\")] -. dead letters .-> b{{\"DLQ\"}}")
        XCTAssertEqual(parsed.nodes.map(\.label), ["Orders (prod)", "DLQ"])
        XCTAssertEqual(parsed.edges.first?.label, "dead letters")
        XCTAssertEqual(parsed.edges.first?.kind, "async")
    }
}
