//! Finds commits that reached `origin` after a document was last updated.
//!
//! Git moves `refs/remotes/origin/<branch>` on every push and fetch, so reading that ref is enough:
//! nothing is fetched, and no hook or workflow is added to the project.

use crate::run_git;
use dcosmos_core::normalize_rel_path;
use std::fs;
use std::path::{Path, PathBuf};

/// The commit ids that decide whether there is anything new. Reading them starts no process.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PushRefs {
    pub branch: String,
    pub head: String,
    pub pushed: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PushedChanges {
    /// The newest pushed commit that is also checked out here.
    pub commit: String,
    /// The commit the document describes.
    pub base: String,
    pub commits: u32,
    /// Changed files, without the document itself and sCosmos metadata.
    pub files: Vec<String>,
    /// Commits on `origin` that still have to be pulled.
    pub not_pulled: u32,
}

/// The Git folder of a checkout and the folder that holds its shared refs.
fn git_dirs(repo_root: &Path) -> Option<(PathBuf, PathBuf)> {
    let (root, dot_git) = repo_root
        .ancestors()
        .map(|dir| (dir, dir.join(".git")))
        .find(|(_, git)| git.exists())?;
    let git_dir = if dot_git.is_dir() {
        dot_git
    } else {
        let content = fs::read_to_string(&dot_git).ok()?;
        root.join(content.trim().strip_prefix("gitdir:")?.trim())
    };
    let common_dir = fs::read_to_string(git_dir.join("commondir"))
        .map(|c| git_dir.join(c.trim()))
        .unwrap_or_else(|_| git_dir.clone());
    Some((git_dir, common_dir))
}

fn read_ref(common_dir: &Path, name: &str) -> Option<String> {
    let is_oid = |s: &str| s.len() >= 40 && s.chars().all(|c| c.is_ascii_hexdigit());
    if let Ok(raw) = fs::read_to_string(common_dir.join(name)) {
        if is_oid(raw.trim()) {
            return Some(raw.trim().to_string());
        }
    }
    let packed = fs::read_to_string(common_dir.join("packed-refs")).ok()?;
    packed
        .lines()
        .filter_map(|line| line.split_once(' '))
        .find(|(oid, found)| found.trim() == name && is_oid(oid))
        .map(|(oid, _)| oid.to_string())
}

/// `None` when no branch is checked out or the branch was never pushed.
pub fn push_refs(repo_root: &Path) -> Option<PushRefs> {
    let (git_dir, common_dir) = git_dirs(repo_root)?;
    let head_file = fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let branch = head_file.trim().strip_prefix("ref: refs/heads/")?.to_string();
    Some(PushRefs {
        head: read_ref(&common_dir, &format!("refs/heads/{branch}"))?,
        pushed: read_ref(&common_dir, &format!("refs/remotes/origin/{branch}"))?,
        branch,
    })
}

fn count(repo_root: &Path, from: &str, to: &str) -> u32 {
    run_git(repo_root, &["rev-list", "--count", &format!("{from}..{to}")])
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

/// Compares the pushed commits with the commit a document describes. When that commit is unknown
/// here (never recorded, or rewritten by a rebase), the last commit before `described_at` is used.
pub fn pushed_changes(
    repo_root: &Path,
    refs: &PushRefs,
    anchor: Option<&str>,
    described_at: i64,
    doc_path: &str,
) -> PushedChanges {
    let mut out = PushedChanges::default();
    out.commit = if refs.head == refs.pushed {
        refs.pushed.clone()
    } else {
        out.not_pulled = count(repo_root, &refs.head, &refs.pushed);
        match run_git(repo_root, &["merge-base", &refs.head, &refs.pushed]) {
            Ok(oid) => oid.trim().to_string(),
            Err(_) => return out,
        }
    };
    let base = anchor
        .and_then(|a| run_git(repo_root, &["rev-parse", "--verify", "--quiet", &format!("{a}^{{commit}}")]).ok())
        .or_else(|| run_git(repo_root, &["rev-list", "-1", &format!("--before={described_at}"), &out.commit]).ok())
        .map(|oid| oid.trim().to_string())
        .filter(|oid| !oid.is_empty());
    let Some(base) = base else { return out };
    out.base = base;
    let commits = count(repo_root, &out.base, &out.commit);
    if commits == 0 {
        return out;
    }
    let listed = run_git(
        repo_root,
        &["diff", "--name-only", "--relative", "-z", &out.base, &out.commit, "--", "."],
    )
    .unwrap_or_default();
    out.files = listed
        .split('\0')
        .map(normalize_rel_path)
        .filter(|f| !f.is_empty() && f != doc_path && !f.split('/').any(|part| part == ".dcosmos"))
        .collect();
    out.files.sort_by_key(|f| !describes_infrastructure(f));
    // A push that only holds the updated document must not start another update.
    if !out.files.is_empty() {
        out.commits = commits;
    }
    out
}

/// Long file lists are cut, so the files that say the most about the system come first.
fn describes_infrastructure(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    name.contains("dockerfile")
        || name.contains("compose")
        || matches!(name.as_str(), "package.json" | "cargo.toml" | "pyproject.toml" | "go.mod" | "schema.prisma")
        || [".tf", ".yml", ".yaml", ".toml", ".bicep"].iter().any(|ext| name.ends_with(ext))
}

/// The changes to `files`, cut to `max_chars`. Files that usually hold secrets are left out.
pub fn pushed_diff(repo_root: &Path, changes: &PushedChanges, max_chars: usize) -> String {
    let files: Vec<&str> = changes
        .files
        .iter()
        .map(String::as_str)
        .filter(|f| {
            let name = f.rsplit('/').next().unwrap_or(f).to_ascii_lowercase();
            !(name.starts_with(".env") || name.ends_with(".pem") || name.ends_with(".key") || name.ends_with(".lock"))
                && name != "package-lock.json"
        })
        .take(40)
        .collect();
    if files.is_empty() {
        return String::new();
    }
    let mut args = vec!["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--unified=1", "--relative"];
    args.extend([changes.base.as_str(), changes.commit.as_str(), "--"]);
    args.extend(files);
    let diff = run_git(repo_root, &args).unwrap_or_default();
    match diff.char_indices().nth(max_chars) {
        Some((cut, _)) => format!("{}\n(cut)", &diff[..cut]),
        None => diff,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = "docs/architecture.md";

    fn commit(dir: &Path, file: &str, text: &str) -> String {
        let path = dir.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
        run_git(dir, &["add", "-A"]).unwrap();
        run_git(dir, &["commit", "-q", "-m", file]).unwrap();
        run_git(dir, &["rev-parse", "HEAD"]).unwrap().trim().to_string()
    }

    fn check(dir: &Path, anchor: Option<&str>, described_at: i64) -> PushedChanges {
        pushed_changes(dir, &push_refs(dir).unwrap(), anchor, described_at, DOC)
    }

    #[test]
    fn finds_pushed_commits_a_document_does_not_describe() {
        let base = std::env::temp_dir().join(format!("dcosmos-push-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (origin, dir) = (base.join("origin.git"), base.join("work"));
        fs::create_dir_all(&origin).unwrap();
        fs::create_dir_all(&dir).unwrap();
        run_git(&origin, &["init", "-q", "--bare", "-b", "main"]).unwrap();
        run_git(&dir, &["init", "-q", "-b", "main"]).unwrap();
        for (key, value) in [("user.name", "t"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")] {
            run_git(&dir, &["config", key, value]).unwrap();
        }
        run_git(&dir, &["remote", "add", "origin", &origin.to_string_lossy()]).unwrap();
        let push = || run_git(&dir, &["push", "-q", "origin", "main"]).unwrap();

        let first = commit(&dir, "api/a.ts", "1");
        assert!(push_refs(&dir).is_none(), "never pushed");
        push();
        assert_eq!(check(&dir, Some(&first[..12]), 0).commits, 0);

        let second = commit(&dir, "api/b.ts", "2");
        assert_eq!(check(&dir, Some(&first), 0).commits, 0, "committed but not pushed");
        push();
        let found = check(&dir, Some(&first), 0);
        assert_eq!((found.commits, found.files.clone()), (1, vec!["api/b.ts".to_string()]));
        assert_eq!(found.commit, second);
        assert!(pushed_diff(&dir, &found, 4000).contains("+2"));
        assert_eq!(check(&dir.join("api"), Some(&first), 0).files, ["b.ts"], "a project inside a repository");

        run_git(&dir, &["pack-refs", "--all"]).unwrap();
        assert_eq!(check(&dir, Some(&first), 0).commits, 1, "packed refs");

        // Unknown commit: the date decides.
        let unknown = "0123456789abcdef";
        assert_eq!(check(&dir, Some(unknown), 4_000_000_000).commits, 0);

        commit(&dir, DOC, "diagram");
        push();
        assert_eq!(check(&dir, Some(&second), 0).commits, 0, "only the document changed");

        // Someone else's push that was fetched but not pulled.
        let third = commit(&dir, "api/c.ts", "3");
        push();
        run_git(&dir, &["reset", "-q", "--hard", "HEAD~1"]).unwrap();
        let behind = check(&dir, Some(&second), 0);
        assert_eq!((behind.commits, behind.not_pulled), (0, 1));
        run_git(&dir, &["merge", "-q", "--ff-only", &third]).unwrap();
        assert_eq!(check(&dir, Some(&second), 0).files, ["api/c.ts"]);

        fs::write(dir.join("compose.yml"), "services: {}").unwrap();
        commit(&dir, "api/d.ts", "4");
        push();
        assert_eq!(check(&dir, Some(&third), 0).files, ["compose.yml", "api/d.ts"], "infrastructure first");

        let _ = fs::remove_dir_all(&base);
    }
}
