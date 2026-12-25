import { describe, expect, it } from "vitest";
import { orbitLensForZoom, useAppStore } from "./appStore";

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
});
