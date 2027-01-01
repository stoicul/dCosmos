import React, { useEffect, useMemo } from "react";
import type { DocFormat } from "../../bridge/types";
import { DocPlaceContext } from "./DocParts";
import { ANCHOR_PREFIX, renderDoc, slugify, type RenderedDoc, type TocItem } from "./docRender";
import { prepareDoc, shownMeta, type PreparedDoc } from "./docSource";
import "./documentation.css";

/** Beyond this a page of elements would make the window slow, so the text is shown as it is. */
const MAX_RENDERED = 1_500_000;

export function formatOfPath(relPath: string): DocFormat {
  const ext = /\.(\w+)$/.exec(relPath.toLowerCase())?.[1] ?? "";
  const known: Record<string, DocFormat> = {
    mdx: "mdx", astro: "astro", html: "html", htm: "html", rst: "rst", adoc: "asciidoc", asciidoc: "asciidoc",
    org: "org", ipynb: "notebook", txt: "text", pdf: "pdf", docx: "office", yaml: "apiSpec", yml: "apiSpec", json: "apiSpec",
  };
  return known[ext] ?? "markdown";
}

/** Scrolls to a heading. Documents write the same anchor in slightly different ways. */
export function scrollToAnchor(container: HTMLElement | null, anchor: string): boolean {
  for (const id of [anchor, anchor.toLowerCase(), slugify(anchor), anchor.replace(/^user-content-/, "").replace(/^_/, "").replace(/_/g, "-")]) {
    const found = container?.querySelector<HTMLElement>(`[id="${CSS.escape(ANCHOR_PREFIX + id)}"]`);
    if (!found) continue;
    for (let d = found.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    found.scrollIntoView({ block: "start" });
    return true;
  }
  return false;
}

interface DocArticleProps {
  repoPath: string;
  relPath: string;
  format: DocFormat;
  content: string;
  onLink: (href: string) => void;
  onToc?: (toc: TocItem[]) => void;
}

export const DocArticle: React.FC<DocArticleProps> = ({ repoPath, relPath, format, content, onLink, onToc }) => {
  const shown = useMemo((): { prepared: PreparedDoc; rendered: RenderedDoc } | null => {
    if (format === "text" || content.length > MAX_RENDERED) return null;
    try {
      const prepared = prepareDoc(format, content, relPath);
      return { prepared, rendered: renderDoc(prepared) };
    } catch {
      // For example a notebook or an API file that is not valid JSON.
      return null;
    }
  }, [format, content, relPath]);

  useEffect(() => onToc?.(shown?.rendered.toc ?? []), [shown, onToc]);
  const place = useMemo(() => ({ repoPath, relPath, onLink }), [repoPath, relPath, onLink]);

  if (!shown) return <pre className="doc-plain">{content}</pre>;
  const { prepared, rendered } = shown;
  const meta = shownMeta(prepared.meta);
  return (
    <DocPlaceContext.Provider value={place}>
      <article className="doc-article" key={relPath}>
        {prepared.title && !rendered.hasTitle && <h1>{prepared.title}</h1>}
        {prepared.description && !rendered.hasTitle && <p className="doc-lead">{prepared.description}</p>}
        {meta.length > 0 && (
          <div className="doc-meta">
            {meta.map(([k, v]) => (
              <span key={k}>
                <b>{k}</b> {v}
              </span>
            ))}
          </div>
        )}
        {rendered.nodes}
      </article>
    </DocPlaceContext.Provider>
  );
};
