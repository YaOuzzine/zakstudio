-- =============================================================================
-- Initial schema: products, etsy_listings, purchases, documents, magic_links.
--
-- Auth model: this app does NOT use Supabase Auth. Buyer "sessions" are signed
-- cookies issued by our Next.js server after a magic-link verification. RLS is
-- enabled on every table with zero policies, so the publishable (browser) key
-- has no access. All DB reads/writes happen server-side via the secret key,
-- which bypasses RLS.
-- =============================================================================


-- products: catalog of digital templates
create table public.products (
  id              uuid primary key default gen_random_uuid(),
  slug            text unique not null,
  name            text not null,
  description     text,
  template_key    text not null,
  editable_schema jsonb not null default '[]'::jsonb,
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);


-- etsy_listings: maps Etsy listing IDs to our internal products. Used at claim
-- time to verify that a buyer's transaction is for the product they're claiming.
create table public.etsy_listings (
  id              uuid primary key default gen_random_uuid(),
  etsy_listing_id text unique not null,
  product_id      uuid not null references public.products(id) on delete cascade,
  created_at      timestamptz not null default now()
);
create index etsy_listings_product_id_idx on public.etsy_listings (product_id);


-- purchases: one row per claimed line item (transaction-level, not order-level,
-- because one Etsy receipt can contain multiple transactions).
create table public.purchases (
  id                  uuid primary key default gen_random_uuid(),
  product_id          uuid not null references public.products(id),
  buyer_email         text not null,
  etsy_receipt_id     text,
  etsy_transaction_id text unique,
  source              text not null default 'etsy' check (source in ('etsy', 'web', 'manual')),
  created_at          timestamptz not null default now(),
  last_accessed_at    timestamptz
);
create index purchases_buyer_email_idx     on public.purchases (buyer_email);
create index purchases_product_id_idx      on public.purchases (product_id);
create index purchases_etsy_receipt_id_idx on public.purchases (etsy_receipt_id);


-- documents: 1:1 with a purchase, holds the buyer's edits as a JSON blob whose
-- shape is governed by the parent product's editable_schema.
create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null unique references public.purchases(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger documents_set_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();


-- magic_links: short-lived, single-use email-binding tokens. Used by both
-- the post-claim "here's your link" email and the returning-buyer login flow.
create table public.magic_links (
  id         uuid primary key default gen_random_uuid(),
  email      text not null,
  token      text unique not null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index magic_links_email_idx on public.magic_links (email);


-- Lock everything down. No policies = browser key has zero read/write access.
alter table public.products       enable row level security;
alter table public.etsy_listings  enable row level security;
alter table public.purchases      enable row level security;
alter table public.documents      enable row level security;
alter table public.magic_links    enable row level security;
