import Foundation

/// A technology the scanner knows by name.
struct InfraTech {
    let id: String
    let name: String
    let kind: String
    let provider: String
    /// Technologies with the same family can be the same instance (code says "postgres", Terraform says "RDS").
    let family: String

    init(_ id: String, _ name: String, _ kind: String, _ provider: String, _ family: String) {
        self.id = id
        self.name = name
        self.kind = kind
        self.provider = provider
        self.family = family
    }
}

/// Lookup tables from package names, images, resource types and hosts to known technologies.
enum InfraTechTables {
    static let techs: [InfraTech] = [
        // Databases
        InfraTech("postgres", "PostgreSQL", "database", "self-hosted", "postgres"),
        InfraTech("mysql", "MySQL", "database", "self-hosted", "mysql"),
        InfraTech("mssql", "SQL Server", "database", "self-hosted", "mssql"),
        InfraTech("sqlite", "SQLite", "database", "embedded", "sqlite"),
        InfraTech("mongodb", "MongoDB", "database", "self-hosted", "mongodb"),
        InfraTech("clickhouse", "ClickHouse", "database", "self-hosted", "clickhouse"),
        InfraTech("cassandra", "Cassandra", "database", "self-hosted", "cassandra"),
        InfraTech("neo4j", "Neo4j", "database", "self-hosted", "neo4j"),
        InfraTech("rds", "Amazon RDS", "database", "aws", "sql"),
        InfraTech("dynamodb", "Amazon DynamoDB", "database", "aws", "dynamodb"),
        InfraTech("redshift", "Amazon Redshift", "database", "aws", "redshift"),
        InfraTech("d1", "Cloudflare D1", "database", "cloudflare", "d1"),
        InfraTech("hyperdrive", "Cloudflare Hyperdrive", "database", "cloudflare", "hyperdrive"),
        InfraTech("durable-objects", "Durable Objects", "database", "cloudflare", "durable-objects"),
        InfraTech("cloudsql", "Cloud SQL", "database", "gcp", "sql"),
        InfraTech("firestore", "Firestore", "database", "gcp", "firestore"),
        InfraTech("bigquery", "BigQuery", "database", "gcp", "bigquery"),
        InfraTech("azuresql", "Azure SQL", "database", "azure", "sql"),
        InfraTech("cosmosdb", "Azure Cosmos DB", "database", "azure", "cosmosdb"),
        InfraTech("supabase", "Supabase", "database", "saas", "supabase"),
        InfraTech("neon", "Neon Postgres", "database", "saas", "postgres"),
        InfraTech("planetscale", "PlanetScale", "database", "saas", "mysql"),
        InfraTech("snowflake", "Snowflake", "database", "saas", "snowflake"),
        // Caches
        InfraTech("redis", "Redis", "cache", "self-hosted", "redis"),
        InfraTech("memcached", "Memcached", "cache", "self-hosted", "memcached"),
        InfraTech("elasticache", "Amazon ElastiCache", "cache", "aws", "redis"),
        InfraTech("memorystore", "Memorystore", "cache", "gcp", "redis"),
        InfraTech("azurecache", "Azure Cache for Redis", "cache", "azure", "redis"),
        InfraTech("upstash", "Upstash Redis", "cache", "saas", "redis"),
        InfraTech("kv", "Cloudflare KV", "cache", "cloudflare", "kv"),
        // Search
        InfraTech("opensearch", "OpenSearch", "search", "self-hosted", "elasticsearch"),
        InfraTech("elasticsearch", "Elasticsearch", "search", "self-hosted", "elasticsearch"),
        InfraTech("meilisearch", "Meilisearch", "search", "self-hosted", "meilisearch"),
        InfraTech("algolia", "Algolia", "search", "saas", "algolia"),
        InfraTech("pinecone", "Pinecone", "search", "saas", "pinecone"),
        InfraTech("qdrant", "Qdrant", "search", "self-hosted", "qdrant"),
        InfraTech("vectorize", "Cloudflare Vectorize", "search", "cloudflare", "vectorize"),
        // Storage
        InfraTech("s3", "Amazon S3", "storage", "aws", "s3"),
        InfraTech("minio", "MinIO", "storage", "self-hosted", "s3"),
        InfraTech("r2", "Cloudflare R2", "storage", "cloudflare", "r2"),
        InfraTech("gcs", "Cloud Storage", "storage", "gcp", "gcs"),
        InfraTech("azureblob", "Azure Blob Storage", "storage", "azure", "azureblob"),
        InfraTech("efs", "Amazon EFS", "storage", "aws", "efs"),
        // Messaging
        InfraTech("sqs", "Amazon SQS", "queue", "aws", "sqs"),
        InfraTech("sns", "Amazon SNS", "topic", "aws", "sns"),
        InfraTech("eventbridge", "Amazon EventBridge", "topic", "aws", "eventbridge"),
        InfraTech("kinesis", "Amazon Kinesis", "stream", "aws", "kinesis"),
        InfraTech("stepfunctions", "AWS Step Functions", "queue", "aws", "stepfunctions"),
        InfraTech("cfqueue", "Cloudflare Queues", "queue", "cloudflare", "cfqueue"),
        InfraTech("cfworkflow", "Cloudflare Workflows", "queue", "cloudflare", "cfworkflow"),
        InfraTech("pubsub", "Google Pub/Sub", "topic", "gcp", "pubsub"),
        InfraTech("cloudtasks", "Cloud Tasks", "queue", "gcp", "cloudtasks"),
        InfraTech("servicebus", "Azure Service Bus", "queue", "azure", "servicebus"),
        InfraTech("azurequeue", "Azure Queue Storage", "queue", "azure", "azurequeue"),
        InfraTech("eventhubs", "Azure Event Hubs", "stream", "azure", "eventhubs"),
        InfraTech("eventgrid", "Azure Event Grid", "topic", "azure", "eventgrid"),
        InfraTech("kafka", "Kafka", "stream", "self-hosted", "kafka"),
        InfraTech("rabbitmq", "RabbitMQ", "queue", "self-hosted", "rabbitmq"),
        InfraTech("nats", "NATS", "queue", "self-hosted", "nats"),
        InfraTech("bullmq", "BullMQ", "queue", "self-hosted", "bullmq"),
        InfraTech("celery", "Celery", "queue", "self-hosted", "celery"),
        InfraTech("temporal", "Temporal", "queue", "self-hosted", "temporal"),
        InfraTech("inngest", "Inngest", "queue", "saas", "inngest"),
        InfraTech("mqtt", "MQTT broker", "topic", "self-hosted", "mqtt"),
        // Compute, network, schedules
        InfraTech("lambda", "AWS Lambda", "compute", "aws", "lambda"),
        InfraTech("ecs", "Amazon ECS", "compute", "aws", "ecs"),
        InfraTech("ec2", "Amazon EC2", "compute", "aws", "ec2"),
        InfraTech("eks", "Amazon EKS", "compute", "aws", "eks"),
        InfraTech("cfworker", "Cloudflare Worker", "compute", "cloudflare", "cfworker"),
        InfraTech("cloudrun", "Cloud Run", "compute", "gcp", "cloudrun"),
        InfraTech("gcf", "Cloud Functions", "compute", "gcp", "gcf"),
        InfraTech("gke", "Google Kubernetes Engine", "compute", "gcp", "gke"),
        InfraTech("azurefn", "Azure Functions", "compute", "azure", "azurefn"),
        InfraTech("aks", "Azure Kubernetes Service", "compute", "azure", "aks"),
        InfraTech("containerapp", "Azure Container Apps", "compute", "azure", "containerapp"),
        InfraTech("container", "Container", "compute", "self-hosted", "container"),
        InfraTech("apigateway", "Amazon API Gateway", "gateway", "aws", "apigateway"),
        InfraTech("alb", "Elastic Load Balancer", "gateway", "aws", "alb"),
        InfraTech("nginx", "NGINX", "gateway", "self-hosted", "nginx"),
        InfraTech("traefik", "Traefik", "gateway", "self-hosted", "traefik"),
        InfraTech("caddy", "Caddy", "gateway", "self-hosted", "caddy"),
        InfraTech("envoy", "Envoy", "gateway", "self-hosted", "envoy"),
        InfraTech("kong", "Kong", "gateway", "self-hosted", "kong"),
        InfraTech("cloudflared", "Cloudflare Tunnel", "gateway", "cloudflare", "cloudflared"),
        InfraTech("cloudfront", "Amazon CloudFront", "cdn", "aws", "cloudfront"),
        InfraTech("cron", "Scheduled trigger", "cron", "self-hosted", "cron"),
        // Email, auth, AI, payments, monitoring, other SaaS
        InfraTech("ses", "Amazon SES", "email", "aws", "ses"),
        InfraTech("cfemail", "Cloudflare Email Routing", "email", "cloudflare", "cfemail"),
        InfraTech("resend", "Resend", "email", "saas", "resend"),
        InfraTech("sendgrid", "SendGrid", "email", "saas", "sendgrid"),
        InfraTech("postmark", "Postmark", "email", "saas", "postmark"),
        InfraTech("mailgun", "Mailgun", "email", "saas", "mailgun"),
        InfraTech("smtp", "SMTP server", "email", "self-hosted", "smtp"),
        InfraTech("mailpit", "Mailpit (dev mail)", "email", "self-hosted", "smtp"),
        InfraTech("cognito", "Amazon Cognito", "auth", "aws", "cognito"),
        InfraTech("auth0", "Auth0", "auth", "saas", "auth0"),
        InfraTech("clerk", "Clerk", "auth", "saas", "clerk"),
        InfraTech("keycloak", "Keycloak", "auth", "self-hosted", "keycloak"),
        InfraTech("firebase", "Firebase", "auth", "gcp", "firebase"),
        InfraTech("googleoauth", "Google OAuth", "auth", "saas", "googleoauth"),
        InfraTech("openai", "OpenAI", "ai", "saas", "openai"),
        InfraTech("anthropic", "Anthropic", "ai", "saas", "anthropic"),
        InfraTech("gemini", "Google Gemini", "ai", "saas", "gemini"),
        InfraTech("bedrock", "Amazon Bedrock", "ai", "aws", "bedrock"),
        InfraTech("workersai", "Cloudflare Workers AI", "ai", "cloudflare", "workersai"),
        InfraTech("ollama", "Ollama", "ai", "self-hosted", "ollama"),
        InfraTech("stripe", "Stripe", "payment", "saas", "stripe"),
        InfraTech("paypal", "PayPal", "payment", "saas", "paypal"),
        InfraTech("sentry", "Sentry", "monitoring", "saas", "sentry"),
        InfraTech("datadog", "Datadog", "monitoring", "saas", "datadog"),
        InfraTech("cloudwatch", "Amazon CloudWatch", "monitoring", "aws", "cloudwatch"),
        InfraTech("prometheus", "Prometheus", "monitoring", "self-hosted", "prometheus"),
        InfraTech("grafana", "Grafana", "monitoring", "self-hosted", "grafana"),
        InfraTech("posthog", "PostHog", "monitoring", "saas", "posthog"),
        InfraTech("secretsmanager", "AWS Secrets Manager", "secrets", "aws", "secretsmanager"),
        InfraTech("keyvault", "Azure Key Vault", "secrets", "azure", "keyvault"),
        InfraTech("vault", "HashiCorp Vault", "secrets", "self-hosted", "vault"),
        InfraTech("twilio", "Twilio", "external", "saas", "twilio"),
        InfraTech("slack", "Slack API", "external", "saas", "slack"),
        InfraTech("github", "GitHub API", "external", "saas", "github"),
        InfraTech("whatsapp", "WhatsApp / Meta Graph API", "external", "saas", "whatsapp"),
        InfraTech("telegram", "Telegram Bot API", "external", "saas", "telegram"),
        InfraTech("discord", "Discord API", "external", "saas", "discord"),
        InfraTech("googleapi", "Google APIs", "external", "saas", "googleapi"),
        InfraTech("expopush", "Expo Push", "external", "saas", "expopush"),
        InfraTech("webpush", "Web Push", "external", "saas", "webpush"),
        InfraTech("ntfy", "ntfy push", "external", "saas", "ntfy"),
        InfraTech("openmeteo", "Open-Meteo", "external", "saas", "openmeteo"),
        InfraTech("osm", "OpenStreetMap", "external", "saas", "osm"),
        InfraTech("shopify", "Shopify", "external", "saas", "shopify"),
        InfraTech("hubspot", "HubSpot", "external", "saas", "hubspot"),
        InfraTech("ghactions", "GitHub Actions", "ci", "saas", "ghactions"),
    ]

    /// Imported modules. Rust crates are matched with `_` turned into `-`.
    static let modules: [(key: String, tech: String)] = [
        ("pg", "postgres"), ("postgres", "postgres"), ("drizzle-orm/pg-core", "postgres"),
        ("drizzle-orm/postgres-js", "postgres"), ("drizzle-orm/node-postgres", "postgres"),
        ("@neondatabase/serverless", "neon"), ("@vercel/postgres", "postgres"), ("psycopg", "postgres"),
        ("psycopg2", "postgres"), ("asyncpg", "postgres"), ("tokio-postgres", "postgres"),
        ("github.com/lib/pq", "postgres"), ("github.com/jackc/pgx", "postgres"),
        ("mysql", "mysql"), ("mysql2", "mysql"), ("drizzle-orm/mysql-core", "mysql"), ("pymysql", "mysql"),
        ("mysql-async", "mysql"), ("github.com/go-sql-driver/mysql", "mysql"), ("@planetscale/database", "planetscale"),
        ("mssql", "mssql"), ("tedious", "mssql"), ("pyodbc", "mssql"),
        ("better-sqlite3", "sqlite"), ("sqlite3", "sqlite"), ("bun:sqlite", "sqlite"), ("node:sqlite", "sqlite"),
        ("expo-sqlite", "sqlite"), ("rusqlite", "sqlite"),
        ("aiosqlite", "sqlite"), ("SQLite3", "sqlite"), ("github.com/mattn/go-sqlite3", "sqlite"),
        ("drizzle-orm/d1", "d1"),
        ("mongodb", "mongodb"), ("mongoose", "mongodb"), ("@nestjs/mongoose", "mongodb"), ("pymongo", "mongodb"),
        ("motor", "mongodb"), ("go.mongodb.org/mongo-driver", "mongodb"),
        ("@clickhouse/client", "clickhouse"), ("clickhouse", "clickhouse"), ("clickhouse-connect", "clickhouse"),
        ("clickhouse-driver", "clickhouse"), ("github.com/ClickHouse/clickhouse-go", "clickhouse"),
        ("cassandra-driver", "cassandra"), ("neo4j-driver", "neo4j"), ("neo4j", "neo4j"),
        ("@google-cloud/firestore", "firestore"), ("firebase-admin/firestore", "firestore"), ("firebase/firestore", "firestore"),
        ("google.cloud.firestore", "firestore"), ("@google-cloud/bigquery", "bigquery"), ("google.cloud.bigquery", "bigquery"),
        ("@azure/cosmos", "cosmosdb"), ("azure.cosmos", "cosmosdb"), ("@supabase/supabase-js", "supabase"),
        ("@supabase/ssr", "supabase"), ("supabase", "supabase"), ("snowflake-sdk", "snowflake"), ("snowflake.connector", "snowflake"),
        ("redis", "redis"), ("ioredis", "redis"), ("github.com/redis/go-redis", "redis"), ("github.com/go-redis/redis", "redis"),
        ("@upstash/redis", "upstash"), ("memcached", "memcached"), ("memjs", "memcached"), ("pymemcache", "memcached"),
        ("@opensearch-project/opensearch", "opensearch"), ("opensearchpy", "opensearch"),
        ("@elastic/elasticsearch", "elasticsearch"), ("elasticsearch", "elasticsearch"), ("meilisearch", "meilisearch"),
        ("algoliasearch", "algolia"), ("@pinecone-database/pinecone", "pinecone"), ("pinecone", "pinecone"),
        ("@qdrant/js-client-rest", "qdrant"), ("qdrant-client", "qdrant"),
        ("@aws-sdk/client-s3", "s3"), ("@aws-sdk/lib-storage", "s3"), ("aws-sdk-s3", "s3"), ("minio", "minio"),
        ("@google-cloud/storage", "gcs"), ("google.cloud.storage", "gcs"), ("cloud.google.com/go/storage", "gcs"),
        ("@azure/storage-blob", "azureblob"), ("azure.storage.blob", "azureblob"),
        ("@aws-sdk/client-dynamodb", "dynamodb"), ("@aws-sdk/lib-dynamodb", "dynamodb"), ("aws-sdk-dynamodb", "dynamodb"),
        ("@aws-sdk/client-sqs", "sqs"), ("sqs-consumer", "sqs"), ("aws-sdk-sqs", "sqs"),
        ("@aws-sdk/client-sns", "sns"), ("aws-sdk-sns", "sns"), ("@aws-sdk/client-eventbridge", "eventbridge"),
        ("@aws-sdk/client-kinesis", "kinesis"), ("@aws-sdk/client-sfn", "stepfunctions"), ("@aws-sdk/client-lambda", "lambda"),
        ("@aws-sdk/client-ses", "ses"), ("@aws-sdk/client-sesv2", "ses"), ("@aws-sdk/client-secrets-manager", "secretsmanager"),
        ("@aws-sdk/client-cognito-identity-provider", "cognito"), ("@aws-sdk/client-bedrock-runtime", "bedrock"),
        ("@aws-sdk/client-cloudwatch", "cloudwatch"),
        ("@google-cloud/pubsub", "pubsub"), ("google.cloud.pubsub_v1", "pubsub"), ("google.cloud.pubsub", "pubsub"),
        ("cloud.google.com/go/pubsub", "pubsub"), ("@google-cloud/tasks", "cloudtasks"),
        ("@azure/service-bus", "servicebus"), ("azure.servicebus", "servicebus"), ("@azure/storage-queue", "azurequeue"),
        ("azure.storage.queue", "azurequeue"), ("@azure/event-hubs", "eventhubs"), ("azure.eventhub", "eventhubs"),
        ("@azure/keyvault-secrets", "keyvault"),
        ("kafkajs", "kafka"), ("@confluentinc/kafka-javascript", "kafka"), ("node-rdkafka", "kafka"), ("confluent_kafka", "kafka"),
        ("kafka", "kafka"), ("aiokafka", "kafka"), ("rdkafka", "kafka"), ("github.com/segmentio/kafka-go", "kafka"),
        ("github.com/IBM/sarama", "kafka"),
        ("amqplib", "rabbitmq"), ("amqp-connection-manager", "rabbitmq"), ("pika", "rabbitmq"), ("aio_pika", "rabbitmq"),
        ("lapin", "rabbitmq"), ("github.com/rabbitmq/amqp091-go", "rabbitmq"),
        ("nats", "nats"), ("async-nats", "nats"), ("github.com/nats-io/nats.go", "nats"),
        ("bullmq", "bullmq"), ("@nestjs/bullmq", "bullmq"), ("bull", "bullmq"), ("@nestjs/bull", "bullmq"),
        ("celery", "celery"), ("@temporalio/client", "temporal"), ("@temporalio/worker", "temporal"), ("temporalio", "temporal"),
        ("inngest", "inngest"), ("mqtt", "mqtt"), ("paho.mqtt", "mqtt"), ("rumqttc", "mqtt"),
        ("resend", "resend"), ("@sendgrid/mail", "sendgrid"), ("sendgrid", "sendgrid"), ("postmark", "postmark"),
        ("mailgun.js", "mailgun"), ("nodemailer", "smtp"), ("smtplib", "smtp"), ("lettre", "smtp"),
        ("@auth0/nextjs-auth0", "auth0"), ("auth0", "auth0"), ("@clerk/nextjs", "clerk"), ("@clerk/clerk-sdk-node", "clerk"),
        ("firebase-admin", "firebase"), ("firebase/app", "firebase"), ("firebase/auth", "firebase"), ("firebase_admin", "firebase"),
        ("openai", "openai"), ("@ai-sdk/openai", "openai"), ("async-openai", "openai"),
        ("@anthropic-ai/sdk", "anthropic"), ("anthropic", "anthropic"), ("@ai-sdk/anthropic", "anthropic"),
        ("@google/generative-ai", "gemini"), ("@google/genai", "gemini"), ("google.generativeai", "gemini"), ("ollama", "ollama"),
        ("stripe", "stripe"), ("@stripe/stripe-js", "stripe"), ("github.com/stripe/stripe-go", "stripe"),
        ("@paypal/checkout-server-sdk", "paypal"),
        ("@sentry/node", "sentry"), ("@sentry/nestjs", "sentry"), ("@sentry/nextjs", "sentry"), ("@sentry/react", "sentry"),
        ("@sentry/react-native", "sentry"), ("sentry_sdk", "sentry"), ("sentry", "sentry"), ("dd-trace", "datadog"), ("ddtrace", "datadog"),
        ("posthog-js", "posthog"), ("posthog-node", "posthog"), ("posthog", "posthog"),
        ("twilio", "twilio"), ("@slack/web-api", "slack"), ("@slack/bolt", "slack"), ("slack_sdk", "slack"),
        ("@octokit/rest", "github"), ("octokit", "github"), ("discord.js", "discord"), ("telegraf", "telegram"), ("grammy", "telegram"),
        ("googleapis", "googleapi"), ("expo-server-sdk", "expopush"), ("web-push", "webpush"), ("node-vault", "vault"),
    ]

    /// Hosts that only an API client talks to. Written without a scheme so this file does not match itself.
    static let hosts: [(key: String, tech: String)] = [
        ("api.stripe.com", "stripe"), ("api.paypal.com", "paypal"), ("api-m.paypal.com", "paypal"),
        ("api.resend.com", "resend"), ("api.sendgrid.com", "sendgrid"), ("api.postmarkapp.com", "postmark"), ("api.mailgun.net", "mailgun"),
        ("api.openai.com", "openai"), ("api.anthropic.com", "anthropic"), ("generativelanguage.googleapis.com", "gemini"),
        ("graph.facebook.com", "whatsapp"), ("api.twilio.com", "twilio"), ("slack.com/api", "slack"), ("hooks.slack.com", "slack"),
        ("api.github.com", "github"), ("api.telegram.org", "telegram"), ("discord.com/api", "discord"),
        ("oauth2.googleapis.com", "googleoauth"), ("fcm.googleapis.com", "firebase"), ("identitytoolkit.googleapis.com", "firebase"),
        ("smartdevicemanagement.googleapis.com", "googleapi"), ("www.googleapis.com", "googleapi"), ("gmail.googleapis.com", "googleapi"),
        ("exp.host", "expopush"), ("ntfy.sh", "ntfy"), ("api.open-meteo.com", "openmeteo"), ("geocoding-api.open-meteo.com", "openmeteo"),
        ("nominatim.openstreetmap.org", "osm"), ("api.hubapi.com", "hubspot"),
    ]

    /// Container images, matched against the image name without registry and tag.
    static let images: [(key: String, tech: String)] = [
        ("postgres", "postgres"), ("postgis", "postgres"), ("pgvector", "postgres"), ("timescaledb", "postgres"),
        ("mysql", "mysql"), ("mariadb", "mysql"), ("mssql", "mssql"), ("mongo", "mongodb"), ("clickhouse", "clickhouse"),
        ("cassandra", "cassandra"), ("neo4j", "neo4j"), ("redis", "redis"), ("valkey", "redis"), ("memcached", "memcached"),
        ("dynamodb-local", "dynamodb"), ("opensearch", "opensearch"), ("elasticsearch", "elasticsearch"), ("meilisearch", "meilisearch"), ("qdrant", "qdrant"),
        ("minio", "minio"), ("azurite", "azureblob"), ("kafka", "kafka"), ("redpanda", "kafka"), ("rabbitmq", "rabbitmq"),
        ("nats", "nats"), ("mosquitto", "mqtt"), ("temporal", "temporal"), ("elasticmq", "sqs"),
        ("nginx", "nginx"), ("traefik", "traefik"), ("caddy", "caddy"), ("envoy", "envoy"), ("kong", "kong"), ("cloudflared", "cloudflared"),
        ("mailhog", "mailpit"), ("mailpit", "mailpit"), ("keycloak", "keycloak"), ("prometheus", "prometheus"), ("grafana", "grafana"),
        ("ollama", "ollama"), ("vault", "vault"),
    ]

    /// Terraform resource types.
    static let terraform: [(key: String, tech: String)] = [
        ("aws_db_instance", "rds"), ("aws_rds_cluster", "rds"), ("aws_dynamodb_table", "dynamodb"), ("aws_redshift_cluster", "redshift"),
        ("aws_elasticache_cluster", "elasticache"), ("aws_elasticache_replication_group", "elasticache"),
        ("aws_opensearch_domain", "opensearch"), ("aws_elasticsearch_domain", "elasticsearch"),
        ("aws_s3_bucket", "s3"), ("aws_efs_file_system", "efs"), ("aws_sqs_queue", "sqs"), ("aws_sns_topic", "sns"),
        ("aws_cloudwatch_event_bus", "eventbridge"), ("aws_cloudwatch_event_rule", "eventbridge"), ("aws_kinesis_stream", "kinesis"),
        ("aws_sfn_state_machine", "stepfunctions"), ("aws_msk_cluster", "kafka"), ("aws_mq_broker", "rabbitmq"),
        ("aws_lambda_function", "lambda"), ("aws_ecs_service", "ecs"), ("aws_instance", "ec2"), ("aws_eks_cluster", "eks"),
        ("aws_api_gateway_rest_api", "apigateway"), ("aws_apigatewayv2_api", "apigateway"), ("aws_lb", "alb"), ("aws_alb", "alb"),
        ("aws_cloudfront_distribution", "cloudfront"), ("aws_cognito_user_pool", "cognito"), ("aws_secretsmanager_secret", "secretsmanager"),
        ("aws_ses_domain_identity", "ses"), ("aws_scheduler_schedule", "cron"),
        ("google_sql_database_instance", "cloudsql"), ("google_firestore_database", "firestore"), ("google_bigquery_dataset", "bigquery"),
        ("google_redis_instance", "memorystore"), ("google_storage_bucket", "gcs"), ("google_pubsub_topic", "pubsub"),
        ("google_cloud_tasks_queue", "cloudtasks"), ("google_cloud_run_service", "cloudrun"), ("google_cloud_run_v2_service", "cloudrun"),
        ("google_cloudfunctions_function", "gcf"), ("google_cloudfunctions2_function", "gcf"), ("google_container_cluster", "gke"),
        ("google_cloud_scheduler_job", "cron"),
        ("azurerm_postgresql_flexible_server", "postgres"), ("azurerm_mssql_database", "azuresql"), ("azurerm_cosmosdb_account", "cosmosdb"),
        ("azurerm_redis_cache", "azurecache"), ("azurerm_storage_container", "azureblob"), ("azurerm_storage_queue", "azurequeue"),
        ("azurerm_servicebus_queue", "servicebus"), ("azurerm_servicebus_topic", "servicebus"), ("azurerm_eventhub", "eventhubs"),
        ("azurerm_eventgrid_topic", "eventgrid"), ("azurerm_linux_function_app", "azurefn"), ("azurerm_windows_function_app", "azurefn"),
        ("azurerm_kubernetes_cluster", "aks"), ("azurerm_container_app", "containerapp"), ("azurerm_key_vault", "keyvault"),
        ("cloudflare_workers_kv_namespace", "kv"), ("cloudflare_d1_database", "d1"), ("cloudflare_r2_bucket", "r2"),
        ("cloudflare_queue", "cfqueue"), ("cloudflare_workers_script", "cfworker"), ("cloudflare_worker_script", "cfworker"),
    ]

    /// CloudFormation, SAM and Serverless Framework resource types.
    static let cloudFormation: [(key: String, tech: String)] = [
        ("AWS::RDS::DBInstance", "rds"), ("AWS::RDS::DBCluster", "rds"), ("AWS::DynamoDB::Table", "dynamodb"),
        ("AWS::DynamoDB::GlobalTable", "dynamodb"), ("AWS::Serverless::SimpleTable", "dynamodb"),
        ("AWS::ElastiCache::CacheCluster", "elasticache"), ("AWS::ElastiCache::ReplicationGroup", "elasticache"),
        ("AWS::OpenSearchService::Domain", "opensearch"), ("AWS::S3::Bucket", "s3"), ("AWS::SQS::Queue", "sqs"), ("AWS::SNS::Topic", "sns"),
        ("AWS::Events::EventBus", "eventbridge"), ("AWS::Events::Rule", "eventbridge"), ("AWS::Kinesis::Stream", "kinesis"),
        ("AWS::StepFunctions::StateMachine", "stepfunctions"), ("AWS::Serverless::StateMachine", "stepfunctions"),
        ("AWS::Lambda::Function", "lambda"), ("AWS::Serverless::Function", "lambda"), ("AWS::ECS::Service", "ecs"),
        ("AWS::ApiGateway::RestApi", "apigateway"), ("AWS::ApiGatewayV2::Api", "apigateway"), ("AWS::Serverless::Api", "apigateway"),
        ("AWS::Serverless::HttpApi", "apigateway"), ("AWS::ElasticLoadBalancingV2::LoadBalancer", "alb"),
        ("AWS::CloudFront::Distribution", "cloudfront"), ("AWS::Cognito::UserPool", "cognito"), ("AWS::SecretsManager::Secret", "secretsmanager"),
    ]

    /// CDK, Pulumi and SST constructors, matched as `new <suffix>(` in files that import one of them.
    static let constructs: [(key: String, tech: String)] = [
        ("rds.DatabaseInstance", "rds"), ("rds.DatabaseCluster", "rds"), ("rds.Instance", "rds"), ("rds.Cluster", "rds"),
        ("dynamodb.Table", "dynamodb"), ("dynamodb.TableV2", "dynamodb"), ("elasticache.CfnCacheCluster", "elasticache"),
        ("elasticache.CfnReplicationGroup", "elasticache"), ("elasticache.Cluster", "elasticache"), ("elasticache.ReplicationGroup", "elasticache"),
        ("opensearch.Domain", "opensearch"), ("s3.Bucket", "s3"), ("s3.BucketV2", "s3"), ("sqs.Queue", "sqs"), ("sns.Topic", "sns"),
        ("events.EventBus", "eventbridge"), ("kinesis.Stream", "kinesis"), ("sfn.StateMachine", "stepfunctions"),
        ("lambda.Function", "lambda"), ("lambda.CallbackFunction", "lambda"), ("NodejsFunction", "lambda"), ("lambda.DockerImageFunction", "lambda"),
        ("ecs.FargateService", "ecs"), ("ApplicationLoadBalancedFargateService", "ecs"), ("ecs.Service", "ecs"),
        ("apigateway.RestApi", "apigateway"), ("apigateway.LambdaRestApi", "apigateway"), ("apigatewayv2.HttpApi", "apigateway"),
        ("apigatewayv2.Api", "apigateway"), ("cloudfront.Distribution", "cloudfront"), ("cognito.UserPool", "cognito"),
        ("secretsmanager.Secret", "secretsmanager"),
        ("cloudflare.WorkersKvNamespace", "kv"), ("cloudflare.D1Database", "d1"), ("cloudflare.R2Bucket", "r2"), ("cloudflare.Queue", "cfqueue"),
        ("gcp.sql.DatabaseInstance", "cloudsql"), ("gcp.storage.Bucket", "gcs"), ("gcp.pubsub.Topic", "pubsub"), ("gcp.cloudrun.Service", "cloudrun"),
        ("servicebus.Queue", "servicebus"), ("servicebus.Topic", "servicebus"),
        ("sst.aws.Queue", "sqs"), ("sst.aws.Bucket", "s3"), ("sst.aws.Dynamo", "dynamodb"), ("sst.aws.Postgres", "rds"), ("sst.aws.Bus", "eventbridge"),
    ]

    /// Azure Bicep resource types.
    static let bicep: [(key: String, tech: String)] = [
        ("Microsoft.ServiceBus/namespaces/queues", "servicebus"), ("Microsoft.ServiceBus/namespaces/topics", "servicebus"),
        ("Microsoft.EventHub/namespaces/eventhubs", "eventhubs"), ("Microsoft.EventGrid/topics", "eventgrid"),
        ("Microsoft.DocumentDB/databaseAccounts", "cosmosdb"), ("Microsoft.Sql/servers/databases", "azuresql"),
        ("Microsoft.DBforPostgreSQL/flexibleServers", "postgres"), ("Microsoft.Cache/redis", "azurecache"),
        ("Microsoft.Storage/storageAccounts/blobServices/containers", "azureblob"), ("Microsoft.App/containerApps", "containerapp"),
        ("Microsoft.KeyVault/vaults", "keyvault"), ("Microsoft.ContainerService/managedClusters", "aks"),
    ]

    /// Services named in `boto3.client("…")`.
    static let boto3: [(key: String, tech: String)] = [
        ("s3", "s3"), ("sqs", "sqs"), ("sns", "sns"), ("events", "eventbridge"), ("kinesis", "kinesis"), ("dynamodb", "dynamodb"),
        ("stepfunctions", "stepfunctions"), ("lambda", "lambda"), ("ses", "ses"), ("sesv2", "ses"), ("secretsmanager", "secretsmanager"),
        ("cognito-idp", "cognito"), ("bedrock-runtime", "bedrock"), ("cloudwatch", "cloudwatch"),
    ]

    private static let techById = Dictionary(uniqueKeysWithValues: techs.map { ($0.id, $0) })
    private static let techByModule = Dictionary(modules.map { ($0.key, $0.tech) }, uniquingKeysWith: { $1 })

    static func isKnown(_ id: String) -> Bool { techById[id] != nil }

    static func tech(_ id: String) -> InfraTech {
        guard let found = techById[id] else { preconditionFailure("unknown tech id \(id)") }
        return found
    }

    static func lookup(_ table: [(key: String, tech: String)], _ key: String) -> String? {
        table.first { $0.key == key }?.tech
    }

    /// Longest table entry that is the module itself or a parent path of it.
    static func moduleTech(_ module: String) -> String? {
        var rest = Substring(module)
        while true {
            if let hit = techByModule[String(rest)] { return hit }
            guard let cut = rest.lastIndex(where: { $0 == "/" || $0 == "." }) else { return nil }
            rest = rest[..<cut]
        }
    }
}
