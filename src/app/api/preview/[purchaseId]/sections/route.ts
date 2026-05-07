import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { listSectionIds } from "@/lib/render/page-renderer";

// GET /api/preview/:purchaseId/sections
// Lists the section ids in document order. Used by the editor to build its
// page navigation. (Reads the template HTML server-side; ids never leave
// the server other than this list — no markup, no styles.)
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ purchaseId: string }> },
) {
  const { purchaseId } = await ctx.params;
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

  const ids = await listSectionIds(product.template_key);
  return NextResponse.json({ sections: ids });
}
