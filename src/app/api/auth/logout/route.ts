import { NextResponse } from "next/server";
import { clearBuyerEmail } from "@/lib/auth/cookie";

// POST /api/auth/logout — clears the buyer-identity cookie.
export async function POST() {
  await clearBuyerEmail();
  return NextResponse.json({ ok: true });
}
