import { createAdminClient } from "@/utils/supabase/admin";
import { getBuyerEmail } from "@/lib/auth/cookie";
import Storefront, { type StorefrontProduct } from "./Storefront";

export const dynamic = "force-dynamic";

export default async function Home() {
  const supabase = createAdminClient();
  const email = await getBuyerEmail();

  const { data: productRows } = await supabase
    .from("products")
    .select("id, slug, name, tagline, description, etsy_url")
    .eq("active", true)
    .order("created_at", { ascending: true });

  const products = (productRows ?? []) as StorefrontProduct[];

  const ownedPurchaseIds: Record<string, string> = {};
  if (email) {
    const { data: purchases } = await supabase
      .from("purchases")
      .select("id, product_id, created_at")
      .eq("buyer_email", email)
      .order("created_at", { ascending: false });
    for (const p of purchases ?? []) {
      if (!ownedPurchaseIds[p.product_id]) {
        ownedPurchaseIds[p.product_id] = p.id;
      }
    }
  }

  return (
    <Storefront
      initialEmail={email}
      initialProducts={products}
      initialOwnedPurchaseIds={ownedPurchaseIds}
    />
  );
}
