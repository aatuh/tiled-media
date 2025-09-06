import express from "express";
import morgan from "morgan";
import path from "path";
import fs from "fs/promises";
import { existsSync, statSync } from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { parseJsonc } from "./jsonc";

/**
 * Simple API server that:
 *  - Serves local media files under /media
 *  - Lists files by type (video, audio, image) under /api/list
 *
 * Media root is /app/media inside the container. We always verify
 * requested paths stay within this root to avoid directory escape.
 */

const app = express();
const port = Number(process.env.PORT || 4000);
const MEDIA_ROOT = path.resolve(process.cwd(), "media");
// Allow separating configuration files from the app code directory.
// When CONFIG_DIR is set, read/write config under that directory.
const CONFIG_DIR = path.resolve(process.env.CONFIG_DIR || process.cwd());
const LAYOUT_PATH = path.resolve(CONFIG_DIR, "layout.jsonc");
const PROGRAM_PATH = path.resolve(CONFIG_DIR, "program.jsonc");
const SLIDESHOW_OVERRIDES_PATH = path.resolve(
  CONFIG_DIR,
  "slideshow_overrides.jsonc"
);

type Kind = "video" | "audio" | "image";

const EXT_KIND: Record<Kind, string[]> = {
  video: [".mp4", ".webm", ".m4v", ".mov"],
  audio: [".mp3", ".ogg", ".wav", ".m4a", ".flac"],
  image: [".jpg", ".jpeg", ".png", ".webp", ".gif"],
};

app.use(morgan("dev"));
app.use(express.json({ limit: "1mb" }));

/**
 * Ensures a requested subpath is inside MEDIA_ROOT.
 */
function resolveSafe(subpath: string): string {
  const normalized = path.normalize("/" + (subpath || ""));
  const abs = path.resolve(MEDIA_ROOT, "." + normalized);
  if (!abs.startsWith(MEDIA_ROOT)) {
    throw new Error("Path escapes media root");
  }
  return abs;
}

/**
 * Scans a directory for files matching kinds. Recursion is optional.
 */
function fnv1a32(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Convert to unsigned and hex
  return (h >>> 0).toString(16);
}

/**
 * Trim/stdout/stderr strings to a sane size and coerce to string.
 */
function sanitizeStream(
  value: unknown,
  maxLen: number = 8000
): string | undefined {
  if (value == null) return undefined;
  const s = String(value);
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen) + `\n... (truncated ${s.length - maxLen} chars)`;
}

/**
 * Build a structured JSON payload for command execution failures.
 */
function buildExecErrorPayload(err: any) {
  const exitCode =
    typeof err?.code === "number" ? (err.code as number) : undefined;
  const signal = err?.signal ? String(err.signal) : undefined;
  const stdout = sanitizeStream(err?.stdout);
  const stderr = sanitizeStream(err?.stderr);
  const message = String(err?.message || "exec failed");
  return { message, exitCode, signal, stdout, stderr };
}

async function listFiles(
  dirAbs: string,
  kinds: Kind[],
  recursive: boolean
): Promise<
  {
    id: string;
    url: string;
    name: string;
    ext: string;
    kind: Kind;
  }[]
> {
  const queue: string[] = [dirAbs];
  const results: {
    id: string;
    url: string;
    name: string;
    ext: string;
    kind: Kind;
  }[] = [];

  while (queue.length) {
    const cur = queue.shift() as string;
    const entries = await fs.readdir(cur, { withFileTypes: true });

    for (const e of entries) {
      const full = path.join(cur, e.name);
      const rel = path.relative(MEDIA_ROOT, full);
      if (e.isDirectory()) {
        if (recursive) queue.push(full);
        continue;
      }
      const ext = path.extname(e.name).toLowerCase();
      const kind = (Object.keys(EXT_KIND) as Kind[]).find((k) =>
        EXT_KIND[k].includes(ext)
      );
      if (!kind) continue;
      if (!kinds.includes(kind)) continue;

      const url = "/media/" + rel.split(path.sep).join("/");
      const id = fnv1a32(rel);
      results.push({ id, url, name: e.name, ext, kind });
    }
  }

  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

/**
 * Layout read/write endpoints
 */
app.get("/api/layout", async (_req, res) => {
  try {
    // Try layout.json, then layout.jsonc for convenience
    let txt: string | null = null;
    try {
      txt = await fs.readFile(LAYOUT_PATH, "utf8");
    } catch (err: any) {
      if (err && err.code === "ENOENT") {
        const alt = LAYOUT_PATH.replace(/\.json$/i, ".jsonc");
        if (existsSync(alt)) {
          txt = await fs.readFile(alt, "utf8");
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
    const json = parseJsonc(txt!);
    res.json(json);
  } catch (err: any) {
    if (err && err.code === "ENOENT") {
      return res.status(404).json({ error: "Layout not found" });
    }
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * GET /api/program
 * Reads the YAML program file next to layout.jsonc and returns raw text.
 */
app.get("/api/program", async (_req, res) => {
  try {
    const buf = await fs.readFile(PROGRAM_PATH, "utf8");
    res.type("application/json").send(buf);
  } catch (err: any) {
    if (err && err.code === "ENOENT") {
      return res.status(404).json({ error: "Program not found" });
    }
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * GET /api/slideshow-overrides
 * Optional query: widgetId=<id>
 * Returns per-image interval overrides in milliseconds.
 * Structure: { [widgetId: string]: { [imageUrl: string]: number } }
 */
app.get("/api/slideshow-overrides", async (req, res) => {
  try {
    // GET /api/slideshow-overrides
    let data: any = {};
    try {
      const buf = await fs.readFile(SLIDESHOW_OVERRIDES_PATH, "utf8");
      data = parseJsonc(buf || "{}"); // <= was JSON.parse
    } catch (err: any) {
      if (!(err && err.code === "ENOENT")) throw err;
      data = {};
    }
    const widgetId = String(req.query.widgetId || "").trim();
    if (widgetId) {
      return res.json((data && data[widgetId]) || {});
    }
    res.json(data);
  } catch (err: any) {
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * POST /api/slideshow-overrides
 * Body: { widgetId: string, imageUrl: string, intervalMs: number }
 * Upserts the override for a specific image URL under a widget.
 */
/**
 * Supports two body shapes for backward compatibility:
 * 1) { widgetId, imageUrl, intervalMs }
 * 2) { widgetId, imageId, imageUrl?, imageName?, intervalMs }
 *
 * Stored shape under widgetId:
 * {
 *   [imageId]: { intervalMs, url, name },
 *   [legacyUrl]: intervalMs
 * }
 */
app.post("/api/slideshow-overrides", async (req, res) => {
  try {
    const body = req.body as any;
    const widgetId = String(body?.widgetId || "").trim();
    const imageUrl = String(body?.imageUrl || "").trim();
    const imageId = body?.imageId ? String(body.imageId) : "";
    const imageName = body?.imageName ? String(body.imageName) : "";
    const intervalMsRaw = body?.intervalMs;
    if (!widgetId) {
      return res.status(400).json({ error: "Missing widgetId" });
    }
    if (!imageId && !imageUrl) {
      return res.status(400).json({ error: "Missing imageId or imageUrl" });
    }
    const intervalMs = Number(intervalMsRaw);
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      return res.status(400).json({ error: "Invalid intervalMs" });
    }

    // Load existing
    let data: any = {};
    try {
      const buf = await fs.readFile(SLIDESHOW_OVERRIDES_PATH, "utf8");
      data = parseJsonc(buf || "{}"); // <= was JSON.parse
    } catch (err: any) {
      if (!(err && err.code === "ENOENT")) throw err;
      data = {};
    }

    if (!data[widgetId] || typeof data[widgetId] !== "object") {
      data[widgetId] = {};
    }

    const nextMs = Math.max(500, Math.floor(intervalMs));
    if (imageId) {
      data[widgetId][imageId] = {
        intervalMs: nextMs,
        url: imageUrl || undefined,
        name: imageName || undefined,
      };
    }
    if (imageUrl) {
      // Keep legacy key alongside for readability/back-compat
      data[widgetId][imageUrl] = nextMs;
    }

    const out = JSON.stringify(data, null, 2) + "\n";
    await fs.writeFile(SLIDESHOW_OVERRIDES_PATH, out, "utf8");
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post("/api/layout", async (req, res) => {
  try {
    const body = req.body as any;
    if (!body || typeof body !== "object") {
      return res.status(400).json({ error: "Invalid body" });
    }
    if (!body.grid || typeof body.grid !== "object") {
      return res.status(400).json({ error: "Missing grid" });
    }
    if (!Array.isArray(body.widgets)) {
      return res.status(400).json({ error: "Missing widgets" });
    }
    const data = JSON.stringify(body, null, 2) + "\n";
    await fs.writeFile(LAYOUT_PATH, data, "utf8");
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * POST /api/light
 * Body: { channel: string, target?: number }
 * Temporarily runs a dummy command ("ls") to simulate external control.
 */
app.post("/api/light", async (req, res) => {
  try {
    const body = req.body as any;
    const channel = String(body?.channel || "").trim();
    const target = body?.target == null ? undefined : Number(body.target);
    if (!channel) {
      return res.status(400).json({ error: "Missing channel" });
    }
    if (target != null && !Number.isFinite(target)) {
      return res.status(400).json({ error: "Invalid target" });
    }

    const pexec = promisify(exec);
    // Dummy command. Replace with real integration later.
    const { stdout, stderr } = await pexec("ls", { timeout: 5000 });
    res.json({ ok: true, channel, target, stdout, stderr });
  } catch (err: any) {
    const payload = buildExecErrorPayload(err);
    console.error("/api/light exec error", {
      channel: String((req.body as any)?.channel ?? ""),
      target: (req.body as any)?.target,
      message: payload.message,
      exitCode: payload.exitCode,
      signal: payload.signal,
      stdoutLen: payload.stdout?.length || 0,
      stderrLen: payload.stderr?.length || 0,
    });
    res.status(500).json({
      error: payload.message,
      exitCode: payload.exitCode,
      signal: payload.signal,
      stdout: payload.stdout,
      stderr: payload.stderr,
    });
  }
});

/**
 * GET /api/exec?cmd=pwd&args=[...] (args JSON-encoded array)
 * Whitelisted commands only (start with "pwd" for now).
 */
app.get("/api/exec", async (req, res) => {
  try {
    const cmd = String(req.query.cmd || "").trim();
    const argsRaw = String(req.query.args || "").trim();
    const wid = String(req.query.wid || "").trim();
    let args: string[] | null = null;
    if (argsRaw) {
      try {
        const parsed = JSON.parse(argsRaw);
        if (Array.isArray(parsed)) args = parsed.map((v) => String(v));
      } catch {
        // ignore
      }
    }

    const pexec = promisify(exec);

    // Resolve allowed exec directories from env to avoid hardcoding.
    // Comma-separated absolute paths, e.g. "/config/my_dir,/config/other_dir"
    const allowedDirs = String(process.env.EXEC_ALLOWED_DIRS || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s)
      .map((s) => path.resolve(s));
    const timeoutMs = Number(process.env.EXEC_TIMEOUT_MS || 15000);

    let toRun: string | null = null;
    const options: any = { timeout: timeoutMs, env: { ...process.env } };
    if (wid) options.env.WIDGET_ID = wid;

    if (cmd === "pwd") {
      toRun = "pwd";
    } else if (path.isAbsolute(cmd)) {
      // Absolute path allowed only when under one of allowed dirs
      for (const dir of allowedDirs) {
        if (cmd.startsWith(dir + path.sep) || cmd === dir) {
          toRun = cmd;
          options.cwd = dir;
          break;
        }
      }
      if (!toRun) {
        return res.status(400).json({ error: "Command not allowed" });
      }
    } else {
      // Short name: search in allowed dirs
      for (const dir of allowedDirs) {
        const candidate = path.resolve(dir, cmd);
        if (candidate.startsWith(dir) && existsSync(candidate)) {
          toRun = candidate;
          options.cwd = dir;
          break;
        }
      }
      if (!toRun) {
        return res.status(400).json({ error: "Command not found" });
      }
    }

    const full = [toRun, ...(args || [])].join(" ");
    const { stdout, stderr } = await pexec(full, options);
    res.json({ stdout, stderr });
  } catch (err: any) {
    const payload = buildExecErrorPayload(err);
    console.error("/api/exec error", {
      cmd: String(req.query.cmd || ""),
      args: String(req.query.args || ""),
      message: payload.message,
      exitCode: payload.exitCode,
      signal: payload.signal,
      stdoutLen: payload.stdout?.length || 0,
      stderrLen: payload.stderr?.length || 0,
    });
    res.status(500).json({
      error: payload.message,
      exitCode: payload.exitCode,
      signal: payload.signal,
      stdout: payload.stdout,
      stderr: payload.stderr,
    });
  }
});

/**
 * GET /api/list
 * Query:
 *  - path: string, relative to media root (e.g. "lib" or "lib/m")
 *  - kinds: comma list of "video,audio,image"
 *  - recursive: "1" | "true" to recurse into subdirs
 */
app.get("/api/list", async (req, res) => {
  try {
    const relPath = String(req.query.path || "").trim();
    const kindsRaw = String(req.query.kinds || "video,audio,image");
    const recursive =
      String(req.query.recursive || "0").toLowerCase() === "1" ||
      String(req.query.recursive || "0").toLowerCase() === "true";

    const kinds = kindsRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s) as Kind[];

    const dirAbs = resolveSafe(relPath || ".");
    if (!existsSync(dirAbs) || !statSync(dirAbs).isDirectory()) {
      return res.status(400).json({ error: "Directory not found" });
    }

    const files = await listFiles(dirAbs, kinds, recursive);
    res.json({
      path: relPath || ".",
      kinds,
      recursive,
      count: files.length,
      files,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * GET /api/search
 * Query: q: string | string[] (one or many terms), kinds: csv kinds
 * Returns, for each term, one random matching file (if any).
 */
app.get("/api/search", async (req, res) => {
  try {
    const kindsRaw = String(req.query.kinds || "audio,video,image");
    const kinds = kindsRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s) as Kind[];
    const relPath = String(req.query.path || "").trim();
    const qv = req.query.q;
    const terms = Array.isArray(qv)
      ? qv.map((s) => String(s))
      : String(qv || "")
          .split("\n")
          .flatMap((s) => s.split(","));
    const searchTerms = terms.map((s) => s.trim()).filter((s) => s);

    // Determine search root. When path provided, constrain under it.
    const searchRootAbs = relPath ? resolveSafe(relPath) : MEDIA_ROOT;
    // Scan recursively under the chosen root and collect matches.
    const files = await listFiles(searchRootAbs, kinds, true);
    const rng = Math;
    const picks: { term: string; match: any | null }[] = [];
    for (const term of searchTerms) {
      const lc = term.toLowerCase();
      const matches = files.filter((f) => f.name.toLowerCase().includes(lc));
      if (matches.length === 0) {
        picks.push({ term, match: null });
      } else {
        const choice = matches[Math.floor(rng.random() * matches.length)];
        picks.push({ term, match: choice });
      }
    }
    res.json({ count: picks.length, picks });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

/**
 * Serve the raw media files. This lets the frontend use URLs such as:
 *   /media/lib/clip.mp4
 */
app.use("/media", express.static(MEDIA_ROOT, { fallthrough: false }));

app.listen(port, () => {
  if (!existsSync(MEDIA_ROOT) || !statSync(MEDIA_ROOT).isDirectory()) {
    console.warn(
      `Warning: media root "${MEDIA_ROOT}" is missing or not a dir.`
    );
  }
  console.log(`API listening on http://localhost:${port}`);
});
