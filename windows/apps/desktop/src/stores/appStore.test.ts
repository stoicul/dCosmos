import { describe, expect, it } from "vitest";
import { computeBlastRadius } from "../features/canvas/BlueprintCanvas";
import { orbitLensForZoom, getActiveWorkspaceProjects, useAppStore } from "./appStore";

describe("dCosmos appStore & semantic zoom", () => {
  it("maps zoom thresholds to C4 semantic zoom orbits", () => {
    expect(orbitLensForZoom(0.3)).toBe("c4Context");
    expect(orbitLensForZoom(0.75)).toBe("c4Container");
    expect(orbitLensForZoom(1.2)).toBe("c4Component");
    expect(orbitLensForZoom(2.1)).toBe("c4Code");
  });

  it("opens mock workspace and pins node position cleanly", async () => {
    await useAppStore.getState().openRepo("D:\\development\\dCosmos", "c4Container");
    const st = useAppStore.getState();
    expect(st.graph).not.toBeNull();
    expect(st.graph!.nodes.length).toBeGreaterThan(0);
    expect(st.settings.recentRepos).toContain("D:\\development\\dCosmos");

    const first = st.graph!.nodes[0];
    await useAppStore.getState().pinNodePosition(first.id, 300, 240);
    const updated = useAppStore.getState().graph!.nodes.find((n) => n.id === first.id)!;
    expect(updated.pinned).toBe(true);
    expect(updated.x).toBe(300);
    expect(updated.y).toBe(240);
  });

  it("manages Add Project modal, workspace roots, and new project creation", async () => {
    useAppStore.getState().openAddProjectModal("create");
    expect(useAppStore.getState().addProjectOpen).toBe(true);
    expect(useAppStore.getState().addProjectInitialTab).toBe("create");

    await useAppStore.getState().addWorkspaceRoot("D:\\development");
    expect(useAppStore.getState().settings.workspaceRoots).toContain("D:\\development");

    const created = await useAppStore
      .getState()
      .createNewProject("D:\\development", "demo-docs", "astro-starlight", true);
    expect(created).toBe("D:\\development\\demo-docs");
    expect(useAppStore.getState().addProjectOpen).toBe(false);
    expect(useAppStore.getState().activeRepo).toBe("D:\\development\\demo-docs");
    expect(useAppStore.getState().settings.recentRepos).toContain("D:\\development\\demo-docs");

    await useAppStore.getState().removeWorkspaceRoot("D:\\development");
    expect(useAppStore.getState().settings.workspaceRoots).not.toContain("D:\\development");
  });

  it("toggles Zen Zoom and modals", () => {
    useAppStore.getState().toggleZenZoom();
    expect(useAppStore.getState().zenZoom).toBe(true);
    useAppStore.getState().toggleZenZoom();
    expect(useAppStore.getState().zenZoom).toBe(false);
  });

  it("toggles seasonal ambient effect independently of color theme and handles per-project overrides", async () => {
    await useAppStore.getState().updateSettings({ themeId: "tokyo-night", accentColor: "#7aa2f7" });
    await useAppStore.getState().applyAmbientMode("snowfall");
    let s = useAppStore.getState().settings;
    expect(s.ambientEffect).toBe("snowfall");
    expect(s.themeId).toBe("tokyo-night");
    expect(s.accentColor).toBe("#7aa2f7");

    await useAppStore.getState().applyAmbientMode("none");
    s = useAppStore.getState().settings;
    expect(s.ambientEffect).toBe("none");
    expect(s.themeId).toBe("tokyo-night");

    await useAppStore.getState().setProjectAppearance("D:\\development\\dCosmos", {
      themeId: "dracula",
      surfaceOpacity: 0.72,
      ambientEffect: "snowfall",
    });
    expect(
      useAppStore.getState().settings.projectAppearances["d:/development/dcosmos"]
    ).toEqual({
      themeId: "dracula",
      surfaceOpacity: 0.72,
      ambientEffect: "snowfall",
    });

    await useAppStore.getState().setProjectAppearance("D:\\development\\dCosmos", null);
    expect(
      useAppStore.getState().settings.projectAppearances["d:/development/dcosmos"]
    ).toBeUndefined();
  });

  it("manages independent in-app split canvas panes", async () => {
    await useAppStore.getState().openRepo("D:\\development\\dCosmos", "c4Container");
    await useAppStore.getState().addSplitPane();
    let panes = useAppStore.getState().extraPanes;
    expect(panes.length).toBe(1);
    expect(panes[0].lens).toBe("c4Container");
    expect(panes[0].graph).not.toBeNull();

    const id = panes[0].id;
    await useAppStore.getState().setSplitPaneLens(id, "entityRelation");
    panes = useAppStore.getState().extraPanes;
    expect(panes[0].lens).toBe("entityRelation");

    useAppStore.getState().setFullscreenPaneId(id);
    expect(useAppStore.getState().fullscreenPaneId).toBe(id);

    useAppStore.getState().closeSplitPane(id);
    expect(useAppStore.getState().extraPanes.length).toBe(0);
    expect(useAppStore.getState().fullscreenPaneId).toBeNull();
  });

  it("computes upstream and downstream blast radius around selected node", async () => {
    await useAppStore.getState().openRepo("D:\\development\\dCosmos", "c4Container");
    const graph = useAppStore.getState().graph!;
    expect(computeBlastRadius(graph, "extract", false).active).toBe(false);
    const res = computeBlastRadius(graph, "extract", true);
    expect(res.active).toBe(true);
    expect(res.seedIds.has("extract")).toBe(true);
    expect(res.upstreamIds.has("ui")).toBe(true);
    expect(res.downstreamIds.has("cache")).toBe(true);
    expect(res.impactedEdgeIds.has("ui->extract:ipc")).toBe(true);
    expect(res.impactedEdgeIds.has("extract->cache:readsWrites")).toBe(true);
  });

  it("creates named workspaces and scopes project list", async () => {
    await useAppStore.getState().rescanWorkspaces();
    const wsId = await useAppStore
      .getState()
      .createWorkspaceGroup("Cosmos Suite", ["D:\\development\\dCosmos"]);
    const st = useAppStore.getState();
    expect(st.settings.activeWorkspaceId).toBe(wsId);
    const scoped = getActiveWorkspaceProjects(st.workspaces, st.settings);
    expect(scoped.length).toBe(1);
    expect(scoped[0].name).toBe("dCosmos");

    await useAppStore.getState().toggleProjectInWorkspace(wsId, "D:\\development\\dCosmos");
    expect(getActiveWorkspaceProjects(useAppStore.getState().workspaces, useAppStore.getState().settings).length).toBe(0);

    await useAppStore.getState().deleteWorkspaceGroup(wsId);
    expect(useAppStore.getState().settings.activeWorkspaceId).toBeNull();
  });
});
