//! Finds out what a shell command does: which platform it deploys to, or whether it tests, builds or migrates.

use super::platforms::{registry_of, COMMANDS};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

pub struct Hit {
    pub platform: &'static str,
    pub label: String,
    pub environment: Option<String>,
}

/// Scripts that commands can call, so `npm run deploy` is known to be `wrangler deploy`.
#[derive(Default)]
pub struct Scripts {
    pub root: PathBuf,
    /// Scripts of every `package.json`, by folder.
    pub packages: BTreeMap<PathBuf, BTreeMap<String, String>>,
    /// Scripts that a pipeline runs: `folder#name` or the path of a file.
    pub used: RefCell<BTreeSet<String>>,
}

pub fn script_key(dir: &Path, name: &str) -> String {
    format!("{}#{name}", dir.display())
}

/// Separate commands of a script, as plain words.
fn segments(text: &str) -> Vec<Vec<String>> {
    let joined = text.replace("\\\r\n", " ").replace("\\\n", " ").replace("`\n", " ");
    joined
        .split(['\n', ';', '|'])
        .flat_map(|l| l.split("&&"))
        .map(|s| {
            s.split_whitespace()
                .map(|w| w.trim_matches(|c: char| matches!(c, '"' | '\'' | '`' | '(' | ')' | ',' | '[' | ']')).to_string())
                .filter(|w| !w.is_empty())
                .collect::<Vec<_>>()
        })
        .filter(|s| !s.is_empty() && !matches!(s[0].as_str(), "echo" | "#" | "//" | "Write-Host" | "printf"))
        .collect()
}

/// `./node_modules/.bin/wrangler.cmd` and `wrangler@3` are `wrangler`.
fn program(word: &str) -> &str {
    let last = word.rsplit(['/', '\\']).next().unwrap_or(word);
    let last = last.split('@').next().filter(|s| !s.is_empty()).unwrap_or(last);
    last.strip_suffix(".exe").or_else(|| last.strip_suffix(".cmd")).unwrap_or(last)
}

fn has_in_order(words: &[String], rule: &[&str]) -> bool {
    let Some(at) = words.iter().position(|w| program(w) == rule[0]) else { return false };
    let mut rest = words[at + 1..].iter();
    rule[1..].iter().all(|r| rest.any(|w| w == r))
}

fn platform_of(words: &[String], context: &str) -> Option<(&'static str, String)> {
    let has = |w: &str| words.iter().any(|x| x == w);
    if words.iter().any(|w| w.starts_with("--dry-run") || w == "--help" || w == "--version") {
        return None;
    }
    let is_remote = |w: &String| w.contains(':') && !w.contains("://") && !w.contains("github.com");
    if program(&words[0]) == "ssh" && words.len() > 1 && !words.iter().any(|w| w.contains("github.com")) {
        return Some(("server", "ssh".into()));
    }
    // Only an upload is a deployment: its last word is the remote place.
    if matches!(program(&words[0]), "rsync" | "scp") && words.last().is_some_and(is_remote) {
        return Some(("server", program(&words[0]).into()));
    }
    if has_in_order(words, &["docker", "push"]) || has("buildx") && has("--push") {
        return Some((registry_of(&format!("{} {context}", words.join(" "))), "docker push".into()));
    }
    if words.last().is_some_and(|w| program(w) == "vercel") && words.len() <= 2 && !has("install") && !has("add") {
        return Some(("vercel", "vercel".into()));
    }
    let (rule, id) = COMMANDS.iter().find(|(rule, _)| {
        let single = rule.len() == 1;
        has_in_order(words, rule) && !(single && ["install", "add", "i", "checkout", "fetch"].iter().any(|w| has(w)))
    })?;
    if *id == "s3site" {
        let first = words.iter().skip_while(|w| *w != "sync").skip(1).find(|w| !w.starts_with('-'));
        if first.is_some_and(|w| w.starts_with("s3://")) {
            return None;
        }
    }
    Some((id, rule.join(" ")))
}

fn environment_of(words: &[String]) -> Option<String> {
    for (i, w) in words.iter().enumerate() {
        if matches!(w.as_str(), "--prod" | "--production") {
            return Some("production".into());
        }
        let (flag, inline) = w.split_once('=').map_or((w.as_str(), None), |(f, v)| (f, Some(v)));
        if matches!(flag, "--env" | "--environment" | "--stage" | "--stack") {
            return inline.or_else(|| words.get(i + 1).map(String::as_str)).and_then(environment_name);
        }
    }
    None
}

/// Common name of an environment, or nothing when it is only known at run time.
pub fn environment_name(raw: &str) -> Option<String> {
    let low = raw.trim().rsplit('/').next()?.to_ascii_lowercase();
    if low.is_empty() || low.len() > 40 || !low.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ' ')) {
        return None;
    }
    Some(match low.as_str() {
        "prod" | "prd" | "live" => "production".into(),
        "stg" | "stage" => "staging".into(),
        "dev" | "local" => "development".into(),
        _ => low,
    })
}

impl Scripts {
    /// The commands in `text`, followed by those of the scripts they call.
    fn expand(&self, cwd: &Path, text: &str, depth: u8, out: &mut Vec<Vec<String>>) {
        let mut cwd = cwd.to_path_buf();
        for words in segments(text) {
            if words[0] == "cd" && words.len() == 2 {
                cwd = join(&cwd, &words[1]);
                continue;
            }
            if depth < 4 {
                for (key, body, dir) in self.called(&cwd, &words) {
                    self.used.borrow_mut().insert(key);
                    self.expand(&dir, &body, depth + 1, out);
                }
            }
            out.push(words);
        }
    }

    fn called(&self, cwd: &Path, words: &[String]) -> Vec<(String, String, PathBuf)> {
        let mut found = Vec::new();
        if let Some(at) = words.iter().position(|w| matches!(program(w), "npm" | "pnpm" | "yarn" | "bun" | "turbo" | "nx")) {
            let everywhere = matches!(program(&words[at]), "turbo" | "nx")
                || words.iter().any(|w| w.starts_with("--filter") || w.starts_with("-F") || w.starts_with("--workspace") || w == "-w" || w == "workspace" || w == "-r");
            let own: Vec<&PathBuf> = if everywhere { self.packages.keys().collect() } else { self.packages.keys().filter(|d| *d == cwd).collect() };
            // `npm publish` is a command of its own, and `npm run publish` is a script.
            let is_run = words.iter().any(|w| w == "run" || w == "run-script");
            for w in &words[at + 1..] {
                let builtin = !is_run && matches!(w.as_str(), "publish" | "install" | "add" | "ci" | "deploy") && program(&words[at]) != "yarn";
                for dir in own.iter().filter(|_| !builtin) {
                    if let Some(body) = self.packages[*dir].get(w) {
                        found.push((script_key(dir, w), body.clone(), (*dir).clone()));
                    }
                }
            }
        }
        for w in words.iter().filter(|w| w.ends_with(".sh") || w.ends_with(".ps1")) {
            for base in [cwd, &self.root] {
                let path = join(base, w);
                // A script outside the repository is never read.
                if path.starts_with(&self.root) && path.is_file() {
                    if let Ok(body) = fs::read_to_string(&path) {
                        found.push((path.display().to_string(), body, cwd.to_path_buf()));
                    }
                    break;
                }
            }
        }
        found
    }

    pub fn hits(&self, cwd: &Path, text: &str, context: &str) -> Vec<Hit> {
        let mut all = Vec::new();
        self.expand(cwd, text, 0, &mut all);
        let mut out: Vec<Hit> = Vec::new();
        for words in &all {
            if let Some((platform, label)) = platform_of(words, context) {
                let environment = environment_of(words);
                if !out.iter().any(|h| h.platform == platform && h.environment == environment) {
                    out.push(Hit { platform, label, environment });
                }
            }
        }
        out
    }

    /// "check", "test", "build" and "migrate", in this order.
    pub fn kinds(&self, cwd: &Path, text: &str) -> Vec<&'static str> {
        let mut all = Vec::new();
        self.expand(cwd, text, 0, &mut all);
        let any = |f: &dyn Fn(&str) -> bool| {
            all.iter().any(|s| !matches!(s.get(1).map(String::as_str), Some("install" | "ci" | "add")) && s.iter().take(6).any(|w| f(program(w))))
        };
        let is = |w: &str, names: &[&str]| names.iter().any(|n| w == *n || w.strip_prefix(n).is_some_and(|r| r.starts_with(':')));
        let mut out = Vec::new();
        if any(&|w| is(w, &["lint", "typecheck", "type-check", "tsc", "eslint", "clippy", "fmt", "biome", "ruff", "mypy", "prettier", "swiftlint"])) {
            out.push("check");
        }
        if any(&|w| is(w, &["test", "tests", "vitest", "jest", "pytest", "playwright", "cypress", "rspec", "phpunit", "ctest", "nextest", "e2e"])) {
            out.push("test");
        }
        if any(&|w| is(w, &["build", "buildx", "compile", "xcodebuild", "msbuild", "bundle", "assemble"])) {
            out.push("build");
        }
        if any(&|w| is(w, &["migrate", "migration", "migrations", "db:push", "migrate:deploy"])) {
            out.push("migrate");
        }
        out
    }
}

pub fn join(base: &Path, rel: &str) -> PathBuf {
    let mut dir = base.to_path_buf();
    for part in rel.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." => {
                dir.pop();
            }
            p => dir.push(p),
        }
    }
    dir
}

/// The first words of a command, without flags, variables and everything after them.
pub fn short_label(text: &str) -> String {
    let all = segments(text);
    let Some(words) = all.iter().find(|s| !matches!(s[0].as_str(), "set" | "cd" | "export")) else { return String::new() };
    let plain = |w: &&String| {
        w.len() < 40
            && w.starts_with(|c: char| c.is_ascii_alphabetic() || c == '.')
            && w.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/'))
    };
    words.iter().take_while(plain).take(3).cloned().collect::<Vec<_>>().join(" ")
}
