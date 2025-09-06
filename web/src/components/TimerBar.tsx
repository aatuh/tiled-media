import React, { useEffect, useRef, useState } from "react";
import type { TimerBar as TimerBarType } from "../types";

type Props = {
  timer: TimerBarType;
};

export default function TimerBar({ timer }: Props) {
  const {
    position = "top",
    heightPx = 6,
    color = "#35a0ff",
    opacity = 1,
    durationMs = 0,
    runId = "",
  } = timer || ({} as TimerBarType);

  const [animReady, setAnimReady] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  // Restart animation when runId changes
  useEffect(() => {
    setAnimReady(false);
    const t = window.setTimeout(() => setAnimReady(true), 10);
    return () => window.clearTimeout(t);
  }, [runId, durationMs]);

  const containerStyle: React.CSSProperties = {
    position: "fixed",
    left: 0,
    right: 0,
    [position]: 0,
    height: `${Math.max(1, heightPx)}px`,
    zIndex: 2100,
    pointerEvents: "none",
    background: "transparent",
  } as any;

  const trackStyle: React.CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    opacity: Math.max(0, Math.min(1, opacity)),
    background: "rgba(0,0,0,0.15)",
  };

  const fillStyle: React.CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: animReady ? "0%" : "100%",
    background: color,
    transition: animReady
      ? `width ${Math.max(0, durationMs)}ms linear`
      : undefined,
  };

  return (
    <div style={containerStyle} aria-hidden={false}>
      <div style={trackStyle} />
      <div ref={barRef} style={fillStyle} />
    </div>
  );
}
