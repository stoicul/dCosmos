//! Lookup tables from package names, images, resource types and hosts to known technologies.

pub struct Tech {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub provider: &'static str,
    /// Technologies with the same family can be the same instance (code says "postgres", Terraform says "RDS").
    pub family: &'static str,
}

const fn t(
    id: &'static str,
    name: &'static str,
    kind: &'static str,
    provider: &'static str,
    family: &'static str,
) -> Tech {
    Tech { id, name, kind, provider, family }
}

pub const TECHS: &[Tech] = &[
    // Databases
    t("postgres", "PostgreSQL", "database", "self-hosted", "postgres"),
    t("mysql", "MySQL", "database", "self-hosted", "mysql"),
    t("mssql", "SQL Server", "database", "self-hosted", "mssql"),
    t("sqlite", "SQLite", "database", "embedded", "sqlite"),
    t("mongodb", "MongoDB", "database", "self-hosted", "mongodb"),
    t("clickhouse", "ClickHouse", "database", "self-hosted", "clickhouse"),
    t("cassandra", "Cassandra", "database", "self-hosted", "cassandra"),
    t("neo4j", "Neo4j", "database", "self-hosted", "neo4j"),
    t("rds", "Amazon RDS", "database", "aws", "sql"),
    t("dynamodb", "Amazon DynamoDB", "database", "aws", "dynamodb"),
    t("redshift", "Amazon Redshift", "database", "aws", "redshift"),
    t("d1", "Cloudflare D1", "database", "cloudflare", "d1"),
    t("hyperdrive", "Cloudflare Hyperdrive", "database", "cloudflare", "hyperdrive"),
    t("durable-objects", "Durable Objects", "database", "cloudflare", "durable-objects"),
    t("cloudsql", "Cloud SQL", "database", "gcp", "sql"),
    t("firestore", "Firestore", "database", "gcp", "firestore"),
    t("bigquery", "BigQuery", "database", "gcp", "bigquery"),
    t("azuresql", "Azure SQL", "database", "azure", "sql"),
    t("cosmosdb", "Azure Cosmos DB", "database", "azure", "cosmosdb"),
    t("supabase", "Supabase", "database", "saas", "supabase"),
    t("neon", "Neon Postgres", "database", "saas", "postgres"),
    t("planetscale", "PlanetScale", "database", "saas", "mysql"),
    t("snowflake", "Snowflake", "database", "saas", "snowflake"),
    // Caches
    t("redis", "Redis", "cache", "self-hosted", "redis"),
    t("memcached", "Memcached", "cache", "self-hosted", "memcached"),
    t("elasticache", "Amazon ElastiCache", "cache", "aws", "redis"),
    t("memorystore", "Memorystore", "cache", "gcp", "redis"),
    t("azurecache", "Azure Cache for Redis", "cache", "azure", "redis"),
    t("upstash", "Upstash Redis", "cache", "saas", "redis"),
    t("kv", "Cloudflare KV", "cache", "cloudflare", "kv"),
    // Search
    t("opensearch", "OpenSearch", "search", "self-hosted", "elasticsearch"),
    t("elasticsearch", "Elasticsearch", "search", "self-hosted", "elasticsearch"),
    t("meilisearch", "Meilisearch", "search", "self-hosted", "meilisearch"),
    t("algolia", "Algolia", "search", "saas", "algolia"),
    t("pinecone", "Pinecone", "search", "saas", "pinecone"),
    t("qdrant", "Qdrant", "search", "self-hosted", "qdrant"),
    t("vectorize", "Cloudflare Vectorize", "search", "cloudflare", "vectorize"),
    // Storage
    t("s3", "Amazon S3", "storage", "aws", "s3"),
    t("minio", "MinIO", "storage", "self-hosted", "s3"),
    t("r2", "Cloudflare R2", "storage", "cloudflare", "r2"),
    t("gcs", "Cloud Storage", "storage", "gcp", "gcs"),
    t("azureblob", "Azure Blob Storage", "storage", "azure", "azureblob"),
    t("efs", "Amazon EFS", "storage", "aws", "efs"),
    // Messaging
    t("sqs", "Amazon SQS", "queue", "aws", "sqs"),
    t("sns", "Amazon SNS", "topic", "aws", "sns"),
    t("eventbridge", "Amazon EventBridge", "topic", "aws", "eventbridge"),
    t("kinesis", "Amazon Kinesis", "stream", "aws", "kinesis"),
    t("stepfunctions", "AWS Step Functions", "queue", "aws", "stepfunctions"),
    t("cfqueue", "Cloudflare Queues", "queue", "cloudflare", "cfqueue"),
    t("cfworkflow", "Cloudflare Workflows", "queue", "cloudflare", "cfworkflow"),
    t("pubsub", "Google Pub/Sub", "topic", "gcp", "pubsub"),
    t("cloudtasks", "Cloud Tasks", "queue", "gcp", "cloudtasks"),
    t("servicebus", "Azure Service Bus", "queue", "azure", "servicebus"),
    t("azurequeue", "Azure Queue Storage", "queue", "azure", "azurequeue"),
    t("eventhubs", "Azure Event Hubs", "stream", "azure", "eventhubs"),
    t("eventgrid", "Azure Event Grid", "topic", "azure", "eventgrid"),
    t("kafka", "Kafka", "stream", "self-hosted", "kafka"),
    t("rabbitmq", "RabbitMQ", "queue", "self-hosted", "rabbitmq"),
    t("nats", "NATS", "queue", "self-hosted", "nats"),
    t("bullmq", "BullMQ", "queue", "self-hosted", "bullmq"),
    t("celery", "Celery", "queue", "self-hosted", "celery"),
    t("temporal", "Temporal", "queue", "self-hosted", "temporal"),
    t("inngest", "Inngest", "queue", "saas", "inngest"),
    t("mqtt", "MQTT broker", "topic", "self-hosted", "mqtt"),
    // Compute, network, schedules
    t("lambda", "AWS Lambda", "compute", "aws", "lambda"),
    t("ecs", "Amazon ECS", "compute", "aws", "ecs"),
    t("ec2", "Amazon EC2", "compute", "aws", "ec2"),
    t("eks", "Amazon EKS", "compute", "aws", "eks"),
    t("cfworker", "Cloudflare Worker", "compute", "cloudflare", "cfworker"),
    t("cloudrun", "Cloud Run", "compute", "gcp", "cloudrun"),
    t("gcf", "Cloud Functions", "compute", "gcp", "gcf"),
    t("gke", "Google Kubernetes Engine", "compute", "gcp", "gke"),
    t("azurefn", "Azure Functions", "compute", "azure", "azurefn"),
    t("aks", "Azure Kubernetes Service", "compute", "azure", "aks"),
    t("containerapp", "Azure Container Apps", "compute", "azure", "containerapp"),
    t("container", "Container", "compute", "self-hosted", "container"),
    t("apigateway", "Amazon API Gateway", "gateway", "aws", "apigateway"),
    t("alb", "Elastic Load Balancer", "gateway", "aws", "alb"),
    t("nginx", "NGINX", "gateway", "self-hosted", "nginx"),
    t("traefik", "Traefik", "gateway", "self-hosted", "traefik"),
    t("caddy", "Caddy", "gateway", "self-hosted", "caddy"),
    t("envoy", "Envoy", "gateway", "self-hosted", "envoy"),
    t("kong", "Kong", "gateway", "self-hosted", "kong"),
    t("cloudflared", "Cloudflare Tunnel", "gateway", "cloudflare", "cloudflared"),
    t("cloudfront", "Amazon CloudFront", "cdn", "aws", "cloudfront"),
    t("cron", "Scheduled trigger", "cron", "self-hosted", "cron"),
    // Email, auth, AI, payments, monitoring, other SaaS
    t("ses", "Amazon SES", "email", "aws", "ses"),
    t("cfemail", "Cloudflare Email Routing", "email", "cloudflare", "cfemail"),
    t("resend", "Resend", "email", "saas", "resend"),
    t("sendgrid", "SendGrid", "email", "saas", "sendgrid"),
    t("postmark", "Postmark", "email", "saas", "postmark"),
    t("mailgun", "Mailgun", "email", "saas", "mailgun"),
    t("smtp", "SMTP server", "email", "self-hosted", "smtp"),
    t("mailpit", "Mailpit (dev mail)", "email", "self-hosted", "smtp"),
    t("cognito", "Amazon Cognito", "auth", "aws", "cognito"),
    t("auth0", "Auth0", "auth", "saas", "auth0"),
    t("clerk", "Clerk", "auth", "saas", "clerk"),
    t("keycloak", "Keycloak", "auth", "self-hosted", "keycloak"),
    t("firebase", "Firebase", "auth", "gcp", "firebase"),
    t("googleoauth", "Google OAuth", "auth", "saas", "googleoauth"),
    t("openai", "OpenAI", "ai", "saas", "openai"),
    t("anthropic", "Anthropic", "ai", "saas", "anthropic"),
    t("gemini", "Google Gemini", "ai", "saas", "gemini"),
    t("bedrock", "Amazon Bedrock", "ai", "aws", "bedrock"),
    t("workersai", "Cloudflare Workers AI", "ai", "cloudflare", "workersai"),
    t("ollama", "Ollama", "ai", "self-hosted", "ollama"),
    t("stripe", "Stripe", "payment", "saas", "stripe"),
    t("paypal", "PayPal", "payment", "saas", "paypal"),
    t("sentry", "Sentry", "monitoring", "saas", "sentry"),
    t("datadog", "Datadog", "monitoring", "saas", "datadog"),
    t("cloudwatch", "Amazon CloudWatch", "monitoring", "aws", "cloudwatch"),
    t("prometheus", "Prometheus", "monitoring", "self-hosted", "prometheus"),
    t("grafana", "Grafana", "monitoring", "self-hosted", "grafana"),
    t("posthog", "PostHog", "monitoring", "saas", "posthog"),
    t("secretsmanager", "AWS Secrets Manager", "secrets", "aws", "secretsmanager"),
    t("keyvault", "Azure Key Vault", "secrets", "azure", "keyvault"),
    t("vault", "HashiCorp Vault", "secrets", "self-hosted", "vault"),
    t("twilio", "Twilio", "external", "saas", "twilio"),
    t("slack", "Slack API", "external", "saas", "slack"),
    t("github", "GitHub API", "external", "saas", "github"),
    t("whatsapp", "WhatsApp / Meta Graph API", "external", "saas", "whatsapp"),
    t("telegram", "Telegram Bot API", "external", "saas", "telegram"),
    t("discord", "Discord API", "external", "saas", "discord"),
    t("googleapi", "Google APIs", "external", "saas", "googleapi"),
    t("expopush", "Expo Push", "external", "saas", "expopush"),
    t("webpush", "Web Push", "external", "saas", "webpush"),
    t("ntfy", "ntfy push", "external", "saas", "ntfy"),
    t("openmeteo", "Open-Meteo", "external", "saas", "openmeteo"),
    t("osm", "OpenStreetMap", "external", "saas", "osm"),
    t("shopify", "Shopify", "external", "saas", "shopify"),
    t("hubspot", "HubSpot", "external", "saas", "hubspot"),
    t("ghactions", "GitHub Actions", "ci", "saas", "ghactions"),
];

pub fn tech(id: &str) -> &'static Tech {
    TECHS.iter().find(|t| t.id == id).unwrap_or_else(|| panic!("unknown tech id {id}"))
}

/// Imported modules. Rust crates are matched with `_` turned into `-`.
pub const MODULES: &[(&str, &str)] = &[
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
];

/// Hosts that only an API client talks to. Written without a scheme so this file does not match itself.
pub const HOSTS: &[(&str, &str)] = &[
    ("api.stripe.com", "stripe"), ("api.paypal.com", "paypal"), ("api-m.paypal.com", "paypal"),
    ("api.resend.com", "resend"), ("api.sendgrid.com", "sendgrid"), ("api.postmarkapp.com", "postmark"), ("api.mailgun.net", "mailgun"),
    ("api.openai.com", "openai"), ("api.anthropic.com", "anthropic"), ("generativelanguage.googleapis.com", "gemini"),
    ("graph.facebook.com", "whatsapp"), ("api.twilio.com", "twilio"), ("slack.com/api", "slack"), ("hooks.slack.com", "slack"),
    ("api.github.com", "github"), ("api.telegram.org", "telegram"), ("discord.com/api", "discord"),
    ("oauth2.googleapis.com", "googleoauth"), ("fcm.googleapis.com", "firebase"), ("identitytoolkit.googleapis.com", "firebase"),
    ("smartdevicemanagement.googleapis.com", "googleapi"), ("www.googleapis.com", "googleapi"), ("gmail.googleapis.com", "googleapi"),
    ("exp.host", "expopush"), ("ntfy.sh", "ntfy"), ("api.open-meteo.com", "openmeteo"), ("geocoding-api.open-meteo.com", "openmeteo"),
    ("nominatim.openstreetmap.org", "osm"), ("api.hubapi.com", "hubspot"),
];

/// Container images, matched against the image name without registry and tag.
pub const IMAGES: &[(&str, &str)] = &[
    ("postgres", "postgres"), ("postgis", "postgres"), ("pgvector", "postgres"), ("timescaledb", "postgres"),
    ("mysql", "mysql"), ("mariadb", "mysql"), ("mssql", "mssql"), ("mongo", "mongodb"), ("clickhouse", "clickhouse"),
    ("cassandra", "cassandra"), ("neo4j", "neo4j"), ("redis", "redis"), ("valkey", "redis"), ("memcached", "memcached"),
    ("dynamodb-local", "dynamodb"), ("opensearch", "opensearch"), ("elasticsearch", "elasticsearch"), ("meilisearch", "meilisearch"), ("qdrant", "qdrant"),
    ("minio", "minio"), ("azurite", "azureblob"), ("kafka", "kafka"), ("redpanda", "kafka"), ("rabbitmq", "rabbitmq"),
    ("nats", "nats"), ("mosquitto", "mqtt"), ("temporal", "temporal"), ("elasticmq", "sqs"),
    ("nginx", "nginx"), ("traefik", "traefik"), ("caddy", "caddy"), ("envoy", "envoy"), ("kong", "kong"), ("cloudflared", "cloudflared"),
    ("mailhog", "mailpit"), ("mailpit", "mailpit"), ("keycloak", "keycloak"), ("prometheus", "prometheus"), ("grafana", "grafana"),
    ("ollama", "ollama"), ("vault", "vault"),
];

/// Terraform resource types.
pub const TERRAFORM: &[(&str, &str)] = &[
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
];

/// CloudFormation, SAM and Serverless Framework resource types.
pub const CLOUDFORMATION: &[(&str, &str)] = &[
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
];

/// CDK, Pulumi and SST constructors, matched as `new <suffix>(` in files that import one of them.
pub const CONSTRUCTS: &[(&str, &str)] = &[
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
];

/// Azure Bicep resource types.
pub const BICEP: &[(&str, &str)] = &[
    ("Microsoft.ServiceBus/namespaces/queues", "servicebus"), ("Microsoft.ServiceBus/namespaces/topics", "servicebus"),
    ("Microsoft.EventHub/namespaces/eventhubs", "eventhubs"), ("Microsoft.EventGrid/topics", "eventgrid"),
    ("Microsoft.DocumentDB/databaseAccounts", "cosmosdb"), ("Microsoft.Sql/servers/databases", "azuresql"),
    ("Microsoft.DBforPostgreSQL/flexibleServers", "postgres"), ("Microsoft.Cache/redis", "azurecache"),
    ("Microsoft.Storage/storageAccounts/blobServices/containers", "azureblob"), ("Microsoft.App/containerApps", "containerapp"),
    ("Microsoft.KeyVault/vaults", "keyvault"), ("Microsoft.ContainerService/managedClusters", "aks"),
];

/// Services named in `boto3.client("…")`.
pub const BOTO3: &[(&str, &str)] = &[
    ("s3", "s3"), ("sqs", "sqs"), ("sns", "sns"), ("events", "eventbridge"), ("kinesis", "kinesis"), ("dynamodb", "dynamodb"),
    ("stepfunctions", "stepfunctions"), ("lambda", "lambda"), ("ses", "ses"), ("sesv2", "ses"), ("secretsmanager", "secretsmanager"),
    ("cognito-idp", "cognito"), ("bedrock-runtime", "bedrock"), ("cloudwatch", "cloudwatch"),
];

pub fn lookup(table: &[(&str, &'static str)], key: &str) -> Option<&'static str> {
    table.iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
}

/// Longest table entry that is the module itself or a parent path of it.
pub fn module_tech(module: &str) -> Option<&'static str> {
    MODULES
        .iter()
        .filter(|(k, _)| {
            module
                .strip_prefix(k)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/') || rest.starts_with('.'))
        })
        .max_by_key(|(k, _)| k.len())
        .map(|(_, v)| *v)
}
