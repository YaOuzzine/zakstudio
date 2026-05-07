/**
 * Create a test purchase + empty document so the editor can be exercised
 * without going through the (not-yet-built) Etsy claim flow.
 *
 * Usage:
 *   pnpm exec tsx --env-file=.env.local scripts/create-test-purchase.ts \
 *     <product_slug> <buyer_email>
 */
import { createClient } from "@supabase/supabase-js";

async function main() {
  const [productSlug, buyerEmail] = process.argv.slice(2);
  if (!productSlug || !buyerEmail) {
    console.error(
      "Usage: pnpm exec tsx --env-file=.env.local scripts/create-test-purchase.ts <product_slug> <buyer_email>",
    );
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
    process.exit(1);
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`→ looking up product "${productSlug}"`);
  const { data: product, error: productErr } = await supabase
    .from("products")
    .select("id, name, slug")
    .eq("slug", productSlug)
    .single();
  if (productErr || !product) {
    console.error("product not found:", productErr?.message);
    process.exit(1);
  }
  console.log(`  ${product.name} (${product.id})`);

  console.log(`→ creating purchase for ${buyerEmail}`);
  const { data: purchase, error: purchaseErr } = await supabase
    .from("purchases")
    .insert({
      product_id: product.id,
      buyer_email: buyerEmail.toLowerCase(),
      source: "manual",
    })
    .select("id")
    .single();
  if (purchaseErr || !purchase) {
    console.error("purchase insert failed:", purchaseErr?.message);
    process.exit(1);
  }
  console.log(`  purchase id: ${purchase.id}`);

  console.log("→ creating empty document");
  const { error: docErr } = await supabase
    .from("documents")
    .insert({ purchase_id: purchase.id, data: {} });
  if (docErr) {
    console.error("document insert failed:", docErr.message);
    process.exit(1);
  }

  console.log("\n✓ done");
  console.log(`\n  open in dev:  http://localhost:3000/editor/${purchase.id}`);
}

main();
