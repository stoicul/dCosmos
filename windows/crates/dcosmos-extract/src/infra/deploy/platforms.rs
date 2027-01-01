//! Platforms a project can be deployed to, and the commands, actions and files that point at them.

pub struct Platform {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub provider: &'static str,
}

const fn p(id: &'static str, name: &'static str, kind: &'static str, provider: &'static str) -> Platform {
    Platform { id, name, kind, provider }
}

pub const PLATFORMS: &[Platform] = &[
    p("cfworkers", "Cloudflare Workers", "hosting", "cloudflare"),
    p("cfpages", "Cloudflare Pages", "hosting", "cloudflare"),
    p("vercel", "Vercel", "hosting", "vercel"),
    p("netlify", "Netlify", "hosting", "netlify"),
    p("fly", "Fly.io", "hosting", "fly"),
    p("render", "Render", "hosting", "render"),
    p("railway", "Railway", "hosting", "railway"),
    p("heroku", "Heroku", "hosting", "heroku"),
    p("doapps", "DigitalOcean App Platform", "hosting", "digitalocean"),
    p("firebase", "Firebase", "hosting", "gcp"),
    p("supabase", "Supabase", "hosting", "supabase"),
    p("amplify", "AWS Amplify", "hosting", "aws"),
    p("s3site", "Amazon S3", "hosting", "aws"),
    p("lambda", "AWS Lambda", "hosting", "aws"),
    p("ecs", "Amazon ECS", "containers", "aws"),
    p("beanstalk", "Elastic Beanstalk", "hosting", "aws"),
    p("apprunner", "AWS App Runner", "containers", "aws"),
    p("cloudrun", "Cloud Run", "containers", "gcp"),
    p("gcf", "Cloud Functions", "hosting", "gcp"),
    p("appengine", "App Engine", "hosting", "gcp"),
    p("appservice", "Azure App Service", "hosting", "azure"),
    p("azurefn", "Azure Functions", "hosting", "azure"),
    p("containerapps", "Azure Container Apps", "containers", "azure"),
    p("staticwebapps", "Azure Static Web Apps", "hosting", "azure"),
    p("ghpages", "GitHub Pages", "hosting", "github"),
    p("kubernetes", "Kubernetes", "containers", "kubernetes"),
    p("compose", "Docker Compose", "containers", "self-hosted"),
    p("server", "Server over SSH", "server", "self-hosted"),
    p("terraform", "Terraform", "iac", "iac"),
    p("pulumi", "Pulumi", "iac", "iac"),
    p("cdk", "AWS CDK", "iac", "aws"),
    p("cloudformation", "AWS CloudFormation", "iac", "aws"),
    p("serverless", "Serverless Framework", "iac", "aws"),
    p("sst", "SST", "iac", "aws"),
    p("bicep", "Azure Bicep", "iac", "azure"),
    p("ghcr", "GitHub Container Registry", "registry", "github"),
    p("ecr", "Amazon ECR", "registry", "aws"),
    p("gar", "Google Artifact Registry", "registry", "gcp"),
    p("acr", "Azure Container Registry", "registry", "azure"),
    p("dockerhub", "Docker Hub", "registry", "docker"),
    p("registry", "Container registry", "registry", "self-hosted"),
    p("npm", "npm", "registry", "npm"),
    p("crates", "crates.io", "registry", "crates"),
    p("pypi", "PyPI", "registry", "pypi"),
    p("nuget", "NuGet", "registry", "nuget"),
    p("ghrelease", "GitHub Releases", "release", "github"),
    p("eas", "Expo EAS", "store", "expo"),
    p("stores", "App stores", "store", "stores"),
];

pub fn platform(id: &str) -> &'static Platform {
    PLATFORMS.iter().find(|x| x.id == id).expect("known platform")
}

/// Words that appear in this order in one command. The joined words are what is shown.
pub const COMMANDS: &[(&[&str], &str)] = &[
    (&["wrangler", "pages", "deploy"], "cfpages"), (&["wrangler", "pages", "publish"], "cfpages"),
    (&["wrangler", "deploy"], "cfworkers"), (&["wrangler", "publish"], "cfworkers"),
    (&["opennextjs-cloudflare", "deploy"], "cfworkers"),
    (&["vercel", "deploy"], "vercel"), (&["vercel", "--prod"], "vercel"), (&["netlify", "deploy"], "netlify"),
    (&["flyctl", "deploy"], "fly"), (&["fly", "deploy"], "fly"), (&["railway", "up"], "railway"),
    (&["heroku", "container:release"], "heroku"), (&["doctl", "apps", "create-deployment"], "doapps"),
    (&["firebase", "deploy"], "firebase"), (&["supabase", "functions", "deploy"], "supabase"),
    (&["aws", "s3", "sync"], "s3site"), (&["aws", "ecs", "update-service"], "ecs"),
    (&["aws", "lambda", "update-function-code"], "lambda"), (&["eb", "deploy"], "beanstalk"),
    (&["aws", "elasticbeanstalk", "update-environment"], "beanstalk"), (&["aws", "apprunner", "start-deployment"], "apprunner"),
    (&["aws", "cloudformation", "deploy"], "cloudformation"), (&["sam", "deploy"], "cloudformation"), (&["cdk", "deploy"], "cdk"),
    (&["serverless", "deploy"], "serverless"), (&["sls", "deploy"], "serverless"), (&["sst", "deploy"], "sst"),
    (&["gcloud", "run", "deploy"], "cloudrun"), (&["gcloud", "functions", "deploy"], "gcf"), (&["gcloud", "app", "deploy"], "appengine"),
    (&["az", "webapp", "deploy"], "appservice"), (&["func", "azure", "functionapp", "publish"], "azurefn"),
    (&["az", "containerapp", "update"], "containerapps"), (&["az", "containerapp", "up"], "containerapps"),
    (&["az", "deployment", "create"], "bicep"), (&["azd", "up"], "bicep"), (&["azd", "deploy"], "bicep"),
    (&["terraform", "apply"], "terraform"), (&["tofu", "apply"], "terraform"), (&["terragrunt", "apply"], "terraform"),
    (&["pulumi", "up"], "pulumi"),
    (&["kubectl", "apply"], "kubernetes"), (&["kubectl", "set", "image"], "kubernetes"), (&["kubectl", "rollout", "restart"], "kubernetes"),
    (&["helm", "upgrade"], "kubernetes"), (&["helm", "install"], "kubernetes"), (&["skaffold", "run"], "kubernetes"),
    (&["kamal", "deploy"], "server"), (&["ansible-playbook"], "server"), (&["gh-pages"], "ghpages"), (&["mkdocs", "gh-deploy"], "ghpages"),
    (&["gh", "release", "create"], "ghrelease"), (&["gh", "release", "upload"], "ghrelease"), (&["goreleaser", "release"], "ghrelease"),
    (&["npm", "publish"], "npm"), (&["pnpm", "publish"], "npm"), (&["yarn", "publish"], "npm"), (&["bun", "publish"], "npm"),
    (&["changeset", "publish"], "npm"), (&["semantic-release"], "ghrelease"), (&["cargo", "publish"], "crates"),
    (&["twine", "upload"], "pypi"), (&["uv", "publish"], "pypi"), (&["poetry", "publish"], "pypi"), (&["nuget", "push"], "nuget"),
    (&["eas", "submit"], "eas"), (&["eas", "update"], "eas"), (&["eas", "build"], "eas"), (&["fastlane"], "stores"),
];

/// Actions of the GitHub marketplace, by the start of their name.
pub const ACTIONS: &[(&str, &str)] = &[
    ("cloudflare/pages-action", "cfpages"), ("amondnet/vercel-action", "vercel"), ("nwtgck/actions-netlify", "netlify"),
    ("netlify/actions", "netlify"), ("akhileshns/heroku-deploy", "heroku"), ("digitalocean/app_action", "doapps"),
    ("firebaseextended/action-hosting-deploy", "firebase"), ("johnbeynon/render-deploy-action", "render"),
    ("aws-actions/amazon-ecs-deploy", "ecs"), ("aws-actions/aws-lambda-deploy", "lambda"), ("aws-actions/aws-cloudformation", "cloudformation"),
    ("aws-actions/amazon-app-runner-deploy", "apprunner"), ("einaregilsson/beanstalk-deploy", "beanstalk"),
    ("google-github-actions/deploy-cloudrun", "cloudrun"), ("google-github-actions/deploy-cloud-functions", "gcf"),
    ("google-github-actions/deploy-appengine", "appengine"), ("azure/webapps-deploy", "appservice"), ("azure/functions-action", "azurefn"),
    ("azure/container-apps-deploy-action", "containerapps"), ("azure/static-web-apps-deploy", "staticwebapps"),
    ("azure/k8s-deploy", "kubernetes"), ("azure/arm-deploy", "bicep"), ("actions/deploy-pages", "ghpages"),
    ("peaceiris/actions-gh-pages", "ghpages"), ("jamesives/github-pages-deploy-action", "ghpages"), ("appleboy/ssh-action", "server"),
    ("appleboy/scp-action", "server"), ("burnett01/rsync-deployments", "server"), ("softprops/action-gh-release", "ghrelease"),
    ("ncipollo/release-action", "ghrelease"), ("goreleaser/goreleaser-action", "ghrelease"),
    ("changesets/action", "npm"), ("js-devtools/npm-publish", "npm"), ("pypa/gh-action-pypi-publish", "pypi"),
];

/// Host of an image name, which tells the registry it is pushed to.
pub fn registry_of(text: &str) -> &'static str {
    let low = text.to_ascii_lowercase();
    if low.contains("ghcr.io") {
        "ghcr"
    } else if low.contains(".dkr.ecr.") || low.contains("amazon-ecr-login") || low.contains("login-ecr") || low.contains("ecr get-login") {
        "ecr"
    } else if low.contains("pkg.dev") || low.contains("gcr.io") {
        "gar"
    } else if low.contains("azurecr.io") {
        "acr"
    } else if low.contains("docker.io") || low.contains("dockerhub") || low.contains("docker_hub") {
        "dockerhub"
    } else {
        "registry"
    }
}
