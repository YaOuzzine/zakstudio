import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getTemplateVersion, renderSection } from "@/lib/render/page-renderer";
import { getCached, makeKey, setCached } from "@/lib/render/cache";
import type { DocumentData } from "@/lib/templates/types";

// GET /api/preview/:purchaseId/:sectionId[?mode=edit|pdf]
// Returns rendered PNG (base64) + bboxes for a single section. Cached server-
// side keyed by document.updated_at so subsequent requests hit memory.
// Template HTML never leaves the server.
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ purchaseId: string; sectionId: string }> },
) {
  const { purchaseId, sectionId } = await ctx.params;
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: "edit" | "pdf" = modeParam === "pdf" ? "pdf" : "edit";

  const supabase = createAdminClient();

  const { data: purchase, error: purchaseErr } = await supabase
    .from("purchases")
    .select("id, product_id")
    .eq("id", purchaseId)
    .maybeSingle();
  if (purchaseErr) return NextResponse.json({ error: purchaseErr.message }, { status: 500 });
  if (!purchase) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { data: product, error: productErr } = await supabase
    .from("products")
    .select("template_key")
    .eq("id", purchase.product_id)
    .single();
  if (productErr || !product) {
    return NextResponse.json(
      { error: productErr?.message ?? "product missing" },
      { status: 500 },
    );
  }

  const { data: document } = await supabase
    .from("documents")
    .select("data, updated_at")
    .eq("purchase_id", purchase.id)
    .maybeSingle();
  const data = (document?.data ?? {}) as DocumentData;
  // Documents always exist after the claim flow, but be defensive: if missing
  // use a zero-version key so first hit always populates.
  const version = (document?.updated_at as string | undefined) ?? "v0";

  const templateVersion = await getTemplateVersion(product.template_key);
  const cacheKey = makeKey(purchaseId, sectionId, version, templateVersion, mode);
  const hit = getCached(cacheKey);
  if (hit) {
    return NextResponse.json(hit, {
      headers: { "X-Cache": "HIT" },
    });
  }

  try {
    const result = await renderSection({
      templateKey: product.template_key,
      data,
      sectionId,
      mode,
    });
    const payload = {
      png_base64: result.png.toString("base64"),
      width: result.width,
      height: result.height,
      bboxes: result.bboxes,
    };
    setCached(cacheKey, payload);
    return NextResponse.json(payload, {
      headers: { "X-Cache": "MISS" },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "render failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
