import {
  buildRequestJourney,
  type JourneyInputEdge,
  type JourneyInputNode,
  type JourneyStep,
} from "./journeyBuilder";
import { evaluateConditionWithConfidence } from "./traceSimulator";

export type JourneyDepth = "L0" | "L1" | "L2";
export type JourneyStatus = "playing" | "paused" | "at_fork" | "completed";
export type JourneyAutoResolveMode =
  | "target-modified"
  | "inputs-happy"
  | "error-paths"
  | "manual-forks";

export interface JourneyStepFinding {
  nodeId: string;
  label: string;
  deltaSummary: string;
  stateSnapshot: Record<string, unknown>;
  isModified: boolean;
  confidence?: "inputs" | "default-happy" | "error-audit" | "target-modified" | "manual";
}

export interface JourneyFindingsSummary {
  zonesCrossed: string[];
  bindingsTouched: string[];
  downstreamBindingsAfterEdit: string[];
  guardsEvaluated: number;
  untestedBranchCount: number;
  modifiedStepCount: number;
  totalAddedLines: number;
  totalRemovedLines: number;
  firstModifiedTimelineIndex: number | null;
  terminalOutcome: "completed" | "error" | "in-progress";
  terminalLabel: string;
  stepFindings: Record<string, JourneyStepFinding>;
}

export interface JourneyFrame {
  frameId: string;
  depth: JourneyDepth;
  scopeLabel: string;
  repoPath?: string;
  elementName?: string;
  scopePath?: string | null;
  handlerId?: string;
  nodes: JourneyInputNode[];
  edges: JourneyInputEdge[];
  startNodeId: string;
  steps: JourneyStep[];
  edgeIds: Set<string>;
  nodeIds: Set<string>;
  /** Index inside `steps` currently highlighted for this frame. */
  stepIndex: number;
  /** Remembered node in the parent frame that spawned this drill-in (for clean pop/resume). */
  callerNodeId?: string;
}

export interface JourneyTimelineItem {
  timelineIndex: number;
  frameIndex: number;
  depth: JourneyDepth;
  scopeLabel: string;
  nodeId: string;
  label: string;
  zoneLabel?: string;
  viaEdgeLabel?: string;
  caption: string;
  hasFork: boolean;
  repoPath?: string;
  handlerId?: string;
  isCurrent: boolean;
  isVisited: boolean;
  isModified?: boolean;
  diffAdded?: number;
  diffRemoved?: number;
}

export interface JourneySession {
  id: string;
  title: string;
  frames: JourneyFrame[];
  activeFrameIndex: number;
  branchChoices: Record<string, string>;
  sampleInputs: Record<string, unknown> | null;
  autoResolveMode: JourneyAutoResolveMode;
  previewBranchEdgeId: string | null;
  status: JourneyStatus;
}

export interface BranchPreviewHighlight {
  edgeId: string;
  sourceId: string;
  targetId: string;
  targetLabel: string;
}

function makeFrame(
  depth: JourneyDepth,
  scopeLabel: string,
  nodes: JourneyInputNode[],
  edges: JourneyInputEdge[],
  startNodeId: string,
  branchChoices: Record<string, string>,
  extra?: {
    repoPath?: string;
    elementName?: string;
    scopePath?: string | null;
    handlerId?: string;
    callerNodeId?: string;
  }
): JourneyFrame | null {
  const built = buildRequestJourney(nodes, edges, startNodeId, 16, branchChoices);
  if (!built) return null;
  const frameId = `${depth}:${extra?.repoPath ?? ""}:${extra?.handlerId ?? startNodeId}`;
  return {
    frameId,
    depth,
    scopeLabel,
    repoPath: extra?.repoPath,
    elementName: extra?.elementName,
    scopePath: extra?.scopePath,
    handlerId: extra?.handlerId,
    nodes,
    edges,
    startNodeId,
    steps: built.steps,
    edgeIds: built.edgeIds,
    nodeIds: built.nodeIds,
    stepIndex: 0,
    callerNodeId: extra?.callerNodeId,
  };
}

/** Creates a new stateful call-stack Journey session at L0 (or any starting depth). */
export function createJourneySession(
  nodes: JourneyInputNode[],
  edges: JourneyInputEdge[],
  startNodeId: string,
  opts?: {
    id?: string;
    title?: string;
    depth?: JourneyDepth;
    scopeLabel?: string;
    repoPath?: string;
    elementName?: string;
    scopePath?: string | null;
    handlerId?: string;
    sampleInputs?: Record<string, unknown> | null;
    branchChoices?: Record<string, string>;
    autoResolveMode?: JourneyAutoResolveMode;
    autoPlay?: boolean;
  }
): JourneySession | null {
  const branchChoices = { ...(opts?.branchChoices ?? {}) };
  const depth = opts?.depth ?? "L0";
  const frame = makeFrame(
    depth,
    opts?.scopeLabel ?? (depth === "L0" ? "System" : "Service"),
    nodes,
    edges,
    startNodeId,
    branchChoices,
    {
      repoPath: opts?.repoPath,
      elementName: opts?.elementName,
      scopePath: opts?.scopePath,
      handlerId: opts?.handlerId,
    }
  );
  if (!frame) return null;

  return {
    id: opts?.id ?? `journey-${Date.now()}`,
    title: opts?.title ?? frame.steps[0]?.label ?? "Request Journey",
    frames: [frame],
    activeFrameIndex: 0,
    branchChoices,
    sampleInputs: opts?.sampleInputs ?? null,
    autoResolveMode: opts?.autoResolveMode ?? "inputs-happy",
    previewBranchEdgeId: null,
    status: opts?.autoPlay === false ? "paused" : "playing",
  };
}

/** Returns the active call-stack frame. */
export function getActiveFrame(session: JourneySession): JourneyFrame | null {
  return session.frames[session.activeFrameIndex] ?? null;
}

/** Returns the active step inside the active frame. */
export function getActiveStep(session: JourneySession): JourneyStep | null {
  const frame = getActiveFrame(session);
  if (!frame || frame.steps.length === 0) return null;
  return frame.steps[Math.min(frame.stepIndex, frame.steps.length - 1)] ?? null;
}

/** Flattens all call-stack frames into a single monotonic timeline for the Story Dock stepper. */
export function getJourneyTimeline(session: JourneySession): {
  items: JourneyTimelineItem[];
  currentIndex: number;
  total: number;
} {
  const items: JourneyTimelineItem[] = [];
  let currentIndex = 0;

  session.frames.forEach((frame, fi) => {
    frame.steps.forEach((step, si) => {
      const isCurrent = fi === session.activeFrameIndex && si === frame.stepIndex;
      const isVisited =
        fi < session.activeFrameIndex ||
        (fi === session.activeFrameIndex && si <= frame.stepIndex);
      if (isCurrent) {
        currentIndex = items.length;
      }
      const nodeObj = frame.nodes.find((n) => n.id === step.nodeId);
      items.push({
        timelineIndex: items.length,
        frameIndex: fi,
        depth: frame.depth,
        scopeLabel: frame.scopeLabel,
        nodeId: step.nodeId,
        label: step.label,
        zoneLabel: step.zoneLabel,
        viaEdgeLabel: step.viaEdgeLabel,
        caption: step.caption,
        hasFork: step.branchOptions.length > 1,
        repoPath: step.repoPath ?? frame.repoPath,
        handlerId: step.drillTarget ?? frame.handlerId,
        isCurrent,
        isVisited,
        isModified: Boolean(nodeObj?.diffState),
        diffAdded: nodeObj?.diffAdded,
        diffRemoved: nodeObj?.diffRemoved,
      });
    });
  });

  return { items, currentIndex, total: items.length };
}

/**
 * Evaluates a decision node's outgoing edges using sampleInputs (no eval()).
 * Uses `conditionExpr` first and fuzzy suffix matching so e.g. `{ email: "" }`
 * matches `!dto.email`. Returns null when inputs are NOT confident about the guard
 * (so internal DB locals don't falsely crash the happy path into a 404).
 */
export function evaluateForkWithInputs(
  node: JourneyInputNode,
  outgoingEdges: JourneyInputEdge[],
  inputs: Record<string, unknown> | null
): string | null {
  if (!inputs || outgoingEdges.length < 2 || node.role !== "decision") return null;
  const expr = node.conditionExpr || node.subtitle || node.label;
  const result = evaluateConditionWithConfidence(expr, inputs);
  if (!result.confident) return null;
  if (result.matched) {
    return (
      outgoingEdges.find(
        (e) =>
          e.kind === "branch_true" ||
          e.kind === "error" ||
          e.label?.toLowerCase() === "yes" ||
          e.label?.toLowerCase() === "true"
      )?.id ?? outgoingEdges[0]?.id ?? null
    );
  }
  return (
    outgoingEdges.find(
      (e) =>
        e.kind === "branch_false" ||
        e.label?.toLowerCase() === "no" ||
        e.label?.toLowerCase() === "false"
    )?.id ?? outgoingEdges[outgoingEdges.length - 1]?.id ?? null
  );
}

function pickErrorBranchEdge(
  nodes: JourneyInputNode[],
  outgoingEdges: JourneyInputEdge[]
): string | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const errEdge = outgoingEdges.find((e) => {
    const t = nodeMap.get(e.to);
    return (
      e.kind === "error" ||
      t?.role === "error" ||
      e.label?.toLowerCase().includes("error")
    );
  });
  return errEdge?.id ?? null;
}

function pickHappyBranchEdge(
  nodes: JourneyInputNode[],
  outgoingEdges: JourneyInputEdge[]
): string | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const nonErr = outgoingEdges.filter((e) => {
    const t = nodeMap.get(e.to);
    return e.kind !== "error" && t?.role !== "error";
  });
  return nonErr[0]?.id ?? outgoingEdges[0]?.id ?? null;
}

/**
 * Pushes a deeper layer frame (L0 -> L1 or L1 -> L2) onto the call stack,
 * remembering the caller node so completing `Return` pops cleanly back to resume downstream.
 */
export function pushLayerFrame(
  session: JourneySession,
  params: {
    depth: JourneyDepth;
    scopeLabel: string;
    nodes: JourneyInputNode[];
    edges: JourneyInputEdge[];
    startNodeId: string;
    repoPath?: string;
    elementName?: string;
    scopePath?: string | null;
    handlerId?: string;
    status?: JourneyStatus;
  }
): JourneySession {
  const active = getActiveFrame(session);
  const callerStep = getActiveStep(session);
  const nextFrame = makeFrame(
    params.depth,
    params.scopeLabel,
    params.nodes,
    params.edges,
    params.startNodeId,
    session.branchChoices,
    {
      repoPath: params.repoPath,
      elementName: params.elementName,
      scopePath: params.scopePath,
      handlerId: params.handlerId,
      callerNodeId: callerStep?.nodeId,
    }
  );
  if (!nextFrame) return session;

  // Replace any already-pushed deeper frames when branching into a new drill target.
  const kept = active ? session.frames.slice(0, session.activeFrameIndex + 1) : [];
  const nextFrames = [...kept, nextFrame];
  return {
    ...session,
    frames: nextFrames,
    activeFrameIndex: nextFrames.length - 1,
    previewBranchEdgeId: null,
    status: params.status ?? "playing",
  };
}

/** Pops back up one call-stack frame (L2 -> L1 or L1 -> L0) while preserving the Journey. */
export function popLayerFrame(session: JourneySession): JourneySession {
  if (session.activeFrameIndex <= 0) {
    return { ...session, status: "paused", previewBranchEdgeId: null };
  }
  const parentIdx = session.activeFrameIndex - 1;
  return {
    ...session,
    activeFrameIndex: parentIdx,
    previewBranchEdgeId: null,
    status: "paused",
  };
}

/**
 * Advances one hop forward:
 * - Pauses at unchosen multi-branch forks (`status: "at_fork"`).
 * - Uses `sampleInputs` automatically at L2 decision diamonds when available.
 * - When reaching the end (`Return`) of an L2/L1 frame, pops back to the parent frame
 *   and advances to the next downstream hop if one exists!
 */
export function stepForward(
  session: JourneySession,
  opts?: { allowForkAutoAdvance?: boolean }
): JourneySession {
  const frame = getActiveFrame(session);
  if (!frame) return { ...session, status: "completed" };

  const curStep = frame.steps[frame.stepIndex];
  if (!curStep) return { ...session, status: "completed" };

  // Check for an unchosen fork at the current step.
  if (
    !opts?.allowForkAutoAdvance &&
    curStep.branchOptions.length > 1 &&
    !session.branchChoices[curStep.nodeId] &&
    frame.stepIndex < frame.steps.length - 1
  ) {
    const nodeObj = frame.nodes.find((n) => n.id === curStep.nodeId);
    const outgoing = frame.edges.filter((e) => e.from === curStep.nodeId);
    const mode = session.autoResolveMode ?? "inputs-happy";

    if (mode === "error-paths") {
      const errEdge = pickErrorBranchEdge(frame.nodes, outgoing);
      if (errEdge) {
        return {
          ...selectBranch(session, curStep.nodeId, errEdge),
          status: session.status,
        };
      }
      const nextStepIdx = Math.min(frame.stepIndex + 1, frame.steps.length - 1);
      return {
        ...session,
        frames: session.frames.map((f, i) =>
          i === session.activeFrameIndex ? { ...f, stepIndex: nextStepIdx } : f
        ),
        previewBranchEdgeId: null,
      };
    }

    if (mode === "inputs-happy" || mode === "target-modified") {
      if (nodeObj && session.sampleInputs && mode === "inputs-happy") {
        const autoEdge = evaluateForkWithInputs(nodeObj, outgoing, session.sampleInputs);
        if (autoEdge) {
          return {
            ...selectBranch(session, curStep.nodeId, autoEdge),
            status: session.status,
          };
        }
      }
      // Continue along the primary non-error path without stalling playback!
      const happyEdge = pickHappyBranchEdge(frame.nodes, outgoing);
      if (happyEdge && frame.steps[frame.stepIndex + 1]?.viaEdgeId !== happyEdge) {
        return {
          ...selectBranch(session, curStep.nodeId, happyEdge),
          status: session.status,
        };
      }
      // Otherwise fall through to normal forward step.
    } else {
      // manual-forks mode: try confident input match, else pause at fork.
      const autoEdge =
        nodeObj && session.sampleInputs
          ? evaluateForkWithInputs(nodeObj, outgoing, session.sampleInputs)
          : null;
      if (autoEdge) {
        return selectBranch(session, curStep.nodeId, autoEdge);
      }
      return { ...session, status: "at_fork", previewBranchEdgeId: null };
    }
  }

  // If a deeper child frame is pre-loaded (e.g. top-down L0 -> L1 -> L2 Impacted Journey),
  // descend into it right when reaching its caller node or the end of this frame.
  const nextFrame = session.frames[session.activeFrameIndex + 1];
  if (
    nextFrame &&
    (nextFrame.callerNodeId === curStep.nodeId || frame.stepIndex >= frame.steps.length - 1)
  ) {
    const nextFrames = session.frames.map((f, i) =>
      i === session.activeFrameIndex + 1 ? { ...f, stepIndex: 0 } : f
    );
    return {
      ...session,
      frames: nextFrames,
      activeFrameIndex: session.activeFrameIndex + 1,
      previewBranchEdgeId: null,
    };
  }

  // Normal forward step within the active frame.
  if (frame.stepIndex < frame.steps.length - 1) {
    const nextFrames = session.frames.map((f, i) =>
      i === session.activeFrameIndex ? { ...f, stepIndex: f.stepIndex + 1 } : f
    );
    return {
      ...session,
      frames: nextFrames,
      previewBranchEdgeId: null,
    };
  }

  // End of a nested frame (e.g. `Return` in L2): pop up and resume parent downstream!
  if (session.activeFrameIndex > 0) {
    let targetIdx = session.activeFrameIndex - 1;
    while (targetIdx >= 0) {
      const parent = session.frames[targetIdx];
      if (parent.stepIndex < parent.steps.length - 1) {
        const nextFrames = session.frames.slice(0, targetIdx + 1).map((f, i) =>
          i === targetIdx ? { ...f, stepIndex: f.stepIndex + 1 } : f
        );
        return {
          ...session,
          frames: nextFrames,
          activeFrameIndex: targetIdx,
          previewBranchEdgeId: null,
          status: session.status === "at_fork" ? "paused" : session.status,
        };
      }
      targetIdx--;
    }
  }

  return { ...session, status: "completed", previewBranchEdgeId: null };
}

/** Rewinds one hop backward, smoothly stepping back out to parent layers across frame boundaries. */
export function stepBackward(session: JourneySession): JourneySession {
  const frame = getActiveFrame(session);
  if (!frame) return session;

  if (frame.stepIndex > 0) {
    const nextFrames = session.frames.map((f, i) =>
      i === session.activeFrameIndex ? { ...f, stepIndex: f.stepIndex - 1 } : f
    );
    return {
      ...session,
      frames: nextFrames,
      previewBranchEdgeId: null,
      status: "paused",
    };
  }

  if (session.activeFrameIndex > 0) {
    return {
      ...session,
      activeFrameIndex: session.activeFrameIndex - 1,
      previewBranchEdgeId: null,
      status: "paused",
    };
  }

  return { ...session, status: "paused", previewBranchEdgeId: null };
}

/** Records an explicit branch choice at `nodeId`, rebuilds the frame downstream, and moves onto the chosen hop. */
export function selectBranch(
  session: JourneySession,
  nodeId: string,
  edgeId: string
): JourneySession {
  const frame = getActiveFrame(session);
  if (!frame) return session;

  const nextChoices = { ...session.branchChoices, [nodeId]: edgeId };
  const rebuilt = makeFrame(
    frame.depth,
    frame.scopeLabel,
    frame.nodes,
    frame.edges,
    frame.startNodeId,
    nextChoices,
    {
      repoPath: frame.repoPath,
      elementName: frame.elementName,
      scopePath: frame.scopePath,
      handlerId: frame.handlerId,
      callerNodeId: frame.callerNodeId,
    }
  );
  if (!rebuilt) return session;

  const forkIdx = rebuilt.steps.findIndex((s) => s.nodeId === nodeId);
  rebuilt.stepIndex =
    forkIdx >= 0 ? Math.min(forkIdx + 1, rebuilt.steps.length - 1) : frame.stepIndex;

  const nextFrames = session.frames.map((f, i) =>
    i === session.activeFrameIndex ? rebuilt : f
  );
  return {
    ...session,
    frames: nextFrames,
    branchChoices: nextChoices,
    previewBranchEdgeId: null,
    status: "paused",
  };
}

/** Jumps directly to any item index in the flattened multi-layer timeline. */
export function jumpToTimelineIndex(
  session: JourneySession,
  timelineIndex: number
): JourneySession {
  let cursor = 0;
  for (let fi = 0; fi < session.frames.length; fi++) {
    const f = session.frames[fi];
    if (timelineIndex < cursor + f.steps.length) {
      const si = Math.max(0, timelineIndex - cursor);
      const nextFrames = session.frames.map((fr, idx) =>
        idx === fi ? { ...fr, stepIndex: si } : fr
      );
      return {
        ...session,
        frames: nextFrames,
        activeFrameIndex: fi,
        previewBranchEdgeId: null,
        status: "paused",
      };
    }
    cursor += f.steps.length;
  }
  return session;
}

/** Sets the hover-preview ghost branch edge ID (for illuminating candidate paths before clicking). */
export function setPreviewBranch(
  session: JourneySession,
  edgeId: string | null
): JourneySession {
  if (session.previewBranchEdgeId === edgeId) return session;
  return { ...session, previewBranchEdgeId: edgeId };
}

/** Resolves the ghost branch preview edge and target node on the active frame. */
export function getPreviewBranchHighlight(
  session: JourneySession
): BranchPreviewHighlight | null {
  if (!session.previewBranchEdgeId) return null;
  const frame = getActiveFrame(session);
  if (!frame) return null;
  const edge = frame.edges.find((e) => e.id === session.previewBranchEdgeId);
  if (!edge) return null;
  const target = frame.nodes.find((n) => n.id === edge.to);
  return {
    edgeId: edge.id,
    sourceId: edge.from,
    targetId: edge.to,
    targetLabel: target?.label ?? edge.to,
  };
}

/** Switches the session's auto-resolve mode and optionally resets playback cleanly. */
export function setAutoResolveMode(
  session: JourneySession,
  mode: JourneyAutoResolveMode
): JourneySession {
  return { ...session, autoResolveMode: mode };
}

/**
 * Computes end-to-end Journey findings across all frames:
 * trust-zone crossings, bindings touched (and specifically downstream of modified code),
 * guards evaluated, untested branches, modification counts, and per-step data deltas.
 */
export function computeJourneyFindings(session: JourneySession): JourneyFindingsSummary {
  const zonesCrossed: string[] = [];
  const bindingsTouched: string[] = [];
  const downstreamBindingsAfterEdit: string[] = [];
  const stepFindings: Record<string, JourneyStepFinding> = {};

  let guardsEvaluated = 0;
  let untestedBranchCount = 0;
  let modifiedStepCount = 0;
  let totalAddedLines = 0;
  let totalRemovedLines = 0;
  let firstModifiedTimelineIndex: number | null = null;
  let sawModified = false;
  let runningState: Record<string, unknown> = session.sampleInputs
    ? { ...session.sampleInputs }
    : {};
  let terminalOutcome: "completed" | "error" | "in-progress" = "in-progress";
  let terminalLabel = "";
  let timelineIdx = 0;

  for (const frame of session.frames) {
    const nodeMap = new Map(frame.nodes.map((n) => [n.id, n]));
    for (const step of frame.steps) {
      const n = nodeMap.get(step.nodeId);
      if (step.zoneLabel && zonesCrossed[zonesCrossed.length - 1] !== step.zoneLabel) {
        zonesCrossed.push(step.zoneLabel);
      }
      const isModified = Boolean(n?.diffState);
      if (isModified) {
        modifiedStepCount++;
        sawModified = true;
        totalAddedLines += n?.diffAdded ?? 0;
        totalRemovedLines += n?.diffRemoved ?? 0;
        if (firstModifiedTimelineIndex === null) {
          firstModifiedTimelineIndex = timelineIdx;
        }
      }
      for (const b of n?.bindings ?? []) {
        if (!bindingsTouched.includes(b)) bindingsTouched.push(b);
        if (sawModified && !downstreamBindingsAfterEdit.includes(b)) {
          downstreamBindingsAfterEdit.push(b);
        }
      }
      if (step.branchOptions.length > 1) {
        untestedBranchCount += Math.max(0, step.branchOptions.length - 1);
      }

      let deltaSummary = step.caption;
      let confidence: JourneyStepFinding["confidence"] = undefined;
      if (step.role === "decision") {
        guardsEvaluated++;
        const cond = n?.conditionExpr || step.subtitle || step.label;
        if (session.sampleInputs) {
          const ev = evaluateConditionWithConfidence(cond, runningState);
          if (ev.confident) {
            deltaSummary = `Evaluated (${cond}) → ${ev.matched ? "YES" : "NO"} via ${ev.matchedKeys.join(", ")}`;
            confidence = "inputs";
          } else {
            deltaSummary = `Guard (${cond}) checked internal state — continued ${session.autoResolveMode === "error-paths" ? "error path" : "happy path"}`;
            confidence = session.autoResolveMode === "error-paths" ? "error-audit" : "default-happy";
          }
        } else {
          deltaSummary = `Guard (${cond})`;
          confidence = session.branchChoices[step.nodeId] ? "manual" : "default-happy";
        }
      } else if (step.role === "trigger") {
        const keys = Object.keys(runningState);
        deltaSummary =
          keys.length > 0
            ? `Initialized inputs: ${keys.slice(0, 4).join(", ")}`
            : `Entered ${step.label}`;
      } else if (step.role === "error") {
        runningState = { ...runningState, _outcome: "error", _error: step.label };
        deltaSummary = `Halted with error: ${step.label}`;
        terminalOutcome = "error";
        terminalLabel = step.label;
      } else if (step.role === "output") {
        runningState = { ...runningState, _outcome: "completed", _output: step.label };
        deltaSummary = `Returned: ${step.label}`;
        terminalOutcome = "completed";
        terminalLabel = step.label;
      } else if (isModified) {
        const added = n?.diffAdded ?? 0;
        const removed = n?.diffRemoved ?? 0;
        deltaSummary = `Modified code (+${added} / -${removed}) · ${n?.transformHint || step.subtitle || step.label}`;
        confidence = "target-modified";
      } else if (n?.bindings && n.bindings.length > 0) {
        runningState = { ...runningState, _lastBinding: n.bindings[0] };
        deltaSummary = `Touched ${n.bindings.join(", ")}`;
      }

      stepFindings[step.nodeId] = {
        nodeId: step.nodeId,
        label: step.label,
        deltaSummary,
        stateSnapshot: { ...runningState },
        isModified,
        confidence,
      };
      timelineIdx++;
    }
  }

  return {
    zonesCrossed,
    bindingsTouched,
    downstreamBindingsAfterEdit,
    guardsEvaluated,
    untestedBranchCount,
    modifiedStepCount,
    totalAddedLines,
    totalRemovedLines,
    firstModifiedTimelineIndex,
    terminalOutcome,
    terminalLabel,
    stepFindings,
  };
}

/** Serializes the current Journey session into a portable `.dcosmos/journeys/<slug>.md` document. */
export function serializeJourneyToMarkdown(
  session: JourneySession,
  extraNotes = ""
): string {
  const { items } = getJourneyTimeline(session);
  const slug = session.id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "journey";
  const firstFrame = session.frames[0];
  const lines: string[] = [
    "---",
    `id: ${slug}`,
    `title: ${JSON.stringify(session.title)}`,
  ];
  if (firstFrame?.elementName) {
    lines.push(`entryRepo: ${JSON.stringify(firstFrame.elementName)}`);
  }
  if (firstFrame?.handlerId) {
    lines.push(`entryHandler: ${JSON.stringify(firstFrame.handlerId)}`);
  }
  lines.push("steps:");
  for (const item of items) {
    lines.push(`  - depth: ${item.depth}`);
    lines.push(`    node: ${JSON.stringify(item.nodeId)}`);
    if (item.viaEdgeLabel) {
      lines.push(`    via: ${JSON.stringify(item.viaEdgeLabel)}`);
    }
    if (item.handlerId) {
      lines.push(`    handler: ${JSON.stringify(item.handlerId)}`);
    }
    lines.push(`    note: ${JSON.stringify(item.caption)}`);
  }
  lines.push("---", "");
  if (extraNotes.trim()) {
    lines.push(extraNotes.trim(), "");
  } else {
    lines.push(`Saved request journey: **${session.title}**.`, "");
  }
  return lines.join("\n");
}
