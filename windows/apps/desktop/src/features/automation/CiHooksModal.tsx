import React from "react";
import { GitCommitHorizontal, Workflow, X } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const CiHooksModal: React.FC = () => {
  const open = useAppStore((s) => s.ciHooksOpen);
  const setOpen = useAppStore((s) => s.setCiHooksOpen);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const showToast = useAppStore((s) => s.showToast);

  if (!open || !activeRepo) return null;

  const installHook = async (mode: "pre-push" | "post-commit") => {
    const path = await dcosmosBridge.installRepoHook(activeRepo, mode);
    showToast(`Installed hook: ${path}`);
  };

  const generateCi = async () => {
    const path = await dcosmosBridge.generateCiWorkflow(activeRepo);
    showToast(`Generated GitHub Actions workflow: ${path}`);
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
              <button className="primary-sm" onClick={() => void installHook("pre-push")}>
                Install pre-push
              </button>
              <button className="ghost-btn" onClick={() => void installHook("post-commit")}>
                Install post-commit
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
            <button className="primary-sm" onClick={() => void generateCi()}>
              Generate Workflow
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
