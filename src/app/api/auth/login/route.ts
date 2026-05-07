import { NextResponse, type NextRequest } from "next/server";
import { isValidEmail, normalizeEmail, setBuyerEmail } from "@/lib/auth/cookie";

// POST /api/auth/login
// Body: { email: string }
// Sets the buyer-identity cookie. v1 trusts the email; magic-link verification
// is a separate, pending workstream.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const raw = (body as { email?: unknown })?.email;
  if (typeof raw !== "string") {
    return NextResponse.json({ error: "email required" }, { status: 400 });
  }
  const email = normalizeEmail(raw);
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 });
  }

  await setBuyerEmail(email);
  return NextResponse.json({ ok: true, email });
}
