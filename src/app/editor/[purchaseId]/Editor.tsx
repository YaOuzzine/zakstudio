"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  DocumentData,
  EditableSchema,
  ScalarField,
  StyleOverride,
} from "@/lib/templates/types";

type ViewMode = "page" | "continuous";

// CommitPayload field semantics:
//   undefined → no change to that field
//   string    → set the override to this value
//   null      → explicit reset: remove the override entirely
type CommitPayload = {
  text?: string;
  color?: string | null;
  fontSize?: string | null;
};

type Props = {
  purchaseId: string;
  productName: string;
  buyerEmail: string;
  schema: EditableSchema;
  initialData: DocumentData;
};

type SaveState = "idle" | "saving" | "saved" | "error";

type BboxStyles = {
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  fontStyle: string;
  color: string;
  textAlign: string;
  lineHeight: string;
  letterSpacing: string;
  textTransform: string;
  whiteSpace: string;
  verticalAlign: string;
  backgroundColor: string;
};

type Bbox = {
  key: string;
  anchorId: string | null;
  type: "text" | "image";
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  styles: BboxStyles;
};

type SectionRender = {
  png_base64: string;
  width: number;
  height: number;
  bboxes: Bbox[];
};

// Commits already happen once per edit (Enter, blur, image upload, reset
// click) — there's nothing to debounce, so we save on the next tick.
const SAVE_DEBOUNCE_MS = 0;
const DESIGN_W = 1280;

export default function Editor({
  purchaseId,
  productName,
  buyerEmail,
  schema,
  initialData,
}: Props) {
  const [data, setData] = useState<DocumentData>(initialData);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [dirty, setDirty] = useState(false);

  const [sections, setSections] = useState<string[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [renderCache, setRenderCache] = useState<Map<string, SectionRender>>(
    () => new Map(),
  );
  const [loadingIds, setLoadingIds] = useState<Set<string>>(() => new Set());
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderToken, setRenderToken] = useState(0);
  const [editing, setEditing] = useState<Bbox | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("page");
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const sectionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mainRef = useRef<HTMLElement | null>(null);

  // Collapse the header into its compact state once the user has scrolled
  // past a small threshold inside the main pane.
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const onScroll = () => {
      setHeaderCollapsed(el.scrollTop > 12);
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const fieldByKey = useFieldIndex(schema);

  const currentSectionId = sections?.[currentIndex];
  const render = currentSectionId ? renderCache.get(currentSectionId) ?? null : null;
  const isCurrentLoading = currentSectionId
    ? loadingIds.has(currentSectionId)
    : false;

  // 1. Load section list once.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/preview/${purchaseId}/sections`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        setSections(j.sections ?? []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [purchaseId]);

  // 2. Whenever renderToken changes (initial load OR after-save), refetch
  //    every section. Current section first (priority), others in background
  //    with a small concurrency cap so we don't overload the renderer.
  useEffect(() => {
    if (!sections || sections.length === 0) return;
    let cancelled = false;
    // Don't clear renderCache here — that would blank every section while the
    // post-save refetch is in flight, and the InstantTextOverlay (which paints
    // the new text over the old PNG) disappears with it. Instead, let each
    // fresh PNG overwrite its entry as it arrives. Stale cache + overlay is a
    // strictly better preview than a "Rendering…" placeholder.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRenderError(null);

    const fetchOne = async (id: string) => {
      setLoadingIds((prev) => new Set(prev).add(id));
      try {
        const res = await fetch(`/api/preview/${purchaseId}/${id}`);
        const j = await res.json();
        if (!res.ok) throw new Error(j?.error ?? "render failed");
        if (cancelled) return;
        setRenderCache((prev) => {
          const next = new Map(prev);
          next.set(id, j as SectionRender);
          return next;
        });
      } catch (e) {
        if (cancelled) return;
        setRenderError(e instanceof Error ? e.message : "render failed");
      } finally {
        if (!cancelled) {
          setLoadingIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }
      }
    };

    // Build a queue: current section first, then everything else.
    const queue: string[] = [];
    const currentId = sections[currentIndex];
    if (currentId) queue.push(currentId);
    for (const id of sections) if (id !== currentId) queue.push(id);

    // Worker pool with cap of 3 in flight.
    const CONCURRENCY = 3;
    const runWorker = async () => {
      while (!cancelled) {
        const id = queue.shift();
        if (!id) return;
        await fetchOne(id);
      }
    };
    const workers = Array.from({ length: CONCURRENCY }, () => runWorker());
    void Promise.all(workers);

    return () => {
      cancelled = true;
    };
    // currentIndex intentionally excluded — it's only the priority hint for
    // the initial fetch order; switching pages later is just a cache lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseId, sections, renderToken]);

  // Save the current document. Called by:
  //   • the dirty-watcher effect (autosave after every commit)
  //   • the Cmd/Ctrl+S keybinding (manual save, even when not dirty)
  const saveNow = useCallback(async () => {
    setSaveState("saving");
    try {
      const res = await fetch(`/api/documents/${purchaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
      });
      if (!res.ok) throw new Error(await res.text());
      setSaveState("saved");
      setDirty(false);
      setRenderToken((n) => n + 1);
    } catch {
      setSaveState("error");
    }
  }, [data, purchaseId]);

  // 3. Autosave: every text commit or image upload sets dirty=true; we save on
  //    the next tick. SAVE_DEBOUNCE_MS is intentionally 0 — commits are
  //    already discrete events with no rapid-fire bursts to batch.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      void saveNow();
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [dirty, saveNow]);

  // Cmd+S / Ctrl+S → manual save. Always saves (even when clean) so the user
  // gets confirmation feedback for the muscle-memory shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isSave = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s";
      if (!isSave) return;
      e.preventDefault();
      void saveNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveNow]);

  const commitValue = useCallback(
    (bbox: Bbox, payload: CommitPayload) => {
      const field = fieldByKey.get(bbox.key);
      if (!field) return;
      const isMulti = (field.anchors?.length ?? 0) > 1 && !!bbox.anchorId;
      const composite = isMulti ? `${bbox.key}.${bbox.anchorId}` : bbox.key;

      let touched = false;
      setData((prev) => {
        let next = prev;

        if (payload.text !== undefined) {
          touched = true;
          if (isMulti) {
            const overrides = {
              ...((next._overrides ?? {}) as Record<string, string>),
            };
            const text = payload.text;
            if (text === "") delete overrides[composite];
            else overrides[composite] = text;
            next = { ...next, _overrides: overrides };
          } else {
            next = { ...next, [bbox.key]: payload.text };
          }
        }

        if (payload.color !== undefined || payload.fontSize !== undefined) {
          touched = true;
          const stylesAll = {
            ...((next._styles ?? {}) as Record<string, StyleOverride>),
          };
          const existing = stylesAll[composite] ?? {};
          const merged: StyleOverride = { ...existing };
          if (payload.color !== undefined) {
            if (payload.color === null) delete merged.color;
            else merged.color = payload.color;
          }
          if (payload.fontSize !== undefined) {
            if (payload.fontSize === null) delete merged.fontSize;
            else merged.fontSize = payload.fontSize;
          }
          // Drop the entry entirely if both fields are gone — keeps data clean.
          if (!merged.color && !merged.fontSize) delete stylesAll[composite];
          else stylesAll[composite] = merged;
          next = { ...next, _styles: stylesAll };
        }

        return next;
      });

      if (touched) setDirty(true);
      setEditing(null);
    },
    [fieldByKey],
  );

  // Helpers used by the TextEditor toolbar to seed initial control values.
  const currentStyle = useCallback(
    (bbox: Bbox): StyleOverride | undefined => {
      const styles = (data._styles ?? {}) as Record<string, StyleOverride>;
      const composite = bbox.anchorId ? `${bbox.key}.${bbox.anchorId}` : bbox.key;
      return styles[composite] ?? styles[bbox.key];
    },
    [data._styles],
  );

  // Has this specific bbox been customized by the buyer?
  //   - Multi-anchor: any per-anchor override entry counts.
  //   - Single-anchor: the shared value differs from the template default.
  // Used to decide whether the editor opens pre-filled (edit existing value)
  // or empty (clean slate over the placeholder).
  const wasEditedFor = useCallback(
    (bbox: Bbox): boolean => {
      const field = fieldByKey.get(bbox.key);
      if (!field) return false;
      const isMulti = (field.anchors?.length ?? 0) > 1 && !!bbox.anchorId;
      if (isMulti) {
        const overrides = (data._overrides ?? {}) as Record<string, string>;
        return typeof overrides[`${bbox.key}.${bbox.anchorId}`] === "string";
      }
      const v = data[bbox.key];
      if (typeof v !== "string") return false;
      return v !== field.default;
    },
    [fieldByKey, data],
  );

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-tint)] text-[var(--ink)]">
      <header
        className={`shrink-0 border-b border-[var(--hairline)] bg-[var(--bg)]/90 backdrop-blur-md transition-[padding,box-shadow] duration-200 ease-out ${
          headerCollapsed ? "py-2 shadow-sm shadow-[rgba(15,23,42,0.06)]" : "py-3.5"
        }`}
      >
        <div className="flex items-center justify-between gap-6 px-5">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              aria-label="Back to Zak Studio"
              className="shrink-0 transition-opacity hover:opacity-80"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/zak-studio-icon.webp"
                alt="Zak Studio"
                width={headerCollapsed ? 24 : 30}
                height={headerCollapsed ? 24 : 30}
                className="rounded-md transition-[width,height] duration-200"
              />
            </Link>
            <span className="h-6 w-px bg-[var(--hairline)]" aria-hidden />
            <Monogram name={productName} compact={headerCollapsed} />
            <div className="flex flex-col leading-tight min-w-0">
              <h1
                className={`font-medium tracking-tight text-[var(--ink)] transition-[font-size] duration-200 truncate ${
                  headerCollapsed ? "text-sm" : "text-[17px]"
                }`}
              >
                {productName}
              </h1>
              <span
                className={`text-[10.5px] uppercase tracking-[0.18em] text-[var(--ink-mute)] overflow-hidden transition-[max-height,opacity,margin-top] duration-200 truncate ${
                  headerCollapsed
                    ? "max-h-0 opacity-0 mt-0"
                    : "max-h-4 opacity-100 mt-1"
                }`}
              >
                <span className="text-[var(--ink-faint)]">Editing as</span>{" "}
                <span className="text-[var(--ink-soft)] normal-case tracking-normal">
                  {buyerEmail}
                </span>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <ViewModeToggle mode={viewMode} onChange={setViewMode} />
            {isCurrentLoading && <PreviewUpdating />}
            <SaveIndicator state={saveState} />
          </div>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-[160px_1fr] min-h-0">
        <aside className="border-r border-[var(--hairline)] bg-[var(--surface-soft)] overflow-y-auto py-3 px-2">
          {!sections ? (
            <div className="text-xs text-[var(--ink-mute)] px-2">Loading…</div>
          ) : (
            <ul className="space-y-0.5">
              {sections.map((id, i) => {
                const loading = loadingIds.has(id);
                const navigateTo = () => {
                  setEditing(null);
                  setCurrentIndex(i);
                  if (viewMode === "continuous") {
                    const el = sectionRefs.current.get(id);
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }
                };
                return (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={navigateTo}
                      className={`w-full flex items-center gap-2 text-left px-2 py-1.5 rounded text-xs transition-colors ${
                        i === currentIndex
                          ? "bg-[var(--bg-tint)] text-[var(--ink)]"
                          : "text-[var(--ink-soft)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink)]"
                      }`}
                    >
                      <span className="opacity-50 tabular-nums">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="flex-1">{humanizeSectionId(id)}</span>
                      {loading && (
                        <span
                          className="inline-block w-2.5 h-2.5 border-[1.5px] border-[var(--hairline-strong)] border-t-[var(--brand-mint)] rounded-full animate-spin shrink-0"
                          aria-hidden
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <main ref={mainRef} className="overflow-auto bg-[var(--bg-tint)] p-8">
          {renderError ? (
            <div className="text-rose-600 text-sm">Render failed: {renderError}</div>
          ) : viewMode === "continuous" ? (
            <div className="space-y-6">
              {sections?.map((id) => {
                const r = renderCache.get(id);
                return (
                  <div
                    key={id}
                    ref={(el) => {
                      if (el) sectionRefs.current.set(id, el);
                      else sectionRefs.current.delete(id);
                    }}
                    className="scroll-mt-4"
                  >
                    {r ? (
                      <SectionCanvas
                        purchaseId={purchaseId}
                        render={r}
                        data={data}
                        currentStyle={currentStyle}
                        wasEditedFor={wasEditedFor}
                        activeEditing={editing}
                        onClickHotspot={(bbox) => setEditing(bbox)}
                        onCancelEditing={() => setEditing(null)}
                        onCommit={commitValue}
                      />
                    ) : (
                      <div className="mx-auto max-w-[1280px] aspect-[1280/900] bg-[var(--surface-soft)] flex items-center justify-center text-[var(--ink-mute)] text-sm">
                        Rendering {humanizeSectionId(id)}…
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : !render ? (
            <div className="text-[var(--ink-mute)] text-sm mt-20 text-center">Rendering…</div>
          ) : (
            <SectionCanvas
              purchaseId={purchaseId}
              render={render}
              data={data}
              currentStyle={currentStyle}
              wasEditedFor={wasEditedFor}
              activeEditing={editing}
              onClickHotspot={(bbox) => setEditing(bbox)}
              onCancelEditing={() => setEditing(null)}
              onCommit={commitValue}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: ViewMode;
  onChange: (m: ViewMode) => void;
}) {
  const opts: { value: ViewMode; label: string }[] = [
    { value: "page", label: "Page" },
    { value: "continuous", label: "Continuous" },
  ];
  return (
    <div className="inline-flex items-center rounded-md bg-[var(--surface-soft)] ring-1 ring-[var(--hairline)] p-0.5">
      {opts.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`text-xs px-2.5 py-1 rounded transition-colors ${
            mode === o.value
              ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
              : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PreviewUpdating() {
  return (
    <span className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)]">
      <span
        className="inline-block w-3 h-3 border-[1.5px] border-[var(--hairline-strong)] border-t-[var(--brand-mint)] rounded-full animate-spin"
        aria-hidden
      />
      Updating preview…
    </span>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const map: Record<SaveState, { text: string; color: string }> = {
    idle: { text: "All saved", color: "text-[var(--ink-mute)]" },
    saving: { text: "Saving…", color: "text-[var(--ink-soft)]" },
    saved: { text: "Saved", color: "text-[var(--brand-mint)]" },
    error: { text: "Save failed", color: "text-rose-600" },
  };
  const { text, color } = map[state];
  return <span className={`text-xs ${color}`}>{text}</span>;
}

function SectionCanvas({
  purchaseId,
  render,
  data,
  currentStyle,
  wasEditedFor,
  activeEditing,
  onClickHotspot,
  onCancelEditing,
  onCommit,
}: {
  purchaseId: string;
  render: SectionRender;
  data: DocumentData;
  currentStyle: (b: Bbox) => StyleOverride | undefined;
  wasEditedFor: (b: Bbox) => boolean;
  activeEditing: Bbox | null;
  onClickHotspot: (b: Bbox) => void;
  onCancelEditing: () => void;
  onCommit: (b: Bbox, payload: CommitPayload) => void;
}) {
  // In continuous mode every section renders its own SectionCanvas, but only
  // one section actually contains the bbox the buyer clicked. Without this
  // gate, every canvas mounts a TextEditor and they fight for focus — the
  // last one mounted wins, which is visually somewhere off-screen, and the
  // editor over the clicked bbox silently can't receive keystrokes.
  const activeIsInThisSection =
    !!activeEditing &&
    render.bboxes.some(
      (b) =>
        b.key === activeEditing.key &&
        b.anchorId === activeEditing.anchorId &&
        b.type === activeEditing.type,
    );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  // File picker for image uploads — single shared input, triggered with the
  // bbox we want to assign the file to.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadBbox = useRef<Bbox | null>(null);
  const [uploading, setUploading] = useState<{
    key: string;
    anchorId: string | null;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const startImageUpload = (bbox: Bbox) => {
    pendingUploadBbox.current = bbox;
    setUploadError(null);
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    const bbox = pendingUploadBbox.current;
    if (!file || !bbox) return;
    setUploading({ key: bbox.key, anchorId: bbox.anchorId });
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("key", bbox.key);
      if (bbox.anchorId) fd.append("anchorId", bbox.anchorId);
      const res = await fetch(`/api/uploads/${purchaseId}`, {
        method: "POST",
        body: fd,
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "upload failed");
      onCommit(bbox, { text: j.url as string });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "upload failed");
    } finally {
      setUploading(null);
      pendingUploadBbox.current = null;
    }
  };

  // Fit the 1280-wide canvas into whatever pane width we have.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      setScale(Math.min(1, w / DESIGN_W));
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const dataUri = `data:image/png;base64,${render.png_base64}`;

  return (
    <div className="mx-auto" style={{ maxWidth: DESIGN_W }}>
      <div
        ref={containerRef}
        className="relative w-full bg-white shadow-2xl"
        style={{
          aspectRatio: `${render.width} / ${render.height}`,
        }}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: render.width,
            height: render.height,
            transform: `scale(${scale})`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={dataUri}
            alt=""
            className="block w-full h-full select-none pointer-events-none"
            draggable={false}
          />

          {render.bboxes.map((bbox, i) => {
            const isActive =
              activeEditing &&
              activeEditing.key === bbox.key &&
              activeEditing.anchorId === bbox.anchorId &&
              activeEditing.type === bbox.type;
            if (isActive) return null; // hidden while editing in place
            const isUploading =
              uploading &&
              uploading.key === bbox.key &&
              uploading.anchorId === bbox.anchorId;

            // If the buyer's saved value differs from what's in the rendered
            // PNG, paint the new value as an opaque overlay so the change
            // shows instantly. Once the section re-renders, bbox.text catches
            // up and the overlay disappears on its own.
            const currentValue = currentValueFor(bbox, data);
            const showInstantOverlay =
              bbox.type === "text" &&
              currentValue !== null &&
              currentValue !== bbox.text;

            return (
              <span key={`${bbox.key}.${bbox.anchorId ?? "none"}.${i}`}>
                <Hotspot
                  bbox={bbox}
                  isUploading={!!isUploading}
                  onClick={() => {
                    if (bbox.type === "image") startImageUpload(bbox);
                    else onClickHotspot(bbox);
                  }}
                />
                {showInstantOverlay && currentValue !== null && (
                  <InstantTextOverlay bbox={bbox} value={currentValue} />
                )}
              </span>
            );
          })}

          {activeIsInThisSection && activeEditing && activeEditing.type === "text" && (
            <TextEditor
              key={`${activeEditing.key}.${activeEditing.anchorId}`}
              bbox={activeEditing}
              currentText={
                wasEditedFor(activeEditing)
                  ? currentValueFor(activeEditing, data) ?? activeEditing.text
                  : ""
              }
              currentColor={
                currentStyle(activeEditing)?.color ?? activeEditing.styles.color
              }
              currentFontSize={
                currentStyle(activeEditing)?.fontSize ?? activeEditing.styles.fontSize
              }
              onCancel={onCancelEditing}
              onCommit={(payload) => onCommit(activeEditing, payload)}
            />
          )}
        </div>
      </div>

      {/* Hidden file picker used by image hotspots. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleFileSelected}
      />

      {uploadError && (
        <div className="fixed bottom-4 right-4 bg-rose-50 text-rose-700 text-sm px-3 py-2 rounded shadow-2xl ring-1 ring-rose-200">
          Upload failed: {uploadError}
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="ml-3 text-rose-500 hover:text-rose-900"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function currentValueFor(bbox: Bbox, data: DocumentData): string | null {
  if (bbox.anchorId) {
    const overrides = (data._overrides ?? {}) as Record<string, string>;
    const composite = `${bbox.key}.${bbox.anchorId}`;
    if (typeof overrides[composite] === "string") return overrides[composite];
  }
  const v = data[bbox.key];
  if (typeof v === "string") return v;
  return null;
}

function InstantTextOverlay({ bbox, value }: { bbox: Bbox; value: string }) {
  // Sized exactly to the bbox; opaque background (matching the rendered
  // section's effective bg) hides the now-stale text in the PNG underneath.
  // pointer-events: none so the hotspot below still receives clicks.
  return (
    <div
      style={{
        position: "absolute",
        left: bbox.x,
        top: bbox.y,
        width: bbox.w,
        minHeight: bbox.h,
        fontFamily: bbox.styles.fontFamily,
        fontSize: bbox.styles.fontSize,
        fontWeight: bbox.styles.fontWeight,
        fontStyle: bbox.styles.fontStyle,
        color: bbox.styles.color,
        textAlign: bbox.styles.textAlign as React.CSSProperties["textAlign"],
        lineHeight: bbox.styles.lineHeight,
        letterSpacing: bbox.styles.letterSpacing,
        textTransform: bbox.styles.textTransform as React.CSSProperties["textTransform"],
        whiteSpace: bbox.styles.whiteSpace as React.CSSProperties["whiteSpace"],
        background: bbox.styles.backgroundColor,
        pointerEvents: "none",
        zIndex: 5,
        boxSizing: "border-box",
      }}
    >
      {value}
    </div>
  );
}

function Hotspot({
  bbox,
  isUploading,
  onClick,
}: {
  bbox: Bbox;
  isUploading: boolean;
  onClick: () => void;
}) {
  const isImage = bbox.type === "image";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Edit ${bbox.key}`}
      disabled={isUploading}
      className={`group absolute block transition-[box-shadow,background-color] duration-100 disabled:cursor-wait ${
        isImage
          ? "cursor-pointer hover:bg-[var(--brand-mint)]/10"
          : "cursor-text hover:bg-[var(--brand-mint)]/15"
      }`}
      style={{
        left: bbox.x,
        top: bbox.y,
        width: bbox.w,
        height: bbox.h,
        boxShadow: "0 0 0 0 transparent",
      }}
      onMouseEnter={(e) => {
        if (isUploading) return;
        e.currentTarget.style.boxShadow = `0 0 0 1.5px ${isImage ? "#0e9f76" : "#10b981"}`;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.boxShadow = "0 0 0 0 transparent";
      }}
    >
      {isImage && !isUploading && (
        <span className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 bg-[var(--ink)]/90 text-white text-[11px] px-2 py-1 rounded font-medium pointer-events-none transition-opacity">
          Click to upload
        </span>
      )}
      {isUploading && (
        <span className="absolute inset-0 flex items-center justify-center bg-[var(--ink)]/55 text-white text-sm font-medium pointer-events-none">
          <span className="inline-flex items-center gap-2">
            <span className="inline-block w-3 h-3 border-2 border-[var(--hairline-strong)] border-t-[var(--brand-mint)] rounded-full animate-spin" />
            Uploading…
          </span>
        </span>
      )}
    </button>
  );
}

function TextEditor({
  bbox,
  currentText,
  currentColor,
  currentFontSize,
  onCancel,
  onCommit,
}: {
  bbox: Bbox;
  currentText: string;
  currentColor: string;
  currentFontSize: string;
  onCancel: () => void;
  onCommit: (payload: CommitPayload) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cancelledRef = useRef(false);
  // Local control state — applied live to the contenteditable so the buyer
  // sees the result while typing/picking. Committed on blur (or Enter for
  // single-line fields).
  const [color, setColor] = useState<string>(toHex(currentColor));
  const [fontSize, setFontSize] = useState<string>(currentFontSize);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // preventScroll is critical: without it, the browser scrolls the focused
    // contenteditable into view, which mis-fires inside the scaled canvas
    // container in continuous mode and yanks the page away from the user's
    // click.
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  const designColor = toHex(bbox.styles.color);
  const designFontSize = bbox.styles.fontSize;
  const colorOverridden = color !== designColor;
  const sizeOverridden = fontSize !== designFontSize;

  const commit = () => {
    if (cancelledRef.current) return;
    const newText = (ref.current?.innerText ?? "").trim();
    const payload: CommitPayload = {};
    if (newText !== currentText) payload.text = newText;
    // For style fields: send `null` when the new value equals the design
    // default — that tells the parent to remove the override entirely.
    if (color !== toHex(currentColor)) {
      payload.color = color === designColor ? null : color;
    }
    if (fontSize !== currentFontSize) {
      payload.fontSize = fontSize === designFontSize ? null : fontSize;
    }
    onCommit(payload);
  };

  const px = parsePx(fontSize) ?? 16;

  return (
    <>
      {/* Floating toolbar above the bbox. pointerDown stops blur on contenteditable. */}
      <div
        onMouseDown={(e) => e.preventDefault()}
        className="absolute z-40 flex items-center gap-2 px-2 py-1.5 rounded-md bg-[var(--surface)] backdrop-blur ring-1 ring-[var(--hairline-strong)] shadow-2xl text-[var(--ink)]"
        style={{
          left: bbox.x,
          top: Math.max(0, bbox.y - 44),
        }}
      >
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--ink-soft)]">
          <span>Color</span>
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-6 h-6 rounded border border-[var(--hairline-strong)] bg-transparent cursor-pointer"
            aria-label="Text color"
          />
          {colorOverridden && (
            <ResetButton
              title="Reset color to design default"
              onClick={() => setColor(designColor)}
            />
          )}
        </label>
        <span className="w-px h-5 bg-[var(--hairline-strong)]" />
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--ink-soft)]">
          <span>Size</span>
          <input
            type="number"
            min={6}
            max={400}
            step={1}
            value={Math.round(px)}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              if (Number.isFinite(n) && n > 0) setFontSize(`${n}px`);
            }}
            className="w-14 bg-[var(--surface)] border border-[var(--hairline-strong)] rounded text-xs text-[var(--ink)] px-1.5 py-0.5"
            aria-label="Font size"
          />
          {sizeOverridden && (
            <ResetButton
              title="Reset size to design default"
              onClick={() => setFontSize(designFontSize)}
            />
          )}
        </label>
      </div>

      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cancelledRef.current = true;
            onCancel();
            return;
          }
          // Chat-input pattern: Enter commits + saves; Shift+Enter inserts a
          // line break (default contenteditable behavior).
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            commit();
          }
        }}
        style={{
          position: "absolute",
          left: bbox.x,
          top: bbox.y,
          width: bbox.w,
          minHeight: bbox.h,
          fontFamily: bbox.styles.fontFamily,
          fontSize,
          fontWeight: bbox.styles.fontWeight,
          fontStyle: bbox.styles.fontStyle,
          color,
          textAlign: bbox.styles.textAlign as React.CSSProperties["textAlign"],
          lineHeight: bbox.styles.lineHeight,
          letterSpacing: bbox.styles.letterSpacing,
          textTransform: bbox.styles.textTransform as React.CSSProperties["textTransform"],
          whiteSpace: bbox.styles.whiteSpace as React.CSSProperties["whiteSpace"],
          background: "rgba(16, 185, 129, 0.10)",
          outline: "1.5px solid #10b981",
          outlineOffset: "-1.5px",
          caretColor: color,
          zIndex: 30,
          boxSizing: "border-box",
          padding: 0,
        }}
      >
        {currentText}
      </div>
    </>
  );
}

function Monogram({ name, compact }: { name: string; compact: boolean }) {
  // Take the first letter of the first non-trivial word — falls back to "?".
  // Stylized as a small cognac badge that visually anchors the header.
  const letter = (name.match(/[A-Za-z]/)?.[0] ?? "?").toUpperCase();
  return (
    <div
      className={`flex items-center justify-center rounded-md ring-1 ring-[var(--brand-mint)]/30 bg-[var(--brand-mint)]/10 text-[var(--brand-deep)] font-semibold tracking-wide transition-[width,height,font-size] duration-200 ${
        compact ? "w-7 h-7 text-[11px]" : "w-9 h-9 text-sm"
      }`}
      aria-hidden
    >
      {letter}
    </div>
  );
}

function ResetButton({
  title,
  onClick,
}: {
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      // mousedown.preventDefault keeps the contenteditable from blurring,
      // which would commit before the reset takes effect.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex items-center justify-center w-4 h-4 rounded text-[var(--ink-mute)] hover:text-[var(--ink)] hover:bg-[var(--bg-tint)] text-sm leading-none transition-colors"
    >
      ×
    </button>
  );
}

// Color picker needs hex; computed-style colors come back as `rgb(...)` or
// occasionally `rgba(...)`. Convert; fall back to black on anything weird.
function toHex(c: string): string {
  if (!c) return "#000000";
  if (c.startsWith("#")) return c.length === 7 ? c : "#000000";
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return "#000000";
  const [, r, g, b] = m;
  const h = (n: string) => Number(n).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function parsePx(s: string): number | null {
  const m = s.match(/^([\d.]+)px$/);
  return m ? parseFloat(m[1]) : null;
}

function useFieldIndex(schema: EditableSchema): Map<string, ScalarField> {
  const map = new Map<string, ScalarField>();
  for (const group of schema.groups) {
    for (const f of group.fields) {
      if (f.type === "list") continue;
      map.set(f.key, f);
    }
  }
  return map;
}

function humanizeSectionId(id: string): string {
  // p01 → "Page 1", p04b → "Page 4b"
  const m = id.match(/^p(\d+)([a-z]?)$/i);
  if (!m) return id;
  return `Page ${parseInt(m[1], 10)}${m[2]}`;
}
