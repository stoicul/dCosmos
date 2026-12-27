import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Code2, ExternalLink, FileText, RefreshCw } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { LoadingBar, SkeletonLines } from "../../components/Preloader";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { useAppStore } from "../../stores/appStore";

function splitFrontmatter(raw: string): { meta: Array<[string, string]>; body: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { meta: [], body: normalized };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return { meta: [], body: normalized };
  }
  const header = normalized.slice(4, endIdx);
  const meta: Array<[string, string]> = [];
  for (const line of header.split("\n")) {
    const sep = line.indexOf(":");
    if (sep > 0) {
      const k = line.slice(0, sep).trim();
      const v = line.slice(sep + 1).trim();
      if (k && v) meta.push([k, v]);
    }
  }
  return { meta, body: normalized.slice(endIdx + 5) };
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key++} className="md-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("[")) {
      const mid = token.indexOf("](");
      const label = token.slice(1, mid);
      const href = token.slice(mid + 2, -1);
      nodes.push(
        <span key={key++} className="md-link" title={href}>
          {label}
        </span>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderMarkdownBlocks(body: string): React.ReactNode[] {
  const lines = body.split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      const isMermaid = lang.toLowerCase() === "mermaid";
      out.push(
        <div key={key++} className={`md-code-block${isMermaid ? " is-mermaid" : ""}`}>
          <div className="md-code-head">
            <span>{isMermaid ? "Mermaid Diagram Block" : lang || "code"}</span>
          </div>
          <pre>{codeLines.join("\n")}</pre>
        </div>
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push(<hr key={key++} className="md-hr" />);
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2]);
      const Tag = `h${level}` as keyof JSX.IntrinsicElements;
      out.push(
        <Tag key={key++} className={`md-h md-h${level}`}>
          {content}
        </Tag>
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].trimStart().replace(/^>\s?/, ""));
        i++;
      }
      out.push(
        <blockquote key={key++} className="md-quote">
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Markdown table
    if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]+\|?\s*$/.test(lines[i + 1])) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      out.push(
        <div key={key++} className="md-table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci}>{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((cell, ci) => (
                    <td key={ci}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      out.push(
        <ul key={key++} className="md-list">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push(
        <ol key={key++} className="md-list">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trimStart().startsWith("```") &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(
      <p key={key++} className="md-p">
        {renderInline(paraLines.join(" "))}
      </p>
    );
  }

  return out;
}

export interface DocReaderViewProps {
  repoPath: string;
  docRelPath: string;
  onBack?: () => void;
  onPopOut?: () => void;
}

export const DocReaderView: React.FC<DocReaderViewProps> = ({
  repoPath,
  docRelPath,
  onBack,
  onPopOut,
}) => {
  const [raw, setRaw] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"rendered" | "raw">("rendered");

  const loadDoc = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const content = await dcosmosBridge.readDocFile(repoPath, docRelPath);
      setRaw(content);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [repoPath, docRelPath]);

  useEffect(() => {
    void loadDoc();
  }, [loadDoc]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
    void dcosmosBridge
      .onWorkspaceDelta((payload) => {
        if (norm(payload.repoRoot) !== norm(repoPath)) return;
        const target = docRelPath.replace(/\\/g, "/").toLowerCase();
        if (payload.changedPaths.some((p) => p.replace(/\\/g, "/").toLowerCase() === target)) {
          void loadDoc();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => unlisten?.();
  }, [repoPath, docRelPath, loadDoc]);

  const parsed = useMemo(() => splitFrontmatter(raw), [raw]);
  const blocks = useMemo(() => renderMarkdownBlocks(parsed.body), [parsed.body]);

  return (
    <div className="doc-reader">
      {loading && <LoadingBar label="Loading document" />}
      <div className="doc-reader-head">
        <div className="doc-reader-left">
          {onBack && (
            <button className="ghost-btn" onClick={onBack} title="Back to Documentation Map">
              <ArrowLeft size={12} /> Back
            </button>
          )}
          <FileText size={13} color="var(--accent)" />
          <span className="doc-reader-path" title={docRelPath}>
            {docRelPath}
          </span>
        </div>
        <div className="doc-reader-actions">
          <div className="orbit-switcher">
            <button
              className={`orbit-btn ${mode === "rendered" ? "active" : ""}`}
              onClick={() => setMode("rendered")}
            >
              Preview
            </button>
            <button
              className={`orbit-btn ${mode === "raw" ? "active" : ""}`}
              onClick={() => setMode("raw")}
            >
              <Code2 size={10} /> Raw
            </button>
          </div>
          <button className="icon-btn" title="Reload document" onClick={() => void loadDoc()}>
            <RefreshCw size={12} className={loading ? "spin" : ""} />
          </button>
          {onPopOut && (
            <button className="ghost-btn" title="Open document in its own window" onClick={onPopOut}>
              <ExternalLink size={12} /> Pop Out
            </button>
          )}
        </div>
      </div>

      <div className="doc-reader-body">
        {error ? (
          <div className="inline-error">{error}</div>
        ) : loading && !raw ? (
          <div className="doc-skeleton-wrap" role="status" aria-live="polite">
            <div className="doc-skeleton-status">
              <RefreshCw size={13} className="spin preloader-spinner" />
              <span>Loading document…</span>
            </div>
            <SkeletonLines rows={4} />
            <SkeletonLines rows={5} card />
            <SkeletonLines rows={3} />
          </div>
        ) : mode === "raw" ? (
          <pre className="doc-raw-pre">{raw}</pre>
        ) : (
          <article className="md-article">
            {parsed.meta.length > 0 && (
              <div className="md-frontmatter">
                {parsed.meta.slice(0, 6).map(([k, v]) => (
                  <span key={k} className="md-meta-pill">
                    <strong>{k}:</strong> {v}
                  </span>
                ))}
              </div>
            )}
            {blocks}
          </article>
        )}
      </div>
    </div>
  );
};

export const DetachedDocApp: React.FC<{ repoPath: string; docRelPath: string }> = ({
  repoPath,
  docRelPath,
}) => {
  const settings = useAppStore((s) => s.settings);

  useEffect(() => {
    void dcosmosBridge.loadSettings().then((raw) => {
      useAppStore.setState({ settings: raw });
    });
  }, []);

  const appearance = resolveEffectiveAppearance(settings, repoPath);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );
  const repoName = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;

  return (
    <div
      className={`app-shell detached-shell${appearance.isWinter ? " theme-winter" : ""}${
        appearance.theme.isLight ? " theme-light" : ""
      }`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
      />
      <header className="topbar detached-topbar">
        <div className="brand-group">
          <BrandLogo size={22} withCard />
          <span className="repo-name">{repoName}</span>
          <span className="template-badge">{docRelPath}</span>
        </div>
      </header>
      <main className="detached-body">
        <DocReaderView repoPath={repoPath} docRelPath={docRelPath} />
      </main>
    </div>
  );
};
