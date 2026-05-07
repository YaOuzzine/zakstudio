import type { SectionBbox } from "./page-renderer";

export type CachedRender = {
  png_base64: string;
  width: number;
  height: number;
  bboxes: SectionBbox[];
};

const MAX_ENTRIES = 200;
const cache = new Map<string, CachedRender>();

export function makeKey(
  purchaseId: string,
  sectionId: string,
  version: string,
  templateVersion: string,
  mode: "edit" | "pdf",
): string {
  return `${purchaseId}:${sectionId}:${version}:${templateVersion}:${mode}`;
}

export function getCached(key: string): CachedRender | null {
  const entry = cache.get(key);
  if (!entry) return null;
  // LRU bump.
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

export function setCached(key: string, value: CachedRender): void {
  cache.set(key, value);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
