import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  NotebookText,
  Search,
  Webhook,
  X,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { DocFormat, DocLibrary, LibraryDoc, LibraryEntry, LibraryHit } from "../../bridge/types";
import { LoadingBar } from "../../components/Preloader";
import { normalizePathKey, useAppStore } from "../../stores/appStore";
import { DocArticle, scrollToAnchor } from "./DocArticle";
import { DocIndex } from "./docLinks";
import { ANCHOR_PREFIX, type TocItem } from "./docRender";
import { buildDocTree, folderCount, FORMAT_LABEL, readingOrder, startDoc, type DocFolder } from "./docTree";

const FORMAT_ICON: Partial<Record<DocFormat, typeof FileText>> = {
  astro: FileCode2,
  mdx: FileCode2,
  html: FileCode2,
  notebook: NotebookText,
  apiSpec: Webhook,
};
const FormatIcon: React.FC<{ format: DocFormat }> = ({ format }) => {
  const Icon = FORMAT_ICON[format] ?? FileText;
  return <Icon size={13} />;
};

const holds = (folder: DocFolder, relPath: string | null) => !!relPath && relPath.startsWith(`${folder.path}/`);

const TreeFolder: React.FC<{
  folder: DocFolder;
  depth: number;
  current: string | null;
  openAll: boolean;
  toggled: Record<string, boolean>;
  onToggle: (path: string, open: boolean) => void;
  onOpen: (relPath: string) => void;
}> = (props) => {
  const { folder, depth, current, openAll, toggled, onToggle, onOpen } = props;
  const open = depth < 0 || (toggled[folder.path] ?? (openAll || holds(folder, current)));
  const indent = { paddingLeft: 10 + Math.max(0, depth) * 13 };
  return (
    <>
      {depth >= 0 && (
        <button className="doc-tree-row doc-tree-folder" style={indent} title={folder.path} aria-expanded={open} onClick={() => onToggle(folder.path, !open)}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <Folder size={13} />
          <span>{folder.label}</span>
          <small>{folderCount(folder)}</small>
        </button>
      )}
      {open && (
        <>
          {folder.docs.map((d) => (
            <button
              key={d.relPath}
              className={`doc-tree-row ${d.relPath === current ? "active" : ""}`}
              style={{ paddingLeft: 10 + (depth + 1) * 13 + (depth >= 0 ? 5 : 0) }}
              title={`${d.relPath}${d.description ? `\n${d.description}` : ""}`}
              aria-current={d.relPath === current ? "page" : undefined}
              onClick={() => onOpen(d.relPath)}
            >
              <FormatIcon format={d.format} />
              <span>{d.title}</span>
            </button>
          ))}
          {folder.folders.map((f) => (
            <TreeFolder key={f.path} {...props} folder={f} depth={depth + 1} />
          ))}
        </>
      )}
    </>
  );
};

/** Marks the searched text in the page and scrolls to the first place. */
function markText(container: HTMLElement, query: string): void {
  const registry = typeof CSS !== "undefined" && "highlights" in CSS ? CSS.highlights : null;
  registry?.delete("doc-search");
  const words = [query.trim().toLowerCase(), ...query.trim().toLowerCase().split(/\s+/)].filter(Boolean);
  for (const word of words) {
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && ranges.length < 500) {
      const node = walker.currentNode;
      const text = node.textContent?.toLowerCase() ?? "";
      if (text.length !== node.textContent?.length) continue;
      for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) {
        const r = document.createRange();
        r.setStart(node, at);
        r.setEnd(node, at + word.length);
        ranges.push(r);
      }
    }
    if (!ranges.length) continue;
    registry?.set("doc-search", new Highlight(...ranges));
    const first = ranges[0].startContainer.parentElement;
    for (let d = first?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    first?.scrollIntoView({ block: "center" });
    return;
  }
}

const Snippet: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const low = text.toLowerCase();
  const word = [query.toLowerCase(), ...query.toLowerCase().split(/\s+/)].find((w) => w && low.includes(w));
  if (!word || low.length !== text.length) return <p>{text}</p>;
  const at = low.indexOf(word);
  return (
    <p>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + word.length)}</mark>
      {text.slice(at + word.length)}
    </p>
  );
};

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

type Target = { anchor: string } | { find: string } | null;

export const DocumentationView: React.FC<{ repoPath: string }> = ({ repoPath }) => {
  const key = normalizePathKey(repoPath);
  const chosen = useAppStore((s) => s.documentationPaths[key]);
  const openDocumentation = useAppStore((s) => s.openDocumentation);
  const showToast = useAppStore((s) => s.showToast);
  // Every refresh of the project, also after a file changed, makes a new list.
  const revision = useAppStore((s) => s.docs);

  const [library, setLibrary] = useState<DocLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<LibraryDoc | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [format, setFormat] = useState<DocFormat | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; hits: LibraryHit[] } | null>(null);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [showSource, setShowSource] = useState(false);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const searchBox = useRef<HTMLInputElement | null>(null);
  const target = useRef<Target>(null);

  useEffect(() => {
    let gone = false;
    dcosmosBridge
      .listDocumentation(repoPath)
      .then((l) => {
        if (gone) return;
        setLibrary(l);
        setError(null);
      })
      .catch((e) => !gone && setError(String(e)));
    return () => {
      gone = true;
    };
  }, [repoPath, revision]);

  const entries = library?.entries ?? [];
  const index = useMemo(() => new DocIndex(entries), [entries]);
  const formats = useMemo(() => {
    const count = new Map<DocFormat, number>();
    entries.forEach((e) => count.set(e.format, (count.get(e.format) ?? 0) + 1));
    return [...count].sort((a, b) => b[1] - a[1]);
  }, [entries]);
  const shownFormat = format && formats.some(([f]) => f === format) ? format : null;
  const tree = useMemo(() => buildDocTree(shownFormat ? entries.filter((e) => e.format === shownFormat) : entries), [entries, shownFormat]);
  const order = useMemo(() => readingOrder(tree), [tree]);

  const current = useMemo((): LibraryEntry | null => {
    return entries.find((e) => e.relPath === chosen) ?? startDoc(buildDocTree(entries));
  }, [entries, chosen]);
  const path = current?.relPath ?? null;

  // Remember the first page too, so that Back can return to it.
  useEffect(() => {
    if (path && path !== chosen) useAppStore.setState((s) => ({ documentationPaths: { ...s.documentationPaths, [key]: path } }));
  }, [path, chosen, key]);

  useEffect(() => {
    if (!path) {
      setDoc(null);
      return;
    }
    let gone = false;
    dcosmosBridge
      .readDocumentation(repoPath, path)
      .then((d) => {
        if (gone) return;
        setDocError(null);
        // The same text keeps its place on the screen.
        setDoc((old) => (old && old.relPath === d.relPath && old.content === d.content ? old : d));
      })
      .catch((e) => !gone && setDocError(String(e)));
    return () => {
      gone = true;
    };
  }, [repoPath, path, revision]);

  const applyTarget = useCallback(() => {
    const to = target.current;
    target.current = null;
    const el = scroller.current;
    if (!el) return;
    if (to && "find" in to) markText(el.querySelector<HTMLElement>(".doc-article, .doc-plain") ?? el, to.find);
    else {
      if (typeof CSS !== "undefined" && "highlights" in CSS) CSS.highlights.delete("doc-search");
      if (!to || !scrollToAnchor(el, to.anchor)) el.scrollTop = 0;
    }
  }, []);

  // Runs when another document is on the page, and not when the open one was edited.
  const shownPath = doc?.relPath ?? null;
  useLayoutEffect(() => {
    if (shownPath) applyTarget();
  }, [shownPath, applyTarget]);

  const open = useCallback(
    (relPath: string, to: Target = null) => {
      target.current = to;
      if (relPath === shownPath) applyTarget();
      else void openDocumentation(relPath);
    },
    [shownPath, applyTarget, openDocumentation]
  );

  const onLink = useCallback(
    (href: string) => {
      if (!shownPath) return;
      const to = index.resolve(shownPath, href);
      if (to.kind === "anchor") scrollToAnchor(scroller.current, to.id);
      else if (to.kind === "web") void dcosmosBridge.openDocumentationLink(to.url).catch((e) => showToast(String(e)));
      else if (to.kind === "doc") open(to.relPath, to.anchor ? { anchor: to.anchor } : null);
      else showToast(`${to.path} is not a document in this project`);
    },
    [shownPath, index, open, showToast]
  );

  const wanted = query.trim();
  useEffect(() => {
    if (wanted.length < 2) {
      setFound(null);
      return;
    }
    let gone = false;
    const timer = window.setTimeout(() => {
      dcosmosBridge
        .searchDocumentation(repoPath, wanted)
        .then((hits) => !gone && setFound({ query: wanted, hits }))
        .catch((e) => !gone && showToast(String(e)));
    }, 180);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [wanted, repoPath, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || at?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      searchBox.current?.focus();
      searchBox.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const followHeading = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + 90;
    let id: string | null = null;
    for (const t of toc) {
      const h = el.querySelector(`[id="${CSS.escape(t.id)}"]`);
      if (!h || h.getBoundingClientRect().top > top) break;
      id = t.id;
    }
    setActiveId(id);
  }, [toc]);
  useEffect(followHeading, [followHeading]);

  if (error) {
    return (
      <div className="docs-view">
        <div className="inline-error">{error}</div>
      </div>
    );
  }
  if (!library) {
    return (
      <div className="docs-view">
        <LoadingBar label="Finding documentation" />
      </div>
    );
  }
  if (!entries.length) {
    return (
      <div className="docs-view docs-empty">
        <BookOpen size={30} />
        <h2>No documentation in this project yet</h2>
        <p>Add a README.md or a docs folder and it appears here. Markdown, MDX, Astro, reStructuredText, AsciiDoc, Org, notebooks, HTML and PDF are recognized.</p>
      </div>
    );
  }

  const at = order.findIndex((d) => d.relPath === path);
  const previous = at > 0 ? order[at - 1] : null;
  const next = at !== -1 ? order[at + 1] ?? null : null;
  const isBinary = doc?.format === "pdf" || doc?.format === "office";
  const headings = toc.filter((t) => t.level > 1 && t.level < 4);
  const openWindow = () => path && void dcosmosBridge.openDocWindow(repoPath, path).catch((e) => showToast(String(e)));

  return (
    <div className="docs-view">
      <aside className="docs-nav" aria-label="Documents">
        <div className="docs-search">
          <Search size={13} />
          <input
            ref={searchBox}
            value={query}
            placeholder="Search all documents  ( / )"
            aria-label="Search all documents"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && found?.hits[0]) open(found.hits[0].relPath, { find: found.query });
            }}
          />
          {query && (
            <button className="tab-close" aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={12} />
            </button>
          )}
        </div>
        {formats.length > 1 && wanted.length < 2 && (
          <div className="docs-formats" role="group" aria-label="Kinds of documents">
            <button className={shownFormat ? "" : "active"} onClick={() => setFormat(null)}>
              All {entries.length}
            </button>
            {formats.map(([f, n]) => (
              <button key={f} className={shownFormat === f ? "active" : ""} onClick={() => setFormat(shownFormat === f ? null : f)}>
                {FORMAT_LABEL[f]} {n}
              </button>
            ))}
          </div>
        )}
        <nav className="docs-tree">
          {wanted.length >= 2 ? (
            !found ? (
              <p className="docs-hint">Searching…</p>
            ) : found.hits.length === 0 ? (
              <p className="docs-hint">No document contains “{found.query}”.</p>
            ) : (
              found.hits.map((h) => (
                <button key={h.relPath} className={`docs-hit ${h.relPath === path ? "active" : ""}`} onClick={() => open(h.relPath, { find: found.query })}>
                  <strong>
                    <FormatIcon format={h.format} /> {h.title}
                  </strong>
                  <small>{h.relPath}</small>
                  {h.snippets.slice(0, 2).map((s, i) => (
                    <Snippet key={i} text={s} query={found.query} />
                  ))}
                </button>
              ))
            )
          ) : (
            <>
              <TreeFolder
                folder={tree}
                depth={-1}
                current={path}
                openAll={order.length <= 40}
                toggled={toggled}
                onToggle={(p, isOpen) => setToggled((t) => ({ ...t, [p]: isOpen }))}
                onOpen={(p) => open(p)}
              />
              {library.truncated && <p className="docs-hint">Only the first {entries.length} documents are listed.</p>}
            </>
          )}
        </nav>
      </aside>

      <section className="docs-main">
        <div className="docs-bar">
          <div className="docs-crumbs" title={path ?? ""}>
            {path?.split("/").map((part, i, all) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight size={11} />}
                <span className={i === all.length - 1 ? "is-last" : ""}>{part}</span>
              </React.Fragment>
            ))}
          </div>
          {current && <span className="doc-badge">{FORMAT_LABEL[current.format]}</span>}
          <div className="docs-bar-actions">
            {!isBinary && (
              <button className={`ghost-btn ${showSource ? "active" : ""}`} title="Show the file as it is written" onClick={() => setShowSource((v) => !v)}>
                <Code2 size={12} /> Source
              </button>
            )}
            {!isBinary && (
              <button className="ghost-btn" title="Open this document in its own window" onClick={openWindow}>
                <ExternalLink size={12} /> Pop Out
              </button>
            )}
          </div>
        </div>
        <div className="docs-columns">
          <div className="docs-page" ref={scroller} onScroll={followHeading}>
            {docError ? (
              <div className="inline-error">{docError}</div>
            ) : !doc ? (
              <LoadingBar label="Loading document" />
            ) : (
              <>
                {doc.truncated && <p className="docs-hint">This file is {sizeText(doc.sizeBytes)}. Only its first 4 MB are shown.</p>}
                {isBinary ? (
                  <div className="docs-file">
                    <FileText size={28} />
                    <h2>{entries.find((e) => e.relPath === doc.relPath)?.title}</h2>
                    <p>
                      {FORMAT_LABEL[doc.format]} document, {sizeText(doc.sizeBytes)}
                    </p>
                    <button
                      className="primary-sm"
                      onClick={() => void dcosmosBridge.openDocumentationFile(repoPath, doc.relPath).catch((e) => showToast(String(e)))}
                    >
                      <ExternalLink size={13} /> Open
                    </button>
                  </div>
                ) : showSource ? (
                  <pre className="doc-plain">{doc.content}</pre>
                ) : (
                  <DocArticle repoPath={repoPath} relPath={doc.relPath} format={doc.format} content={doc.content} onLink={onLink} onToc={setToc} />
                )}
                <footer className="docs-pager">
                  {previous ? (
                    <button onClick={() => open(previous.relPath)}>
                      <small>
                        <ChevronLeft size={11} /> Previous
                      </small>
                      {previous.title}
                    </button>
                  ) : (
                    <span />
                  )}
                  {next && (
                    <button className="is-next" onClick={() => open(next.relPath)}>
                      <small>
                        Next <ChevronRight size={11} />
                      </small>
                      {next.title}
                    </button>
                  )}
                </footer>
              </>
            )}
          </div>
          {headings.length > 1 && !showSource && !isBinary && (
            <nav className="docs-toc" aria-label="On this page">
              <strong>On this page</strong>
              {headings.map((t) => (
                <button
                  key={t.id}
                  className={t.id === activeId ? "active" : ""}
                  style={{ paddingLeft: 10 + (t.level - 2) * 12 }}
                  onClick={() => scrollToAnchor(scroller.current, t.id.slice(ANCHOR_PREFIX.length))}
                >
                  {t.text}
                </button>
              ))}
            </nav>
          )}
        </div>
      </section>
    </div>
  );
};
