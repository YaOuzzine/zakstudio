"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export type StorefrontProduct = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  etsy_url: string | null;
};

type Props = {
  initialEmail: string | null;
  initialProducts: StorefrontProduct[];
  initialOwnedPurchaseIds: Record<string, string>;
};

export default function Storefront({
  initialEmail,
  initialProducts,
  initialOwnedPurchaseIds,
}: Props) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(initialEmail);
  const [ownedPurchaseIds, setOwnedPurchaseIds] = useState<Record<string, string>>(
    initialOwnedPurchaseIds,
  );
  const [claimingFor, setClaimingFor] = useState<StorefrontProduct | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);

  const handleClaimed = (productId: string, purchaseId: string) => {
    setOwnedPurchaseIds((prev) => ({ ...prev, [productId]: purchaseId }));
    setClaimingFor(null);
    router.push(`/editor/${purchaseId}`);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <Navbar
        email={email}
        signInOpen={signInOpen}
        onToggleSignIn={() => setSignInOpen((v) => !v)}
        onLogin={(e) => {
          setEmail(e);
          setSignInOpen(false);
        }}
        onLogout={() => {
          setEmail(null);
          setOwnedPurchaseIds({});
        }}
      />

      <Hero />
      <HowItWorks />
      <Shop
        products={initialProducts}
        ownedPurchaseIds={ownedPurchaseIds}
        onClaim={(p) => setClaimingFor(p)}
      />
      <Footer />

      {claimingFor && (
        <ClaimModal
          product={claimingFor}
          email={email}
          onClose={() => setClaimingFor(null)}
          onClaimed={handleClaimed}
        />
      )}
    </div>
  );
}

// ============================================================================
// Brand mark + logo
// ============================================================================

function Logo({ size = 32 }: { size?: number }) {
  return (
    <Image
      src="/zak-studio-icon.webp"
      alt="Zak Studio"
      width={size}
      height={size}
      priority
      className="rounded-md"
    />
  );
}

function Wordmark({ logoSize = 32 }: { logoSize?: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <Logo size={logoSize} />
      <span className="font-semibold text-[16px] tracking-tight text-[var(--ink)]">
        Zak Studio
      </span>
    </div>
  );
}

// ============================================================================
// Navbar
// ============================================================================

function Navbar({
  email,
  signInOpen,
  onToggleSignIn,
  onLogin,
  onLogout,
}: {
  email: string | null;
  signInOpen: boolean;
  onToggleSignIn: () => void;
  onLogin: (e: string) => void;
  onLogout: () => void;
}) {
  // Floating pill: centered at the top, light cream surface with a subtle
  // ring + blur. Once scrolled past the hero, the pill tightens up its
  // shadow so it stays legible against the lighter sections below.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 60);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed inset-x-0 top-4 z-40 flex justify-center px-4 sm:top-5">
      <div
        className={`flex items-center gap-1 rounded-full bg-[var(--bg)]/85 px-2 py-1.5 backdrop-blur-md transition-shadow duration-200 ${
          scrolled
            ? "ring-1 ring-[var(--hairline-strong)] shadow-[0_10px_24px_-12px_rgba(15,23,42,0.20)]"
            : "ring-1 ring-[var(--hairline)] shadow-[0_6px_18px_-10px_rgba(15,23,42,0.18)]"
        }`}
      >
        <a
          href="#top"
          className="flex items-center gap-2 rounded-full px-2.5 py-1.5 transition-colors hover:bg-[var(--surface)]/60"
        >
          <Logo size={24} />
          <span className="hidden sm:inline-block font-semibold text-[14px] tracking-tight text-[var(--ink)]">
            Zak Studio
          </span>
        </a>

        <nav className="hidden md:flex items-center text-[13px] text-[var(--ink-soft)]">
          <a
            href="#how"
            className="rounded-full px-3.5 py-1.5 transition-colors hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]"
          >
            How It Works
          </a>
          <a
            href="#shop"
            className="rounded-full px-3.5 py-1.5 transition-colors hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]"
          >
            Shop
          </a>
        </nav>

        <div className="relative flex items-center pl-1">
          {email ? (
            <SignedInPill email={email} onLogout={onLogout} />
          ) : (
            <button
              onClick={onToggleSignIn}
              className="brand-cta rounded-full px-4 py-1.5 text-[13px] font-medium transition"
            >
              Sign in
            </button>
          )}
          {signInOpen && !email && (
            <SignInPopover
              onLogin={onLogin}
              onClose={() => onToggleSignIn()}
            />
          )}
        </div>
      </div>
    </header>
  );
}

function SignedInPill({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [busy, setBusy] = useState(false);
  const handle = async () => {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      onLogout();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-3">
      <span className="hidden sm:inline-block text-[12px] text-[var(--ink-soft)] truncate max-w-[200px]">
        {email}
      </span>
      <button
        onClick={handle}
        disabled={busy}
        className="brand-cta-soft rounded-full px-3.5 py-1.5 text-[12px] font-medium transition disabled:opacity-60"
      >
        Sign out
      </button>
    </div>
  );
}

function SignInPopover({
  onLogin,
  onClose,
}: {
  onLogin: (e: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "login failed");
      onLogin(json.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={ref}
      className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-4 shadow-[0_20px_40px_-15px_rgba(15,23,42,0.18)]"
    >
      <p className="text-[13px] font-semibold text-[var(--ink)]">
        Find your designs
      </p>
      <p className="mt-1 text-[12px] text-[var(--ink-mute)]">
        Enter the email you used on Etsy.
      </p>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
        <input
          type="email"
          required
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] text-[var(--ink)] outline-none transition focus:border-[var(--brand-mint)]"
        />
        <button
          type="submit"
          disabled={busy}
          className="brand-cta rounded-lg px-3 py-2 text-[13px] font-medium transition disabled:opacity-60"
        >
          {busy ? "…" : "Continue"}
        </button>
        {error && (
          <p className="text-[12px] text-rose-600">{error}</p>
        )}
      </form>
    </div>
  );
}

// ============================================================================
// Hero
// ============================================================================

function Hero() {
  // Editorial / magazine-issue composition: full-viewport hero, video-first.
  // Headline is lower-left-anchored with a dash-eyebrow, a mixed-type 2-line
  // headline (bold Plus Jakarta + italic Fraunces gradient flourish on the
  // accent word), a tight subtitle, then a mint pill + arrow-link CTA pair.
  // A quiet "Issue · 01" stamp top-right of the composition gives the layout
  // a balance point without competing with the video.
  return (
    <section
      id="top"
      className="relative overflow-hidden bg-[var(--bg)] h-screen min-h-[680px]"
    >
      <video
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        src="/hero-bg.mp4"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden
      />

      {/* Cream fade-up so the lower headline reads cleanly while the upper
          third stays a crisp, untouched window into the video. */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{
          background:
            "linear-gradient(180deg, rgba(245,247,243,0) 0%, rgba(245,247,243,0) 30%, rgba(245,247,243,0.55) 58%, rgba(245,247,243,0.88) 82%, rgba(245,247,243,0.96) 100%)",
        }}
      />

      <div className="relative mx-auto h-full w-full max-w-6xl px-6 sm:px-10">
        {/* Right-side editorial stamp — quiet, balances the lower-left text. */}
        <div className="absolute right-6 sm:right-10 top-28 hidden md:flex items-start gap-2.5 text-[var(--ink-mute)]">
          <span className="mt-2 h-px w-6 bg-[var(--ink-faint)]/70" aria-hidden />
          <div className="text-right leading-tight">
            <div
              style={{ fontFamily: "'Fraunces', serif", fontWeight: 300, fontStyle: "italic" }}
              className="text-[44px] tracking-tight text-[var(--ink-soft)]"
            >
              No. 01
            </div>
            <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.28em] text-[var(--ink-faint)]">
              The Keepsake Issue
            </div>
          </div>
        </div>

        <div className="flex h-full flex-col justify-end pb-20 sm:pb-24 lg:pb-28 pt-32">
          {/* Dash + eyebrow */}
          <div className="flex items-center gap-3">
            <span
              className="h-px w-10 bg-[var(--brand-mint)]"
              aria-hidden
            />
            <span className="text-[11px] font-semibold uppercase tracking-[0.32em] text-[var(--brand-deep)]">
              Editable templates · instantly yours
            </span>
          </div>

          {/* Mixed-type headline. The bold sans carries the structural lines;
              "moments" breaks out as Fraunces italic with the brand gradient,
              giving the keepsake idea a hand-finished, editorial flourish. */}
          <h1 className="mt-7 max-w-[18ch] text-[44px] sm:text-[60px] lg:text-[76px] leading-[0.98] font-extrabold tracking-tight text-[var(--ink)]">
            Designs that turn
            <br />
            <span
              className="brand-text-gradient"
              style={{
                fontFamily: "'Fraunces', serif",
                fontStyle: "italic",
                fontWeight: 500,
                letterSpacing: "-0.01em",
              }}
            >
              moments
            </span>{" "}
            into keepsakes.
          </h1>

          <p className="mt-6 max-w-md text-[15px] leading-[1.65] text-[var(--ink-soft)]">
            Hand-crafted, editable templates for couples, milestones, and gifts.
            Buy on Etsy, customize in your browser, export print-ready PDF.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <a
              href="#shop"
              className="brand-cta rounded-full px-6 py-3 text-[14px] font-semibold transition"
            >
              Browse the shop
            </a>
            <a
              href="#how"
              className="group inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--ink)]"
            >
              How it works
              <span
                aria-hidden
                className="transition-transform duration-200 group-hover:translate-x-0.5"
              >
                →
              </span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// How it works
// ============================================================================

function HowItWorks() {
  const steps: {
    n: string;
    title: string;
    body: string;
    icon: React.ReactNode;
  }[] = [
    {
      n: "01",
      title: "Buy on Etsy",
      body: "Pick a template you love and check out on Etsy. Your order ID is the key to your editor.",
      icon: <CartIcon />,
    },
    {
      n: "02",
      title: "Claim & customize",
      body: "Paste your Etsy order ID here. The in-browser editor opens with every text and photo ready to swap.",
      icon: <PencilIcon />,
    },
    {
      n: "03",
      title: "Export & print",
      body: "Download a print-ready PDF when you're done. Re-edit anytime — your work auto-saves.",
      icon: <PrintIcon />,
    },
  ];

  return (
    <section id="how" className="scroll-mt-20 border-y border-[var(--hairline)] bg-[var(--surface-soft)]">
      <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
        <div className="max-w-2xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[var(--brand-deep)]">
            How it works
          </p>
          <h2 className="mt-3 text-[34px] leading-tight font-extrabold tracking-tight text-[var(--ink)] sm:text-[42px]">
            From Etsy receipt to print-ready PDF — in one sitting.
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          {steps.map((s) => (
            <article
              key={s.n}
              className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] p-7 shadow-[0_12px_30px_-20px_rgba(15,23,42,0.14)]"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--brand-mint)] to-[var(--brand-cyan)] text-white">
                  {s.icon}
                </span>
                <span className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[var(--ink-mute)]">
                  Step {s.n}
                </span>
              </div>
              <h3 className="mt-5 text-[20px] font-bold tracking-tight text-[var(--ink)]">
                {s.title}
              </h3>
              <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--ink-soft)]">
                {s.body}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function CartIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 4h2l2.4 11.5a2 2 0 0 0 2 1.5h7.6a2 2 0 0 0 2-1.6L21 8H6" />
      <circle cx="9" cy="20" r="1.4" />
      <circle cx="17" cy="20" r="1.4" />
    </svg>
  );
}
function PencilIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20h4l10-10-4-4L4 16v4z" />
      <path d="M14 6l4 4" />
    </svg>
  );
}
function PrintIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 9V4h12v5" />
      <rect x="3" y="9" width="18" height="9" rx="1.5" />
      <path d="M6 14h12v6H6z" />
    </svg>
  );
}

// ============================================================================
// Shop
// ============================================================================

function Shop({
  products,
  ownedPurchaseIds,
  onClaim,
}: {
  products: StorefrontProduct[];
  ownedPurchaseIds: Record<string, string>;
  onClaim: (p: StorefrontProduct) => void;
}) {
  return (
    <section id="shop" className="scroll-mt-20 bg-[var(--bg)]">
      <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[var(--brand-deep)]">
              Shop
            </p>
            <h2 className="mt-3 text-[34px] leading-tight font-extrabold tracking-tight text-[var(--ink)] sm:text-[42px]">
              Designs ready to make your own.
            </h2>
          </div>
          <p className="max-w-md text-[14px] text-[var(--ink-soft)]">
            Each template ships as a one-time Etsy purchase. Buy once, customize forever —
            re-edit and re-export whenever a moment changes.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-7 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              purchaseId={ownedPurchaseIds[p.id]}
              onClaim={() => onClaim(p)}
            />
          ))}
          {products.length === 0 && (
            <div className="col-span-full rounded-2xl border border-dashed border-[var(--hairline-strong)] bg-[var(--surface)] px-8 py-16 text-center text-sm text-[var(--ink-mute)]">
              The catalog is empty. New templates coming soon.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ProductCard({
  product,
  purchaseId,
  onClaim,
}: {
  product: StorefrontProduct;
  purchaseId: string | undefined;
  onClaim: () => void;
}) {
  const owned = Boolean(purchaseId);
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] shadow-[0_8px_24px_-18px_rgba(15,23,42,0.18)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-22px_rgba(15,23,42,0.28)]">
      <div className="relative aspect-[1280/1860] overflow-hidden bg-[var(--bg-tint)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/products/${product.slug}/thumbnail`}
          alt={`${product.name} preview`}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.02]"
          loading="lazy"
        />
        {owned && (
          <span className="absolute left-3 top-3 z-10 rounded-full bg-[var(--brand-mint)]/95 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white shadow-sm backdrop-blur">
            Owned
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="text-[18px] font-bold tracking-tight text-[var(--ink)]">
            {product.name}
          </h3>
          {product.tagline && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-soft)]">
              {product.tagline}
            </p>
          )}
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {owned ? (
            <a
              href={`/editor/${purchaseId}`}
              className="brand-cta flex-1 rounded-full px-4 py-2.5 text-center text-[12px] font-semibold transition"
            >
              Open editor
            </a>
          ) : (
            <>
              {product.etsy_url ? (
                <a
                  href={product.etsy_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="brand-cta flex-1 rounded-full px-4 py-2.5 text-center text-[12px] font-semibold transition"
                >
                  Buy on Etsy
                </a>
              ) : (
                <span className="flex-1 rounded-full bg-[var(--bg-tint)] px-4 py-2.5 text-center text-[12px] font-semibold text-[var(--ink-mute)]">
                  Coming soon
                </span>
              )}
              <button
                onClick={onClaim}
                className="rounded-full px-3.5 py-2.5 text-[12px] font-medium text-[var(--ink-soft)] underline-offset-4 transition hover:text-[var(--ink)] hover:underline"
              >
                Already bought?
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

// ============================================================================
// Footer
// ============================================================================

function Footer() {
  return (
    <footer className="border-t border-[var(--hairline)] bg-[var(--surface-soft)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-6 px-6 py-10 sm:flex-row sm:items-center">
        <Wordmark logoSize={28} />
        <p className="text-[12px] text-[var(--ink-mute)]">
          © {new Date().getFullYear()} Zak Studio. Crafted for the moments worth keeping.
        </p>
      </div>
    </footer>
  );
}

// ============================================================================
// Claim Modal
// ============================================================================

function ClaimModal({
  product,
  email,
  onClose,
  onClaimed,
}: {
  product: StorefrontProduct;
  email: string | null;
  onClose: () => void;
  onClaimed: (productId: string, purchaseId: string) => void;
}) {
  const [emailValue, setEmailValue] = useState(email ?? "");
  const [transactionId, setTransactionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          productSlug: product.slug,
          transactionId,
          email: email ? undefined : emailValue,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "claim failed");
      onClaimed(product.id, json.purchaseId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "claim failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,23,42,0.45)] px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)]"
      >
        <div className="border-b border-[var(--hairline)] px-6 py-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--brand-deep)]">
            Claim your purchase
          </p>
          <h3 className="mt-1.5 text-[20px] font-bold text-[var(--ink)]">{product.name}</h3>
        </div>

        <div className="space-y-4 px-6 py-5">
          {!email && (
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-mute)]">
                Your email
              </label>
              <input
                type="email"
                required
                value={emailValue}
                onChange={(e) => setEmailValue(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--brand-mint)]"
              />
            </div>
          )}

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-mute)]">
              Etsy order or transaction ID
            </label>
            <input
              type="text"
              required
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="e.g. 4123456789"
              autoFocus
              className="mt-1.5 w-full rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--brand-mint)]"
            />
            <p className="mt-1.5 text-[11px] text-[var(--ink-mute)]">
              Find this in your Etsy receipt under &ldquo;Order #&rdquo;.
            </p>
          </div>

          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--hairline)] bg-[var(--surface-soft)] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[12px] font-medium text-[var(--ink-soft)] transition hover:text-[var(--ink)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="brand-cta rounded-full px-5 py-2 text-[12px] font-semibold transition disabled:opacity-60"
          >
            {busy ? "Claiming…" : "Claim & Open Editor"}
          </button>
        </div>
      </form>
    </div>
  );
}
