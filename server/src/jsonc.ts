/**
 * Minimal JSONC support for config files:
 *  - Strips comments outside strings.
 *  - Removes trailing commas before } or ].
 *  - Returns strict JSON string consumable by JSON.parse.
 */
export function stripJsonComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  let inStr = false;
  let quote: '"' | "'" | null = null;
  let esc = false;
  let inLine = false;
  let inBlock = false;

  while (i < n) {
    const c = src[i];
    const next = i + 1 < n ? src[i + 1] : "";

    if (inLine) {
      if (c === "\n" || c === "\r") {
        inLine = false;
        out += c;
      }
      i++;
      continue;
    }

    if (inBlock) {
      if (c === "*" && next === "/") {
        inBlock = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (inStr) {
      out += c;
      if (esc) {
        esc = false;
      } else if (c === "\\") {
        esc = true;
      } else if ((c === '"' || c === "'") && c === quote) {
        inStr = false;
        quote = null;
      }
      i++;
      continue;
    }

    // Not in string/comment
    if (c === '"' || c === "'") {
      inStr = true;
      quote = c as '"' | "'";
      out += c;
      i++;
      continue;
    }

    if (c === "/" && next === "/") {
      inLine = true;
      i += 2;
      continue;
    }

    if (c === "/" && next === "*") {
      inBlock = true;
      i += 2;
      continue;
    }

    out += c;
    i++;
  }
  return out;
}

export function parseJsonc<T = unknown>(src: string): T {
  const withoutComments = stripJsonComments(src);
  // Remove trailing commas before } or ]
  const noTrailing = withoutComments.replace(/,\s*(?=[}\]])/g, "");
  return JSON.parse(noTrailing) as T;
}
