import { cookies } from "next/headers";

// V1 buyer-identity cookie. Stores a normalized email so the storefront can
// show "your designs" without extra clicks. NOT a security boundary — purchase
// IDs (UUIDs) are. Magic-link signing will be added when that flow ships.
const COOKIE_NAME = "buyer_email";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  // Permissive: one local part, one @, a dot in the domain. Rejects obvious
  // garbage but doesn't aspire to RFC-perfect.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function getBuyerEmail(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(COOKIE_NAME)?.value;
  if (!value) return null;
  const normalized = normalizeEmail(value);
  return isValidEmail(normalized) ? normalized : null;
}

export async function setBuyerEmail(email: string): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, normalizeEmail(email), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
}

export async function clearBuyerEmail(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
