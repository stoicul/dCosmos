import React from "react";
import { X } from "lucide-react";
import { useAppStore } from "../../stores/appStore";
import { AMBIENT_OPTIONS, BACKDROP_OPTIONS, THEME_PRESETS } from "./themes";

export const SettingsModal: React.FC = () => {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Settings &amp; Themes</h3>
          <button className="icon-btn" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field-group">
            <label>Observatory Theme (15 Presets)</label>
            <div className="theme-grid">
              {THEME_PRESETS.map((t) => (
                <button
                  key={t.id}
                  className={`theme-chip ${settings.themeId === t.id ? "active" : ""}`}
                  onClick={() => void updateSettings({ themeId: t.id })}
                >
                  <span
                    className="swatch"
                    style={{
                      background: `linear-gradient(135deg, ${t.swatchBg} 50%, ${t.swatchAccent} 50%)`,
                    }}
                  />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <div className="field-group">
              <label>Window Backdrop</label>
              <div className="seg-row">
                {BACKDROP_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    className={`seg-btn ${settings.backdropEffect === opt.id ? "active" : ""}`}
                    onClick={() => void updateSettings({ backdropEffect: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label>Ambient Mode</label>
              <div className="seg-row">
                {AMBIENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    className={`seg-btn ${settings.ambientEffect === opt.id ? "active" : ""}`}
                    onClick={() => void updateSettings({ ambientEffect: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field-group">
            <label>Surface Opacity ({Math.round(settings.surfaceOpacity * 100)}%)</label>
            <input
              type="range"
              min={0.65}
              max={1}
              step={0.01}
              value={settings.surfaceOpacity}
              onChange={(e) => void updateSettings({ surfaceOpacity: parseFloat(e.target.value) })}
            />
          </div>

          <div className="field-group">
            <label>Anchor Metadata Storage</label>
            <div className="seg-row">
              <button
                className={`seg-btn ${settings.anchorStorage === "inline" ? "active" : ""}`}
                onClick={() => void updateSettings({ anchorStorage: "inline" })}
              >
                Inline (%% @dcosmos-bind)
              </button>
              <button
                className={`seg-btn ${settings.anchorStorage === "sidecar" ? "active" : ""}`}
                onClick={() => void updateSettings({ anchorStorage: "sidecar" })}
              >
                Sidecar (.dcosmos/anchors.json)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
