import React, { useState } from "react";
import { GitCommitHorizontal, RefreshCw, Workflow, X } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const CiHooksModal: React.FC = () => {
  const open = useAppStore((s) => s.ciHooksOpen);
  const setOpen = useAppStore((s) => s.setCiHooksOpen);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const showToast = useAppStore((s) => s.showToast);
  const [busyAction, setBusyAction] = useState<"pre-push" | "post-commit" | "ci" | null>(null);

  if (!open || !activeRepo) return null;

  const installHook = async (mode: "pre-push" | "post-commit") => {
    setBusyAction(mode);
    try {
      const path = await dcosmosBridge.installRepoHook(activeRepo, mode);
      showToast(`Installed hook: ${path}`);
    } catch (err) {
      showToast(String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const generateCi = async () => {
    setBusyAction("ci");
    try {
      const path = await dcosmosBridge.generateCiWorkflow(activeRepo);
      showToast(`Generated GitHub Actions workflow: ${path}`);
    } catch (err) {
      showToast(String(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Git Hooks &amp; CI/CD Sync</h3>
          <button className="icon-btn" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <p className="muted-sm">
            Keep documentation and architecture diagrams synchronized automatically on local
            commits, pushes, PR comments, and Astro/docs deploys using <code>dcosmos-cli</code>.
          </p>

          <div className="action-card">
            <div>
              <strong>
                <GitCommitHorizontal size={14} /> Local Git Hook
              </strong>
              <p className="muted-sm">Run fast deterministic blueprint &amp; rule checks locally.</p>
            </div>
            <div className="btn-row">
              <button
                className="primary-sm"
                disabled={busyAction !== null}
                onClick={() => void installHook("pre-push")}
              >
                {busyAction === "pre-push" && <RefreshCw size={12} className="spin" />}{" "}
                {busyAction === "pre-push" ? "Installing…" : "Install pre-push"}
              </button>
              <button
                className="ghost-btn"
                disabled={busyAction !== null}
                onClick={() => void installHook("post-commit")}
              >
                {busyAction === "post-commit" && <RefreshCw size={12} className="spin" />}{" "}
                {busyAction === "post-commit" ? "Installing…" : "Install post-commit"}
              </button>
            </div>
          </div>

          <div className="action-card">
            <div>
              <strong>
                <Workflow size={14} /> GitHub Actions Workflow
              </strong>
              <p className="muted-sm">
                Creates <code>.github/workflows/dcosmos-docs.yml</code> for PR architecture diffs and
                push-to-main surgical Mermaid sync.
              </p>
            </div>
            <button
              className="primary-sm"
              disabled={busyAction !== null}
              onClick={() => void generateCi()}
            >
              {busyAction === "ci" && <RefreshCw size={12} className="spin" />}{" "}
              {busyAction === "ci" ? "Generating…" : "Generate Workflow"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
