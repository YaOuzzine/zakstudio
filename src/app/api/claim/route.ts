import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  getBuyerEmail,
  isValidEmail,
  normalizeEmail,
  setBuyerEmail,
} from "@/lib/auth/cookie";

// POST /api/claim
// Body: { productSlug: string, transactionId: string, email?: string }
//
// v1 trust model: the (productSlug, transactionId) pair is the credential.
// If the cookie email is missing we accept the body's email and set the cookie
// so the buyer doesn't have to "log in" before claiming. The unique constraint
// on purchases.etsy_transaction_id prevents double-claims of the same line item.
//
// TODO: when Etsy API verification is wired up, validate the transaction
// against the configured shop before inserting the purchase.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const { productSlug, transactionId, email: bodyEmail } = (body ?? {}) as {
    productSlug?: unknown;
    transactionId?: unknown;
    email?: unknown;
  };

  if (typeof productSlug !== "string" || !productSlug) {
    return NextResponse.json({ error: "productSlug required" }, { status: 400 });
  }
  if (typeof transactionId !== "string" || !transactionId.trim()) {
    return NextResponse.json({ error: "transactionId required" }, { status: 400 });
  }
  const trimmedTxn = transactionId.trim();

  const cookieEmail = await getBuyerEmail();
  let email = cookieEmail;
  if (!email) {
    if (typeof bodyEmail !== "string") {
      return NextResponse.json({ error: "email required" }, { status: 400 });
    }
    const normalized = normalizeEmail(bodyEmail);
    if (!isValidEmail(normalized)) {
      return NextResponse.json({ error: "invalid email" }, { status: 400 });
    }
    email = normalized;
  }

  const supabase = createAdminClient();

  const { data: product, error: productErr } = await supabase
    .from("products")
    .select("id, slug")
    .eq("slug", productSlug)
    .eq("active", true)
    .maybeSingle();
  if (productErr) {
    return NextResponse.json({ error: productErr.message }, { status: 500 });
  }
  if (!product) {
    return NextResponse.json({ error: "product not found" }, { status: 404 });
  }

  // If this transaction is already claimed, treat as idempotent: return the
  // existing purchase if it belongs to the same email + product, otherwise reject.
  const { data: existing, error: existingErr } = await supabase
    .from("purchases")
    .select("id, buyer_email, product_id")
    .eq("etsy_transaction_id", trimmedTxn)
    .maybeSingle();
  if (existingErr) {
    return NextResponse.json({ error: existingErr.message }, { status: 500 });
  }
  if (existing) {
    if (existing.buyer_email !== email || existing.product_id !== product.id) {
      return NextResponse.json(
        { error: "this order id is already claimed" },
        { status: 409 },
      );
    }
    if (!cookieEmail) await setBuyerEmail(email);
    return NextResponse.json({ ok: true, purchaseId: existing.id, alreadyClaimed: true });
  }

  const { data: purchase, error: insertErr } = await supabase
    .from("purchases")
    .insert({
      product_id: product.id,
      buyer_email: email,
      etsy_transaction_id: trimmedTxn,
      source: "etsy",
    })
    .select("id")
    .single();
  if (insertErr || !purchase) {
    return NextResponse.json(
      { error: insertErr?.message ?? "failed to create purchase" },
      { status: 500 },
    );
  }

  // Create the empty document immediately so the editor's first load is clean.
  const { error: docErr } = await supabase
    .from("documents")
    .insert({ purchase_id: purchase.id, data: {} });
  if (docErr) {
    return NextResponse.json({ error: docErr.message }, { status: 500 });
  }

  if (!cookieEmail) await setBuyerEmail(email);
  return NextResponse.json({ ok: true, purchaseId: purchase.id });
}
