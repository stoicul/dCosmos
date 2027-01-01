import React, { createContext, useContext, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, ImageOff } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { imageCandidates } from "./docLinks";

/** What the parts of a document need from the page they are on. */
export interface DocPlace {
  repoPath: string;
  relPath: string;
  onLink: (href: string) => void;
}
export const DocPlaceContext = createContext<DocPlace>({ repoPath: "", relPath: "", onLink: () => {} });

/** Has no `href`, so the window itself never goes anywhere. */
export const DocLink: React.FC<{ href: string; title?: string; children: React.ReactNode }> = ({ href, title, children }) => {
  const { onLink } = useContext(DocPlaceContext);
  const isWeb = /^(https?:|mailto:|\/\/)/i.test(href.trim());
  if (/^\s*(javascript|data|vbscript|file|blob):/i.test(href)) return <>{children}</>;
  return (
    <a
      role="link"
      tabIndex={0}
      className="doc-link"
      title={title || (isWeb ? href : undefined)}
      onClick={(e) => {
        e.stopPropagation();
        onLink(href);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onLink(href);
      }}
    >
      {children}
      {isWeb && <ExternalLink size={11} aria-hidden />}
    </a>
  );
};

export const DocImage: React.FC<{ src: string; alt: string; title?: string; width?: number }> = ({ src, alt, title, width }) => {
  const { repoPath, relPath } = useContext(DocPlaceContext);
  const isData = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(src);
  const isRemote = /^([a-z][\w+.-]*:|\/\/)/i.test(src) && !isData;
  const [url, setUrl] = useState<string | null>(isData ? src : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (isData || isRemote) return;
    let gone = false;
    setFailed(false);
    void dcosmosBridge
      .readDocumentationImage(repoPath, imageCandidates(relPath, src))
      .then((u) => !gone && setUrl(u))
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [repoPath, relPath, src, isData, isRemote]);

  if (isRemote) {
    return (
      <span className="doc-image-off" title={`Images from the web are not loaded: ${src}`}>
        {alt || "Image on the web"}
      </span>
    );
  }
  if (failed) {
    return (
      <span className="doc-image-off" title={`Not found in the project: ${src}`}>
        <ImageOff size={12} /> {alt || src}
      </span>
    );
  }
  return url ? <img className="doc-image" src={url} alt={alt} title={title || undefined} width={width} /> : null;
};

export const DocCode: React.FC<{ code: string; lang: string; title: string; children?: React.ReactNode }> = ({
  code,
  lang,
  title,
  children,
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="doc-code">
      <div className="doc-code-head">
        <span>{title || lang || "text"}</span>
        <span className="doc-code-actions">
          <button
            onClick={() =>
              void navigator.clipboard.writeText(code).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
          </button>
        </span>
      </div>
      <pre>
        <code>{children ?? code}</code>
      </pre>
    </div>
  );
};

export const DocTabs: React.FC<{ tabs: Array<{ label: string; content: React.ReactNode }> }> = ({ tabs }) => {
  const [active, setActive] = useState(0);
  return (
    <div className="doc-tabs">
      <div className="doc-tab-row" role="tablist">
        {tabs.map((t, i) => (
          <button key={i} role="tab" aria-selected={i === active} className={i === active ? "active" : ""} onClick={() => setActive(i)}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tabs[active]?.content}</div>
    </div>
  );
};
