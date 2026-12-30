import React from "react";
import { CloudDownload, RefreshCw, Sparkles } from "lucide-react";
import { pushedProjectNames, useAppStore } from "../../stores/appStore";

/** Top bar notice about pushes that the system architecture does not describe yet. */
export const ArchitecturePushPill: React.FC = () => {
  const push = useAppStore((s) => s.architecturePush);
  const updating = useAppStore((s) => s.architectureUpdating);
  const updateArchitecture = useAppStore((s) => s.updateArchitecture);

  if (updating) {
    return (
      <div className="update-pill busy" role="status">
        <RefreshCw size={12} className="spin" />
        <span>Updating architecture…</span>
      </div>
    );
  }
  const projects = push?.projects ?? [];
  const pushed = projects.filter((p) => p.newCommits > 0);
  if (push?.key) {
    const commits = pushed.reduce((sum, p) => sum + p.newCommits, 0);
    return (
      <button
        className="update-pill available"
        onClick={() => void updateArchitecture()}
        title={`${commits} pushed commit${commits === 1 ? "" : "s"} not in the system architecture yet:\n${pushed
          .map((p) => `${p.name} (${p.branch}): ${p.newCommits} commits, ${p.changedFiles} files`)
          .join("\n")}\nClick to update it with AI.`}
      >
        <Sparkles size={12} />
        <span>New push in {pushedProjectNames(push)} · Update architecture</span>
      </button>
    );
  }
  const behind = projects.filter((p) => p.notPulled > 0);
  if (behind.length === 0) return null;
  return (
    <div
      className="update-pill busy"
      title={`On origin but not in your checkout:\n${behind
        .map((p) => `${p.name} (${p.branch}): ${p.notPulled} commits`)
        .join("\n")}\nPull them, and the system architecture can be updated.`}
    >
      <CloudDownload size={12} />
      <span>Pull to update architecture</span>
    </div>
  );
};
