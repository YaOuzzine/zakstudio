import { NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getBuyerEmail } from "@/lib/auth/cookie";

// GET /api/products
// Returns the active catalog. If the buyer-identity cookie is set, also
// returns a map of productId → most-recent purchaseId so the storefront can
// show "Open editor" deep links for owned products without a second roundtrip.
export const dynamic = "force-dynamic";

export type StorefrontProduct = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  etsy_url: string | null;
};

export type ProductsResponse = {
  email: string | null;
  products: StorefrontProduct[];
  /** productId → purchaseId. Only populated when email is present. */
  ownedPurchaseIds: Record<string, string>;
};

export async function GET() {
  const supabase = createAdminClient();
  const email = await getBuyerEmail();

  const { data: products, error } = await supabase
    .from("products")
    .select("id, slug, name, tagline, description, etsy_url")
    .eq("active", true)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const ownedPurchaseIds: Record<string, string> = {};
  if (email) {
    const { data: purchases, error: purchasesErr } = await supabase
      .from("purchases")
      .select("id, product_id, created_at")
      .eq("buyer_email", email)
      .order("created_at", { ascending: false });
    if (purchasesErr) {
      return NextResponse.json({ error: purchasesErr.message }, { status: 500 });
    }
    // Most recent purchase per product wins.
    for (const p of purchases ?? []) {
      if (!ownedPurchaseIds[p.product_id]) {
        ownedPurchaseIds[p.product_id] = p.id;
      }
    }
  }

  const payload: ProductsResponse = {
    email,
    products: (products ?? []) as StorefrontProduct[],
    ownedPurchaseIds,
  };
  return NextResponse.json(payload);
}
