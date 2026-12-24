-- GranthSetu — Initial Supabase PostgreSQL Schema
-- Tables: books, search_cache, click_events
-- Privacy principle: ZERO personal data (no emails, no user IDs, no IP addresses, no cookies).

create extension if not exists "pgcrypto";

-- 1. Normalized book catalog cache (merged records from Open Library, Google Books, Gutendex)
create table if not exists public.books (
  id text primary key,
  title text not null,
  subtitle text,
  authors text[] not null default '{}',
  first_publish_year integer,
  language text,
  languages text[] not null default '{}',
  isbn13 text,
  isbn10 text,
  publisher text,
  page_count integer,
  description text,
  subjects text[] not null default '{}',
  cover_url text,
  identifiers jsonb not null default '{}'::jsonb,
  data_sources text[] not null default '{}',
  has_verified_free_copy boolean not null default false,
  has_borrowable_copy boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_books_isbn13 on public.books (isbn13) where isbn13 is not null;
create index if not exists idx_books_isbn10 on public.books (isbn10) where isbn10 is not null;
create index if not exists idx_books_updated_at on public.books (updated_at desc);

-- 2. Short-lived search results cache
create table if not exists public.search_cache (
  cache_key text primary key,
  query text not null,
  results jsonb not null,
  providers jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_search_cache_expires_at on public.search_cache (expires_at);

-- 3. Anonymous outbound link click counts (NO personal data)
create table if not exists public.click_events (
  id uuid primary key default gen_random_uuid(),
  book_id text not null,
  source_id text not null,
  link_type text not null check (link_type in ('direct', 'isbn', 'search')),
  clicked_at timestamptz not null default now()
);

create index if not exists idx_click_events_source_id on public.click_events (source_id);
create index if not exists idx_click_events_clicked_at on public.click_events (clicked_at desc);

-- Enable Row Level Security (RLS) on every table
alter table public.books enable row level security;
alter table public.search_cache enable row level security;
alter table public.click_events enable row level security;

-- Explicit least-privilege schema and table grants
-- (Required when Supabase "Automatic table access" is OFF)
grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.books, public.search_cache, public.click_events
  from public, anon, authenticated;

-- Public read-only access to non-sensitive book catalog metadata
grant select on table public.books to anon, authenticated;
grant select, insert, update, delete on table public.books to service_role;

drop policy if exists "Public can read books" on public.books;
create policy "Public can read books"
  on public.books
  for select
  to anon, authenticated
  using (true);

-- Public read-only access to non-expired search cache entries
grant select on table public.search_cache to anon, authenticated;
grant select, insert, update, delete on table public.search_cache to service_role;

drop policy if exists "Public can read search cache" on public.search_cache;
create policy "Public can read search cache"
  on public.search_cache
  for select
  to anon, authenticated
  using (expires_at > now());

-- Click events are backend-only; anon and authenticated have no table grants or read access.
grant select, insert, delete on table public.click_events to service_role;

drop policy if exists "Deny public read on click events" on public.click_events;
create policy "Deny public read on click events"
  on public.click_events
  for select
  to anon, authenticated
  using (false);

-- Note: Insert/update/delete operations run exclusively from the server backend
-- using the server-side SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS safely
-- while keeping browser keys strictly read-only).

