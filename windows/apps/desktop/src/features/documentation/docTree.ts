import type { DocFormat, LibraryEntry } from "../../bridge/types";

export const FORMAT_LABEL: Record<DocFormat, string> = {
  markdown: "Markdown",
  mdx: "MDX",
  astro: "Astro",
  html: "HTML",
  rst: "reStructuredText",
  asciidoc: "AsciiDoc",
  org: "Org",
  notebook: "Notebook",
  apiSpec: "API spec",
  text: "Text",
  pdf: "PDF",
  office: "Office",
};

export interface DocFolder {
  path: string;
  label: string;
  folders: DocFolder[];
  docs: LibraryEntry[];
}

const fileName = (relPath: string) => relPath.slice(relPath.lastIndexOf("/") + 1);
const isIndex = (relPath: string) => /^(index|readme|_index)\.[a-z]+$/i.test(fileName(relPath));

const SHORT_NAMES = /^(adrs?|apis?|rfcs?|sdks?|cli|ui|ux|faqs?)$/;

/** `getting-started` reads as "Getting started". Names with capitals or dots are kept. */
function folderLabel(name: string): string {
  if (SHORT_NAMES.test(name)) return name.toUpperCase().replace(/S$/, "s");
  const words = name.replace(/^\d+[-_.]\s*/, "").replace(/[-_]+/g, " ");
  return /^[a-z]/.test(words) && !/[A-Z.]/.test(words) ? words[0].toUpperCase() + words.slice(1) : words || name;
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare;

function byReadingOrder(a: LibraryEntry, b: LibraryEntry): number {
  return (
    Number(isIndex(b.relPath)) - Number(isIndex(a.relPath)) ||
    (a.order ?? Infinity) - (b.order ?? Infinity) || // NaN (neither has one) falls through
    byName(fileName(a.relPath), fileName(b.relPath))
  );
}

/** Folders with documentation come before code folders, and hidden folders such as `.github` come last. */
function folderRank(path: string): number {
  if (path.startsWith(".")) return 2;
  return /(^|\/)(docs?|documentation|content|guides?|wiki|handbook|manual|adrs?)(\/|$)/i.test(path) ? 0 : 1;
}

export function buildDocTree(entries: LibraryEntry[]): DocFolder {
  const root: DocFolder = { path: "", label: "", folders: [], docs: [] };
  const byPath = new Map<string, DocFolder>([["", root]]);
  const folder = (path: string): DocFolder => {
    const known = byPath.get(path);
    if (known) return known;
    const cut = path.lastIndexOf("/");
    const made: DocFolder = { path, label: folderLabel(path.slice(cut + 1)), folders: [], docs: [] };
    byPath.set(path, made);
    folder(cut === -1 ? "" : path.slice(0, cut)).folders.push(made);
    return made;
  };
  for (const e of entries) folder(e.relPath.slice(0, Math.max(0, e.relPath.lastIndexOf("/")))).docs.push(e);

  const tidy = (f: DocFolder): DocFolder => {
    f.docs.sort(byReadingOrder);
    f.folders = f.folders.map((child) => {
      let c = child;
      // `src/content/docs` is one row, not three.
      while (c.docs.length === 0 && c.folders.length === 1) {
        c = { ...c.folders[0], label: `${c.label} / ${c.folders[0].label}` };
      }
      return tidy(c);
    });
    f.folders.sort((a, b) => folderRank(a.path) - folderRank(b.path) || byName(a.path, b.path));
    return f;
  };
  return tidy(root);
}

/** Every document in the order of the tree, for previous and next. */
export function readingOrder(tree: DocFolder): LibraryEntry[] {
  return [...tree.docs, ...tree.folders.flatMap(readingOrder)];
}

export function folderCount(f: DocFolder): number {
  return f.docs.length + f.folders.reduce((n, c) => n + folderCount(c), 0);
}

/** The page to open first: the README, else the start page of the documentation. */
export function startDoc(tree: DocFolder): LibraryEntry | null {
  const order = readingOrder(tree);
  return tree.docs.find((d) => isIndex(d.relPath)) ?? order.find((d) => isIndex(d.relPath)) ?? order[0] ?? null;
}
