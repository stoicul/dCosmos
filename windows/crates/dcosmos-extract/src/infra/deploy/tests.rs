use super::*;
use crate::infra::tests::Repo;

fn target<'a>(c: &'a ProjectCloud, id: &str) -> &'a DeployTarget {
    c.targets.iter().find(|t| t.id == id).unwrap_or_else(|| panic!("no {id} in {:?}", c.targets.iter().map(|t| &t.id).collect::<Vec<_>>()))
}

/// Routes as `trigger > what does it > environment`.
fn routes(t: &DeployTarget) -> Vec<String> {
    t.routes
        .iter()
        .map(|r| format!("{} > {} > {}", r.triggers.join(" | "), r.label, r.environment.as_deref().unwrap_or("-")))
        .collect()
}

fn names(items: &[DeployItem]) -> Vec<&str> {
    items.iter().map(|i| i.name.as_str()).collect()
}

#[test]
fn follows_a_workflow_through_package_scripts_to_the_worker() {
    let repo = Repo::new("dep_worker", &[
        (".github/workflows/deploy.yml", "name: Deploy\non:\n  push:\n    branches: [main]\n  pull_request:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n  staging:\n    needs: test\n    environment: staging\n    steps:\n      - name: Ship it\n        working-directory: worker\n        run: |\n          npm ci\n          npm run deploy -- --env staging\n        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_TOKEN }}\n  live:\n    needs: [test, staging]\n    if: github.ref == 'refs/heads/main'\n    environment:\n      name: prod\n    steps:\n      - uses: cloudflare/wrangler-action@v3\n        with:\n          apiToken: hunter2\n"),
        ("worker/package.json", r#"{"name":"worker","scripts":{"deploy":"npm run build && wrangler deploy","build":"tsc","release":"wrangler deploy --env production"}}"#),
        ("worker/wrangler.toml", "name = \"shop-api\"\nroutes = [{ pattern = \"api.shop.dev/*\" }]\n[[kv_namespaces]]\nbinding = \"CACHE\"\nid = \"1\"\n[env.staging]\nname = \"shop-api-staging\"\n"),
    ]);
    let c = scan_project_cloud(&repo.0);
    let t = target(&c, "cfworkers");
    assert_eq!(names(&t.items), ["shop-api"]);
    assert_eq!(t.facts, ["Domain api.shop.dev"]);
    assert_eq!(routes(t), [
        "push to main | pull request > wrangler deploy > staging",
        "push to main > wrangler deploy > production",
        " > npm run release > production",
    ]);
    assert_eq!(c.environments, ["staging", "production"]);
    let p = &c.pipelines[0];
    assert_eq!((p.name.as_str(), &p.secrets[..]), ("Deploy", &["CF_TOKEN".to_string()][..]));
    assert_eq!(p.jobs.iter().map(|j| j.needs.join("+")).collect::<Vec<_>>(), ["", "test", "test+staging"]);
    assert_eq!(p.jobs[0].steps[1].kinds, ["test"]);
    assert_eq!((p.jobs[1].steps[0].label.as_str(), &p.jobs[1].steps[0].kinds[..]), ("Ship it", &["check".to_string(), "build".into(), "deploy".into()][..]));
    assert!(c.inventory.components.iter().any(|x| x.tech == "Cloudflare KV"));
    assert!(!serde_json::to_string(&c).unwrap().contains("hunter2"), "values stay out");
}

#[test]
fn a_project_of_a_monorepo_sees_only_its_own_deployments() {
    let repo = Repo::new("dep_mono", &[
        (".github/workflows/web.yml", "on: push\njobs:\n  d:\n    steps:\n      - run: pnpm --filter @shop/web run ship\n"),
        (".github/workflows/api.yml", "on:\n  push:\n    paths: ['apps/api/**']\njobs:\n  d:\n    steps:\n      - run: flyctl deploy --remote-only\n"),
        (".github/workflows/website.yml", "on: push\njobs:\n  d:\n    steps:\n      - run: netlify deploy --dir apps/web-old\n"),
        ("apps/web/package.json", r#"{"name":"@shop/web","scripts":{"ship":"vercel deploy --prod"}}"#),
        ("apps/api/fly.toml", "app = \"shop-api\"\nprimary_region = \"ams\"\n"),
    ]);
    let web = scan_project_cloud(&repo.0.join("apps/web"));
    assert_eq!(web.targets.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["vercel"]);
    assert_eq!(routes(&web.targets[0]), ["push > vercel deploy > production"]);
    assert_eq!(web.pipelines.iter().map(|p| p.related).collect::<Vec<_>>(), [true, false, false]);
    let api = scan_project_cloud(&repo.0.join("apps/api"));
    assert_eq!(api.targets.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["fly"]);
    assert_eq!(target(&api, "fly").facts, ["Region ams"]);
    let all = scan_deployments(&["apps/web", "apps/api", "gone"].map(|d| repo.0.join(d)));
    let ids: Vec<Vec<&str>> = all.iter().map(|d| d.targets.iter().map(|t| t.id.as_str()).collect()).collect();
    assert_eq!(ids, [vec!["vercel"], vec!["fly"], vec![]]);
}

#[test]
fn reads_images_servers_clusters_and_reusable_workflows() {
    let repo = Repo::new("dep_mixed", &[
        (".github/workflows/main.yml", "on:\n  push:\n    branches:\n      - main\njobs:\n  ship:\n    uses: ./.github/workflows/ship.yml\n"),
        (".github/workflows/ship.yml", "on:\n  workflow_call:\njobs:\n  image:\n    steps:\n      - uses: docker/build-push-action@v6\n        with:\n          push: true\n          tags: ghcr.io/acme/shop:latest\n  check:\n    steps:\n      - uses: docker/build-push-action@v6\n        with:\n          push: false\n      - run: terraform plan\n      - run: kubectl apply --dry-run=client -f k8s\n  up:\n    steps:\n      - run: |\n          ssh deploy@10.0.0.1 \\\n            \"docker compose pull && docker compose up -d\"\n      - run: helm upgrade shop ./chart\n"),
        ("docker-compose.prod.yml", "services:\n  web:\n    image: ghcr.io/acme/shop:latest\n  db:\n    image: postgres:16\n"),
        ("docker-compose.yml", "services:\n  db:\n    image: postgres:16\n"),
        ("k8s/overlays/prod/app.yaml", "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: shop\n  namespace: store\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: shop-svc\n"),
        ("infra/main.tf", "provider \"aws\" {\n  region = \"eu-west-1\"\n}\nresource \"aws_sqs_queue\" \"jobs\" {\n  name = \"jobs\"\n}\n"),
        ("Dockerfile", "FROM node:22 AS build\nFROM nginx:1.27\n"),
        ("Makefile", "IMAGE := x\napply: plan\n\tterraform -chdir=infra apply\n"),
    ]);
    let c = scan_project_cloud(&repo.0);
    assert_eq!(c.targets.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["compose", "ghcr", "kubernetes", "server", "terraform"]);
    assert_eq!(routes(target(&c, "ghcr")), ["push to main > docker/build-push-action > -"]);
    assert_eq!(routes(target(&c, "server")), ["push to main > ssh > -"]);
    assert_eq!(routes(target(&c, "kubernetes")), ["push to main > helm upgrade > -"]);
    assert_eq!(names(&target(&c, "kubernetes").items), ["shop"]);
    assert_eq!(names(&target(&c, "compose").items), ["web"]);
    assert_eq!(routes(target(&c, "terraform")), [" > make apply > -"]);
    assert_eq!(target(&c, "terraform").facts, ["Region eu-west-1"]);
    assert_eq!(c.environments, ["production"]);
    assert_eq!(c.images[0].evidence.note, "runs on nginx:1.27");
}

#[test]
fn reads_gitlab_stages_and_other_systems() {
    let repo = Repo::new("dep_gitlab", &[
        (".gitlab-ci.yml", "stages: [test, deploy]\nunit:\n  stage: test\n  script:\n    - pytest\nprod:\n  stage: deploy\n  environment: production\n  script:\n    - gcloud run deploy shop\n  rules:\n    - if: $CI_COMMIT_BRANCH == \"main\"\n      when: manual\n"),
        ("Jenkinsfile", "pipeline {\n  stages {\n    stage('x') { steps {\n      sh 'aws s3 sync dist s3://shop-site'\n      sh 'aws s3 sync s3://shared assets'\n    } }\n  }\n}\n"),
    ]);
    let c = scan_project_cloud(&repo.0);
    assert_eq!(routes(target(&c, "cloudrun")), ["push to main or started by hand > gcloud run deploy > production"]);
    assert_eq!(routes(target(&c, "s3site")), [" > aws s3 sync > -"]);
    let gitlab = c.pipelines.iter().find(|p| p.system == "GitLab CI").unwrap();
    assert_eq!(gitlab.jobs[1].needs, ["unit"]);
}

#[test]
fn a_project_without_cloud_has_nothing() {
    let repo = Repo::new("dep_none", &[
        ("package.json", r#"{"name":"lib","scripts":{"test":"vitest","build":"tsc"},"devDependencies":{"wrangler":"4"}}"#),
        ("scripts/setup.sh", "npm install -g vercel gh-pages\necho wrangler deploy\n"),
    ]);
    let c = scan_project_cloud(&repo.0);
    assert!(c.targets.is_empty() && c.pipelines.is_empty() && c.environments.is_empty(), "{:?}", c.targets);
    assert!(c.inventory.components.is_empty());
}
