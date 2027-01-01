use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagramLens {
    C4Context,
    C4Container,
    C4Component,
    C4Code,
    Sequence,
    EntityRelation,
    StateMachine,
    Dataflow,
    BlastRadius,
    Runtime,
}

impl DiagramLens {
    pub fn as_directive_str(&self) -> &'static str {
        match self {
            DiagramLens::C4Context => "c4-context",
            DiagramLens::C4Container => "c4-container",
            DiagramLens::C4Component => "c4-component",
            DiagramLens::C4Code => "c4-code",
            DiagramLens::Sequence => "sequence",
            DiagramLens::EntityRelation => "er",
            DiagramLens::StateMachine => "state",
            DiagramLens::Dataflow => "dataflow",
            DiagramLens::BlastRadius => "blast-radius",
            DiagramLens::Runtime => "runtime",
        }
    }

    pub fn from_directive_str(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "c4-context" | "c4context" => Some(Self::C4Context),
            "c4-container" | "c4container" | "c4" => Some(Self::C4Container),
            "c4-component" | "c4component" => Some(Self::C4Component),
            "c4-code" | "c4code" => Some(Self::C4Code),
            "sequence" | "sequencediagram" => Some(Self::Sequence),
            "er" | "erdiagram" | "entityrelation" | "entity-relation" => Some(Self::EntityRelation),
            "state" | "statediagram" | "state-machine" | "statemachine" => Some(Self::StateMachine),
            "dataflow" | "flowchart" | "graph" => Some(Self::Dataflow),
            "blast-radius" | "blastradius" => Some(Self::BlastRadius),
            "runtime" => Some(Self::Runtime),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NodeKind {
    Actor,
    ExternalSystem,
    Container,
    CrateOrPackage,
    Module,
    RouteOrEndpoint,
    IpcCommand,
    DbTable,
    StateNode,
    QueueOrTopic,
}

impl NodeKind {
    pub fn from_str_loose(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "actor" => Self::Actor,
            "external" | "externalsystem" | "external-system" => Self::ExternalSystem,
            "container" => Self::Container,
            "crate" | "package" | "crateorpackage" | "crate-or-package" => Self::CrateOrPackage,
            "route" | "endpoint" | "routeorendpoint" => Self::RouteOrEndpoint,
            "ipc" | "command" | "ipccommand" => Self::IpcCommand,
            "db" | "table" | "datastore" | "dbtable" => Self::DbTable,
            "state" | "statenode" => Self::StateNode,
            "queue" | "topic" | "queueortopic" => Self::QueueOrTopic,
            _ => Self::Module,
        }
    }

    pub fn as_directive_str(&self) -> &'static str {
        match self {
            Self::Actor => "actor",
            Self::ExternalSystem => "external",
            Self::Container => "container",
            Self::CrateOrPackage => "crate",
            Self::Module => "module",
            Self::RouteOrEndpoint => "route",
            Self::IpcCommand => "ipc",
            Self::DbTable => "datastore",
            Self::StateNode => "state",
            Self::QueueOrTopic => "queue",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum DiffState {
    #[default]
    Unchanged,
    Added,
    Modified,
    Removed,
}

impl DiffState {
    pub fn combine(self, other: Self) -> Self {
        match (self, other) {
            (DiffState::Unchanged, x) | (x, DiffState::Unchanged) => x,
            (DiffState::Modified, _) | (_, DiffState::Modified) => DiffState::Modified,
            (DiffState::Added, DiffState::Removed) | (DiffState::Removed, DiffState::Added) => {
                DiffState::Modified
            }
            (x, _) => x,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EdgeKind {
    Imports,
    Calls,
    Ipc,
    Http,
    ReadsWrites,
    ForeignKey,
    TransitionsTo,
    Publishes,
}

impl EdgeKind {
    pub fn arrow_label(&self) -> &'static str {
        match self {
            Self::Imports => "imports",
            Self::Calls => "calls",
            Self::Ipc => "ipc",
            Self::Http => "http",
            Self::ReadsWrites => "reads/writes",
            Self::ForeignKey => "fk",
            Self::TransitionsTo => "transitions",
            Self::Publishes => "publishes",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintNode {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: NodeKind,
    pub label: String,
    pub subtitle: Option<String>,
    pub bound_paths: Vec<String>,
    pub symbol_name: Option<String>,
    pub line_range: Option<[u32; 2]>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub pinned: bool,
    pub diff_state: DiffState,
    pub contract_delta_summary: Option<String>,
    pub active_agent_ids: Vec<String>,
    pub drift_warning_count: u32,
    pub active_runtime_port: Option<u16>,
}

impl BlueprintNode {
    pub fn new(id: impl Into<String>, kind: NodeKind, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            parent_id: None,
            kind,
            label: label.into(),
            subtitle: None,
            bound_paths: Vec::new(),
            symbol_name: None,
            line_range: None,
            x: 0.0,
            y: 0.0,
            width: 180.0,
            height: 64.0,
            pinned: false,
            diff_state: DiffState::Unchanged,
            contract_delta_summary: None,
            active_agent_ids: Vec::new(),
            drift_warning_count: 0,
            active_runtime_port: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintEdge {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub kind: EdgeKind,
    pub label: Option<String>,
    pub points: Vec<[f64; 2]>,
    pub diff_state: DiffState,
    pub violates_rule_id: Option<String>,
}

impl BlueprintEdge {
    pub fn new(
        source_id: impl Into<String>,
        target_id: impl Into<String>,
        kind: EdgeKind,
    ) -> Self {
        let s = source_id.into();
        let t = target_id.into();
        let id = format!("{}->{}:{:?}", s, t, kind);
        Self {
            id,
            source_id: s,
            target_id: t,
            kind,
            label: None,
            points: Vec::new(),
            diff_state: DiffState::Unchanged,
            violates_rule_id: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequenceStep {
    pub index: u32,
    pub from_node_id: String,
    pub to_node_id: String,
    pub message: String,
    pub protocol: String,
    pub source_path: Option<String>,
    pub diff_state: DiffState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErColumnSpec {
    pub name: String,
    pub col_type: String,
    pub is_primary: bool,
    pub is_foreign_key: bool,
    pub nullable: bool,
    pub diff_state: DiffState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintGraph {
    pub repo_root: String,
    pub lens: DiagramLens,
    pub scope: Option<String>,
    pub base_ref: String,
    pub generated_at_ms: i64,
    pub compute_duration_ms: f64,
    pub nodes: Vec<BlueprintNode>,
    pub edges: Vec<BlueprintEdge>,
    pub sequence_steps: Vec<SequenceStep>,
    pub er_columns: BTreeMap<String, Vec<ErColumnSpec>>,
}

impl BlueprintGraph {
    pub fn empty(repo_root: impl Into<String>, lens: DiagramLens) -> Self {
        Self {
            repo_root: repo_root.into(),
            lens,
            scope: None,
            base_ref: "HEAD".to_string(),
            generated_at_ms: 0,
            compute_duration_ms: 0.0,
            nodes: Vec::new(),
            edges: Vec::new(),
            sequence_steps: Vec::new(),
            er_columns: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStreamOverlay {
    pub agent_id: String,
    pub label: String,
    pub source: String, // "worktree" | "process" | "mcp"
    pub worktree_path: String,
    pub branch_name: Option<String>,
    pub declared_intent: Option<String>,
    pub touched_node_ids: Vec<String>,
    pub dirty_file_count: u32,
    #[serde(default)]
    pub dirty_files: Vec<String>,
    pub last_activity_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DocFramework {
    Markdown,
    AstroStarlight,
    Mdx,
    Vitepress,
    Docusaurus,
    Mkdocs,
    Adr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BrokenRefReason {
    MissingFile,
    RenamedSymbol,
    StaleRoute,
    StaleSchema,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrokenDocRef {
    pub line: u32,
    pub raw_ref: String,
    pub reason: BrokenRefReason,
    pub suggested_replacement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedBlockInfo {
    pub id: String,
    pub lens: DiagramLens,
    pub scope: Option<String>,
    pub start_byte: usize,
    pub end_byte: usize,
    pub start_line: u32,
    pub end_line: u32,
    pub synced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocTargetSummary {
    pub rel_path: String,
    pub framework: DocFramework,
    pub title: String,
    pub managed_block_count: u32,
    pub drifted_block_count: u32,
    pub managed_blocks: Vec<ManagedBlockInfo>,
    pub broken_refs: Vec<BrokenDocRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedBlockPatch {
    pub rel_path: String,
    pub block_id: String,
    pub lens: DiagramLens,
    pub old_content: String,
    pub new_content: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub changed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedSymbol {
    pub name: String,
    pub kind: String, // "struct" | "trait" | "enum" | "fn" | "class" | "interface" | "route" | "ipc" | "table" | "state"
    pub is_public: bool,
    pub line: u32,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedEdge {
    pub target: String,
    pub kind: EdgeKind,
    pub label: Option<String>,
    pub line: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedTable {
    pub name: String,
    pub columns: Vec<ErColumnSpec>,
    pub foreign_keys: Vec<String>,
    pub line: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFileFacts {
    pub rel_path: String,
    pub language: String,
    pub package_or_crate: Option<String>,
    pub imports: Vec<String>,
    pub symbols: Vec<ExtractedSymbol>,
    pub edges: Vec<ExtractedEdge>,
    pub tables: Vec<ExtractedTable>,
    pub state_transitions: Vec<(String, String, Option<String>)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintDiff {
    pub base_ref: String,
    pub added_node_ids: Vec<String>,
    pub modified_node_ids: Vec<String>,
    pub removed_nodes: Vec<BlueprintNode>,
    pub added_edge_ids: Vec<String>,
    pub removed_edges: Vec<BlueprintEdge>,
    pub contract_deltas: BTreeMap<String, String>,
    pub rule_violation_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DoctorCheckItem {
    pub id: String,
    pub label: String,
    pub status: String, // "ok" | "warn" | "error"
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DoctorReport {
    pub repo_root: String,
    pub health_score: u32,
    pub total_files_indexed: u32,
    pub cache_hit_count: u32,
    pub cache_miss_count: u32,
    pub index_duration_ms: f64,
    pub total_doc_files: u32,
    pub managed_blocks: u32,
    pub drifted_blocks: u32,
    pub broken_ref_count: u32,
    pub rule_violation_count: u32,
    pub checks: Vec<DoctorCheckItem>,
    pub undocumented_hot_dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePortBinding {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub matched_node_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubprojectEntry {
    pub path: String,
    pub rel_path: String,
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEntry {
    pub path: String,
    pub name: String,
    pub doc_framework: Option<DocFramework>,
    pub branch: Option<String>,
    pub dirty_count: u32,
    pub worktree_count: u32,
    pub drift_count: u32,
    pub active_agent_count: u32,
    #[serde(default)]
    pub subprojects: Vec<SubprojectEntry>,
    /// The Git checkout this folder is in: the folder itself or one above it.
    #[serde(default)]
    pub repo_root: Option<String>,
}

fn default_ambient_effect_intensity() -> f64 {
    0.55
}

fn default_translucent_chrome() -> bool {
    true
}

fn default_mono_font_size() -> u32 {
    12
}

fn default_show_tech_badges() -> bool {
    true
}

fn default_auto_update_architecture() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAppearanceOverride {
    pub theme_id: Option<String>,
    pub accent_color: Option<String>,
    pub surface_opacity: Option<f64>,
    pub ambient_effect: Option<String>,
    pub ambient_effect_intensity: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGroup {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub project_paths: Vec<String>,
    #[serde(default)]
    pub docs_storage_mode: Option<String>, // "existingRepo" | "separateRepo"
    #[serde(default)]
    pub docs_repo_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocsStorageOverride {
    pub docs_storage_mode: String, // "dcosmos" | "existingRepo" | "separateRepo"
    #[serde(default)]
    pub docs_repo_path: Option<String>,
}

fn default_docs_storage_mode() -> String {
    "dcosmos".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme_id: String,
    pub accent_color: Option<String>,
    pub backdrop_effect: String, // "none" | "mica" | "acrylic" | "tabbed"
    pub surface_opacity: f64,
    #[serde(default = "default_translucent_chrome")]
    pub translucent_chrome: bool,
    pub ambient_effect: String, // "none" | "snowfall"
    #[serde(default = "default_ambient_effect_intensity")]
    pub ambient_effect_intensity: f64,
    #[serde(default = "default_mono_font_size")]
    pub mono_font_size: u32,
    #[serde(default = "default_show_tech_badges")]
    pub show_tech_badges: bool,
    #[serde(default)]
    pub project_appearances: BTreeMap<String, ProjectAppearanceOverride>,
    #[serde(default)]
    pub workspace_groups: Vec<WorkspaceGroup>,
    #[serde(default)]
    pub active_workspace_id: Option<String>,
    #[serde(default)]
    pub hidden_repos: Vec<String>,
    pub recent_repos: Vec<String>,
    pub workspace_roots: Vec<String>,
    pub auto_sync_managed_docs: bool,
    pub anchor_storage: String, // "inline" | "sidecar"
    #[serde(default = "default_docs_storage_mode")]
    pub docs_storage_mode: String, // "dcosmos" | "existingRepo" | "separateRepo"
    #[serde(default)]
    pub docs_repo_path: Option<String>,
    #[serde(default)]
    pub project_docs_storage: BTreeMap<String, ProjectDocsStorageOverride>,
    #[serde(default)]
    pub ai_provider: Option<String>,
    #[serde(default)]
    pub ai_model: Option<String>,
    /// Updates the system architecture with AI after a push. When off, the app only shows a notice.
    #[serde(default = "default_auto_update_architecture")]
    pub auto_update_architecture: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_id: "dcosmos-observatory".to_string(),
            accent_color: None,
            backdrop_effect: "mica".to_string(),
            surface_opacity: 0.94,
            translucent_chrome: true,
            ambient_effect: "none".to_string(),
            ambient_effect_intensity: 0.55,
            mono_font_size: 12,
            show_tech_badges: true,
            project_appearances: BTreeMap::new(),
            workspace_groups: Vec::new(),
            active_workspace_id: None,
            hidden_repos: Vec::new(),
            recent_repos: Vec::new(),
            workspace_roots: Vec::new(),
            auto_sync_managed_docs: false,
            anchor_storage: "inline".to_string(),
            docs_storage_mode: default_docs_storage_mode(),
            docs_repo_path: None,
            project_docs_storage: BTreeMap::new(),
            ai_provider: None,
            ai_model: None,
            auto_update_architecture: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceConfig {
    pub version: u32,
    pub anchor_storage: String,
    pub docs_roots: Vec<String>,
    pub ignore_globs: Vec<String>,
    pub sync: WorkspaceSyncConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSyncConfig {
    pub auto_write_on_quiet_ms: u64,
    pub git_hook: String,
}

impl Default for WorkspaceConfig {
    fn default() -> Self {
        Self {
            version: 1,
            anchor_storage: "inline".to_string(),
            docs_roots: vec![
                "docs".to_string(),
                "src/content/docs".to_string(),
                "README.md".to_string(),
                "ARCHITECTURE.md".to_string(),
            ],
            ignore_globs: vec![
                "**/fixtures/**".to_string(),
                "**/generated/**".to_string(),
                "**/*.min.js".to_string(),
            ],
            sync: WorkspaceSyncConfig {
                auto_write_on_quiet_ms: 0,
                git_hook: "none".to_string(),
            },
        }
    }
}

/// Normalizes a path to forward-slash repo-relative style.
pub fn normalize_rel_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("./")
        .trim_matches('/')
        .to_string()
}

/// Builds a deterministic slug suitable for Mermaid node IDs.
pub fn slug_id(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_underscore = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_underscore = false;
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
    }
    let trimmed = out.trim_end_matches('_');
    if trimmed.is_empty() {
        "node".to_string()
    } else if trimmed.as_bytes()[0].is_ascii_digit() {
        format!("n_{trimmed}")
    } else {
        trimmed.to_string()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LogicNodeRole {
    Trigger,
    Decision,
    Step,
    Io,
    Error,
    Output,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogicParamSpec {
    pub name: String,
    pub type_hint: Option<String>,
    pub default_sample: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogicFlowNode {
    pub id: String,
    pub role: LogicNodeRole,
    pub label: String,
    pub detail: String,
    pub layer: u8,
    pub file_path: Option<String>,
    pub line_start: Option<u32>,
    pub line_end: Option<u32>,
    pub code_snippet: Option<String>,
    #[serde(default)]
    pub bindings: Vec<String>,
    pub drill_target: Option<String>,
    #[serde(default)]
    pub condition_expr: Option<String>,
    #[serde(default)]
    pub transform_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogicFlowEdge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: Option<String>,
    pub kind: String, // "flow" | "branch_true" | "branch_false" | "error" | "io" | "call"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBinding {
    pub name: String,
    pub kind: String, // "kv" | "d1" | "r2" | "queue" | "service" | "cron" | "email" | "env" | "http" | "db" | "ipc"
    pub detail: String,
    pub source_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementHandlerSummary {
    pub id: String,
    pub name: String,
    pub trigger_kind: String,
    pub file_path: String,
    pub line_start: u32,
    pub line_end: u32,
    pub summary: String,
    #[serde(default)]
    pub bindings: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExecutionZone {
    Edge,
    Cloud,
    Local,
    Ci,
    External,
}

impl ExecutionZone {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Edge => "edge",
            Self::Cloud => "cloud",
            Self::Local => "local",
            Self::Ci => "ci",
            Self::External => "external",
        }
    }

    pub fn from_str_loose(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "edge" | "cloudflare" | "worker" | "cdn" => Some(Self::Edge),
            "cloud" | "prod" | "production" | "server" | "backend" | "data" => Some(Self::Cloud),
            "local" | "desktop" | "dev" | "cli" => Some(Self::Local),
            "ci" | "actions" | "pipeline" => Some(Self::Ci),
            "external" | "saas" | "3rd" | "third-party" => Some(Self::External),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementInternals {
    pub repo_root: String,
    pub element_name: String,
    pub scope_path: Option<String>,
    pub runtime_kind: String,
    #[serde(default)]
    pub zone: Option<ExecutionZone>,
    pub handlers: Vec<ElementHandlerSummary>,
    pub bindings: Vec<RuntimeBinding>,
    pub nodes: Vec<LogicFlowNode>,
    pub edges: Vec<LogicFlowEdge>,
    pub ai_flow_doc_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogicFlowGraph {
    pub repo_root: String,
    pub element_name: String,
    pub handler_id: String,
    pub handler_name: String,
    pub file_path: String,
    pub line_start: u32,
    pub line_end: u32,
    pub summary: String,
    #[serde(default)]
    pub params: Vec<LogicParamSpec>,
    pub bindings: Vec<RuntimeBinding>,
    pub nodes: Vec<LogicFlowNode>,
    pub edges: Vec<LogicFlowEdge>,
    pub ai_flow_doc_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenMemoryNote {
    pub screen_key: String,
    pub title: String,
    pub mode: String, // "summary" | "logic-flow" | "audit" | "contracts" | "walkthrough" | "manual"
    pub rel_path: String,
    #[serde(default)]
    pub source_files: Vec<String>,
    pub source_hash: Option<String>,
    pub current_hash: Option<String>,
    #[serde(default)]
    pub anchored_commit: Option<String>,
    pub is_stale: bool,
    pub updated_at: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSearchHit {
    pub id: String,
    pub kind: String, // "service" | "zone" | "handler" | "binding" | "table" | "symbol" | "note"
    pub title: String,
    pub subtitle: String,
    pub repo_path: String,
    pub element_name: String,
    pub zone: String, // "edge" | "cloud" | "local" | "ci" | "external"
    pub handler_id: Option<String>,
    pub file_path: Option<String>,
    pub line: Option<u32>,
    pub score: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCommitStatus {
    pub repo_path: String,
    pub name: String,
    pub head_oid: Option<String>,
    pub anchored_commit: Option<String>,
    pub commits_ahead: u32,
    pub dirty_count: u32,
    #[serde(default)]
    pub dirty_files: Vec<String>,
    pub changed_files: Vec<String>,
    #[serde(default)]
    pub committed_changed_files: Vec<String>,
    pub topology_impacted: bool,
    pub stale_notes: Vec<String>,
    pub impacted_docs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImpactedArtifactReport {
    pub projects: Vec<ProjectCommitStatus>,
    pub total_commits_ahead: u32,
    #[serde(default)]
    pub total_dirty_files: u32,
    pub total_impacted_artifacts: u32,
    pub digest_path: Option<String>,
    pub synced_files: Vec<String>,
    pub message: String,
}

/// Pushed commits of one project that the system architecture does not describe yet.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPushStatus {
    pub repo_path: String,
    pub name: String,
    pub branch: String,
    pub new_commits: u32,
    pub changed_files: u32,
    pub not_pulled: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchitecturePushStatus {
    /// Names the pushed commits, so the same push is not handled twice. Empty when there are none.
    pub key: String,
    pub projects: Vec<ProjectPushStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeNodeDelta {
    pub id: String,
    pub kind: String, // "service" | "handler" | "binding" | "table" | "module" | "logic"
    pub label: String,
    pub state: String, // "added" | "modified" | "removed"
    pub detail: String,
    pub repo_path: String,
    pub element_name: String,
    pub file_path: Option<String>,
    pub line: Option<u32>,
    pub handler_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftDocPreview {
    pub repo_path: String,
    pub rel_path: String,
    pub block_id: String,
    pub changed: bool,
    pub summary: String,
    pub old_content: String,
    pub new_content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeImpactReport {
    pub total_dirty_files: u32,
    pub dirty_files: Vec<String>,
    pub node_deltas: Vec<WorkingTreeNodeDelta>,
    pub logic_deltas: Vec<WorkingTreeNodeDelta>,
    pub stale_notes_if_committed: Vec<String>,
    pub draft_doc_previews: Vec<DraftDocPreview>,
    pub rule_violation_count: u32,
    pub has_uncommitted_changes: bool,
    pub ai_wip_summary: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEndpointSummary {
    pub id: String,
    pub repo_path: String,
    pub element_name: String,
    pub handler_id: String,
    pub name: String,
    pub trigger_kind: String, // "http" | "email" | "queue" | "cron" | "ipc" | "cli" | "function"
    pub file_path: String,
    pub line_start: u32,
    pub line_end: u32,
    pub summary: String,
    #[serde(default)]
    pub bindings: Vec<String>,
    pub zone: ExecutionZone,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedJourneyStep {
    pub depth: String,
    pub node: String,
    #[serde(default)]
    pub via: Option<String>,
    #[serde(default)]
    pub handler: Option<String>,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedJourneyDoc {
    pub id: String,
    pub title: String,
    pub rel_path: String,
    pub repo_path: String,
    #[serde(default)]
    pub entry_repo: Option<String>,
    #[serde(default)]
    pub entry_handler: Option<String>,
    #[serde(default)]
    pub steps: Vec<SavedJourneyStep>,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ModifiedLineHunk {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub added: u32,
    pub removed: u32,
    #[serde(default)]
    pub preview_patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModifiedLogicNodeHit {
    pub node_id: String,
    pub node_label: String,
    pub role: String,
    pub state: String, // "added" | "modified"
    pub added_lines: u32,
    pub removed_lines: u32,
    #[serde(default)]
    pub patch_snippet: String,
    pub attribution: String, // "direct" | "imported-helper"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFileStat {
    pub path: String,
    pub added: u32,
    pub removed: u32,
}

/// Every text file changed in one repository for a diff scope, whether or not
/// the change could be placed on a detected code path.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoChangeSummary {
    pub repo_path: String,
    pub files: Vec<ChangedFileStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImpactedJourneySummary {
    pub id: String,
    pub title: String,
    pub diff_scope: String, // "wip" | "head" | "branch"
    pub repo_path: String,
    pub element_name: String,
    pub handler_id: String,
    pub handler_name: String,
    pub trigger_kind: String,
    pub file_path: String,
    pub zone: ExecutionZone,
    #[serde(default)]
    pub changed_files: Vec<String>,
    pub total_added: u32,
    pub total_removed: u32,
    #[serde(default)]
    pub modified_nodes: Vec<ModifiedLogicNodeHit>,
    #[serde(default)]
    pub precomputed_branch_choices: BTreeMap<String, String>,
    #[serde(default)]
    pub downstream_bindings_after_edit: Vec<String>,
    #[serde(default)]
    pub scenario_variant: Option<String>,
}

/// Where a system component was found. Never carries configuration values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfraEvidence {
    pub repo_path: String,
    /// Path relative to `repo_path`.
    pub file: String,
    pub line: u32,
    pub note: String,
}

/// A deployable or buildable part of the workspace.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfraUnit {
    pub id: String,
    pub name: String,
    pub repo_path: String,
    /// Folder inside `repo_path`, when the unit is not the whole project.
    pub scope_path: Option<String>,
    pub kind: String, // "web" | "mobile" | "desktop" | "api" | "worker" | "cli" | "service" | "library"
    pub runtime: String,
    pub zone: ExecutionZone,
}

/// A database, queue, bucket, cloud service or SaaS that the workspace declares or uses.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfraComponent {
    pub id: String,
    pub name: String,
    pub tech: String,
    /// "database" | "cache" | "storage" | "search" | "queue" | "topic" | "stream" | "cron" | "compute"
    /// | "gateway" | "cdn" | "email" | "auth" | "ai" | "payment" | "monitoring" | "secrets" | "ci" | "external"
    pub kind: String,
    pub provider: String,
    pub zone: ExecutionZone,
    /// True when a config or infrastructure file declares it, false when only code uses it.
    pub declared: bool,
    pub facts: Vec<String>,
    /// Tables, collections or workflows that live in this component.
    pub items: Vec<String>,
    pub evidence: Vec<InfraEvidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfraLink {
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: String,
    pub kind: String, // "flow" | "async"
}

/// The system as read from manifests, infrastructure files and code, without AI.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInventory {
    pub units: Vec<InfraUnit>,
    pub components: Vec<InfraComponent>,
    pub links: Vec<InfraLink>,
    /// True when a repository was too large to read completely.
    pub truncated: bool,
}

/// One project of the workspace, or a package that its projects share.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowProject {
    pub name: String,
    pub path: String,
    pub kind: String, // as in `InfraUnit::kind`
    pub runtime: String,
}

/// A screen, feature or module: the files that belong together in one project.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowArea {
    pub project: u32,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowFile {
    /// Absolute path with forward slashes.
    pub path: String,
    pub area: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowEndpoint {
    pub file: u32,
    pub line: u32,
    pub method: String, // "GET" ... | "ANY" | "IPC"
    pub path: String,
    pub handler: String,
}

/// A place in the code that calls an endpoint of the workspace.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowCall {
    pub file: u32,
    pub line: u32,
    pub endpoint: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowTableUse {
    pub file: u32,
    pub line: u32,
    pub table: u32,
    pub writes: bool,
}

/// How data moves through the code of a workspace. Files, areas and projects are referred to by index.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataFlow {
    pub projects: Vec<FlowProject>,
    pub areas: Vec<FlowArea>,
    pub files: Vec<FlowFile>,
    /// `[importing file, imported file]`
    pub imports: Vec<(u32, u32)>,
    pub endpoints: Vec<FlowEndpoint>,
    pub calls: Vec<FlowCall>,
    pub tables: Vec<String>,
    pub table_uses: Vec<FlowTableUse>,
    pub truncated: bool,
}

/// Something a deployment platform runs or a pipeline publishes, such as one Worker or one Kubernetes workload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployItem {
    pub name: String,
    pub evidence: InfraEvidence,
}

/// One way in which a project reaches a target.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployRoute {
    pub kind: String, // "pipeline" | "command"
    /// `Pipeline::id` and `PipelineJob::id`, for a pipeline.
    pub pipeline: Option<String>,
    pub job: Option<String>,
    /// What does it, such as `wrangler deploy` or `npm run deploy`. Never carries arguments.
    pub label: String,
    /// When it happens, such as `push to main`. Empty for a command that someone runs.
    pub triggers: Vec<String>,
    pub environment: Option<String>,
    pub evidence: InfraEvidence,
}

/// A place a project is deployed or published to.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployTarget {
    pub id: String,
    pub name: String,
    pub kind: String, // "hosting" | "containers" | "server" | "iac" | "registry" | "release" | "store"
    pub provider: String,
    pub items: Vec<DeployItem>,
    pub environments: Vec<String>,
    pub facts: Vec<String>,
    /// Empty when a config file names the target but nothing in the repository deploys to it.
    pub routes: Vec<DeployRoute>,
    pub evidence: Vec<InfraEvidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineStep {
    /// "check" | "test" | "build" | "migrate" | "deploy", empty for setup.
    pub kinds: Vec<String>,
    pub label: String,
    pub line: u32,
    /// Ids of the targets this step deploys to.
    pub targets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineJob {
    pub id: String,
    pub name: String,
    pub needs: Vec<String>,
    /// Restriction on top of the pipeline's triggers, such as `push to main`.
    pub only: Option<String>,
    pub environment: Option<String>,
    pub line: u32,
    pub steps: Vec<PipelineStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pipeline {
    pub id: String,
    pub name: String,
    pub system: String,
    pub triggers: Vec<String>,
    pub jobs: Vec<PipelineJob>,
    /// Names of the secrets it reads, never their values.
    pub secrets: Vec<String>,
    pub evidence: InfraEvidence,
    /// False when it belongs to other projects of the same repository.
    pub related: bool,
}

/// The places one project, or one part of it, is deployed to.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub path: String,
    pub targets: Vec<DeployTarget>,
}

/// The cloud services of one project and how it is deployed, as read from its files.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCloud {
    pub targets: Vec<DeployTarget>,
    pub pipelines: Vec<Pipeline>,
    /// Dockerfiles, by the folder they build.
    pub images: Vec<DeployItem>,
    pub environments: Vec<String>,
    pub inventory: SystemInventory,
    pub truncated: bool,
}
