/**
 * Idempotently ensure the `documents` bucket exists in Supabase Storage.
 * Buyer photo uploads land here; bucket stays private and we serve via
 * signed URLs.
 *
 * Usage:
 *   pnpm exec tsx --env-file=.env.local scripts/setup-storage.ts
 */
import { createClient } from "@supabase/supabase-js";

const BUCKET = "documents";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
    process.exit(1);
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`→ checking for bucket "${BUCKET}"`);
  const { data: existing, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) {
    console.error("could not list buckets:", listErr.message);
    process.exit(1);
  }
  const found = existing?.some((b) => b.name === BUCKET);
  if (found) {
    console.log(`✓ bucket "${BUCKET}" already exists`);
    return;
  }

  console.log(`→ creating bucket "${BUCKET}"`);
  const { error: createErr } = await supabase.storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: 20 * 1024 * 1024, // 20 MB
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  });
  if (createErr) {
    console.error("create failed:", createErr.message);
    process.exit(1);
  }
  console.log(`✓ created bucket "${BUCKET}" (private)`);
}

main();
