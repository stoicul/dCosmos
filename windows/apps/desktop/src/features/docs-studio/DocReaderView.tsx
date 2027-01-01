import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Code2, ExternalLink, FileText, RefreshCw } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { LoadingBar, SkeletonLines } from "../../components/Preloader";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { DocArticle, formatOfPath, scrollToAnchor } from "../documentation/DocArticle";
import { DocIndex } from "../documentation/docLinks";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { useAppStore } from "../../stores/appStore";

export interface DocReaderViewProps {
  repoPath: string;
  docRelPath: string;
  onBack?: () => void;
  onPopOut?: () => void;
}

export const DocReaderView: React.FC<DocReaderViewProps> = ({
  repoPath,
  docRelPath: firstPath,
  onBack,
  onPopOut,
}) => {
  /** Changes when a link to another document is followed. */
  const [docRelPath, setDocRelPath] = useState(firstPath);
  useEffect(() => setDocRelPath(firstPath), [firstPath]);
  const body = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<string | null>(null);
  const [raw, setRaw] = useState<string>("");
  /** The document that `raw` is the text of. */
  const [loaded, setLoaded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"rendered" | "raw">("rendered");

  const loadDoc = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const content = await dcosmosBridge.readDocFile(repoPath, docRelPath);
      setRaw(content);
      setLoaded(docRelPath);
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

  useEffect(() => {
    if (!anchor.current || !scrollToAnchor(body.current, anchor.current)) body.current?.scrollTo(0, 0);
    anchor.current = null;
  }, [docRelPath, loaded]);

  const onLink = useCallback(
    async (href: string) => {
      try {
        const index = new DocIndex((await dcosmosBridge.listDocumentation(repoPath)).entries);
        const to = index.resolve(docRelPath, href);
        if (to.kind === "anchor") scrollToAnchor(body.current, to.id);
        else if (to.kind === "web") await dcosmosBridge.openDocumentationLink(to.url);
        else if (to.kind === "missing") useAppStore.getState().showToast(`${to.path} is not a document in this project`);
        else if (to.relPath === docRelPath) scrollToAnchor(body.current, to.anchor ?? "");
        else {
          anchor.current = to.anchor;
          setDocRelPath(to.relPath);
        }
      } catch (err) {
        useAppStore.getState().showToast(String(err));
      }
    },
    [repoPath, docRelPath]
  );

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

      <div className="doc-reader-body" ref={body}>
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
          <DocArticle
            repoPath={repoPath}
            relPath={loaded ?? docRelPath}
            format={formatOfPath(loaded ?? docRelPath)}
            content={raw}
            onLink={onLink}
          />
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
