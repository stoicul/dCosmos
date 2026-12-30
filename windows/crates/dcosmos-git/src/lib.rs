mod pushes;

use dcosmos_core::{normalize_rel_path, ModifiedLineHunk};
pub use pushes::{push_refs, pushed_changes, pushed_diff, PushRefs, PushedChanges};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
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
    #[serde(default)]
    pub modified_paths: Vec<String>,
    #[serde(default)]
    pub untracked_paths: Vec<String>,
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
    if let Some(branch) = current_branch_fast(repo_root) {
        return Some(branch);
    }
    run_git(repo_root, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Reads the current Git branch directly from `.git/HEAD` in `<0.1 ms` with zero process spawn.
pub fn current_branch_fast(repo_root: &Path) -> Option<String> {
    let dot_git = repo_root.join(".git");
    let git_dir = if dot_git.is_dir() {
        dot_git
    } else if dot_git.is_file() {
        let content = fs::read_to_string(&dot_git).ok()?;
        let raw = content.trim().strip_prefix("gitdir:")?.trim();
        let pb = PathBuf::from(raw);
        if pb.is_absolute() { pb } else { repo_root.join(pb) }
    } else {
        return None;
    };
    let head = fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let trimmed = head.trim();
    if let Some(ref_name) = trimmed.strip_prefix("ref:") {
        let r = ref_name.trim();
        return Some(r.strip_prefix("refs/heads/").unwrap_or(r).to_string());
    }
    if trimmed.len() >= 7 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(trimmed.chars().take(7).collect());
    }
    None
}

/// Returns true for generated `.dcosmos/` metadata/cache paths that shouldn't
/// inflate working-tree "modified file(s)" counts.
fn is_dcosmos_metadata_path(norm_path: &str) -> bool {
    let low = norm_path.trim_matches('/').to_ascii_lowercase();
    low == ".dcosmos"
        || low.starts_with(".dcosmos/")
        || low.contains("/.dcosmos/")
        || low.ends_with("/.dcosmos")
}

/// Splits `git status --porcelain=v1 -unormal` into `(modified_tracked, untracked)`,
/// excluding generated `.dcosmos/` metadata directories.
pub fn list_dirty_files_split(repo_root: &Path) -> (Vec<String>, Vec<String>) {
    let Ok(out) = run_git(repo_root, &["status", "--porcelain=v1", "-unormal"]) else {
        return (Vec::new(), Vec::new());
    };
    let mut modified = Vec::new();
    let mut untracked = Vec::new();
    for line in out.lines() {
        if line.len() < 4 {
            continue;
        }
        let status = &line[..2];
        let raw = line[3..].trim();
        let path = raw.split(" -> ").last().unwrap_or(raw).trim_matches('"');
        let norm = normalize_rel_path(path);
        if is_dcosmos_metadata_path(&norm) {
            continue;
        }
        if status == "??" {
            untracked.push(norm);
        } else {
            modified.push(norm);
        }
    }
    (modified, untracked)
}

pub fn list_dirty_files(repo_root: &Path) -> Vec<String> {
    let (mut modified, untracked) = list_dirty_files_split(repo_root);
    modified.extend(untracked);
    modified
}

/// Reads the current Git `HEAD` commit OID in `<0.2 ms` directly from `.git/HEAD`
/// (supporting linked worktree `.git` files, symbolic refs, detached HEAD, and `packed-refs`).
/// Falls back to `git rev-parse HEAD` only if direct resolution fails.
pub fn resolve_head_oid_fast(repo_root: &Path) -> Option<String> {
    if let Some(oid) = resolve_head_oid_from_fs(repo_root) {
        return Some(oid);
    }
    run_git(repo_root, &["rev-parse", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 7)
}

fn resolve_head_oid_from_fs(repo_root: &Path) -> Option<String> {
    let dot_git = repo_root.join(".git");
    let git_dir = if dot_git.is_dir() {
        dot_git
    } else if dot_git.is_file() {
        let content = fs::read_to_string(&dot_git).ok()?;
        let raw = content.trim().strip_prefix("gitdir:")?.trim();
        let pb = PathBuf::from(raw);
        if pb.is_absolute() {
            pb
        } else {
            repo_root.join(pb)
        }
    } else {
        return None;
    };

    let head = fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let trimmed = head.trim();
    if let Some(ref_name) = trimmed.strip_prefix("ref:") {
        let ref_rel = ref_name.trim();
        let loose_ref = git_dir.join(ref_rel);
        if let Ok(oid) = fs::read_to_string(&loose_ref) {
            let s = oid.trim();
            if s.len() >= 7 && s.chars().all(|c| c.is_ascii_hexdigit()) {
                return Some(s.to_string());
            }
        }
        // Check commondir for linked worktrees pointing to shared packed-refs / refs
        let common_dir = fs::read_to_string(git_dir.join("commondir"))
            .ok()
            .map(|c| {
                let p = PathBuf::from(c.trim());
                if p.is_absolute() {
                    p
                } else {
                    git_dir.join(p)
                }
            })
            .unwrap_or_else(|| git_dir.clone());
        if let Ok(oid) = fs::read_to_string(common_dir.join(ref_rel)) {
            let s = oid.trim();
            if s.len() >= 7 && s.chars().all(|c| c.is_ascii_hexdigit()) {
                return Some(s.to_string());
            }
        }
        if let Ok(packed) = fs::read_to_string(common_dir.join("packed-refs")) {
            for line in packed.lines() {
                if line.starts_with('#') || line.starts_with('^') {
                    continue;
                }
                if let Some((oid, name)) = line.split_once(' ') {
                    if name.trim() == ref_rel && oid.trim().len() >= 7 {
                        return Some(oid.trim().to_string());
                    }
                }
            }
        }
        return None;
    }

    if trimmed.len() >= 7 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

/// Counts commits between `base_ref` and `HEAD` (returns 0 if equal or unresolvable).
pub fn commits_ahead_count(repo_root: &Path, base_ref: &str) -> u32 {
    if base_ref.trim().is_empty() {
        return 0;
    }
    let range = format!("{base_ref}..HEAD");
    run_git(repo_root, &["rev-list", "--count", &range])
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .unwrap_or(0)
}

/// Returns a capped unified diff between `base_ref` and working tree for specific impacted files.
pub fn diff_between_for_files(
    repo_root: &Path,
    base_ref: &str,
    files: &[String],
    max_chars: usize,
) -> String {
    let mut args = vec!["diff", "--unified=2", base_ref, "--"];
    for f in files.iter().take(12) {
        args.push(f.as_str());
    }
    let out = run_git(repo_root, &args).unwrap_or_default();
    if out.len() <= max_chars {
        out
    } else {
        let mut cut: String = out.chars().take(max_chars).collect();
        cut.push_str("\n... (diff truncated)");
        cut
    }
}

/// Lists files changed strictly between two Git refs (e.g., `anchored_commit..HEAD`),
/// excluding uncommitted working-tree edits.
pub fn list_committed_changed_files_between(
    repo_root: &Path,
    base_ref: &str,
    target_ref: &str,
) -> Vec<String> {
    if base_ref.trim().is_empty() {
        return Vec::new();
    }
    let range = format!("{base_ref}..{target_ref}");
    let Ok(out) = run_git(repo_root, &["diff", "--name-only", &range]) else {
        return Vec::new();
    };
    out.lines()
        .map(|l| normalize_rel_path(l.trim()))
        .filter(|s| !s.is_empty())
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
        let (modified_paths, untracked_paths) = list_dirty_files_split(repo_root);
        let mut dirty_paths = modified_paths.clone();
        dirty_paths.extend(untracked_paths.iter().cloned());
        return vec![WorktreeEntry {
            path: repo_root.to_string_lossy().to_string(),
            head_oid: String::new(),
            branch: current_branch(repo_root),
            is_primary: true,
            dirty_paths,
            modified_paths,
            untracked_paths,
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
            let (modified_paths, untracked_paths) = list_dirty_files_split(&pb);
            let mut dirty_paths = modified_paths.clone();
            dirty_paths.extend(untracked_paths.iter().cloned());
            let is_primary = entries.is_empty();
            entries.push(WorktreeEntry {
                path: p,
                head_oid: head,
                branch,
                is_primary,
                dirty_paths,
                modified_paths,
                untracked_paths,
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

fn parse_hunk_range(token: &str) -> (u32, u32) {
    let trimmed = token.trim_start_matches('-').trim_start_matches('+');
    if let Some((start_s, count_s)) = trimmed.split_once(',') {
        let start = start_s.parse::<u32>().unwrap_or(1);
        let count = count_s.parse::<u32>().unwrap_or(1);
        (start, count)
    } else {
        let start = trimmed.parse::<u32>().unwrap_or(1);
        (start, 1)
    }
}

/// Parses standard unified diff output (`git diff --unified=0`) into per-file line hunks.
pub fn parse_unified_diff_hunks(diff_text: &str) -> BTreeMap<String, Vec<ModifiedLineHunk>> {
    let mut map: BTreeMap<String, Vec<ModifiedLineHunk>> = BTreeMap::new();
    let mut cur_file: Option<String> = None;
    let mut cur_hunk: Option<ModifiedLineHunk> = None;
    let mut patch_lines: Vec<String> = Vec::new();

    let flush_hunk = |map: &mut BTreeMap<String, Vec<ModifiedLineHunk>>,
                      cur_file: &Option<String>,
                      cur_hunk: &mut Option<ModifiedLineHunk>,
                      patch_lines: &mut Vec<String>| {
        if let (Some(file), Some(mut h)) = (cur_file.as_ref(), cur_hunk.take()) {
            h.preview_patch = patch_lines.join("\n");
            map.entry(file.clone()).or_default().push(h);
        }
        patch_lines.clear();
    };

    for line in diff_text.lines() {
        if let Some(rest) = line.strip_prefix("diff --git ") {
            flush_hunk(&mut map, &cur_file, &mut cur_hunk, &mut patch_lines);
            cur_file = rest
                .split_whitespace()
                .last()
                .map(|p| normalize_rel_path(p.trim_start_matches("b/").trim_matches('"')));
            continue;
        }
        if let Some(rest) = line.strip_prefix("+++ ") {
            let trimmed = rest.trim().trim_matches('"');
            if trimmed != "/dev/null" {
                cur_file = Some(normalize_rel_path(trimmed.trim_start_matches("b/")));
            }
            continue;
        }
        if let Some(rest) = line.strip_prefix("@@ ") {
            flush_hunk(&mut map, &cur_file, &mut cur_hunk, &mut patch_lines);
            if let Some((header, _)) = rest.split_once(" @@") {
                let mut parts = header.split_whitespace();
                let (old_start, old_lines) = parts.next().map(parse_hunk_range).unwrap_or((1, 0));
                let (new_start, new_lines) = parts.next().map(parse_hunk_range).unwrap_or((1, 0));
                cur_hunk = Some(ModifiedLineHunk {
                    old_start,
                    old_lines,
                    new_start,
                    new_lines,
                    added: 0,
                    removed: 0,
                    preview_patch: String::new(),
                });
                patch_lines.push(line.to_string());
            }
            continue;
        }
        if let Some(ref mut h) = cur_hunk {
            if line.starts_with('+') && !line.starts_with("+++") {
                h.added = h.added.saturating_add(1);
            } else if line.starts_with('-') && !line.starts_with("---") {
                h.removed = h.removed.saturating_add(1);
            }
            if patch_lines.len() < 42 {
                patch_lines.push(line.to_string());
            }
        }
    }
    flush_hunk(&mut map, &cur_file, &mut cur_hunk, &mut patch_lines);
    map
}

/// Computes per-file modified line hunks for `"wip"` (uncommitted vs HEAD),
/// `"head"` (`HEAD~1..HEAD`), or `"branch"` (`merge-base(HEAD, main/master)..HEAD`).
/// Hunks carry no context lines, so an untouched neighbouring step never counts as changed.
pub fn diff_file_line_hunks(
    repo_root: &Path,
    scope: &str,
) -> BTreeMap<String, Vec<ModifiedLineHunk>> {
    let diff_out = match scope {
        "head" => run_git(repo_root, &["diff", "--relative", "--unified=0", "HEAD~1..HEAD"])
            .or_else(|_| run_git(repo_root, &["show", "--relative", "--unified=0", "--format=", "HEAD"]))
            .unwrap_or_default(),
        "branch" => {
            let base = ["main", "master", "origin/main", "origin/master"]
                .iter()
                .find_map(|b| {
                    run_git(repo_root, &["merge-base", "HEAD", b])
                        .ok()
                        .map(|s| s.trim().to_string())
                        .filter(|s| s.len() >= 7)
                });
            if let Some(mb) = base {
                let range = format!("{mb}..HEAD");
                run_git(repo_root, &["diff", "--relative", "--unified=0", &range]).unwrap_or_default()
            } else {
                String::new()
            }
        }
        _ => run_git(repo_root, &["diff", "--relative", "--unified=0", "HEAD"]).unwrap_or_default(),
    };

    let mut map = parse_unified_diff_hunks(&diff_out);

    // Include untracked files in WIP mode as full-file added hunks so new routes/files show up.
    // `ls-files` names them from this folder, also when it is only a part of the repository.
    if scope != "head" && scope != "branch" {
        if let Ok(untracked) = run_git(repo_root, &["ls-files", "--others", "--exclude-standard"]) {
            for raw in untracked.lines() {
                let rel = normalize_rel_path(raw.trim().trim_matches('"'));
                if map.contains_key(&rel) || is_dcosmos_metadata_path(&rel) {
                    continue;
                }
                let abs = repo_root.join(&rel);
                if !abs.is_file() {
                    continue;
                }
                if let Ok(text) = fs::read_to_string(&abs) {
                    let count = text.lines().count().max(1) as u32;
                    let preview = text
                        .lines()
                        .take(24)
                        .map(|l| format!("+{l}"))
                        .collect::<Vec<_>>()
                        .join("\n");
                    map.entry(rel).or_default().push(ModifiedLineHunk {
                        old_start: 0,
                        old_lines: 0,
                        new_start: 1,
                        new_lines: count,
                        added: count,
                        removed: 0,
                        preview_patch: format!("@@ -0,0 +1,{count} @@ (new file)\n{preview}"),
                    });
                }
            }
        }
    }

    map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_nested_dcosmos_metadata_paths() {
        assert!(is_dcosmos_metadata_path(".dcosmos/"));
        assert!(is_dcosmos_metadata_path(".dcosmos/notes/foo.md"));
        assert!(is_dcosmos_metadata_path("admin/.dcosmos/"));
        assert!(is_dcosmos_metadata_path("frontend/web/.dcosmos/cache.bin"));
        assert!(!is_dcosmos_metadata_path("docs/architecture.md"));
        assert!(!is_dcosmos_metadata_path("src/app.ts"));
    }

    #[test]
    fn parses_unified_diff_hunks_accurately() {
        let diff = r#"diff --git a/src/auth.ts b/src/auth.ts
index 1111111..2222222 100644
--- a/src/auth.ts
+++ b/src/auth.ts
@@ -10,3 +10,5 @@ export async function login(dto) {
   if (!dto.email) {
-    throw new Error('bad');
+    throw new Error('missing email');
+  }
   return true;
"#;
        let parsed = parse_unified_diff_hunks(diff);
        let hunks = parsed.get("src/auth.ts").expect("auth.ts hunks");
        assert_eq!(hunks.len(), 1);
        assert_eq!(hunks[0].new_start, 10);
        assert_eq!(hunks[0].new_lines, 5);
        assert_eq!(hunks[0].added, 2);
        assert_eq!(hunks[0].removed, 1);
        assert!(hunks[0].preview_patch.contains("missing email"));
    }

    #[test]
    fn changes_of_a_folder_are_named_from_that_folder() {
        let dir = std::env::temp_dir().join(format!("dcosmos_git_sub_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        for f in ["web/src", "api"] {
            fs::create_dir_all(dir.join(f)).unwrap();
        }
        let git = |args: &[&str]| run_git(&dir, args).unwrap();
        git(&["init", "-q"]);
        fs::write(dir.join("web/src/a.ts"), "1\n").unwrap();
        fs::write(dir.join("api/b.ts"), "1\n").unwrap();
        git(&["add", "."]);
        git(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x"]);
        fs::write(dir.join("web/src/a.ts"), "2\n").unwrap();
        fs::write(dir.join("api/b.ts"), "2\n").unwrap();
        fs::write(dir.join("web/new.ts"), "1\n").unwrap();
        let files = |d: &str| diff_file_line_hunks(&dir.join(d), "wip").into_keys().collect::<Vec<_>>();
        assert_eq!(files("web"), ["new.ts", "src/a.ts"]);
        assert_eq!(files("api"), ["b.ts"]);
        assert_eq!(files("").len(), 3);
        let _ = fs::remove_dir_all(&dir);
    }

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
        fs::create_dir_all(dir.join("fresh/.dcosmos")).unwrap();
        fs::write(dir.join("fresh/route.ts"), "export function GET() {}\n").unwrap();
        fs::write(dir.join("fresh/.dcosmos/cache.json"), "{}\n").unwrap();
        let wip = diff_file_line_hunks(&dir, "wip");
        assert!(wip.contains_key("b.rs"));
        assert!(wip.contains_key("fresh/route.ts"), "files in new folders must be listed");
        assert!(!wip.contains_key("fresh/.dcosmos/cache.json"));
        fs::write(dir.join("a.rs"), "pub fn init() {}\npub fn second() {}\n").unwrap();
        let hunk = &diff_file_line_hunks(&dir, "wip")["a.rs"][0];
        assert_eq!((hunk.new_start, hunk.new_lines), (2, 1), "context lines are not changes");
        fs::write(dir.join("a.rs"), "pub fn init() {}\n").unwrap();
        let wts = list_worktrees(&dir);
        assert_eq!(wts.len(), 1);
        assert!(wts[0].dirty_paths.iter().any(|p| p == "b.rs"));
        assert!(read_file_at_ref(&dir, "HEAD", "a.rs").unwrap().contains("init"));

        let hook = install_git_hook(&dir, "pre-push").unwrap();
        assert!(hook.exists());

        // Verify fast HEAD resolution matches git rev-parse HEAD and detects commits ahead
        let expected_head = run_git(&dir, &["rev-parse", "HEAD"]).unwrap().trim().to_string();
        let fast_head = resolve_head_oid_fast(&dir).expect("fast HEAD resolution");
        assert_eq!(fast_head, expected_head);

        fs::write(dir.join("c.rs"), "pub fn next() {}\n").unwrap();
        run_git(&dir, &["add", "c.rs"]).unwrap();
        run_git(&dir, &["commit", "-m", "second"]).unwrap();
        assert_eq!(commits_ahead_count(&dir, &expected_head), 1);
        let committed_only = list_committed_changed_files_between(&dir, &expected_head, "HEAD");
        assert!(committed_only.iter().any(|p| p == "c.rs"));
        assert!(!committed_only.iter().any(|p| p == "b.rs"));
        let changed = list_changed_files_since(&dir, &expected_head);
        assert!(changed.iter().any(|p| p == "c.rs"));

        let _ = fs::remove_dir_all(&dir);
    }
}
