import React from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { useAppStore } from "../../stores/appStore";

export const DocsDoctorModal: React.FC = () => {
  const open = useAppStore((s) => s.doctorOpen);
  const setOpen = useAppStore((s) => s.setDoctorOpen);
  const doctor = useAppStore((s) => s.doctor);

  if (!open || !doctor) return null;

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Docs Doctor — Health Score: {doctor.healthScore}%</h3>
          <button className="icon-btn" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="doctor-grid">
            <div className="stat-box">
              <span>Indexed</span>
              <strong>{doctor.totalFilesIndexed}</strong>
            </div>
            <div className="stat-box">
              <span>Cache Hits</span>
              <strong>{doctor.cacheHitCount}</strong>
            </div>
            <div className="stat-box">
              <span>Doc Files</span>
              <strong>{doctor.totalDocFiles}</strong>
            </div>
            <div className="stat-box">
              <span>Drifted</span>
              <strong>{doctor.driftedBlocks}</strong>
            </div>
          </div>

          <div className="check-list">
            {doctor.checks.map((c) => (
              <div key={c.id} className="check-row">
                {c.status === "ok" ? (
                  <CheckCircle2 size={14} className="ok-ico" />
                ) : (
                  <AlertCircle size={14} className="warn-ico" />
                )}
                <div>
                  <strong>{c.label}</strong>
                  <div className="muted-sm">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
