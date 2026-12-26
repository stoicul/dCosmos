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
}

export interface ProjectAppearanceOverride {
  themeId?: string | null;
  accentColor?: string | null;
  surfaceOpacity?: number | null;
  ambientEffect?: AmbientEffect | null;
  ambientEffectIntensity?: number | null;
}

export interface WorkspaceGroup {
  id: string;
  name: string;
  projectPaths: string[];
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
  projectAppearances: Record<string, ProjectAppearanceOverride>;
  workspaceGroups: WorkspaceGroup[];
  activeWorkspaceId: string | null;
  hiddenRepos: string[];
  recentRepos: string[];
  workspaceRoots: string[];
  autoSyncManagedDocs: boolean;
  anchorStorage: "inline" | "sidecar";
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

export interface ElementInternals {
  repoRoot: string;
  elementName: string;
  scopePath: string | null;
  runtimeKind: string;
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
  bindings: RuntimeBinding[];
  nodes: LogicFlowNode[];
  edges: LogicFlowEdge[];
  aiFlowDocPath: string | null;
}
