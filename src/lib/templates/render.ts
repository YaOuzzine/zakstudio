import * as cheerio from "cheerio";
import {
  OVERRIDES_KEY,
  STYLES_KEY,
  overrideKey,
  styleKey,
  type DocumentData,
  type StyleOverride,
} from "./types";

type Cheerio$ = cheerio.CheerioAPI;
type CheerioEl = ReturnType<Cheerio$>;

export type RenderOptions = {
  /**
   * If false, the renderer leaves data-edit-* attributes on the output. Used
   * by the live editor preview so an in-iframe script can find anchors and
   * apply per-keystroke updates without a reload. Defaults to true.
   */
  stripAttributes?: boolean;
};

export function renderTemplate(
  html: string,
  data: DocumentData,
  options: RenderOptions = {},
): string {
  const stripAttributes = options.stripAttributes ?? true;
  const $ = cheerio.load(html);
  const overrides = (data[OVERRIDES_KEY] as Record<string, string> | undefined) ?? {};
  const styles = (data[STYLES_KEY] as Record<string, StyleOverride> | undefined) ?? {};

  // 1. Expand list regions: clone the [data-edit-item] template once per item
  //    in data[listKey], applying scalar substitutions inside each clone.
  $("[data-edit-list]").each((_, el) => {
    const $list = $(el);
    const listKey = $list.attr("data-edit-list")!;
    const items = data[listKey];
    if (!Array.isArray(items)) return;

    const $template = $list.children("[data-edit-item]").first();
    if ($template.length === 0) return;

    for (const item of items) {
      const $clone = $template.clone();
      applyScalarsInScope($, $clone, item);
      $list.append($clone);
    }
    $template.remove();
  });

  // 2. Top-level scalar text fields (not inside any list).
  $("[data-edit]").each((_, el) => {
    const $el = $(el);
    if ($el.parents("[data-edit-list], [data-edit-item]").length > 0) return;
    const key = $el.attr("data-edit")!;
    const value = resolveValue($el, key, data, overrides);
    if (typeof value === "string") $el.text(value);
    applyStyleOverride($el, key, styles);
  });

  // 3. Top-level scalar image fields.
  $("[data-edit-image]").each((_, el) => {
    const $el = $(el);
    if ($el.parents("[data-edit-list], [data-edit-item]").length > 0) return;
    const key = $el.attr("data-edit-image")!;
    const value = resolveValue($el, key, data, overrides);
    if (typeof value === "string") applyImage($el, value);
  });

  // 4. Strip every data-edit-* attribute so they don't leak into the PDF.
  //    Skipped in preview mode — the live-update script needs them to find anchors.
  if (stripAttributes) {
    $("*").each((_, el) => {
      const attribs = (el as { attribs?: Record<string, string> }).attribs;
      if (!attribs) return;
      for (const name of Object.keys(attribs)) {
        if (name.startsWith("data-edit")) $(el).removeAttr(name);
      }
    });
  }

  return $.html();
}

function applyStyleOverride(
  $el: CheerioEl,
  key: string,
  styles: Record<string, StyleOverride>,
) {
  const anchorId = $el.attr("data-edit-anchor");
  // Try anchor-specific first, then fall back to field-wide.
  const override =
    (anchorId ? styles[styleKey(key, anchorId)] : undefined) ?? styles[key];
  if (!override) return;
  const parts: string[] = [];
  if (override.color) parts.push(`color: ${override.color} !important`);
  if (override.fontSize) parts.push(`font-size: ${override.fontSize} !important`);
  if (parts.length === 0) return;
  const existing = $el.attr("style") ?? "";
  const sep = existing && !existing.trim().endsWith(";") ? "; " : "";
  $el.attr("style", `${existing}${sep}${parts.join("; ")}`);
}

function resolveValue(
  $el: CheerioEl,
  key: string,
  data: DocumentData,
  overrides: Record<string, string>,
): string | undefined {
  const anchorId = $el.attr("data-edit-anchor");
  if (anchorId) {
    const ov = overrides[overrideKey(key, anchorId)];
    if (typeof ov === "string") return ov;
  }
  const shared = data[key];
  if (typeof shared === "string") return shared;
  return undefined;
}

function applyScalarsInScope(
  $: Cheerio$,
  $scope: CheerioEl,
  item: Record<string, string>,
) {
  if ($scope.is("[data-edit]")) {
    const key = $scope.attr("data-edit")!;
    if (typeof item[key] === "string") $scope.text(item[key]);
  }
  if ($scope.is("[data-edit-image]")) {
    const key = $scope.attr("data-edit-image")!;
    if (typeof item[key] === "string") applyImage($scope, item[key]);
  }

  $scope.find("[data-edit]").each((_, child) => {
    const $c = $(child);
    const key = $c.attr("data-edit")!;
    if (typeof item[key] === "string") $c.text(item[key]);
  });

  $scope.find("[data-edit-image]").each((_, child) => {
    const $c = $(child);
    const key = $c.attr("data-edit-image")!;
    if (typeof item[key] === "string") applyImage($c, item[key]);
  });
}

function applyImage($el: CheerioEl, src: string) {
  if ($el.is("img")) {
    $el.attr("src", src);
    return;
  }
  // Background-image route. Use !important so we beat CSS rules like
  // .ph--landscape that ship their own !important background-image.
  const existing = $el.attr("style") ?? "";
  const replaced = existing.replace(
    /background-image\s*:\s*url\([^)]*\)\s*(!important)?/,
    `background-image: url('${escapeUrl(src)}') !important`,
  );
  if (replaced === existing) {
    const sep = existing && !existing.trim().endsWith(";") ? "; " : "";
    $el.attr(
      "style",
      `${existing}${sep}background-image: url('${escapeUrl(src)}') !important`,
    );
  } else {
    $el.attr("style", replaced);
  }
}

function escapeUrl(url: string): string {
  return url.replace(/'/g, "%27");
}
