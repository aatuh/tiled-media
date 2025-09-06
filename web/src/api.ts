import type { Kind, LayoutConfig, ListResponse } from "./types";

/**
 * Fetches media files from API for given path and kinds.
 */
export async function fetchFiles(
  dir: string,
  kinds: Kind[],
  recursive = false
): Promise<ListResponse> {
  const params = new URLSearchParams();
  params.set("path", dir);
  params.set("kinds", kinds.join(","));
  if (recursive) params.set("recursive", "1");

  const res = await fetch(`/api/list?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`API error: ${res.status}`);
  }
  return res.json();
}

export async function fetchLayout(): Promise<LayoutConfig | null> {
  try {
    const res = await fetch(`/api/layout`);
    if (res.ok) return (await res.json()) as LayoutConfig;
  } catch {
    // ignore
  }
  return null;
}

export async function saveLayout(layout: LayoutConfig): Promise<boolean> {
  try {
    const res = await fetch(`/api/layout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(layout),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export type SearchPick = {
  term: string;
  match: { url: string; name: string; ext: string; kind: Kind } | null;
};

export async function searchFiles(
  terms: string[],
  kinds: Kind[],
  path?: string
): Promise<SearchPick[]> {
  const params = new URLSearchParams();
  for (const t of terms) params.append("q", t);
  params.set("kinds", kinds.join(","));
  if (path) params.set("path", path);
  const res = await fetch(`/api/search?${params.toString()}`);
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  const data = await res.json();
  return data.picks as SearchPick[];
}

export type SlideshowOverrides = Record<string, number>; // imageUrl -> ms

export async function fetchSlideshowOverrides(
  widgetId?: string
): Promise<SlideshowOverrides | Record<string, SlideshowOverrides>> {
  const params = new URLSearchParams();
  if (widgetId) params.set("widgetId", widgetId);
  const res = await fetch(
    `/api/slideshow-overrides${
      params.toString() ? "?" + params.toString() : ""
    }`
  );
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

export async function saveSlideshowOverride(
  widgetId: string,
  imageUrl: string,
  intervalMs: number,
  imageId?: string,
  imageName?: string
): Promise<boolean> {
  try {
    const res = await fetch(`/api/slideshow-overrides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetId,
        imageUrl,
        intervalMs,
        imageId,
        imageName,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
