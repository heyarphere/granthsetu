-- GranthSetu — Optional Smart Search (Supabase pgvector) Migration
-- Stores 768-dimensional Gemini embeddings (`gemini-embedding-2`) for search by meaning.
-- Privacy principle: ZERO personal data (only public book metadata + vector embeddings).

-- 1. Enable the pgvector extension (included natively on Supabase Free & Pro tiers)
create extension if not exists vector;

-- 2. Add embedding columns to the existing public.books table (768 dimensions)
alter table public.books
  add column if not exists embedding vector(768),
  add column if not exists embedding_model text,
  add column if not exists embedding_updated_at timestamptz;

-- 3. Fast approximate nearest-neighbor index for cosine similarity
create index if not exists idx_books_embedding_hnsw
  on public.books
  using hnsw (embedding vector_cosine_ops);

-- 4. Semantic similarity search RPC used by the backend (server-side only)
-- Returns books closest in meaning to the query embedding, highest similarity first.
create or replace function public.match_books(
  query_embedding vector(768),
  match_threshold double precision default 0.35,
  match_count integer default 20
)
returns table (
  id text,
  title text,
  subtitle text,
  authors text[],
  first_publish_year integer,
  language text,
  languages text[],
  isbn13 text,
  isbn10 text,
  publisher text,
  page_count integer,
  description text,
  subjects text[],
  cover_url text,
  identifiers jsonb,
  data_sources text[],
  has_verified_free_copy boolean,
  has_borrowable_copy boolean,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    b.id,
    b.title,
    b.subtitle,
    b.authors,
    b.first_publish_year,
    b.language,
    b.languages,
    b.isbn13,
    b.isbn10,
    b.publisher,
    b.page_count,
    b.description,
    b.subjects,
    b.cover_url,
    b.identifiers,
    b.data_sources,
    b.has_verified_free_copy,
    b.has_borrowable_copy,
    1 - (b.embedding <=> query_embedding) as similarity
  from public.books b
  where b.embedding is not null
    and 1 - (b.embedding <=> query_embedding) >= match_threshold
  order by b.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

-- Ensure RLS stays enabled and backend service_role has required access
-- when Supabase "Automatic table access" is OFF.
alter table public.books enable row level security;
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.books to service_role;

-- Restrict match_books RPC to the backend service_role only (server/smartSearch.ts
-- and backend/embeddings.py call it exclusively with SUPABASE_SERVICE_ROLE_KEY).
-- If browser-side semantic search is ever added later, explicitly grant execute
-- to anon/authenticated at that time.
revoke all on function public.match_books(vector(768), double precision, integer)
  from public, anon, authenticated;
grant execute on function public.match_books(vector(768), double precision, integer)
  to service_role;

