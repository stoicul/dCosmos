/** Finds the document or image that a link in a document points at. */
import type { LibraryEntry } from "../../bridge/types";

export type LinkTarget =
  | { kind: "anchor"; id: string }
  | { kind: "web"; url: string }
  | { kind: "doc"; relPath: string; anchor: string | null }
  | { kind: "missing"; path: string };

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Joins and resolves `..`. Returns null when the path leaves the project. */
export function joinPath(dir: string, path: string): string | null {
  const out: string[] = [];
  for (const part of `${dir}/${path}`.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

export const dirOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));

const INDEX = /(^|\/)(index|readme|_index)$/;
/** A path without extension, number prefixes and index name: what a site uses as the address of a page. */
function routeOf(path: string): string {
  return path
    .toLowerCase()
    .replace(/\.[a-z]+$/, "")
    .replace(INDEX, "")
    .split("/")
    .map((s) => s.replace(/^\d+[-_.]\s*/, ""))
    .join("/");
}

export class DocIndex {
  private readonly byPath = new Map<string, string>();
  private readonly byRoute = new Map<string, string>();

  constructor(entries: LibraryEntry[]) {
    for (const e of entries) {
      this.byPath.set(e.relPath.toLowerCase(), e.relPath);
      const route = routeOf(e.relPath);
      // Of `README.md` and `index.md` in one folder, the index is the page of the folder.
      if (!this.byRoute.has(route) || /(^|\/)index\.[a-z]+$/i.test(e.relPath)) this.byRoute.set(route, e.relPath);
    }
  }

  private find(path: string): string | null {
    return this.byPath.get(path.toLowerCase()) ?? this.byRoute.get(routeOf(path)) ?? null;
  }

  resolve(from: string, href: string): LinkTarget {
    const link = href.trim();
    if (link.startsWith("#")) return { kind: "anchor", id: safeDecode(link.slice(1)) };
    if (/^(https?:|mailto:)/i.test(link)) return { kind: "web", url: link };
    if (link.startsWith("//")) return { kind: "web", url: `https:${link}` };
    const [, rawPath = "", hash] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/.exec(link) ?? [];
    const path = safeDecode(rawPath);
    const anchor = hash ? safeDecode(hash) : null;
    if (/^[a-z][\w+.-]*:/i.test(path)) return { kind: "missing", path };
    const doc = (relPath: string): LinkTarget => ({ kind: "doc", relPath, anchor });

    if (path.startsWith("/")) {
      // The address of a page on the site. Its folder is not in the address, so look at the end of the path,
      // from the folder of this document outwards.
      const route = routeOf(path.replace(/^\/+|\/+$/g, ""));
      for (let dir: string | null = dirOf(from); dir !== null; dir = dir ? dirOf(dir) : null) {
        const hit = this.byRoute.get(routeOf([dir, route].filter(Boolean).join("/")));
        if (hit) return doc(hit);
      }
      if (route) {
        const ends = [...this.byRoute].filter(([r]) => r.endsWith(`/${route}`)).sort((a, b) => a[0].length - b[0].length);
        if (ends[0]) return doc(ends[0][1]);
      }
      return { kind: "missing", path };
    }

    const dir = dirOf(from);
    // Sites give every page a folder of its own, so `../x` can start one level deeper than the file.
    const isIndex = INDEX.test(from.toLowerCase().replace(/\.[a-z]+$/, ""));
    const bases = isIndex ? [dir] : [dir, `${dir}/page`];
    for (const base of bases) {
      const target = joinPath(base, path);
      const hit = target === null ? null : this.find(target);
      if (hit) return doc(hit);
    }
    // `[[Some page]]` names a page anywhere in the project.
    const name = routeOf(path.replace(/\s+/g, "-"));
    if (!path.includes("/") && name) {
      const same = [...this.byRoute].find(([r]) => r === name || r.endsWith(`/${name}`) || r.replace(/\s+/g, "-").endsWith(`/${name}`));
      if (same) return doc(same[1]);
    }
    return { kind: "missing", path };
  }
}

/** Places where an image can be, best first. */
export function imageCandidates(from: string, src: string): string[] {
  const path = safeDecode(src.replace(/[?#].*$/, ""));
  const out: string[] = [];
  const add = (p: string | null) => {
    if (p && !out.includes(p)) out.push(p);
  };
  const local = path.replace(/^(@|~)\//, "src/");
  if (!path.startsWith("/")) add(joinPath(dirOf(from), local));
  for (let dir: string | null = dirOf(from); dir !== null; dir = dir ? dirOf(dir) : null) {
    for (const root of ["", "public", "static", "assets", "images"]) add(joinPath([dir, root].filter(Boolean).join("/"), local));
  }
  return out;
}
