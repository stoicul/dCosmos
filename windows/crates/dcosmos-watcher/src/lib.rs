use dcosmos_core::{AgentStreamOverlay, RuntimePortBinding};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentIntentEvent {
    pub agent_id: String,
    pub agent_name: String,
    pub task_summary: String,
    pub target_paths: Vec<String>,
    pub timestamp_ms: i64,
}

/// Drops high-churn generated/dependency/cache directories immediately at the kernel boundary.
pub fn should_ignore_path(path: &Path) -> bool {
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        if matches!(ext, "tmp" | "lock") {
            return true;
        }
    }
    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    for comp in path.components() {
        let Some(name) = comp.as_os_str().to_str() else {
            continue;
        };
        if matches!(
            name,
            "node_modules"
                | "target"
                | "dist"
                | "build"
                | ".astro"
                | ".next"
                | ".turbo"
                | ".build"
                | ".dcosmos"
        ) {
            return true;
        }
        if name == ".git" {
            let is_relevant = matches!(file_name, "agent-intents.jsonl" | "HEAD" | "index");
            if !is_relevant {
                return true;
            }
        }
    }
    false
}

/// Sliding quiet-window coalescer collapsing rapid multi-file bursts into a single batch.
pub struct EventCoalescer {
    quiet_window: Duration,
    pending: BTreeSet<String>,
    last_event_at: Option<Instant>,
}

impl EventCoalescer {
    pub fn new(quiet_window: Duration) -> Self {
        Self {
            quiet_window,
            pending: BTreeSet::new(),
            last_event_at: None,
        }
    }

    pub fn push(&mut self, rel_path: String, now: Instant) {
        self.pending.insert(rel_path);
        self.last_event_at = Some(now);
    }

    pub fn flush_if_quiet(&mut self, now: Instant) -> Option<Vec<String>> {
        let last = self.last_event_at?;
        if !self.pending.is_empty() && now.duration_since(last) >= self.quiet_window {
            self.last_event_at = None;
            let batch: Vec<String> = self.pending.iter().cloned().collect();
            self.pending.clear();
            return Some(batch);
        }
        None
    }
}

pub struct WorkspaceWatcherHandle {
    stop_tx: mpsc::Sender<()>,
}

impl Drop for WorkspaceWatcherHandle {
    fn drop(&mut self) {
        let _ = self.stop_tx.send(());
    }
}

/// Starts a zero-polling OS kernel watcher on `repo_root` with a 200ms coalescer
/// running at Below-Normal OS thread priority so builds/IDEs are never starved.
pub fn start_workspace_watcher<F>(
    repo_root: PathBuf,
    on_batch: F,
) -> notify::Result<WorkspaceWatcherHandle>
where
    F: Fn(Vec<String>) + Send + 'static,
{
    let (ev_tx, ev_rx) = mpsc::channel::<notify::Result<Event>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();

    let mut watcher: RecommendedWatcher = notify::recommended_watcher(move |res| {
        let _ = ev_tx.send(res);
    })?;
    watcher.watch(&repo_root, RecursiveMode::Recursive)?;

    let root_for_thread = repo_root.clone();
    thread::Builder::new()
        .name("dcosmos-watcher".to_string())
        .spawn(move || {
            let _keep_watcher = watcher;
            lower_current_thread_priority();

            let mut coalescer = EventCoalescer::new(Duration::from_millis(200));
            loop {
                if stop_rx.try_recv().is_ok() {
                    break;
                }
                match ev_rx.recv_timeout(Duration::from_millis(120)) {
                    Ok(Ok(event)) => {
                        for path in event.paths {
                            if should_ignore_path(&path) {
                                continue;
                            }
                            if let Ok(rel) = path.strip_prefix(&root_for_thread) {
                                let norm = rel.to_string_lossy().replace('\\', "/");
                                coalescer.push(norm, Instant::now());
                            }
                        }
                    }
                    Ok(Err(_)) => {}
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
                if let Some(batch) = coalescer.flush_if_quiet(Instant::now()) {
                    on_batch(batch);
                }
            }
        })
        .map_err(|e| notify::Error::io(e))?;

    Ok(WorkspaceWatcherHandle { stop_tx })
}

#[cfg(windows)]
fn lower_current_thread_priority() {
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
        };
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[cfg(not(windows))]
fn lower_current_thread_priority() {}

/// Reads recent active agent focus intents emitted via `dcosmos-mcp`.
pub fn read_mcp_agent_intents(repo_root: &Path) -> Vec<AgentStreamOverlay> {
    let path = repo_root.join(".git").join("dcosmos").join("agent-intents.jsonl");
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut latest_by_agent = std::collections::BTreeMap::<String, AgentIntentEvent>::new();
    for line in raw.lines() {
        if let Ok(ev) = serde_json::from_str::<AgentIntentEvent>(line) {
            latest_by_agent.insert(ev.agent_id.clone(), ev);
        }
    }
    latest_by_agent
        .into_values()
        .map(|ev| AgentStreamOverlay {
            agent_id: ev.agent_id,
            label: ev.agent_name,
            source: "mcp".to_string(),
            worktree_path: repo_root.to_string_lossy().to_string(),
            branch_name: None,
            declared_intent: Some(ev.task_summary),
            touched_node_ids: ev.target_paths,
            dirty_file_count: 0,
            dirty_files: Vec::new(),
            last_activity_at_ms: ev.timestamp_ms,
        })
        .collect()
}

/// On-demand snapshot of local listening TCP ports (invoked ONLY when Runtime lens is active).
pub fn snapshot_listening_ports() -> Vec<RuntimePortBinding> {
    let mut out = Vec::new();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(res) = Command::new("netstat")
            .args(["-ano", "-p", "TCP"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = String::from_utf8_lossy(&res.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() >= 5 && parts[0].eq_ignore_ascii_case("TCP") && parts[3] == "LISTENING" {
                    if let Some(port_s) = parts[1].rsplit(':').next() {
                        if let (Ok(port), Ok(pid)) = (port_s.parse::<u16>(), parts[4].parse::<u32>()) {
                            if port > 0 && !out.iter().any(|b: &RuntimePortBinding| b.port == port) {
                                out.push(RuntimePortBinding {
                                    port,
                                    pid,
                                    process_name: format!("pid:{pid}"),
                                    matched_node_id: None,
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coalescer_collapses_burst_of_100_events_into_single_batch() {
        let mut c = EventCoalescer::new(Duration::from_millis(200));
        let start = Instant::now();
        for i in 0..100 {
            c.push(format!("src/file_{i}.rs"), start + Duration::from_millis(i / 2));
        }
        assert!(c.flush_if_quiet(start + Duration::from_millis(120)).is_none());
        let batch = c
            .flush_if_quiet(start + Duration::from_millis(300))
            .expect("expected single coalesced batch");
        assert_eq!(batch.len(), 100);
        assert!(c.flush_if_quiet(start + Duration::from_millis(500)).is_none());
    }

    #[test]
    fn ignore_path_drops_cache_and_temp_files_without_blocking_intents() {
        assert!(should_ignore_path(Path::new("repo/.dcosmos/cache/symbol-cache.json")));
        assert!(should_ignore_path(Path::new("repo/.git/dcosmos/symbol-cache.json")));
        assert!(should_ignore_path(Path::new("repo/.git/index.lock")));
        assert!(should_ignore_path(Path::new("repo/.git/FETCH_HEAD")));
        assert!(should_ignore_path(Path::new("repo/src/lib.rs.tmp")));
        assert!(!should_ignore_path(Path::new("repo/.git/dcosmos/agent-intents.jsonl")));
        assert!(!should_ignore_path(Path::new("repo/.git/HEAD")));
        assert!(!should_ignore_path(Path::new("repo/src/lib.rs")));
    }
}
