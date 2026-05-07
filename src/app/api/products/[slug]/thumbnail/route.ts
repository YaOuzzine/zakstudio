import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { renderSection } from "@/lib/render/page-renderer";

// GET /api/products/:slug/thumbnail
// Renders the product's configured thumbnail section with empty data, so the
// template's static placeholder copy shows through. Cached in-memory by slug
// since defaults don't change between requests.
//
// Returns image/png directly so it can be used in <img src="..." />.
export const dynamic = "force-dynamic";

type ThumbCacheEntry = { png: Buffer; etag: string };
const thumbCache = new Map<string, ThumbCacheEntry>();
const THUMB_CACHE_MAX = 50;

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ slug: string }> },
) {
  const { slug } = await ctx.params;

  const cached = thumbCache.get(slug);
  if (cached) {
    if (request.headers.get("if-none-match") === cached.etag) {
      return new NextResponse(null, { status: 304 });
    }
    return new NextResponse(cached.png as unknown as BodyInit, {
      headers: thumbHeaders(cached.etag),
    });
  }

  const supabase = createAdminClient();
  const { data: product, error } = await supabase
    .from("products")
    .select("template_key, thumbnail_section_id")
    .eq("slug", slug)
    .eq("active", true)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!product) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  try {
    // Edit mode keeps the template's placeholder photo backgrounds, so the
    // thumbnail looks like a finished design rather than a stack of empty
    // boxes. The "drop your photo here" labels are a feature here — they
    // communicate that the design is customizable.
    const result = await renderSection({
      templateKey: product.template_key,
      data: {},
      sectionId: product.thumbnail_section_id ?? "p01",
      mode: "edit",
    });
    const etag = `"thumb-${slug}-${result.png.byteLength}"`;
    thumbCache.set(slug, { png: result.png, etag });
    while (thumbCache.size > THUMB_CACHE_MAX) {
      const oldest = thumbCache.keys().next().value;
      if (oldest === undefined) break;
      thumbCache.delete(oldest);
    }
    return new NextResponse(result.png as unknown as BodyInit, {
      headers: thumbHeaders(etag),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "render failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function thumbHeaders(etag: string): HeadersInit {
  return {
    "content-type": "image/png",
    etag,
    // Modest browser cache; the in-memory cache above is the fast path.
    "cache-control": "public, max-age=300, must-revalidate",
  };
}
