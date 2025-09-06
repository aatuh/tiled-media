import React, { useEffect, useState } from "react";
import type { ExecWidget } from "../../types";

type Props = { cfg: ExecWidget };

export default function ExecTile({ cfg }: Props) {
  const [out, setOut] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState<boolean>(false);

  async function runOnce() {
    try {
      setRunning(true);
      setErr(null);
      const params = new URLSearchParams();
      params.set("cmd", cfg.command);
      if (cfg.args && cfg.args.length) {
        params.set("args", JSON.stringify(cfg.args));
      }
      if ((cfg as any).id) params.set("wid", String((cfg as any).id));
      const res = await fetch(`/api/exec?${params.toString()}`);
      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const parts: string[] = [];
        const msg = data?.error || `exec failed: ${res.status}`;
        parts.push(msg);
        const exitCode = data?.exitCode;
        const signal = data?.signal;
        if (exitCode != null) parts.push(`exitCode=${exitCode}`);
        if (signal) parts.push(`signal=${signal}`);
        const short = (s: unknown, n = 600) => {
          if (s == null) return undefined;
          const v = String(s);
          if (v.length <= n) return v;
          return v.slice(0, n) + `\n... (truncated)`;
        };
        const sOut = short(data?.stdout);
        const sErr = short(data?.stderr);
        if (sErr) parts.push(`stderr:\n${sErr}`);
        if (sOut) parts.push(`stdout:\n${sOut}`);
        setErr(parts.join("\n"));
        // Preserve any useful output in the view when available.
        if (sOut || sErr) {
          setOut(`${sOut || ""}${sErr ? `\n${sErr}` : ""}`);
        }
        return;
      }
      const okData = (data || {}) as { stdout?: string; stderr?: string };
      setOut(
        (okData.stdout || "") + (okData.stderr ? `\n${okData.stderr}` : "")
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (cfg.autorun === false) return;
    void runOnce();
  }, [cfg.command, JSON.stringify(cfg.args || []), cfg.autorun]);

  useEffect(() => {
    if (cfg.autorun === false) return;
    if (!cfg.intervalMs || cfg.intervalMs === -1) return;
    const ms = Math.max(500, cfg.intervalMs);
    const t = setInterval(() => {
      void runOnce();
    }, ms);
    return () => clearInterval(t);
  }, [
    cfg.intervalMs,
    cfg.command,
    JSON.stringify(cfg.args || []),
    cfg.autorun,
  ]);

  // Force a one-shot run when runToken changes, regardless of autorun.
  useEffect(() => {
    if (cfg.runToken == null) return;
    void runOnce();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.runToken]);

  return (
    <div className="tile exec">
      <div className="tile-body" style={{ padding: 8 }}>
        {cfg.title && cfg.showTitle && (
          <div className="muted" style={{ marginBottom: 8 }}>
            {cfg.title}
          </div>
        )}
        {err && <div className="error">Error: {err}</div>}
        {!err && (
          <pre
            style={{
              margin: 0,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: 14,
              lineHeight: 1.3,
            }}
          >
            {out}
          </pre>
        )}
        <div style={{ marginTop: 8 }}>
          <button onClick={() => void runOnce()} disabled={running}>
            {running ? "Running…" : "Run"}
          </button>
        </div>
      </div>
    </div>
  );
}
