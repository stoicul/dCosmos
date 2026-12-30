import { describe, expect, it } from "vitest";
import type { ImpactedJourneySummary } from "../../bridge/types";
import {
  bestPathFor,
  downstreamOf,
  filesOffPaths,
  listCodePaths,
  markLogicChanges,
  markSystemChanges,
} from "./codePaths";

const n = (...ids: string[]) =>
  ids.map((id) => ({ id, label: id, role: id.startsWith("err") ? "error" : "step" }));
const e = (...pairs: string[]) =>
  pairs.map((p) => {
    const [from, to] = p.split(">");
    return { id: p, from, to };
  });
const routes = (paths: ReturnType<typeof listCodePaths>) => paths.map((p) => p.nodeIds.join(" "));

const impact = (over: Partial<ImpactedJourneySummary> = {}): ImpactedJourneySummary => ({
  id: "i",
  title: "shop › fetch",
  diffScope: "wip",
  repoPath: "D:\\work\\shop",
  elementName: "shop",
  handlerId: "src/index.ts::fetch::4",
  handlerName: "fetch",
  triggerKind: "http",
  filePath: "src/index.ts",
  zone: "edge",
  changedFiles: ["src/index.ts"],
  totalAdded: 3,
  totalRemoved: 0,
  modifiedNodes: [
    {
      nodeId: "s2",
      nodeLabel: "check",
      role: "decision",
      state: "added",
      addedLines: 3,
      removedLines: 0,
      patchSnippet: "+if (x)",
      attribution: "direct",
    },
  ],
  precomputedBranchChoices: {},
  downstreamBindingsAfterEdit: [],
  scenarioVariant: null,
  ...over,
});

describe("listCodePaths", () => {
  it("shows the normal route first and every branch once", () => {
    const paths = listCodePaths(n("a", "err1", "b", "c"), e("a>err1", "a>b", "b>c"));
    expect(routes(paths)).toEqual(["a b c", "a err1"]);
  });

  it("covers every edge without listing every combination of branches", () => {
    const ids = ["s0"];
    const pairs: string[] = [];
    for (let i = 0; i < 12; i++) {
      ids.push(`l${i}`, `r${i}`, `s${i + 1}`);
      pairs.push(`s${i}>l${i}`, `s${i}>r${i}`, `l${i}>s${i + 1}`, `r${i}>s${i + 1}`);
    }
    const paths = listCodePaths(n(...ids), e(...pairs));
    expect(new Set(paths.flatMap((p) => p.edgeIds)).size).toBe(pairs.length);
    expect(paths.length).toBeLessThanOrEqual(13);
  });

  it("ends a path where it loops and says where it returns", () => {
    const [path] = listCodePaths(n("a", "b", "c"), e("a>b", "b>c", "c>b"));
    expect(path.nodeIds).toEqual(["a", "b", "c"]);
    expect(path.loopsTo).toBe("b");
  });

  it("still lists closed loops that have no entry point", () => {
    expect(listCodePaths(n("a", "b", "x", "y"), e("a>b", "x>y", "y>x")).length).toBe(2);
  });

  it("keeps only paths through the chosen step, from every entry", () => {
    const g = [n("web", "app", "api", "db", "log"), e("web>api", "app>api", "api>db", "web>log")] as const;
    const paths = listCodePaths(g[0], g[1], { through: "api" });
    expect(routes(paths)).toEqual(["web api db", "app api db"]);
    expect(routes(listCodePaths(g[0], g[1], { through: "db" }))).toEqual(["web api db", "app api db"]);
  });

  it("returns nothing for an unconnected or unknown step", () => {
    expect(listCodePaths(n("a", "b"), [])).toEqual([]);
    expect(listCodePaths(n("a", "b"), e("a>b"), { through: "zzz" })).toEqual([]);
  });

  it("picks the path that visits the most changed steps", () => {
    const paths = listCodePaths(n("a", "b", "c", "d"), e("a>b", "b>c", "a>d"));
    expect(bestPathFor(paths, ["b", "c"])!.nodeIds).toEqual(["a", "b", "c"]);
    expect(bestPathFor(paths, ["zzz"])).toBeNull();
  });
});

describe("change marks", () => {
  it("excludes the changed steps from what runs after them, even in a loop", () => {
    expect(Array.from(downstreamOf(["b"], e("a>b", "b>c", "c>b", "c>d")))).toEqual(["c", "d"]);
  });

  const files = (...paths: string[]) => paths.map((path) => ({ path, added: 1, removed: 0 }));

  it("gives files to the card with the deepest matching folder", () => {
    const marks = markSystemChanges(
      [
        { id: "ui", repoPath: "D:\\work\\mono", boundPath: "mono/apps/web" },
        { id: "core", repoPath: "D:\\work\\mono", boundPath: "mono/apps" },
        { id: "other", repoPath: "D:\\work\\other" },
      ],
      [{ repoPath: "D:/work/mono", files: files("apps/web/a.ts", "apps/website/b.ts", "README.md") }]
    );
    expect(marks.get("ui")!.badge).toBe("1 file");
    expect(marks.get("core")!.badge).toBe("1 file");
    expect(marks.has("other")).toBe(false);
  });

  it("says so when several cards share a repository and the match is not exact", () => {
    const marks = markSystemChanges(
      [
        { id: "a", repoPath: "/w/mono" },
        { id: "b", repoPath: "/w/mono" },
      ],
      [{ repoPath: "/w/mono", files: files("x.ts") }]
    );
    expect(marks.get("a")!.badge).toBe("1 in repo");
  });

  it("marks the steps of one handler only", () => {
    const marks = markLogicChanges([impact()], "d:/work/shop", "src/index.ts::fetch::4");
    expect(marks.get("s2")).toMatchObject({ state: "added", badge: "+3 −0", patch: "+if (x)" });
    expect(markLogicChanges([impact()], "d:/work/shop", "other").size).toBe(0);
  });

  it("lists changed files that no code path accounts for", () => {
    const off = filesOffPaths(
      [{ repoPath: "D:/work/shop", files: files("src/index.ts", "README.md") }],
      [impact()]
    );
    expect(off.map((f) => f.path)).toEqual(["README.md"]);
  });
});
