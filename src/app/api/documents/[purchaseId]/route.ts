import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import type { DocumentData } from "@/lib/templates/types";

// PATCH /api/documents/:purchaseId  { data: DocumentData }
// Updates the buyer's edits. No auth gating yet — that's added with the
// magic-link flow. For now any caller with the purchaseId can write.
export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ purchaseId: string }> },
) {
  const { purchaseId } = await ctx.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const data = (body as { data?: DocumentData })?.data;
  if (!data || typeof data !== "object") {
    return NextResponse.json({ error: "missing data field" }, { status: 400 });
  }

  const supabase = createAdminClient();

  // Touch last_accessed_at on the purchase as a side effect, so we have a
  // crude activity signal even before we wire real auth.
  const { error: purchaseErr } = await supabase
    .from("purchases")
    .update({ last_accessed_at: new Date().toISOString() })
    .eq("id", purchaseId);
  if (purchaseErr) {
    return NextResponse.json({ error: purchaseErr.message }, { status: 500 });
  }

  const { error } = await supabase
    .from("documents")
    .update({ data })
    .eq("purchase_id", purchaseId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
