use dcosmos_core::normalize_rel_path;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeEntry {
    pub path: String,
    pub head_oid: String,
    pub branch: Option<String>,
    pub is_primary: bool,
    pub dirty_paths: Vec<String>,
}

/// Safe arg-array `git` runner (never invokes shell interpolation).
pub fn run_git(repo_root: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(repo_root).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().map_err(|e| format!("failed to spawn git: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(stderr.trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub fn is_git_repo(repo_root: &Path) -> bool {
    repo_root.join(".git").exists()
        || run_git(repo_root, &["rev-parse", "--is-inside-work-tree"])
            .map(|s| s.trim() == "true")
            .unwrap_or(false)
}

pub fn current_branch(repo_root: &Path) -> Option<String> {
    run_git(repo_root, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn list_dirty_files(repo_root: &Path) -> Vec<String> {
    let Ok(out) = run_git(repo_root, &["status", "--porcelain=v1", "-uall"]) else {
        return Vec::new();
    };
    out.lines()
        .filter_map(|line| {
            if line.len() < 4 {
                return None;
            }
            let raw = line[3..].trim();
            let path = raw.split(" -> ").last().unwrap_or(raw).trim_matches('"');
            Some(normalize_rel_path(path))
        })
        .collect()
}

pub fn list_changed_files_since(repo_root: &Path, base_ref: &str) -> Vec<String> {
    let Ok(out) = run_git(repo_root, &["diff", "--name-only", base_ref]) else {
        return list_dirty_files(repo_root);
    };
    let mut files: Vec<String> = out
        .lines()
        .map(|l| normalize_rel_path(l.trim()))
        .filter(|s| !s.is_empty())
        .collect();
    for dirty in list_dirty_files(repo_root) {
        if !files.contains(&dirty) {
            files.push(dirty);
        }
    }
    files
}

/// Reads file content at a given Git ref (e.g., `HEAD`, `main`, `origin/main`).
pub fn read_file_at_ref(repo_root: &Path, git_ref: &str, rel_path: &str) -> Option<String> {
    let spec = format!("{git_ref}:{}", normalize_rel_path(rel_path));
    run_git(repo_root, &["show", &spec]).ok()
}

/// Discovers the primary repository and all linked `git worktree` checkouts.
pub fn list_worktrees(repo_root: &Path) -> Vec<WorktreeEntry> {
    let Ok(out) = run_git(repo_root, &["worktree", "list", "--porcelain"]) else {
        return vec![WorktreeEntry {
            path: repo_root.to_string_lossy().to_string(),
            head_oid: String::new(),
            branch: current_branch(repo_root),
            is_primary: true,
            dirty_paths: list_dirty_files(repo_root),
        }];
    };

    let mut entries = Vec::new();
    let mut cur_path: Option<String> = None;
    let mut cur_head = String::new();
    let mut cur_branch: Option<String> = None;

    let flush = |entries: &mut Vec<WorktreeEntry>,
                 path: Option<String>,
                 head: String,
                 branch: Option<String>| {
        if let Some(p) = path {
            let pb = PathBuf::from(&p);
            let dirty = list_dirty_files(&pb);
            let is_primary = entries.is_empty();
            entries.push(WorktreeEntry {
                path: p,
                head_oid: head,
                branch,
                is_primary,
                dirty_paths: dirty,
            });
        }
    };

    for line in out.lines() {
        if let Some(p) = line.strip_prefix("worktree ") {
            flush(&mut entries, cur_path.take(), std::mem::take(&mut cur_head), cur_branch.take());
            cur_path = Some(p.trim().to_string());
        } else if let Some(h) = line.strip_prefix("HEAD ") {
            cur_head = h.trim().to_string();
        } else if let Some(b) = line.strip_prefix("branch ") {
            cur_branch = Some(
                b.trim()
                    .trim_start_matches("refs/heads/")
                    .to_string(),
            );
        }
    }
    flush(&mut entries, cur_path.take(), cur_head, cur_branch);
    entries
}

/// Installs a non-destructive local Git hook (`pre-push` or `post-commit`) invoking `dcosmos-cli`.
pub fn install_git_hook(repo_root: &Path, mode: &str) -> Result<PathBuf, String> {
    if mode != "pre-push" && mode != "post-commit" {
        return Err(format!("unsupported hook mode: {mode}"));
    }
    let hooks_dir = repo_root.join(".git").join("hooks");
    fs::create_dir_all(&hooks_dir).map_err(|e| format!("failed to create hooks dir: {e}"))?;
    let hook_path = hooks_dir.join(mode);
    let script = format!(
        "#!/bin/sh\n# dCosmos managed hook ({mode})\nif command -v dcosmos-cli >/dev/null 2>&1; then\n  dcosmos-cli check --repo . || exit 1\nfi\n"
    );
    fs::write(&hook_path, script).map_err(|e| format!("failed to write hook: {e}"))?;
    Ok(hook_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_worktree_and_dirty_files_in_temp_git_repo() {
        let dir = std::env::temp_dir().join(format!("dcosmos_git_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        run_git(&dir, &["init"]).unwrap();
        run_git(&dir, &["config", "user.email", "test@dcosmos.dev"]).unwrap();
        run_git(&dir, &["config", "user.name", "dCosmos Test"]).unwrap();
        fs::write(dir.join("a.rs"), "pub fn init() {}\n").unwrap();
        run_git(&dir, &["add", "a.rs"]).unwrap();
        run_git(&dir, &["commit", "-m", "initial"]).unwrap();

        fs::write(dir.join("b.rs"), "pub fn extra() {}\n").unwrap();
        let wts = list_worktrees(&dir);
        assert_eq!(wts.len(), 1);
        assert!(wts[0].dirty_paths.iter().any(|p| p == "b.rs"));
        assert!(read_file_at_ref(&dir, "HEAD", "a.rs").unwrap().contains("init"));

        let hook = install_git_hook(&dir, "pre-push").unwrap();
        assert!(hook.exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
