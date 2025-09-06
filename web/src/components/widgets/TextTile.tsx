import React, { useEffect, useMemo, useState } from "react";
import type { TextWidget } from "../../types";

type Props = { cfg: TextWidget };

export default function TextTile({ cfg }: Props) {
  const [idx, setIdx] = useState(0);
  const items = useMemo(() => cfg.items || [], [cfg.items]);

  useEffect(() => {
    if (cfg.showAll) return;
    if (!cfg.intervalMs || items.length <= 1) return;
    const ms = Math.max(500, cfg.intervalMs);
    const t = setInterval(() => {
      setIdx((i) => (i + 1) % items.length);
    }, ms);
    return () => clearInterval(t);
  }, [cfg.intervalMs, items.length]);

  const cur = items[idx];

  return (
    <div className={`tile text`}>
      <div
        className="tile-body"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 24,
          padding: 16,
          textAlign: "center",
          lineHeight: 1.2,
        }}
      >
        <div>
          {cfg.title && cfg.showTitle && (
            <div className="muted" style={{ marginBottom: 8 }}>
              {cfg.title}
            </div>
          )}
          {cfg.showAll ? (
            <div style={{ display: "grid", gap: 8 }}>
              {items.map((it, i) => (
                <div key={i} style={{ fontWeight: 600 }}>
                  {it}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontWeight: 600 }}>{cur || ""}</div>
          )}
        </div>
      </div>
    </div>
  );
}
