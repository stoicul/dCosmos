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

    const first = st.graph!.nodes[0];
    await useAppStore.getState().pinNodePosition(first.id, 300, 240);
    const updated = useAppStore.getState().graph!.nodes.find((n) => n.id === first.id)!;
    expect(updated.pinned).toBe(true);
    expect(updated.x).toBe(300);
    expect(updated.y).toBe(240);
  });

  it("toggles Zen Zoom and modals", () => {
    useAppStore.getState().toggleZenZoom();
    expect(useAppStore.getState().zenZoom).toBe(true);
    useAppStore.getState().toggleZenZoom();
    expect(useAppStore.getState().zenZoom).toBe(false);
  });
});
