import React from "react";
import type { Notification } from "../../types";

type Props = {
  note: Notification;
  onClose?: (id: string) => void;
};

export default function NotificationBubble({ note, onClose }: Props) {
  const opacity =
    note.opacity == null ? 0.95 : Math.max(0, Math.min(1, note.opacity));
  const bg = note.bg || "#111";
  const fg = note.fg || "#fff";

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        background: bg,
        color: fg,
        padding: "8px 12px",
        borderRadius: 12,
        boxShadow: "0 6px 16px rgba(0,0,0,0.3), 0 1px 3px rgba(0,0,0,0.2)",
        maxWidth: 360,
        pointerEvents: "auto",
        opacity,
        display: "flex",
        gap: 8,
        alignItems: "center",
      }}
    >
      <div style={{ whiteSpace: "pre-wrap" }}>{note.message}</div>
      {onClose && (
        <button
          onClick={() => onClose(note.instanceId || note.id)}
          title="Dismiss"
          style={{
            marginLeft: 8,
            background: "transparent",
            color: fg,
            border: "none",
            cursor: "pointer",
            padding: 4,
            lineHeight: 1,
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}
