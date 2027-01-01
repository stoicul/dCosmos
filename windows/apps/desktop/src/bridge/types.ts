export type DiagramLens =
  | "c4Context"
  | "c4Container"
  | "c4Component"
  | "c4Code"
  | "sequence"
  | "entityRelation"
  | "stateMachine"
  | "dataflow"
  | "blastRadius"
  | "runtime";

export type NodeKind =
  | "actor"
  | "externalSystem"
  | "container"
  | "crateOrPackage"
  | "module"
  | "routeOrEndpoint"
  | "ipcCommand"
  | "dbTable"
  | "stateNode"
  | "queueOrTopic";

export type DiffState = "unchanged" | "added" | "modified" | "removed";

export type EdgeKind =
  | "imports"
  | "calls"
  | "ipc"
  | "http"
  | "readsWrites"
  | "foreignKey"
  | "transitionsTo"
  | "publishes";

export type DocFramework =
  | "markdown"
  | "astroStarlight"
  | "mdx"
  | "vitepress"
  | "docusaurus"
  | "mkdocs"
  | "adr";

export type BackdropEffect = "none" | "mica" | "acrylic" | "tabbed";
export type AmbientEffect = "none" | "snowfall";

export interface BlueprintNode {
  id: string;
  parentId: string | null;
  kind: NodeKind;
  label: string;
  subtitle: string | null;
  boundPaths: string[];
  symbolName: string | null;
  lineRange: [number, number] | null;
  x: number;
  y: number;
  width: number;
  height: number;
  pinned: boolean;
  diffState: DiffState;
  contractDeltaSummary: string | null;
  activeAgentIds: string[];
  driftWarningCount: number;
  activeRuntimePort: number | null;
}

export interface BlueprintEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: EdgeKind;
  label: string | null;
  points: Array<[number, number]>;
  diffState: DiffState;
  violatesRuleId: string | null;
}

export interface SequenceStep {
  index: number;
  fromNodeId: string;
  toNodeId: string;
  message: string;
  protocol: string;
  sourcePath: string | null;
  diffState: DiffState;
}

export interface ErColumnSpec {
  name: string;
  colType: string;
  isPrimary: boolean;
  isForeignKey: boolean;
  nullable: boolean;
  diffState: DiffState;
}

export interface BlueprintGraph {
  repoRoot: string;
  lens: DiagramLens;
  scope: string | null;
  baseRef: string;
  generatedAtMs: number;
  computeDurationMs: number;
  nodes: BlueprintNode[];
  edges: BlueprintEdge[];
  sequenceSteps: SequenceStep[];
  erColumns: Record<string, ErColumnSpec[]>;
}

export interface AgentStreamOverlay {
  agentId: string;
  label: string;
  source: string;
  worktreePath: string;
  branchName: string | null;
  declaredIntent: string | null;
  touchedNodeIds: string[];
  dirtyFileCount: number;
  dirtyFiles?: string[];
  lastActivityAtMs: number;
}

export interface BrokenDocRef {
  line: number;
  rawRef: string;
  reason: "missingFile" | "renamedSymbol" | "staleRoute" | "staleSchema";
  suggestedReplacement: string | null;
}

export interface ManagedBlockInfo {
  id: string;
  lens: DiagramLens;
  scope: string | null;
  startByte: number;
  endByte: number;
  startLine: number;
  endLine: number;
  synced: boolean;
}

export interface DocTargetSummary {
  relPath: string;
  framework: DocFramework;
  title: string;
  managedBlockCount: number;
  driftedBlockCount: number;
  managedBlocks: ManagedBlockInfo[];
  brokenRefs: BrokenDocRef[];
}

export interface ManagedBlockPatch {
  relPath: string;
  blockId: string;
  lens: DiagramLens;
  oldContent: string;
  newContent: string;
  startByte: number;
  endByte: number;
  changed: boolean;
}

export interface DoctorCheckItem {
  id: string;
  label: string;
  status: "ok" | "warn" | "error";
  detail: string;
}

export interface DoctorReport {
  repoRoot: string;
  healthScore: number;
  totalFilesIndexed: number;
  cacheHitCount: number;
  cacheMissCount: number;
  indexDurationMs: number;
  totalDocFiles: number;
  managedBlocks: number;
  driftedBlocks: number;
  brokenRefCount: number;
  ruleViolationCount: number;
  checks: DoctorCheckItem[];
  undocumentedHotDirs: string[];
}

export interface SubprojectEntry {
  path: string;
  relPath: string;
  name: string;
  kind: string;
}

export interface WorkspaceEntry {
  path: string;
  name: string;
  docFramework: DocFramework | null;
  branch: string | null;
  dirtyCount: number;
  worktreeCount: number;
  driftCount: number;
  activeAgentCount: number;
  subprojects?: SubprojectEntry[];
  /** The Git checkout this folder is in: the folder itself or one above it. */
  repoRoot?: string | null;
}

export interface ProjectAppearanceOverride {
  themeId?: string | null;
  accentColor?: string | null;
  surfaceOpacity?: number | null;
  ambientEffect?: AmbientEffect | null;
  ambientEffectIntensity?: number | null;
}

export type DocsStorageMode = "dcosmos" | "existingRepo" | "separateRepo";

export interface ProjectDocsStorageOverride {
  docsStorageMode: DocsStorageMode;
  docsRepoPath?: string | null;
}

export interface WorkspaceGroup {
  id: string;
  name: string;
  projectPaths: string[];
  docsStorageMode?: DocsStorageMode;
  docsRepoPath?: string | null;
}

export interface AppSettings {
  themeId: string;
  accentColor: string | null;
  backdropEffect: BackdropEffect;
  surfaceOpacity: number;
  translucentChrome: boolean;
  ambientEffect: AmbientEffect;
  ambientEffectIntensity: number;
  monoFontSize: number;
  showTechBadges: boolean;
  projectAppearances: Record<string, ProjectAppearanceOverride>;
  workspaceGroups: WorkspaceGroup[];
  activeWorkspaceId: string | null;
  hiddenRepos: string[];
  recentRepos: string[];
  workspaceRoots: string[];
  autoSyncManagedDocs: boolean;
  anchorStorage: "inline" | "sidecar";
  docsStorageMode: DocsStorageMode;
  docsRepoPath: string | null;
  projectDocsStorage?: Record<string, ProjectDocsStorageOverride>;
  aiProvider?: string | null;
  aiModel?: string | null;
  /** Update the system architecture with AI after a push. When off, the app only shows a notice. */
  autoUpdateArchitecture: boolean;
}

export interface OpenWorkspacePayload {
  repoRoot: string;
  graph: BlueprintGraph;
  docs: DocTargetSummary[];
  agents: AgentStreamOverlay[];
  doctor: DoctorReport;
  mermaidPreview: string;
}

export interface LocalAiCli {
  id: string;
  label: string;
  executable: string;
  available: boolean;
}

export interface DebugLogEntry {
  id: number;
  timestampMs: number;
  source: "agent" | "watcher" | "mcp" | "system" | string;
  level: "info" | "warn" | "error" | "stdout" | "stderr" | string;
  message: string;
}

export type LogicNodeRole = "trigger" | "decision" | "step" | "io" | "error" | "output";

export interface LogicParamSpec {
  name: string;
  typeHint: string | null;
  defaultSample: string;
}

export interface LogicFlowNode {
  id: string;
  role: LogicNodeRole;
  label: string;
  detail: string;
  layer: number;
  filePath: string | null;
  lineStart: number | null;
  lineEnd: number | null;
  codeSnippet: string | null;
  bindings: string[];
  drillTarget: string | null;
  conditionExpr?: string | null;
  transformHint?: string | null;
}

export interface LogicFlowEdge {
  id: string;
  from: string;
  to: string;
  label: string | null;
  kind: "flow" | "branch_true" | "branch_false" | "error" | "io" | "call" | string;
}

export interface RuntimeBinding {
  name: string;
  kind: string;
  detail: string;
  sourcePath: string | null;
}

export interface ElementHandlerSummary {
  id: string;
  name: string;
  triggerKind: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  summary: string;
  bindings: string[];
}

export type ExecutionZone = "edge" | "cloud" | "local" | "ci" | "external";

export interface ElementInternals {
  repoRoot: string;
  elementName: string;
  scopePath: string | null;
  runtimeKind: string;
  zone?: ExecutionZone | null;
  handlers: ElementHandlerSummary[];
  bindings: RuntimeBinding[];
  nodes: LogicFlowNode[];
  edges: LogicFlowEdge[];
  aiFlowDocPath: string | null;
}

export interface LogicFlowGraph {
  repoRoot: string;
  elementName: string;
  handlerId: string;
  handlerName: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  summary: string;
  params: LogicParamSpec[];
  bindings: RuntimeBinding[];
  nodes: LogicFlowNode[];
  edges: LogicFlowEdge[];
  aiFlowDocPath: string | null;
}

export type ExplainMode = "summary" | "logic-flow" | "audit" | "contracts" | "walkthrough";

export interface ScreenMemoryNote {
  screenKey: string;
  title: string;
  mode: ExplainMode | "manual" | string;
  relPath: string;
  sourceFiles: string[];
  sourceHash: string | null;
  currentHash: string | null;
  anchoredCommit?: string | null;
  isStale: boolean;
  updatedAt: string;
  body: string;
}

export interface SystemSearchHit {
  id: string;
  kind: "service" | "zone" | "handler" | "binding" | "table" | "symbol" | "note" | string;
  title: string;
  subtitle: string;
  repoPath: string;
  elementName: string;
  zone: ExecutionZone | string;
  handlerId: string | null;
  filePath: string | null;
  line: number | null;
  score: number;
}

export interface ProjectCommitStatus {
  repoPath: string;
  name: string;
  headOid: string | null;
  anchoredCommit: string | null;
  commitsAhead: number;
  dirtyCount: number;
  dirtyFiles?: string[];
  changedFiles: string[];
  committedChangedFiles?: string[];
  topologyImpacted: boolean;
  staleNotes: string[];
  impactedDocs: string[];
}

export interface ImpactedArtifactReport {
  projects: ProjectCommitStatus[];
  totalCommitsAhead: number;
  totalDirtyFiles?: number;
  totalImpactedArtifacts: number;
  digestPath: string | null;
  syncedFiles: string[];
  message: string;
}

/** Pushed commits of one project that the system architecture does not describe yet. */
export interface ProjectPushStatus {
  repoPath: string;
  name: string;
  branch: string;
  newCommits: number;
  changedFiles: number;
  /** Commits on `origin` that still have to be pulled. */
  notPulled: number;
}

export interface ArchitecturePushStatus {
  /** Names the pushed commits. Empty when there are none. */
  key: string;
  projects: ProjectPushStatus[];
}

export interface WorkingTreeNodeDelta {
  id: string;
  kind: "service" | "handler" | "binding" | "table" | "module" | "logic" | string;
  label: string;
  state: "added" | "modified" | "removed" | string;
  detail: string;
  repoPath: string;
  elementName: string;
  filePath: string | null;
  line: number | null;
  handlerId: string | null;
}

export interface DraftDocPreview {
  repoPath: string;
  relPath: string;
  blockId: string;
  changed: boolean;
  summary: string;
  oldContent: string;
  newContent: string;
}

export interface WorkingTreeImpactReport {
  totalDirtyFiles: number;
  dirtyFiles: string[];
  nodeDeltas: WorkingTreeNodeDelta[];
  logicDeltas: WorkingTreeNodeDelta[];
  staleNotesIfCommitted: string[];
  draftDocPreviews: DraftDocPreview[];
  ruleViolationCount: number;
  hasUncommittedChanges: boolean;
  aiWipSummary: string | null;
  message: string;
}

export interface AvailableRelease {
  version: string;
  tagName: string;
  releaseNotes: string;
  htmlUrl: string;
  assetName: string;
  downloadUrl: string;
  assetSize: number;
}

export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "upToDate"; checkedAt: number }
  | { state: "available"; release: AvailableRelease }
  | { state: "downloading"; release: AvailableRelease }
  | { state: "installing"; release: AvailableRelease }
  | { state: "failed"; message: string; release: AvailableRelease | null };

export interface UpdateProgressEvent {
  stage: string;
  version: string;
  message?: string;
}

export interface WorkspaceEndpointSummary {
  id: string;
  repoPath: string;
  elementName: string;
  handlerId: string;
  name: string;
  triggerKind: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  summary: string;
  bindings: string[];
  zone: ExecutionZone;
}

export interface SavedJourneyStep {
  depth: string;
  node: string;
  via: string | null;
  handler: string | null;
  note: string;
}

export interface SavedJourneyDoc {
  id: string;
  title: string;
  relPath: string;
  repoPath: string;
  entryRepo: string | null;
  entryHandler: string | null;
  steps: SavedJourneyStep[];
  body: string;
}

export type DiffScope = "wip" | "head" | "branch";

export interface ModifiedLogicNodeHit {
  nodeId: string;
  nodeLabel: string;
  role: string;
  state: "added" | "modified" | string;
  addedLines: number;
  removedLines: number;
  patchSnippet: string;
  attribution: "direct" | "imported-helper" | string;
}

export interface ImpactedJourneySummary {
  id: string;
  title: string;
  diffScope: DiffScope | string;
  repoPath: string;
  elementName: string;
  handlerId: string;
  handlerName: string;
  triggerKind: string;
  filePath: string;
  zone: ExecutionZone;
  changedFiles: string[];
  totalAdded: number;
  totalRemoved: number;
  modifiedNodes: ModifiedLogicNodeHit[];
  precomputedBranchChoices: Record<string, string>;
  downstreamBindingsAfterEdit: string[];
  scenarioVariant: string | null;
}

export interface ChangedFileStat {
  path: string;
  added: number;
  removed: number;
}

/** Every text file changed in one repository for a diff scope. */
export interface InfraEvidence {
  repoPath: string;
  file: string;
  line: number;
  note: string;
}

export interface InfraUnit {
  id: string;
  name: string;
  repoPath: string;
  scopePath: string | null;
  kind: "web" | "mobile" | "desktop" | "api" | "worker" | "cli" | "service" | "library";
  runtime: string;
  zone: ExecutionZone;
}

export interface InfraComponent {
  id: string;
  name: string;
  tech: string;
  kind: string;
  provider: string;
  zone: ExecutionZone;
  declared: boolean;
  facts: string[];
  items: string[];
  evidence: InfraEvidence[];
}

export interface InfraLink {
  id: string;
  from: string;
  to: string;
  label: string;
  kind: "flow" | "async";
}

/** The system as read from manifests, infrastructure files and code, without AI. */
export interface SystemInventory {
  units: InfraUnit[];
  components: InfraComponent[];
  links: InfraLink[];
  truncated: boolean;
}

export interface DeployItem {
  name: string;
  evidence: InfraEvidence;
}

export interface DeployRoute {
  kind: "pipeline" | "command";
  pipeline: string | null;
  job: string | null;
  label: string;
  /** Empty for a command, and for a pipeline whose start is not known. */
  triggers: string[];
  environment: string | null;
  evidence: InfraEvidence;
}

export interface DeployTarget {
  id: string;
  name: string;
  kind: "hosting" | "containers" | "server" | "iac" | "registry" | "release" | "store";
  provider: string;
  items: DeployItem[];
  environments: string[];
  facts: string[];
  /** Empty when nothing in the repository deploys to it. */
  routes: DeployRoute[];
  evidence: InfraEvidence[];
}

export type StepKind = "check" | "test" | "build" | "migrate" | "deploy";

export interface PipelineJob {
  id: string;
  name: string;
  needs: string[];
  only: string | null;
  environment: string | null;
  line: number;
  steps: Array<{ kinds: StepKind[]; label: string; line: number; targets: string[] }>;
}

export interface Pipeline {
  id: string;
  name: string;
  system: string;
  triggers: string[];
  jobs: PipelineJob[];
  /** Names only. */
  secrets: string[];
  evidence: InfraEvidence;
  /** False when it belongs to other projects of the same repository. */
  related: boolean;
}

/** The places one project, or one part of it, is deployed to. */
export interface Deployment {
  path: string;
  targets: DeployTarget[];
}

/** The cloud services of one project and how it is deployed, as read from its files. */
export interface ProjectCloud {
  targets: DeployTarget[];
  pipelines: Pipeline[];
  images: DeployItem[];
  environments: string[];
  inventory: SystemInventory;
  truncated: boolean;
}

export interface RepoChangeSummary {
  repoPath: string;
  files: ChangedFileStat[];
}

export interface FlowProject {
  name: string;
  path: string;
  kind: string;
  runtime: string;
}

export interface FlowEndpoint {
  file: number;
  line: number;
  /** "GET" ... | "ANY" | "IPC" */
  method: string;
  path: string;
  handler: string;
}

/** How data moves through the code of a workspace. Files, areas and projects are referred to by index. */
export interface DataFlow {
  projects: FlowProject[];
  /** A screen, feature or module of a project. */
  areas: Array<{ project: number; name: string }>;
  files: Array<{ path: string; area: number }>;
  /** `[importing file, imported file]` */
  imports: Array<[number, number]>;
  endpoints: FlowEndpoint[];
  calls: Array<{ file: number; line: number; endpoint: number }>;
  tables: string[];
  tableUses: Array<{ file: number; line: number; table: number; writes: boolean }>;
  truncated: boolean;
}

export type DocFormat =
  | "markdown"
  | "mdx"
  | "astro"
  | "html"
  | "rst"
  | "asciidoc"
  | "org"
  | "notebook"
  | "apiSpec"
  | "text"
  | "pdf"
  | "office";

export interface LibraryEntry {
  relPath: string;
  title: string;
  description: string | null;
  format: DocFormat;
  order: number | null;
  sizeBytes: number;
  modifiedMs: number;
}

export interface DocLibrary {
  entries: LibraryEntry[];
  /** The project has more documents than are listed. */
  truncated: boolean;
}

export interface LibraryDoc {
  relPath: string;
  format: DocFormat;
  content: string;
  truncated: boolean;
  sizeBytes: number;
  modifiedMs: number;
}

export interface LibraryHit {
  relPath: string;
  title: string;
  format: DocFormat;
  matchCount: number;
  snippets: string[];
}
