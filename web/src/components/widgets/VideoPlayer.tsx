import React, { useEffect, useMemo, useRef, useState } from "react";
import { fetchFiles } from "../../api";
import { shuffled } from "../../utils/shuffle";
import type { FileItem, VideoWidget } from "../../types";

type Props = { cfg: VideoWidget };

export default function VideoPlayer({ cfg }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const errorSkipsRef = useRef(0);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [filter, setFilter] = useState("");
  const controlsEnabled = cfg.controls ?? true;
  const [idle, setIdle] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const [containerSize, setContainerSize] = useState({
    width: 0,
    height: 0,
  });
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
  const [computedFit, setComputedFit] = useState<"contain" | "cover">(
    cfg.fit || "contain"
  );

  const playlist = useMemo(() => {
    const onlyVideos = files.filter((f) => f.kind === "video");
    return cfg.shuffle ? shuffled(onlyVideos) : onlyVideos;
  }, [files, cfg.shuffle]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchFiles(cfg.path, ["video"]);
        if (!cancelled) {
          setFiles(res.files);
          setIdx(0);
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.path]);

  const next = () => {
    setIdx((i) => (playlist.length ? (i + 1) % playlist.length : 0));
  };

  const prev = () => {
    setIdx((i) =>
      playlist.length ? (i - 1 + playlist.length) % playlist.length : 0
    );
  };

  const cur = playlist[idx];

  // Reset consecutive error skip counter when current changes
  useEffect(() => {
    errorSkipsRef.current = 0;
  }, [cur?.url]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return playlist.map((f, i) => ({ f, i }));
    return playlist
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => f.name.toLowerCase().includes(q));
  }, [playlist, filter]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    return () => {
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
    };
  }, [cur?.url]);

  // Track intrinsic video size as frames render to pick up rotation
  useEffect(() => {
    const el = videoRef.current as any;
    if (!el) return;
    let cancelled = false;
    let intervalId: number | null = null;

    const updateSize = () => {
      if (cancelled) return;
      const vw = el.videoWidth as number;
      const vh = el.videoHeight as number;
      if (vw > 0 && vh > 0) setVideoSize({ width: vw, height: vh });
    };

    const tick = () => {
      if (cancelled) return;
      updateSize();
      if (typeof el.requestVideoFrameCallback === "function") {
        el.requestVideoFrameCallback(() => tick());
      }
    };

    if (typeof el.requestVideoFrameCallback === "function") {
      tick();
    } else {
      updateSize();
      intervalId = window.setInterval(updateSize, 500);
    }

    return () => {
      cancelled = true;
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [cur?.url]);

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
    const { width: vw, height: vh } = videoSize;
    if (cw > 0 && ch > 0 && vw > 0 && vh > 0) {
      const containerRatio = cw / ch;
      const videoRatio = vw / vh;
      setComputedFit(videoRatio < containerRatio ? "contain" : "cover");
    } else {
      // When sizes are unknown, avoid accidental crop
      setComputedFit("contain");
    }
  }, [cfg.fit, containerSize, videoSize]);

  // Idle detection lifecycle cleanup
  useEffect(() => {
    return () => {
      if (idleTimerRef.current != null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, []);

  const scheduleIdle = () => {
    if (idleTimerRef.current != null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    idleTimerRef.current = window.setTimeout(() => setIdle(true), 2000);
  };

  return (
    <div
      className={`tile video ${controlsEnabled ? "controls-on" : ""} ${
        idle ? "idle" : ""
      }`}
    >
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
        {!err && !cur && <div>No videos found in "{cfg.path}"</div>}
        {cur && (
          <video
            key={cur.url}
            ref={videoRef}
            src={cur.url}
            controls={cfg.controls ?? true}
            autoPlay={cfg.autoplay ?? true}
            muted={cfg.muted ?? true}
            loop={cfg.loop ?? false}
            onLoadedMetadata={() => {
              const el = videoRef.current;
              if (!el) return;
              // Clear any previous error when a new video loads
              setErr(null);
              setVideoSize({ width: el.videoWidth, height: el.videoHeight });
            }}
            onError={() => {
              // Skip files the browser cannot play and avoid getting stuck
              const total = Math.max(playlist.length, 1);
              errorSkipsRef.current += 1;
              if (errorSkipsRef.current >= total) {
                setErr(`No playable videos in "${cfg.path}"`);
                return;
              }
              next();
            }}
            onEnded={() => {
              if (cfg.loop) return;
              // For single-item playlists, restart the same video
              if (playlist.length === 1) {
                videoRef.current?.play();
              } else {
                next();
              }
            }}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: computedFit,
              objectPosition: "50% 50%",
            }}
          />
        )}
        {cur && (
          <div className="overlay-zones">
            <button
              className="zone zone-left"
              aria-label="Previous"
              onClick={prev}
            >
              <span className="icon">◀</span>
            </button>
            <button
              className="zone zone-center"
              aria-label={isPlaying ? "Pause" : "Play"}
              onClick={() => {
                const el = videoRef.current;
                if (!el) return;
                if (el.paused) el.play();
                else el.pause();
              }}
            >
              <span className="icon">{isPlaying ? "⏸" : "▶"}</span>
            </button>
            <button
              className="zone zone-right"
              aria-label="Next"
              onClick={next}
            >
              <span className="icon">▶</span>
            </button>
          </div>
        )}
        {cur && (
          <button
            className="playlist-toggle"
            title="Toggle playlist"
            onClick={() => setShowList((v) => !v)}
          >
            ☰
          </button>
        )}
        {cur && (
          <div className="overlay-filename" title={cur.name}>
            {cur.name}
          </div>
        )}
        {playlist.length > 0 && (
          <div className={`video-playlist ${showList ? "show" : ""}`}>
            {showList && (
              <button
                className="playlist-close"
                onClick={() => setShowList(false)}
                aria-label="Close playlist"
                title="Close"
              >
                ✕
              </button>
            )}
            {showList && (
              <div className="playlist-search" style={{ padding: 8 }}>
                <input
                  type="text"
                  placeholder="Search..."
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            )}
            {filtered.map(({ f, i }) => (
              <button
                key={f.url}
                className={`video-track ${i === idx ? "active" : ""}`}
                onClick={() => setIdx(i)}
                title={f.name}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
