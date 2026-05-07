-- =============================================================================
-- Storefront fields for products: Etsy redirect URL, marketing tagline, and
-- which section the homepage thumbnail should render. Backfill values for the
-- already-registered LUMINA product where present.
-- =============================================================================

alter table public.products
  add column if not exists etsy_url             text,
  add column if not exists tagline              text,
  add column if not exists thumbnail_section_id text not null default 'p01';

-- Best-effort backfill for the seed product. Safe no-op if the slug doesn't
-- exist yet (e.g. on a fresh DB before register-template has run).
update public.products
set
  etsy_url = coalesce(etsy_url, 'https://www.etsy.com/listing/REPLACE_ME/lumina-couples'),
  tagline  = coalesce(tagline,  'Netflix-style documentary keepsake for couples')
where slug = 'lumina-couples';
