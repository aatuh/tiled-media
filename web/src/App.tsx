import React, { useEffect, useMemo, useRef, useState } from "react";
import TiledLayout from "./components/TiledLayout";
import type { LayoutConfig, Notification } from "./types";
import TimerBar from "./components/TimerBar";
import "./App.css";
import { fetchLayout, saveLayout } from "./api";
import { parseJsonc } from "./utils/jsonc";
import NotificationBubble from "./components/widgets/NotificationBubble";
import { playNotificationSound } from "./utils/notificationSound";

const defaultLayout: LayoutConfig = {
  grid: { cols: 2, gapPx: 8 },
  widgets: [],
};

export default function App() {
  const [layout, setLayout] = useState<LayoutConfig>(defaultLayout);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [topbarPinned, setTopbarPinned] = useState(true);
  const [topbarVisible, setTopbarVisible] = useState(true);
  const topbarRef = useRef<HTMLDivElement | null>(null);
  const [topbarH, setTopbarH] = useState<number>(0);
  const noteTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const viaApi = await fetchLayout();
        if (viaApi) {
          if (!cancelled) {
            setLayout(viaApi);
            if (typeof viaApi.topbarPinned === "boolean") {
              setTopbarPinned(viaApi.topbarPinned);
            }
          }
          return;
        }
        // Fallback to static layout.jsonc if present. In dev servers,
        // unknown paths may return index.html with 200, so read as
        // text and JSON.parse safely.
        try {
          // inside the "fallback to static layout.jsonc" try-block
          const res = await fetch("/layout.jsonc");
          if (res.ok) {
            const txt = await res.text();
            try {
              const data = parseJsonc<LayoutConfig>(txt); // <= was JSON.parse
              if (!cancelled) {
                setLayout(data);
                if (typeof data.topbarPinned === "boolean") {
                  setTopbarPinned(data.topbarPinned);
                }
              }
              return;
            } catch {
              // not valid JSON; fall through to default
            }
          }
        } catch {
          // ignore and fall back to default layout
        }
        if (!cancelled) setLayout(defaultLayout);
      } catch (e) {
        if (!cancelled) {
          // As a last resort, initialize with default layout.
          setLayout(defaultLayout);
          setErr((e as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced autosave when in edit mode
  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!edit) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveLayout(layout);
    }, 400);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    };
  }, [layout, edit]);

  // Measure topbar height for spacer
  useEffect(() => {
    const el = topbarRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTopbarH(el.offsetHeight));
    ro.observe(el);
    setTopbarH(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  // If unpinned, schedule initial auto-hide even without movement
  useEffect(() => {
    if (!topbarPinned) {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => {
        setTopbarVisible(false);
      }, 2000);
    } else {
      setTopbarVisible(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, [topbarPinned]);

  // Auto-hide topbar on inactivity (if not pinned)
  const hideTimer = useRef<number | null>(null);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const nearTop = e.clientY <= 24;
      if (topbarPinned || nearTop) {
        setTopbarVisible(true);
        if (!topbarPinned) {
          if (hideTimer.current) window.clearTimeout(hideTimer.current);
          hideTimer.current = window.setTimeout(() => {
            setTopbarVisible(false);
          }, 2000);
        }
      }
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [topbarPinned]);

  // Auto-dismiss layout-defined notifications with timeoutMs
  useEffect(() => {
    const notes = Array.isArray(layout.notifications)
      ? layout.notifications
      : [];
    // Schedule timers for notes that have a timeout and no timer yet
    for (const n of notes) {
      const ms = n.timeoutMs != null ? Math.max(0, Math.floor(n.timeoutMs)) : 0;
      const key = n.instanceId || n.id;
      if (ms > 0 && !noteTimersRef.current.has(key)) {
        const to = window.setTimeout(() => {
          setLayout((prev) => ({
            ...prev,
            notifications: (prev.notifications || []).filter(
              (x) => (x.instanceId || x.id) !== key
            ),
          }));
          noteTimersRef.current.delete(key);
        }, ms);
        noteTimersRef.current.set(key, to);
      }
    }
    // Clear timers for notes that no longer exist
    const present = new Set(notes.map((n) => n.instanceId || n.id));
    for (const [id, to] of noteTimersRef.current) {
      if (!present.has(id)) {
        window.clearTimeout(to);
        noteTimersRef.current.delete(id);
      }
    }
  }, [layout.notifications]);

  // Track previous notifications to detect new ones and play sounds
  const prevNotificationsRef = useRef<Notification[]>([]);
  useEffect(() => {
    const currentNotes = Array.isArray(layout.notifications)
      ? layout.notifications
      : [];
    const prevNotes = prevNotificationsRef.current;

    // Find new notifications by comparing instanceIds
    const currentIds = new Set(currentNotes.map((n) => n.instanceId || n.id));
    const prevIds = new Set(prevNotes.map((n) => n.instanceId || n.id));

    for (const note of currentNotes) {
      const noteId = note.instanceId || note.id;
      if (
        !prevIds.has(noteId) &&
        (note.sound || note.soundVolume !== undefined)
      ) {
        // This is a new notification with sound properties
        playNotificationSound(note.sound, note.soundVolume);
      }
    }

    // Update the previous notifications reference with a deep copy
    // to avoid reference issues that cause all notifications to reappear
    prevNotificationsRef.current = currentNotes.map((note) => ({ ...note }));
  }, [layout.notifications]);

  // On unmount, clear any pending notification timers
  useEffect(() => {
    return () => {
      for (const [, to] of noteTimersRef.current) {
        window.clearTimeout(to);
      }
      noteTimersRef.current.clear();
    };
  }, []);

  return (
    <div
      className="app-root"
      style={{
        // CSS custom properties used by App.css
        // Fallbacks are handled in CSS var() declarations
        // page background
        ["--page-bg" as any]: layout.ui?.pageBg,
        // tile background
        ["--tile-bg" as any]: layout.ui?.tileBg,
        // generic text color
        ["--text-color" as any]: layout.ui?.textColor,
        // topbar background color
        ["--topbar-bg" as any]: layout.ui?.topbarBg,
        // tile border color
        ["--tile-border-color" as any]: layout.ui?.tileBorderColor,
        // tile radius in px
        ["--tile-radius" as any]:
          layout.ui?.tileBorderRadiusPx != null
            ? `${Math.max(0, layout.ui.tileBorderRadiusPx)}px`
            : undefined,
        // content padding in px
        ["--content-padding" as any]:
          layout.ui?.contentPaddingPx != null
            ? `${Math.max(0, layout.ui.contentPaddingPx)}px`
            : undefined,
      }}
    >
      <header
        className={`topbar${topbarVisible || topbarPinned ? "" : " hidden"}`}
        ref={topbarRef}
        onMouseEnter={() => setTopbarVisible(true)}
        onMouseLeave={() => {
          if (!topbarPinned) {
            if (hideTimer.current) window.clearTimeout(hideTimer.current);
            hideTimer.current = window.setTimeout(() => {
              setTopbarVisible(false);
            }, 2000);
          }
        }}
      >
        <strong>Tiled Media</strong>
        <span className="muted">simple programmable tiled multimedia</span>
        <div className="spacer" />
        <button onClick={() => setTopbarPinned((p) => !p)}>
          {topbarPinned ? "Unpin bar" : "Pin bar"}
        </button>
        <button onClick={() => setEdit((v) => !v)}>
          {edit ? "Exit edit" : "Edit layout"}
        </button>
        {edit && (
          <button
            onClick={() => {
              const data = JSON.stringify(layout, null, 2);
              const blob = new Blob([data], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "layout.jsonc";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download layout.jsonc
          </button>
        )}
        <>
          <button onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? "Hide hidden layer" : "Show hidden layer"}
          </button>
          <div className="hidden-tiles">
            {layout.widgets.filter((w) => w.hidden).length} hidden
          </div>
        </>
      </header>
      {/* Spacer to avoid content jump when topbar hides (topbar is fixed) */}
      <div style={{ height: topbarPinned || topbarVisible ? topbarH : 0 }} />
      {/* Reveal tab when topbar hidden */}
      {/* {!topbarVisible && !topbarPinned && (
        <button
          className="topbar-tab"
          onClick={() => setTopbarVisible(true)}
          title="Show bar"
        >
          ▾
        </button>
      )} */}
      <main className="content">
        {err && <div className="error">Error: {err}</div>}
        {!err && (
          <TiledLayout
            layout={layout}
            editMode={edit}
            showHiddenLayer={showHidden}
            onLayoutChange={setLayout}
          />
        )}
        {/* Global timer bar overlay */}
        {layout.timerBar && layout.timerBar.visible && (
          <TimerBar timer={layout.timerBar} />
        )}
        {/* Notifications overlay (non-tile UI) */}
        {Array.isArray(layout.notifications) &&
          layout.notifications.length > 0 && (
            <div
              style={{
                position: "fixed",
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
                pointerEvents: "none",
                zIndex: 2000,
              }}
              aria-hidden={false}
            >
              {renderNotifications(layout.notifications, (key: string) => {
                // Clear any pending timer for this notification
                const timer = noteTimersRef.current.get(key);
                if (timer) {
                  window.clearTimeout(timer);
                  noteTimersRef.current.delete(key);
                }

                setLayout((prev) => ({
                  ...prev,
                  notifications: (prev.notifications || []).filter(
                    (n) => (n.instanceId || n.id) !== key
                  ),
                }));
              })}
            </div>
          )}
      </main>
    </div>
  );
}

function renderNotifications(
  items: Notification[],
  onClose: (id: string) => void
) {
  const groups: Record<string, Notification[]> = {
    "top-left": [],
    "top-right": [],
    "bottom-left": [],
    "bottom-right": [],
  };
  for (const n of items) {
    const key = (n.position || "top-right").toString();
    if (!groups[key]) groups[key] = [];
    groups[key].push(n);
  }

  const corners = Object.entries(groups) as [
    "top-left" | "top-right" | "bottom-left" | "bottom-right",
    Notification[]
  ][];

  return corners.map(([corner, list]) => {
    if (!list.length) return null;
    const posStyle = cornerToStyle(corner);
    return (
      <div key={corner} style={{ ...posStyle, pointerEvents: "none" }}>
        <div
          style={{
            display: "flex",
            flexDirection:
              corner === "bottom-left" || corner === "bottom-right"
                ? "column-reverse"
                : "column",
            gap: 8,
          }}
        >
          {list.map((n) => (
            <div key={n.instanceId || n.id} style={{ pointerEvents: "auto" }}>
              <NotificationBubble note={n} onClose={onClose} />
            </div>
          ))}
        </div>
      </div>
    );
  });
}

function cornerToStyle(
  corner: "top-left" | "top-right" | "bottom-left" | "bottom-right"
) {
  const base: React.CSSProperties = {
    position: "fixed",
    zIndex: 2001,
  };
  const pad = 12;
  switch (corner) {
    case "top-left":
      return { ...base, left: pad, top: pad };
    case "top-right":
      return { ...base, right: pad, top: pad };
    case "bottom-left":
      return { ...base, left: pad, bottom: pad };
    case "bottom-right":
      return { ...base, right: pad, bottom: pad };
  }
}
