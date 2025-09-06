import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import {
  fetchFiles,
  fetchSlideshowOverrides,
  saveSlideshowOverride,
} from "../../api";
import { shuffled } from "../../utils/shuffle";
import type { FileItem, SlideshowWidget } from "../../types";

type Props = { cfg: SlideshowWidget };

export default function ImageSlideshow({ cfg }: Props) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [running, setRunning] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const [idle, setIdle] = useState(false);

  // Index of the image being preloaded. When it finishes loading,
  // it will replace the currently displayed image (`idx`).
  const [pendingIdx, setPendingIdx] = useState<number | null>(null);
  const [pendingReady, setPendingReady] = useState(false);

  const [containerSize, setContainerSize] = useState({
    width: 0,
    height: 0,
  });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [computedFit, setComputedFit] = useState<"contain" | "cover">(
    cfg.fit || "contain"
  );

  const images = useMemo(() => {
    const imgs = files.filter((f) => f.kind === "image");
    return cfg.shuffle ? shuffled(imgs) : imgs;
  }, [files, cfg.shuffle]);

  // Per-image interval overrides (ms), keyed by image hash id or URL.
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef<number | null>(null);
  const [hoveringInterval, setHoveringInterval] = useState(false);
  const wasRunningRef = useRef<boolean>(true);

  const getEffectiveMs = useCallback(
    (item: FileItem | null | undefined) => {
      const baseMs = Math.max(500, cfg.intervalMs ?? 5000);
      if (!item) return baseMs;
      const id = (item.id as string) || "";
      const url = item.url;
      const preferred = id && overrides[id] != null ? overrides[id] : undefined;
      const fallback = url ? overrides[url] : undefined;
      return Math.max(500, preferred ?? fallback ?? baseMs);
    },
    [cfg.intervalMs, overrides]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchFiles(cfg.path, ["image"]);
        if (!cancelled) {
          setFiles(res.files);
          setIdx(0);
          setPendingIdx(null);
          setPendingReady(false);
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.path]);

  // Load overrides for this widget id (if provided via cfg.id)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchSlideshowOverrides(cfg.id as any);
        if (!cancelled && data && typeof data === "object") {
          const raw = data as any;
          const flat: Record<string, number> = {};
          for (const k of Object.keys(raw)) {
            const v = raw[k];
            if (typeof v === "number") {
              flat[k] = v;
            } else if (
              v &&
              typeof v === "object" &&
              typeof v.intervalMs === "number"
            ) {
              flat[k] = v.intervalMs as number;
            }
          }
          setOverrides(flat);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.id]);

  const queueAdvance = useCallback(
    (delta: number) => {
      if (images.length === 0) return;
      const base = pendingIdx ?? idx;
      const next = (base + delta + images.length) % images.length;
      setPendingIdx(next);
      setPendingReady(false);
    },
    [images.length, idx, pendingIdx]
  );

  useEffect(() => {
    if (!running || hoveringInterval || images.length === 0) return;
    const curItem = images[pendingIdx ?? idx];
    const ms = getEffectiveMs(curItem);
    const t = setInterval(() => {
      if (pendingIdx == null) {
        const next = (idx + 1) % images.length;
        setPendingIdx(next);
        setPendingReady(false);
      }
    }, ms);
    return () => clearInterval(t);
  }, [running, hoveringInterval, images, idx, pendingIdx, getEffectiveMs]);

  // When the pending image has finished loading, swap it in.
  useEffect(() => {
    if (hoveringInterval) return;
    if (pendingIdx == null || !pendingReady) return;
    setIdx(pendingIdx);
    setPendingIdx(null);
    setPendingReady(false);
  }, [pendingIdx, pendingReady, hoveringInterval]);

  const cur = images[idx];
  const pending = pendingIdx != null ? images[pendingIdx] : null;

  // Track container resize
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0].contentRect;
      setContainerSize({ width: cr.width, height: cr.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Recompute fit when sizes or config change
  useEffect(() => {
    const desired = cfg.fit || "contain";
    if (desired === "contain") {
      setComputedFit("contain");
      return;
    }
    const { width: cw, height: ch } = containerSize;
    const { width: iw, height: ih } = imageSize;
    if (cw > 0 && ch > 0 && iw > 0 && ih > 0) {
      const containerRatio = cw / ch;
      const imageRatio = iw / ih;
      // If image is more portrait than the container, avoid vertical crop
      setComputedFit(imageRatio < containerRatio ? "contain" : "cover");
    } else {
      setComputedFit(desired);
    }
  }, [cfg.fit, containerSize, imageSize]);

  // Idle detection while hovered to auto-hide hover controls
  useEffect(() => {
    return () => {
      if (idleTimerRef.current != null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, []);

  const scheduleIdle = useCallback(() => {
    if (idleTimerRef.current != null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    idleTimerRef.current = window.setTimeout(() => {
      setIdle(true);
    }, 2000);
  }, []);

  return (
    <div className={`tile slideshow ${idle ? "idle" : ""}`}>
      <div
        className="tile-body"
        ref={bodyRef}
        onMouseEnter={() => {
          setIdle(false);
          scheduleIdle();
        }}
        onMouseLeave={() => {
          if (idleTimerRef.current != null) {
            window.clearTimeout(idleTimerRef.current);
            idleTimerRef.current = null;
          }
          setIdle(false);
        }}
        onMouseMove={() => {
          if (idle) setIdle(false);
          scheduleIdle();
        }}
      >
        {err && <div className="error">Error: {err}</div>}
        {!err && !cur && <div>No images in "{cfg.path}"</div>}
        {cur && (
          <>
            <img
              key={cur.url}
              src={cur.url}
              alt={cur.name}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: computedFit,
                objectPosition: "50% 50%",
              }}
              onLoad={(e) =>
                setImageSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                })
              }
            />
            {pending && (
              <img
                key={pending.url + "-preload"}
                src={pending.url}
                alt={pending.name}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: computedFit,
                  objectPosition: "50% 50%",
                  opacity: 0,
                  pointerEvents: "none",
                }}
                onLoad={() => setPendingReady(true)}
              />
            )}
            <div className="overlay-zones">
              <button
                className="zone zone-left"
                aria-label="Previous"
                onClick={() => queueAdvance(-1)}
              >
                <span className="icon">◀</span>
              </button>
              <button
                className="zone zone-center"
                aria-label={running ? "Pause" : "Play"}
                onClick={() => setRunning((r) => !r)}
              >
                <span className="icon">{running ? "⏸" : "▶"}</span>
              </button>
              <button
                className="zone zone-right"
                aria-label="Next"
                onClick={() => queueAdvance(1)}
              >
                <span className="icon">▶</span>
              </button>
            </div>
            {/* Interval controls on hover (bottom-right) */}
            <div
              className="overlay-controls"
              style={{ position: "absolute", right: 8, bottom: 8 }}
              onMouseEnter={() => {
                wasRunningRef.current = running;
                setRunning(false);
                setHoveringInterval(true);
              }}
              onMouseLeave={() => {
                setHoveringInterval(false);
                if (wasRunningRef.current) setRunning(true);
              }}
            >
              <button
                className="btn-interval"
                title="-1s"
                onClick={async (e) => {
                  e.stopPropagation();
                  const url = cur.url;
                  const id = (cur.id as string) || "";
                  const curMs = getEffectiveMs(cur);
                  const nextMs = Math.max(500, curMs - 1000);
                  setOverrides((o) => ({
                    ...o,
                    ...(id ? { [id]: nextMs } : {}),
                    [url]: nextMs,
                  }));
                  setHint(`${Math.round(nextMs / 1000)}s`);
                  if (hintTimer.current) window.clearTimeout(hintTimer.current);
                  hintTimer.current = window.setTimeout(
                    () => setHint(null),
                    700
                  );
                  try {
                    await saveSlideshowOverride(
                      String(cfg.id),
                      url,
                      nextMs,
                      id,
                      cur.name
                    );
                  } catch {
                    // ignore
                  }
                }}
              >
                −1s
              </button>
              <button
                className="btn-interval"
                title="+1s"
                onClick={async (e) => {
                  e.stopPropagation();
                  const url = cur.url;
                  const id = (cur.id as string) || "";
                  const curMs = getEffectiveMs(cur);
                  const nextMs = curMs + 1000;
                  setOverrides((o) => ({
                    ...o,
                    ...(id ? { [id]: nextMs } : {}),
                    [url]: nextMs,
                  }));
                  setHint(`${Math.round(nextMs / 1000)}s`);
                  if (hintTimer.current) window.clearTimeout(hintTimer.current);
                  hintTimer.current = window.setTimeout(
                    () => setHint(null),
                    700
                  );
                  try {
                    await saveSlideshowOverride(
                      String(cfg.id),
                      url,
                      nextMs,
                      id,
                      cur.name
                    );
                  } catch {
                    // ignore
                  }
                }}
              >
                +1s
              </button>
            </div>
            {(hint || hoveringInterval) && (
              <div
                className="overlay-hint"
                style={{
                  position: "absolute",
                  right: 8,
                  bottom: 44,
                  background: "rgba(0,0,0,0.6)",
                  color: "#fff",
                  padding: "2px 6px",
                  borderRadius: 4,
                }}
              >
                {hint ?? `${Math.round(getEffectiveMs(cur) / 1000)}s`}
              </div>
            )}
            <div className="overlay-filename" title={cur.name}>
              {cur.name}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
