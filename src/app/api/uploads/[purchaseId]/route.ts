import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BUCKET = "documents";
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BYTES = 20 * 1024 * 1024;
// One-week expiry on the signed URL — long enough that the buyer's saved
// document keeps working, short enough we can tighten policy later.
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ purchaseId: string }> },
) {
  const { purchaseId } = await ctx.params;

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "expected multipart/form-data" }, { status: 400 });
  }

  const file = formData.get("file");
  const key = formData.get("key");
  const anchorId = formData.get("anchorId");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "missing file" }, { status: 400 });
  }
  if (typeof key !== "string" || !/^[a-z][a-z0-9_]*$/.test(key)) {
    return NextResponse.json({ error: "invalid key" }, { status: 400 });
  }
  if (anchorId !== null && typeof anchorId !== "string") {
    return NextResponse.json({ error: "invalid anchorId" }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json(
      { error: `unsupported type: ${file.type}` },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `file too large (${file.size} bytes; max ${MAX_BYTES})` },
      { status: 413 },
    );
  }

  const supabase = createAdminClient();

  // Verify the purchase exists. (No auth gating yet — added with the magic-link
  // flow. For now anyone with the purchaseId can write, just like /api/documents.)
  const { data: purchase, error: purchaseErr } = await supabase
    .from("purchases")
    .select("id")
    .eq("id", purchaseId)
    .maybeSingle();
  if (purchaseErr) return NextResponse.json({ error: purchaseErr.message }, { status: 500 });
  if (!purchase) return NextResponse.json({ error: "not found" }, { status: 404 });

  const ext = extensionFor(file.type) ?? "bin";
  const anchorPart = anchorId ? `__${anchorId}` : "";
  const objectPath = `${purchaseId}/${key}${anchorPart}-${Date.now()}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from(BUCKET)
    .upload(objectPath, file, {
      contentType: file.type,
      upsert: false,
    });
  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 });
  }

  const { data: signed, error: signErr } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);
  if (signErr || !signed) {
    return NextResponse.json(
      { error: signErr?.message ?? "could not sign url" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    url: signed.signedUrl,
    path: objectPath,
  });
}

function extensionFor(mime: string): string | null {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return null;
  }
}
