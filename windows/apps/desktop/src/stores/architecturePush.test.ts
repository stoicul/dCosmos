import { beforeEach, describe, expect, it, vi } from "vitest";
import { dcosmosBridge, DEFAULT_SETTINGS } from "../bridge/dcosmosBridge";
import type { ArchitecturePushStatus, WorkspaceEntry } from "../bridge/types";
import { pushedProjectNames, useAppStore } from "./appStore";

const pushed = (key: string): ArchitecturePushStatus => ({
  key,
  projects: [
    { repoPath: "/w/api", name: "api", branch: "main", newCommits: 2, changedFiles: 3, notPulled: 0 },
  ],
});
const none: ArchitecturePushStatus = { key: "", projects: [] };

describe("system architecture updates after a push", () => {
  const status = vi.spyOn(dcosmosBridge, "getArchitecturePushStatus");
  const update = vi.spyOn(dcosmosBridge, "updateArchitectureWithCli");
  const check = () => useAppStore.getState().checkArchitecturePush();

  beforeEach(() => {
    status.mockReset();
    update.mockReset().mockResolvedValue(true);
    useAppStore.setState({
      settings: { ...DEFAULT_SETTINGS, aiProvider: "agy" },
      workspaces: [{ path: "/w/api", name: "api" } as WorkspaceEntry],
      activeRepo: "/w/api",
      activeAiTask: null,
      architecturePush: null,
      localAiClis: null,
    });
  });

  it("updates by itself by default and tells open views to read the diagram again", async () => {
    status.mockResolvedValueOnce(pushed("auto")).mockResolvedValue(none);
    const before = useAppStore.getState().architectureRevision;
    await check();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0].slice(0, 1).concat(update.mock.calls[0].slice(2))).toEqual([["/w/api"], "agy", null, false]);
    const st = useAppStore.getState();
    expect(st.architectureRevision).toBe(before + 1);
    expect(st.activeAiTask?.status).toBe("succeeded");
    expect(st.architecturePush?.key).toBe("");
  });

  it("only shows the push when automatic updates are off, until the user starts one", async () => {
    useAppStore.setState((s) => ({ settings: { ...s.settings, autoUpdateArchitecture: false } }));
    status.mockResolvedValue(pushed("manual"));
    await check();
    expect(update).not.toHaveBeenCalled();
    expect(useAppStore.getState().architecturePush?.key).toBe("manual");
    await useAppStore.getState().updateArchitecture();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a failed update for the same push", async () => {
    status.mockResolvedValue(pushed("failing"));
    update.mockRejectedValue("no quota");
    await check();
    await check();
    expect(update).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeAiTask?.error).toContain("no quota");
    status.mockResolvedValue(pushed("next push"));
    await check();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("waits while another AI task runs", async () => {
    status.mockResolvedValue(pushed("busy"));
    useAppStore.getState().beginAiTask({ action: "Explaining", provider: "agy" });
    await check();
    expect(update).not.toHaveBeenCalled();
    useAppStore.getState().finishAiTask();
    await check();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("names the pushed projects", () => {
    const p = pushed("k").projects[0];
    expect(pushedProjectNames({ key: "k", projects: [p, { ...p, name: "web", newCommits: 0 }] })).toBe("api");
    expect(pushedProjectNames({ key: "k", projects: ["a", "b", "c", "d"].map((name) => ({ ...p, name })) })).toBe("a, b and 2 more");
  });
});
