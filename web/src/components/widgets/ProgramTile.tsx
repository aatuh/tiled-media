import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  LayoutConfig,
  ProgramWidget,
  Notification,
  NotificationPosition,
} from "../../types";
import { parseJsonc } from "../../utils/jsonc";
import { playNotificationSound } from "../../utils/notificationSound";

type Props = {
  cfg: ProgramWidget;
  layout: LayoutConfig;
  onApply?: (next: LayoutConfig) => void;
};

type Step = any;

export default function ProgramTile({ cfg, layout, onApply }: Props) {
  // Prefer explicit cfg.programMode; fall back to legacy cfg.mode if present.
  // If autostart is explicitly false, force initial mode to "edit".
  const configuredMode = (cfg.programMode ?? (cfg as any).mode ?? "edit") as
    | "edit"
    | "live";
  const initialMode = (cfg.autostart === false ? "edit" : configuredMode) as
    | "edit"
    | "live";
  const [mode, setMode] = useState<"edit" | "live">(initialMode);
  const [text, setText] = useState(
    (cfg.yaml && cfg.yaml.trim().length ? cfg.yaml : "[]") || "[]"
  );
  const [pos, setPos] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const appliedOnEnter = useRef(false);
  const timerRef = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);
  const hideTimersRef = useRef<Map<string, number>>(new Map());
  const forceHiddenRef = useRef<Set<string>>(new Set());
  const opacityTimersRef = useRef<Map<string, number>>(new Map());
  const forcedOpacityRef = useRef<Map<string, number>>(new Map());
  const notificationTimersRef = useRef<Map<string, number>>(new Map());
  const timerBarHideRef = useRef<number | null>(null);
  const latestLayoutRef = useRef<LayoutConfig>(layout);

  const steps = useMemo<Step[]>(() => {
    try {
      const src = (text || "").trim();
      if (!src) {
        setErr(null);
        return [];
      }
      setErr(null);
      const doc = parseJsonc<any>(src); // <= was JSON.parse
      if (!Array.isArray(doc)) return [];
      return doc as Step[];
    } catch (e) {
      setErr((e as Error).message);
      return [];
    }
  }, [text]);

  // If yamlPath is provided, fetch it once on mount/path change.
  useEffect(() => {
    let cancelled = false;
    if (!cfg.yamlPath) return;
    (async () => {
      try {
        const res = await fetch(`/api/program`);
        if (!res.ok) throw new Error(`program: ${res.status}`);
        const body = await res.text();
        if (!cancelled) setText(body || "[]");
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.yamlPath]);

  // Keep a ref to the latest layout so async timers can apply diffs.
  useEffect(() => {
    latestLayoutRef.current = layout;
  }, [layout]);

  function clearHideTimerFor(widgetId: string) {
    const t = hideTimersRef.current.get(widgetId);
    if (t != null) {
      window.clearTimeout(t);
      hideTimersRef.current.delete(widgetId);
    }
  }

  function clearAllHideTimers() {
    for (const [, t] of hideTimersRef.current) {
      window.clearTimeout(t);
    }
    hideTimersRef.current.clear();
  }

  function clearOpacityTimerFor(widgetId: string) {
    const t = opacityTimersRef.current.get(widgetId);
    if (t != null) {
      window.clearTimeout(t);
      opacityTimersRef.current.delete(widgetId);
    }
  }

  function clearAllOpacityTimers() {
    for (const [, t] of opacityTimersRef.current) {
      window.clearTimeout(t);
    }
    opacityTimersRef.current.clear();
  }

  function clearNotificationTimerFor(id: string) {
    const t = notificationTimersRef.current.get(id);
    if (t != null) {
      window.clearTimeout(t);
      notificationTimersRef.current.delete(id);
    }
  }

  function clearAllNotificationTimers() {
    for (const [, t] of notificationTimersRef.current) {
      window.clearTimeout(t);
    }
    notificationTimersRef.current.clear();
  }

  function cloneLayout(base: LayoutConfig): LayoutConfig {
    return {
      grid: { ...base.grid },
      // Preserve ui and topbarPinned if present so program steps don't
      // drop app-level styling or shell prefs.
      ...(base.ui ? { ui: { ...base.ui } } : {}),
      ...(typeof base.topbarPinned === "boolean"
        ? { topbarPinned: base.topbarPinned }
        : {}),
      ...(base.timerBar ? { timerBar: { ...base.timerBar } } : {}),
      widgets: base.widgets.map((w: any) => ({ ...w })),
      ...(base.notifications
        ? { notifications: base.notifications.map((n: any) => ({ ...n })) }
        : {}),
    };
  }

  function clearTimerBarHideTimer() {
    if (timerBarHideRef.current != null) {
      window.clearTimeout(timerBarHideRef.current);
      timerBarHideRef.current = null;
    }
  }

  function applyOne(next: LayoutConfig, step: any, active: boolean) {
    if (!step || typeof step !== "object") return;
    // Ensure timer bar is hidden on any non-sleep active step.
    if (active && !(step && step.sleep != null)) {
      (next as any).timerBar = {
        ...(next as any).timerBar,
        visible: false,
        runId: `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      };
      clearTimerBarHideTimer();
    }
    if (step.playlist) {
      const pl = step.playlist;
      const wid = String(pl.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w && w.type === "audio") {
        const search = Array.isArray(pl.search)
          ? pl.search.map(String)
          : Array.isArray(pl.items)
          ? pl.items.map(String)
          : undefined;
        if (search) (w as any).search = search;
        if (pl.mode) (w as any).shuffle = String(pl.mode) === "random";
        if (active) {
          // Only bump on the active step to avoid reruns when
          // navigating through other steps.
          (w as any).refreshToken = ((w as any).refreshToken || 0) + 1;
        }
      }
    } else if (step.text) {
      const tx = step.text;
      const wid = String(tx.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w && w.type === "text") {
        const items = Array.isArray(tx.items)
          ? tx.items.map(String)
          : Array.isArray(tx.search)
          ? tx.search.map(String)
          : undefined;
        if (items) (w as any).items = items;
        // Ensure text tile is visible whenever items are set.
        (w as any).hidden = false;
        // Cancel any pending auto-hide timers for this widget so it
        // remains visible after updating content.
        if (active) clearHideTimerFor(wid);
        if (active) forceHiddenRef.current.delete(wid);
        // If opacity was forced by a prior opacity timer, clear it.
        if (active && forcedOpacityRef.current.has(wid)) {
          clearOpacityTimerFor(wid);
          forcedOpacityRef.current.delete(wid);
          // Do not force to 1 if explicit opacity is provided below.
          if (tx.opacity == null) {
            (w as any).opacity = 1;
          }
        }
        // Optionally auto-hide after a duration if configured on the
        // text step itself for convenience. When explicit opacity is
        // provided, interpret duration as an opacity duration and
        // optionally schedule an afterOpacity.
        if (active && onApply) {
          const hasOpacity = tx.opacity != null;
          if (hasOpacity) {
            const cur = Math.max(0, Math.min(1, Number(tx.opacity)));
            (w as any).opacity = cur;
            const secs =
              tx.for != null
                ? Number(tx.for)
                : tx.visibleFor != null
                ? Number(tx.visibleFor)
                : null;
            const ms =
              tx.forMs != null
                ? Math.max(0, Math.floor(Number(tx.forMs)))
                : tx.visibleForMs != null
                ? Math.max(0, Math.floor(Number(tx.visibleForMs)))
                : secs != null
                ? Math.max(0, Math.floor(secs * 1000))
                : 0;
            const afterRaw =
              tx.afterOpacity != null ? Number(tx.afterOpacity) : undefined;
            const afterVal =
              afterRaw == null ? undefined : Math.max(0, Math.min(1, afterRaw));
            if (ms > 0 && afterVal != null) {
              clearOpacityTimerFor(wid);
              const to = window.setTimeout(() => {
                const base = latestLayoutRef.current;
                const n2 = cloneLayout(base);
                const w2 = n2.widgets.find((x: any) => x.id === wid);
                if (w2) (w2 as any).opacity = afterVal;
                onApply?.(n2);
                opacityTimersRef.current.delete(wid);
                forcedOpacityRef.current.set(wid, afterVal);
              }, ms);
              opacityTimersRef.current.set(wid, to);
            }
          } else {
            const secs =
              tx.visibleFor != null
                ? Number(tx.visibleFor)
                : tx.for != null
                ? Number(tx.for)
                : null;
            const ms =
              tx.visibleForMs != null
                ? Math.max(0, Math.floor(Number(tx.visibleForMs)))
                : tx.forMs != null
                ? Math.max(0, Math.floor(Number(tx.forMs)))
                : secs != null
                ? Math.max(0, Math.floor(secs * 1000))
                : 0;
            if (ms > 0) {
              clearHideTimerFor(wid);
              const to = window.setTimeout(() => {
                const base = latestLayoutRef.current;
                const n2 = cloneLayout(base);
                const w2 = n2.widgets.find((x: any) => x.id === wid);
                if (w2) (w2 as any).hidden = true;
                onApply?.(n2);
                forceHiddenRef.current.add(wid);
                hideTimersRef.current.delete(wid);
              }, ms);
              hideTimersRef.current.set(wid, to);
            }
          }
        }
      }
    } else if (step.show) {
      const sx = step.show;
      const wid = String(sx.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w) {
        (w as any).hidden = false;
        forceHiddenRef.current.delete(wid);
        if (active && forcedOpacityRef.current.has(wid)) {
          clearOpacityTimerFor(wid);
          forcedOpacityRef.current.delete(wid);
          (w as any).opacity = 1;
        }
        if (active && onApply) {
          const secs =
            sx.forMs != null ? null : sx.for != null ? Number(sx.for) : null;
          const ms =
            sx.forMs != null
              ? Math.max(0, Math.floor(Number(sx.forMs)))
              : secs != null
              ? Math.max(0, Math.floor(secs * 1000))
              : 0;
          if (ms > 0) {
            // Replace any existing timer for this widget
            clearHideTimerFor(wid);
            const to = window.setTimeout(() => {
              // Build from the latest layout snapshot
              const base = latestLayoutRef.current;
              const n2 = cloneLayout(base);
              const w2 = n2.widgets.find((x: any) => x.id === wid);
              if (w2) (w2 as any).hidden = true;
              onApply?.(n2);
              forceHiddenRef.current.add(wid);
              hideTimersRef.current.delete(wid);
            }, ms);
            hideTimersRef.current.set(wid, to);
          }
        }
      }
    } else if (step.hide) {
      const hx = step.hide;
      const wid = String(hx.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w) {
        (w as any).hidden = true;
        // If there was a pending auto-hide, cancel it since we're
        // explicitly hiding now.
        clearHideTimerFor(wid);
        forceHiddenRef.current.add(wid);
      }
    } else if (step.opacity) {
      const ox = step.opacity;
      const wid = String(ox.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w) {
        const valueRaw = ox.value != null ? Number(ox.value) : undefined;
        const value =
          valueRaw == null ? undefined : Math.max(0, Math.min(1, valueRaw));
        if (value != null) (w as any).opacity = value;
        if (active && onApply) {
          const secs =
            ox.for != null ? Number(ox.for) : ox.forMs != null ? null : null;
          const ms =
            ox.forMs != null
              ? Math.max(0, Math.floor(Number(ox.forMs)))
              : secs != null
              ? Math.max(0, Math.floor(secs * 1000))
              : 0;
          const restoreRaw =
            ox.restoreTo != null ? Number(ox.restoreTo) : undefined;
          const restoreTo =
            restoreRaw == null
              ? undefined
              : Math.max(0, Math.min(1, restoreRaw));
          if (ms > 0) {
            clearOpacityTimerFor(wid);
            const to = window.setTimeout(() => {
              const base = latestLayoutRef.current;
              const n2 = cloneLayout(base);
              const w2 = n2.widgets.find((x: any) => x.id === wid);
              if (w2) (w2 as any).opacity = restoreTo ?? 1;
              onApply?.(n2);
              opacityTimersRef.current.delete(wid);
              forcedOpacityRef.current.set(wid, restoreTo ?? 1);
            }, ms);
            opacityTimersRef.current.set(wid, to);
          }
        }
      }
    } else if (step.command) {
      const cx = step.command;
      const wid = String(cx.widget || "");
      const w = next.widgets.find((x: any) => x.id === wid);
      if (w && w.type === "exec") {
        if (cx.exec) (w as any).command = String(cx.exec);
        if (Array.isArray(cx.args)) (w as any).args = cx.args.map(String);
        // Force run at this active step via runToken to bypass autorun=false.
        if (active) {
          (w as any).runToken = `${Date.now()}:${Math.random()
            .toString(36)
            .slice(2, 8)}`;
        }
      }
    } else if (step.notify) {
      const nx = step.notify as any;
      const id =
        String(nx.id || "").trim() || String(nx.message || "").slice(0, 64);
      if (!id) return;
      const msg = String(nx.message || "");
      const position = (nx.position || "top-right") as NotificationPosition;
      const timeoutMsRaw =
        nx.timeoutMs != null
          ? Number(nx.timeoutMs)
          : nx.forMs != null
          ? Number(nx.forMs)
          : nx.for != null
          ? Math.floor(Number(nx.for) * 1000)
          : null;
      const timeoutMs =
        timeoutMsRaw != null ? Math.max(0, Math.floor(timeoutMsRaw)) : 0;
      const instanceId =
        nx.instanceId && String(nx.instanceId).trim()
          ? String(nx.instanceId).trim()
          : `${id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const note: Notification = {
        id,
        instanceId,
        message: msg,
        position,
        ...(nx.bg != null ? { bg: String(nx.bg) } : {}),
        ...(nx.fg != null ? { fg: String(nx.fg) } : {}),
        ...(nx.opacity != null
          ? { opacity: Math.max(0, Math.min(1, Number(nx.opacity))) }
          : {}),
        ...(nx.xOffsetPx != null
          ? { xOffsetPx: Math.max(0, Math.floor(Number(nx.xOffsetPx))) }
          : {}),
        ...(nx.yOffsetPx != null
          ? { yOffsetPx: Math.max(0, Math.floor(Number(nx.yOffsetPx))) }
          : {}),
        ...(timeoutMs > 0 ? { timeoutMs } : {}),
        ...(nx.sound != null ? { sound: String(nx.sound) } : {}),
        ...(nx.soundVolume != null
          ? { soundVolume: Math.max(0, Math.min(1, Number(nx.soundVolume))) }
          : {}),
      };
      if (active) {
        const list = Array.isArray((next as any).notifications)
          ? ((next as any).notifications as Notification[])
          : (((next as any).notifications = []),
            (next as any).notifications as Notification[]);
        // Allow multiple instances with the same id; de-dupe by instanceId.
        const ix = list.findIndex(
          (n) => (n.instanceId || "") === (note.instanceId || "")
        );
        const isNewNotification = ix < 0;
        if (ix >= 0) list[ix] = { ...list[ix], ...note };
        else list.push(note);

        // Play sound for new notifications
        if (
          isNewNotification &&
          (note.sound || note.soundVolume !== undefined)
        ) {
          playNotificationSound(note.sound, note.soundVolume);
        }
      }
      if (active && onApply && timeoutMs > 0) {
        const key = note.instanceId || id;
        clearNotificationTimerFor(key);
        const to = window.setTimeout(() => {
          const base = latestLayoutRef.current;
          const n2 = cloneLayout(base);
          const arr = (n2 as any).notifications as Notification[] | undefined;
          if (Array.isArray(arr)) {
            (n2 as any).notifications = arr.filter(
              (x) => (x.instanceId || x.id) !== key
            );
          }
          onApply?.(n2);
          notificationTimersRef.current.delete(key);
        }, timeoutMs);
        notificationTimersRef.current.set(key, to);
      }
    } else if (step.dismiss) {
      const dx = step.dismiss as any;
      const id = String(dx.id || "").trim();
      const instanceId = dx.instanceId ? String(dx.instanceId).trim() : "";
      if (!id && !instanceId) return;
      const arr = (next as any).notifications as Notification[] | undefined;
      if (Array.isArray(arr)) {
        (next as any).notifications = arr.filter((x) =>
          instanceId ? (x.instanceId || "") !== instanceId : x.id !== id
        );
      }
      if (active) clearNotificationTimerFor(instanceId || id);
    } else if (step.sleep) {
      const secs = Number(step.sleep);
      const ms = Math.max(0, Math.floor(secs * 1000));
      // If layout defines a timerBar config, toggle it on and set duration.
      const runId = `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      (next as any).timerBar = {
        ...(next as any).timerBar,
        enabled: (next as any).timerBar?.enabled ?? true,
        visible: true,
        durationMs: ms,
        runId,
      };
      if (active && onApply) {
        // Schedule a hide at the end of the sleep duration in case
        // we don't auto-advance (e.g., when it's the last step).
        clearTimerBarHideTimer();
        timerBarHideRef.current = window.setTimeout(() => {
          const base = latestLayoutRef.current;
          const n2 = cloneLayout(base);
          if (n2.timerBar) {
            n2.timerBar = {
              ...n2.timerBar,
              visible: false,
              runId: `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
            } as any;
          }
          onApply?.(n2);
          timerBarHideRef.current = null;
        }, ms);
      }
    } else if (step.comment) {
      // Explicit comment step: intentionally a no-op
    }
  }

  function applyProgramUpTo(idx: number) {
    let next = cloneLayout(layout);
    for (let i = 0; i <= idx && i < steps.length; i++) {
      applyOne(next, steps[i], i === idx);
    }
    // Apply forced visibility overlays last so they persist across
    // reapplications of prior steps.
    if (forceHiddenRef.current.size) {
      for (const wid of forceHiddenRef.current) {
        const w = next.widgets.find((x: any) => x.id === wid);
        if (w) (w as any).hidden = true;
      }
    }
    if (forcedOpacityRef.current.size) {
      for (const [wid, val] of forcedOpacityRef.current) {
        const w = next.widgets.find((x: any) => x.id === wid);
        if (w) (w as any).opacity = val;
      }
    }
    onApply?.(next);
  }

  function applyStep(stepIdx: number) {
    setPos(stepIdx);
    if (!onApply || steps.length === 0) return;
    applyProgramUpTo(stepIdx);
  }

  // Auto-apply current step when entering live mode (once per entry)
  useEffect(() => {
    if (mode !== "live") {
      appliedOnEnter.current = false;
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Hide timer bar when leaving live mode.
      try {
        if (onApply) {
          const base = latestLayoutRef.current;
          const n2 = cloneLayout(base);
          if (n2.timerBar) {
            n2.timerBar = {
              ...n2.timerBar,
              visible: false,
              runId: `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
            } as any;
          }
          onApply(n2);
        }
      } catch {}
      clearTimerBarHideTimer();
      setPaused(false);
      clearAllHideTimers();
      clearAllOpacityTimers();
      clearAllNotificationTimers();
      forcedOpacityRef.current.clear();
      return;
    }
    if (!appliedOnEnter.current && steps.length > 0 && onApply) {
      appliedOnEnter.current = true;
      applyProgramUpTo(pos);
    }
  }, [mode, steps.length, pos, onApply]);

  function computeStepDelayMs(step: any): number {
    if (step && typeof step === "object" && step.sleep != null) {
      const secs = Number(step.sleep);
      const ms = Math.max(0, Math.floor(secs * 1000));
      return ms;
    }
    if (step && typeof step === "object" && step.comment != null) {
      // Comment steps should not add delay; skip immediately.
      return 0;
    }
    const fallback = cfg.stepDelayMs == null ? 1000 : Number(cfg.stepDelayMs);
    return Math.max(0, Math.floor(fallback));
  }

  // Auto-advance in live mode after each step's delay
  useEffect(() => {
    // Always clear any previous timer first on dependency change
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (mode !== "live") return;
    if (steps.length === 0) return;
    if (pos >= steps.length) return;
    if (paused) return;

    const current = steps[pos];
    const delayMs = computeStepDelayMs(current);
    if (pos >= steps.length - 1) {
      // Last step: do not auto-advance beyond the end
      return;
    }
    timerRef.current = window.setTimeout(() => {
      // Hide timer bar when leaving a sleep step.
      try {
        if (onApply) {
          const base = latestLayoutRef.current;
          const n2 = cloneLayout(base);
          if (n2.timerBar) {
            n2.timerBar = {
              ...n2.timerBar,
              visible: false,
              runId: `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
            } as any;
          }
          onApply(n2);
        }
        // If a delayed hide was scheduled, clear it since we hid now.
        clearTimerBarHideTimer();
      } catch {}
      applyStep(Math.min(steps.length - 1, pos + 1));
    }, delayMs);

    return () => {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Do not clear auto-hide timers here; those should persist across
      // step boundary changes while in live mode.
    };
  }, [mode, pos, steps, paused]);

  return (
    <div className="tile program">
      <div className="tile-body" style={{ padding: 8, height: "100%" }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <button onClick={() => setMode("edit")} disabled={mode === "edit"}>
            Edit
          </button>
          <button onClick={() => setMode("live")} disabled={mode === "live"}>
            Live
          </button>
        </div>
        {mode === "edit" ? (
          <div
            style={{ height: "100%", display: "flex", flexDirection: "column" }}
          >
            {cfg.title && cfg.showTitle && (
              <div className="muted" style={{ marginBottom: 8 }}>
                {cfg.title}
              </div>
            )}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ flex: 1, width: "100%" }}
            />
            {err && <div className="error">{err}</div>}
          </div>
        ) : (
          <div
            style={{ height: "100%", display: "flex", flexDirection: "column" }}
          >
            {cfg.title && cfg.showTitle && (
              <div className="muted" style={{ marginBottom: 8 }}>
                {cfg.title}
              </div>
            )}
            {err && <div className="error">{err}</div>}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <button
                onClick={() => applyStep(0)}
                disabled={steps.length === 0}
              >
                Restart
              </button>
              <button
                onClick={() => applyStep(Math.max(0, pos - 1))}
                disabled={steps.length === 0 || pos <= 0}
              >
                ◀ Prev
              </button>
              <button onClick={() => setPaused((p) => !p)}>
                {paused ? "Resume" : "Pause"}
              </button>
              <div style={{ alignSelf: "center" }}>
                {steps.length ? `Step ${pos + 1}/${steps.length}` : "No steps"}
              </div>
              <button
                onClick={() => applyStep(Math.min(steps.length - 1, pos + 1))}
                disabled={steps.length === 0 || pos >= steps.length - 1}
              >
                Next ▶
              </button>
            </div>
            <div style={{ overflow: "auto", flex: 1 }}>
              <pre style={{ margin: 0 }}>
                {JSON.stringify(steps[pos] || null, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
