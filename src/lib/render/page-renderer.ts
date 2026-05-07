import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import * as cheerio from "cheerio";
import { chromium, type Browser } from "playwright";
import { renderTemplate } from "@/lib/templates/render";
import type { DocumentData } from "@/lib/templates/types";

// LUMINA's design unit. Sections are sized 1280x1860 by magazine.css.
const VIEWPORT_W = 1280;
const VIEWPORT_H = 1860;

// Minimal injected CSS, applied in BOTH edit and pdf modes:
//   * kill body padding/margin (magazine.css's @media screen adds 40px around
//     each section) so sections are flush against the canvas edges
//   * remove min-height:100vh from every section AND the one inner element
//     (.feat1-hero__content) that uses height:100vh — they were inflating
//     pages to viewport height; we want content-driven heights so each page
//     is its "true size"
//   * hide the screen-only nav rail
//   * suppress animations/transitions for stable screenshots
const RENDER_RESET_CSS = `
  html, body { margin: 0 !important; padding: 0 !important; background: #0F0E0E !important; }
  body > section, body > .page-shell {
    margin: 0 !important;
    box-shadow: none !important;
    min-height: 0 !important;
  }
  .feat1-hero__content { height: auto !important; }
  .rail { display: none !important; }
  *, *::before, *::after { animation: none !important; transition: none !important; }
`;

// Applied only in pdf mode — strips every editor-only instructional element
// so the final PDF shows the design as the buyer's clean output.
const PDF_HIDE_CSS = `
  .eg, .micro,
  .guide-ribbon, .prompt-card, .photo-guide, .photo-dir, .pbrief,
  .ph__icon, .ph__cap,
  .ph--landscape::after { display: none !important; }
  .ph--landscape { background-image: none !important; }
`;

// LUMINA's typefaces. Explicitly loading each is more reliable than just
// awaiting document.fonts.ready, which can resolve before all faces install.
const FONT_PROBES = [
  '300 italic 100px Fraunces',
  '400 16px "Inter"',
  '500 16px "Caveat"',
  '400 16px "Special Elite"',
  '400 16px "Archivo Black"',
  '500 16px "Oswald"',
  '400 16px "Playfair Display"',
  '400 16px "Bebas Neue"',
  '500 16px "JetBrains Mono"',
];

// Persistent browser across requests so we don't pay launch cost per render.
// Lost across hot reloads in dev — that's fine.
let browserPromise: Promise<Browser> | null = null;
async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({ headless: true });
  }
  return browserPromise;
}

export type BboxStyles = {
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
  /**
   * The element's effective background color (walking up the DOM until a
   * non-transparent ancestor is found). Lets the client render an opaque
   * overlay that hides the underlying rendered text when showing instant
   * unsaved edits.
   */
  backgroundColor: string;
};

export type SectionBbox = {
  key: string;
  anchorId: string | null;
  type: "text" | "image";
  x: number;
  y: number;
  w: number;
  h: number;
  /** Current rendered text content for text fields (pre-fills inline editor). */
  text: string;
  /** Computed CSS styles so the client editor visually matches. */
  styles: BboxStyles;
};

export type RenderResult = {
  png: Buffer;
  width: number;
  height: number;
  bboxes: SectionBbox[];
};

export async function renderSection(opts: {
  templateKey: string;
  data: DocumentData;
  sectionId: string;
  /**
   * "edit" (default) keeps editor instructional elements (`drop your photo
   * here`, .eg chips, photo guides). "pdf" strips them for the final output.
   */
  mode?: "edit" | "pdf";
}): Promise<RenderResult> {
  const { templateKey, data, sectionId, mode = "edit" } = opts;
  const browser = await getBrowser();

  const projectRoot = process.cwd();
  const html = await readFile(
    resolve(projectRoot, "templates", `${templateKey}.html`),
    "utf8",
  );
  const css = await readFile(
    resolve(projectRoot, "templates", "magazine.css"),
    "utf8",
  );

  // Inline the CSS so the rendered document is fully self-contained — no
  // network fetches at render time. Remove any external <link> stylesheets.
  // The reset CSS is injected LAST so its !important rules win.
  const $ = cheerio.load(html);
  $("link[rel='stylesheet']").remove();
  $("head").append(`<style>\n${css}\n</style>`);
  $("head").append(`<style>${RENDER_RESET_CSS}</style>`);
  if (mode === "pdf") {
    $("head").append(`<style>${PDF_HIDE_CSS}</style>`);
  }
  const prepared = $.html();

  // Apply buyer data while keeping data-edit-* attributes so we can compute
  // bounding boxes per anchor for the click overlay.
  const rendered = renderTemplate(prepared, data, { stripAttributes: false });

  // Viewport MUST be the design unit (1280×1860). Several CSS rules use
  // viewport units (e.g. .cover__title margin-bottom:6vh) so any other height
  // breaks the layout. We capture sections beyond the viewport via
  // fullPage:true with clip — Playwright uses captureBeyondViewport which
  // doesn't resize the viewport during the screenshot.
  const ctx = await browser.newContext({
    viewport: { width: VIEWPORT_W, height: VIEWPORT_H },
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();

  try {
    await page.setContent(rendered, { waitUntil: "networkidle" });

    // Wait for webfonts. document.fonts.ready can resolve before every face
    // is actually installed for the document, so we additionally probe each
    // font we know the template uses.
    await page.evaluate(async (probes: string[]) => {
      if (document.fonts) {
        await document.fonts.ready;
        await Promise.all(probes.map((p) => document.fonts.load(p)));
      }
    }, FONT_PROBES);

    // No auto-scaling — each section renders at its natural content height.
    const sectionScale = 1;

    type EvalResult = {
      sectionRect: { x: number; y: number; w: number; h: number };
      bboxes: SectionBbox[];
    } | null;

    void sectionScale; // reserved for future use
    const result = (await page.evaluate((id: string) => {
      const section = document.getElementById(id);
      if (!section) return null;
      const sr = section.getBoundingClientRect();
      const elements = section.querySelectorAll<HTMLElement>(
        "[data-edit], [data-edit-image]",
      );
      // Walk up the DOM from `el` to find the closest ancestor with a
      // non-transparent background color. Returns the element's own bg if it
      // has one, otherwise the nearest opaque ancestor's, otherwise black.
      const effectiveBackground = (start: Element): string => {
        let node: Element | null = start;
        while (node && node !== document.body) {
          const bg = window.getComputedStyle(node).backgroundColor;
          if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
          node = node.parentElement;
        }
        return window.getComputedStyle(document.body).backgroundColor || "#000";
      };

      const bboxes = Array.from(elements).map((el) => {
        const r = el.getBoundingClientRect();
        const isImage = el.hasAttribute("data-edit-image");
        const cs = window.getComputedStyle(el);
        return {
          key:
            (isImage
              ? el.getAttribute("data-edit-image")
              : el.getAttribute("data-edit")) ?? "",
          anchorId: el.getAttribute("data-edit-anchor"),
          type: isImage ? "image" : "text",
          x: r.x - sr.x,
          y: r.y - sr.y,
          w: r.width,
          h: r.height,
          text: isImage ? "" : (el.textContent ?? "").trim(),
          styles: {
            fontFamily: cs.fontFamily,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            fontStyle: cs.fontStyle,
            color: cs.color,
            textAlign: cs.textAlign,
            lineHeight: cs.lineHeight,
            letterSpacing: cs.letterSpacing,
            textTransform: cs.textTransform,
            whiteSpace: cs.whiteSpace,
            verticalAlign: cs.verticalAlign,
            backgroundColor: effectiveBackground(el),
          },
        };
      });
      return {
        sectionRect: { x: sr.x, y: sr.y, w: sr.width, h: sr.height },
        bboxes,
      };
    }, sectionId)) as EvalResult;

    if (!result) {
      throw new Error(`section "${sectionId}" not found in template`);
    }

    const png = await page.screenshot({
      clip: {
        x: result.sectionRect.x,
        y: result.sectionRect.y,
        width: result.sectionRect.w,
        height: result.sectionRect.h,
      },
      type: "png",
      // captureBeyondViewport — lets us screenshot sections positioned past
      // the viewport bottom without resizing (which would shift vh-based layout).
      fullPage: true,
    });

    return {
      png,
      width: result.sectionRect.w,
      height: result.sectionRect.h,
      bboxes: result.bboxes,
    };
  } finally {
    await ctx.close();
  }
}

// Combined mtime of the template's HTML + the shared magazine.css. Folded into
// the render cache key so editing either file invalidates stale PNGs without
// requiring a server restart or a fresh document save.
export async function getTemplateVersion(templateKey: string): Promise<string> {
  const projectRoot = process.cwd();
  const [htmlStat, cssStat] = await Promise.all([
    stat(resolve(projectRoot, "templates", `${templateKey}.html`)),
    stat(resolve(projectRoot, "templates", "magazine.css")),
  ]);
  return `${htmlStat.mtimeMs}-${cssStat.mtimeMs}`;
}

export async function listSectionIds(templateKey: string): Promise<string[]> {
  const projectRoot = process.cwd();
  const html = await readFile(
    resolve(projectRoot, "templates", `${templateKey}.html`),
    "utf8",
  );
  const $ = cheerio.load(html);
  const ids: string[] = [];
  $("body > section").each((_, el) => {
    const id = $(el).attr("id");
    if (id) ids.push(id);
  });
  return ids;
}

