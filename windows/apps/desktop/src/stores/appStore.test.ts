import { describe, expect, it } from "vitest";
import { computeBlastRadius } from "../features/canvas/BlueprintCanvas";
import {
  orbitLensForZoom,
  getActiveWorkspaceProjects,
  resolveDocsRepoConfig,
  useAppStore,
} from "./appStore";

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

    const ws2 = await useAppStore.getState().createWorkspaceGroup("Backend", []);
    await useAppStore.getState().moveProjectToWorkspace(wsId, ws2, "D:\\development\\dCosmos");
    expect(
      useAppStore.getState().settings.workspaceGroups.find((g) => g.id === ws2)?.projectPaths
    ).toContain("D:\\development\\dCosmos");

    await useAppStore.getState().removeProjectFromWorkspace(ws2, "D:\\development\\dCosmos");
    expect(
      useAppStore.getState().settings.workspaceGroups.find((g) => g.id === ws2)?.projectPaths.length
    ).toBe(0);

    await useAppStore.getState().deleteWorkspaceGroup(ws2);
    await useAppStore.getState().deleteWorkspaceGroup(wsId);
    expect(useAppStore.getState().settings.activeWorkspaceId).toBeNull();
  });

  it("adds existing and newly created projects into the active named workspace", async () => {
    const wsId = await useAppStore.getState().createWorkspaceGroup("Alpha", []);
    expect(useAppStore.getState().settings.activeWorkspaceId).toBe(wsId);

    await useAppStore.getState().addExistingProject("D:\\development\\dCosmos");
    let group = useAppStore.getState().settings.workspaceGroups.find((g) => g.id === wsId)!;
    expect(group.projectPaths).toContain("D:\\development\\dCosmos");

    const created = await useAppStore
      .getState()
      .createNewProject("D:\\development", "alpha-service", "markdown-docs", true);
    expect(created).toBe("D:\\development\\alpha-service");
    group = useAppStore.getState().settings.workspaceGroups.find((g) => g.id === wsId)!;
    expect(group.projectPaths).toContain("D:\\development\\alpha-service");

    await useAppStore.getState().deleteWorkspaceGroup(wsId);
  });

  it("promotes monorepo subprojects into a named workspace", async () => {
    const subPaths = [
      "D:\\development\\familyOS\\backend",
      "D:\\development\\familyOS\\admin",
      "D:\\development\\familyOS\\frontend\\web",
    ];
    const wsId = await useAppStore.getState().openMonorepoAsWorkspace("familyOS", subPaths);
    const st = useAppStore.getState();
    expect(st.settings.activeWorkspaceId).toBe(wsId);
    const scoped = getActiveWorkspaceProjects(st.workspaces, st.settings);
    expect(scoped.length).toBe(3);
    expect(scoped.map((w) => w.name)).toEqual(expect.arrayContaining(["backend", "admin", "web"]));

    await useAppStore.getState().deleteWorkspaceGroup(wsId);
  });

  it("defaults to system surface and supports preserveSurface when opening a repo", async () => {
    useAppStore.setState({ workspaceSurface: "system" });
    await useAppStore
      .getState()
      .openRepo("D:\\development\\dCosmos", "c4Container", undefined, { preserveSurface: true });
    expect(useAppStore.getState().workspaceSurface).toBe("system");

    await useAppStore.getState().setLens("c4Container");
    expect(useAppStore.getState().workspaceSurface).toBe("project");

    useAppStore.getState().setWorkspaceSurface("system");
    expect(useAppStore.getState().workspaceSurface).toBe("system");

    useAppStore.getState().setSystemDrillStack([
      { kind: "system", label: "System" },
      {
        kind: "internals",
        label: "cloudflare-email-worker",
        repoPath: "D:\\development\\dCosmos",
        elementName: "cloudflare-email-worker",
        scopePath: null,
      },
    ]);
    await useAppStore.getState().setLens("c4Container");
    expect(useAppStore.getState().workspaceSurface).toBe("project");
    expect(useAppStore.getState().systemDrillStack.length).toBe(2);

    useAppStore.getState().setWorkspaceSurface("system");
    expect(useAppStore.getState().systemDrillStack.length).toBe(2);

    useAppStore.getState().resetSystemToTop();
    expect(useAppStore.getState().workspaceSurface).toBe("system");
    expect(useAppStore.getState().systemDrillStack.length).toBe(1);
  });

  it("goes back through documents and keeps reading when another project is chosen", async () => {
    const st = () => useAppStore.getState();
    await st().openRepo("D:\\development\\dCosmos", "c4Container");
    await st().openDocumentation("README.md");
    await st().openDocumentation("docs/a.md");
    expect(st().workspaceSurface).toBe("docs");

    await st().setLens("sequence");
    expect(st().workspaceSurface).toBe("project");
    await st().goBack();
    expect([st().workspaceSurface, Object.values(st().documentationPaths)]).toEqual(["docs", ["docs/a.md"]]);
    await st().goBack();
    expect(Object.values(st().documentationPaths)).toEqual(["README.md"]);

    await st().openRepo("D:\\development\\other");
    expect([st().workspaceSurface, st().activeRepo]).toEqual(["docs", "D:\\development\\other"]);
    await st().goBack();
    expect([st().workspaceSurface, st().activeRepo]).toEqual(["docs", "D:\\development\\dCosmos"]);
  });

  it("keeps the Cloud page when another project is chosen, and returns to it", async () => {
    const st = useAppStore.getState;
    await st().openRepo("D:\\development\\dCosmos", "c4Container");
    await st().openCloud();
    await st().openRepo("D:\\development\\other");
    expect([st().workspaceSurface, st().activeRepo]).toEqual(["cloud", "D:\\development\\other"]);
    await st().setLens("c4Container");
    expect(st().workspaceSurface).toBe("project");
    await st().goBack();
    expect([st().workspaceSurface, st().activeRepo]).toEqual(["cloud", "D:\\development\\other"]);
    await st().goBack();
    expect([st().workspaceSurface, st().activeRepo]).toEqual(["cloud", "D:\\development\\dCosmos"]);
  });

  it("tracks software update check and available release state", async () => {
    await useAppStore.getState().checkForUpdates(true);
    expect(useAppStore.getState().updateStatus.state).toBe("upToDate");

    useAppStore.getState().setUpdateStatus({
      state: "available",
      release: {
        version: "0.4.0",
        tagName: "v0.4.0",
        releaseNotes: "Visual upgrades",
        htmlUrl: "https://github.com/stoicul/dCosmos/releases/tag/v0.4.0",
        assetName: "dcosmos-desktop.exe",
        downloadUrl: "https://example.com/dcosmos-desktop.exe",
        assetSize: 1024,
      },
    });
    expect(useAppStore.getState().updateStatus.state).toBe("available");
  });

  it("configures docs storage in an existing host repo or a separate dedicated docs project", async () => {
    const wsId = await useAppStore
      .getState()
      .createWorkspaceGroup("MultiProj", [
        "D:\\development\\familyOS\\backend",
        "D:\\development\\familyOS\\admin",
      ]);

    // Default is dCosmos app storage when not pinned
    let resolved = resolveDocsRepoConfig(
      useAppStore.getState().settings,
      useAppStore.getState().workspaces,
      "D:\\development\\familyOS\\admin",
      "C:\\Users\\dev\\AppData\\Roaming\\dCosmos\\docs"
    );
    expect(resolved.mode).toBe("dcosmos");
    expect(resolved.isDefaultDcosmos).toBe(true);
    expect(resolved.docsRepoPath).toContain("dCosmos\\docs\\workspace-multiproj-");

    // Per-repo override takes precedence over workspace/global default
    await useAppStore.getState().setProjectDocsStorage("D:\\development\\familyOS\\admin", {
      docsStorageMode: "existingRepo",
      docsRepoPath: "D:\\development\\familyOS\\admin",
    });
    resolved = resolveDocsRepoConfig(
      useAppStore.getState().settings,
      useAppStore.getState().workspaces,
      "D:\\development\\familyOS\\admin",
      "C:\\Users\\dev\\AppData\\Roaming\\dCosmos\\docs"
    );
    expect(resolved.mode).toBe("existingRepo");
    expect(resolved.scope).toBe("project");
    expect(resolved.docsRepoPath).toBe("D:\\development\\familyOS\\admin");

    // Clear per-repo override
    await useAppStore.getState().setProjectDocsStorage("D:\\development\\familyOS\\admin", null);

    // Pin to an existing project repository in the multi-project workspace
    await useAppStore.getState().setDocsStorageConfig({
      docsStorageMode: "existingRepo",
      docsRepoPath: "D:\\development\\familyOS\\backend",
    });
    resolved = resolveDocsRepoConfig(
      useAppStore.getState().settings,
      useAppStore.getState().workspaces,
      "D:\\development\\familyOS\\admin"
    );
    expect(resolved.isPinned).toBe(true);
    expect(resolved.docsRepoPath).toBe("D:\\development\\familyOS\\backend");

    // Switch to a separate dedicated docs project
    const createdDocs = await useAppStore
      .getState()
      .createSeparateDocsRepo("D:\\development", "familyos-docs", "markdown-docs");
    expect(createdDocs).toBe("D:\\development\\familyos-docs");
    resolved = resolveDocsRepoConfig(
      useAppStore.getState().settings,
      useAppStore.getState().workspaces,
      "D:\\development\\familyOS\\admin"
    );
    expect(resolved.mode).toBe("separateRepo");
    expect(resolved.isPinned).toBe(true);
    expect(resolved.docsRepoPath).toBe("D:\\development\\familyos-docs");

    // Switching to another workspace group must not leak the previous workspace's activeRepo into docsRepoPath
    const famRepo = resolveDocsRepoConfig(
      {
        ...useAppStore.getState().settings,
        docsStorageMode: "existingRepo",
        docsRepoPath: null,
        workspaceGroups: [
          {
            id: "ws-fam",
            name: "familyOS",
            projectPaths: ["D:\\development\\familyOS\\backend"],
          },
        ],
        activeWorkspaceId: "ws-fam",
      },
      useAppStore.getState().workspaces,
      "D:\\development\\dCosmos"
    );
    expect(famRepo.docsRepoPath).toBe("D:\\development\\familyOS\\backend");

    // Projects that are folders of one repository share the diagram at its root
    const monorepo = (roots: string[]) =>
      resolveDocsRepoConfig(
        {
          ...useAppStore.getState().settings,
          docsStorageMode: "existingRepo",
          docsRepoPath: null,
          workspaceGroups: [{ id: "ws-fam", name: "familyOS", projectPaths: ["D:\\f\\admin", "D:\\f\\frontend/web"] }],
          activeWorkspaceId: "ws-fam",
        },
        ["D:\\f\\admin", "D:\\f\\frontend\\web"].map((path, i) => ({
          ...useAppStore.getState().workspaces[0],
          path,
          repoRoot: roots[i],
        })),
        "D:\\f\\admin"
      ).docsRepoPath;
    expect(monorepo(["D:\\f", "D:\\f"])).toBe("D:\\f");
    expect(monorepo(["D:\\f\\admin", "D:\\f\\frontend\\web"])).toBe("D:\\f\\admin");

    await useAppStore.getState().deleteWorkspaceGroup(wsId);
  });
});
