import React, { useEffect, useMemo, useRef, useState } from "react";
import { fetchFiles, searchFiles } from "../../api";
import { shuffled } from "../../utils/shuffle";
import type { FileItem, AudioWidget } from "../../types";

type Props = {
  cfg: AudioWidget;
  onPatch?: (patch: Partial<AudioWidget>) => void;
};

export default function AudioPlayer({ cfg, onPatch }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [showVolume, setShowVolume] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(
    Math.min(1, Math.max(0, cfg.volume ?? 1))
  );
  const [filter, setFilter] = useState("");

  const playlist = useMemo(() => {
    const onlyAudio = files.filter((f) => f.kind === "audio");
    return cfg.shuffle ? shuffled(onlyAudio) : onlyAudio;
  }, [files, cfg.shuffle]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (cfg.search && cfg.search.length > 0) {
          const picks = await searchFiles(cfg.search, ["audio"], cfg.path);
          const matched = picks
            .map((p) => p.match)
            .filter(Boolean) as FileItem[];
          if (!cancelled) {
            setFiles(matched);
            setIdx(0);
          }
        } else {
          const res = await fetchFiles(cfg.path, ["audio"]);
          if (!cancelled) {
            setFiles(res.files);
            setIdx(0);
          }
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.path, JSON.stringify(cfg.search || []), cfg.refreshToken]);

  const next = () => {
    setIdx((i) => (playlist.length ? (i + 1) % playlist.length : 0));
  };

  const prev = () => {
    setIdx((i) =>
      playlist.length ? (i - 1 + playlist.length) % playlist.length : 0
    );
  };

  const cur = playlist[idx];

  // When the playlist changes, reset and reload the audio element so
  // changes applied by the Program tile take effect immediately.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    try {
      el.load();
      if (cfg.autoplay ?? true) {
        void el.play().catch(() => {});
      }
    } catch {
      // ignore
    }
  }, [playlist.map((f) => f.url).join("|")]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return playlist.map((f, i) => ({ f, i }));
    return playlist
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => f.name.toLowerCase().includes(q));
  }, [playlist, filter]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onLoaded = () => {
      setDuration(el.duration || 0);
      setCurrentTime(el.currentTime || 0);
      setIsPlaying(!el.paused);
      el.volume = volume;
    };
    const onTime = () => setCurrentTime(el.currentTime || 0);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onVol = () => setVolume(el.volume);
    el.addEventListener("loadedmetadata", onLoaded);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("volumechange", onVol);
    return () => {
      el.removeEventListener("loadedmetadata", onLoaded);
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("volumechange", onVol);
    };
  }, [cur?.url]);

  const fmt = (t: number) => {
    if (!isFinite(t) || t <= 0) return "0:00";
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60)
      .toString()
      .padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div className="tile audio">
      <div className="tile-body audio-body">
        {err && <div className="error">Error: {err}</div>}
        {!err && !cur && <div>No audio files in "{cfg.path}"</div>}
        {cur && (
          <div className="audio-controls">
            <button onClick={prev} title="Previous" className="ac-btn">
              ⏭
            </button>
            <button
              onClick={() => {
                const el = audioRef.current;
                if (!el) return;
                if (el.paused) el.play();
                else el.pause();
              }}
              title={isPlaying ? "Pause" : "Play"}
              className="ac-btn"
            >
              {isPlaying ? "⏸" : "▶"}
            </button>
            <div className="ac-time">{fmt(currentTime)}</div>
            <div className="ac-progress">
              <input
                type="range"
                min={0}
                max={duration || 0}
                value={Math.min(currentTime, duration || 0)}
                onChange={(e) => {
                  const el = audioRef.current;
                  if (!el) return;
                  const t = Number(e.target.value);
                  el.currentTime = t;
                  setCurrentTime(t);
                }}
              />
            </div>
            <div className="ac-time">{fmt(duration)}</div>
            <div className="ac-volume-wrap">
              <button
                className="ac-btn"
                title="Volume"
                onClick={() => setShowVolume((v) => !v)}
              >
                🔊
              </button>
              {showVolume && (
                <div className="ac-volume-pop">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => {
                      const el = audioRef.current;
                      if (!el) return;
                      const v = Number(e.target.value);
                      el.volume = v;
                      setVolume(v);
                      onPatch?.({ volume: v });
                    }}
                  />
                </div>
              )}
            </div>
            <button
              className="ac-btn ac-playlist"
              title="Toggle playlist"
              onClick={() => setShowList((s) => !s)}
            >
              ☰
            </button>
          </div>
        )}
        {cur && (
          <div className="overlay-filename" title={cur.name}>
            {cur.name}
          </div>
        )}
        <audio
          key={cur?.url || "empty"}
          ref={audioRef}
          src={cur?.url}
          controls={false}
          autoPlay={cfg.autoplay ?? true}
          onEnded={() => {
            if (cfg.loop) {
              audioRef.current?.play();
            } else {
              // For single-item playlists, restart the same song
              if (playlist.length === 1) {
                audioRef.current?.play();
              } else {
                next();
              }
            }
          }}
          style={{ display: "none" }}
        />
        {playlist.length > 0 && (
          <div className={`audio-playlist ${showList ? "show" : ""}`}>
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
                className={`audio-track ${i === idx ? "active" : ""}`}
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
