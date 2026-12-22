import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildLinksForBook, cleanIsbn, isSafeHttpUrl } from '../src/lib/linkBuilder.ts';
import type { BookRecord, SourcesConfig } from '../src/lib/types.ts';

const sourcesPath = path.resolve(process.cwd(), 'config', 'sources.json');
const raw = fs.readFileSync(sourcesPath, 'utf-8');
const config = JSON.parse(raw) as SourcesConfig;

assert.ok(Array.isArray(config.sources) && config.sources.length >= 9, 'Expected at least 9 sources');

const validCategories = new Set(['Buy', 'Read free', 'Borrow', 'Info']);
const seenIds = new Set<string>();

for (const source of config.sources) {
  assert.ok(source.id && !seenIds.has(source.id), `Duplicate or missing id: ${source.id}`);
  seenIds.add(source.id);
  assert.ok(validCategories.has(source.category), `Invalid category for ${source.id}`);
  assert.ok(isSafeHttpUrl(source.homepage), `Unsafe homepage for ${source.id}`);
  assert.ok(source.searchUrlTemplate.includes('{query}') || source.searchUrlTemplate.includes('{isbn}'));
}

// Verify ISBN cleaner
assert.equal(cleanIsbn('978-0-14-342412-3'), '9780143424123');
assert.equal(cleanIsbn('0-14-044913-2'), '0140449132');
assert.equal(cleanIsbn('invalid'), undefined);

// Verify truthful link generation: direct only when ID exists, otherwise Search on <site>
const sampleBook: BookRecord = {
  id: 'ol_OL123W',
  title: 'गोदान',
  authors: ['Premchand'],
  languages: ['hi'],
  isbn13: '9788126705474',
  subjects: [],
  identifiers: {
    openlibrary_work_id: 'OL123W',
    isbn13: '9788126705474',
  },
  dataSources: ['Open Library'],
  hasVerifiedFreeCopy: false,
  hasBorrowableCopy: true,
};

const links = buildLinksForBook(sampleBook, config.sources);
assert.equal(links.length, config.sources.filter((s) => s.enabled).length);

const olLink = links.find((l) => l.sourceId === 'open-library');
assert.ok(olLink && olLink.linkType === 'direct' && olLink.url.endsWith('/works/OL123W'));

const amazonLink = links.find((l) => l.sourceId === 'amazon-in');
assert.ok(amazonLink && amazonLink.label === 'Search on Amazon.in' && amazonLink.url.includes('9788126705474'));

const pgLink = links.find((l) => l.sourceId === 'project-gutenberg');
assert.ok(pgLink && pgLink.linkType === 'search' && pgLink.label === 'Search on Project Gutenberg');

console.log(`PASS: Verified ${config.sources.length} sources and truthful link generation.`);

// Validate config/shelf-books.json (only Dark Romance, Psychology, Discipline)
const shelfBooksPath = path.resolve(process.cwd(), 'config', 'shelf-books.json');
const shelfConfig = JSON.parse(fs.readFileSync(shelfBooksPath, 'utf-8')) as {
  books: Array<{
    title: string;
    author: string;
    language: string;
    filterGroup: string;
    spineColor: string;
    isAdult?: boolean;
    contentWarning?: string;
  }>;
};

assert.equal(shelfConfig.books.length, 19, 'Expected exactly 19 curated shelf books');
const validGroups = new Set(['Dark Romance', 'Psychology', 'Discipline']);
const seenBookKeys = new Set<string>();
const groupCounts: Record<string, number> = {};

for (const book of shelfConfig.books) {
  assert.ok(book.title?.trim(), 'Shelf book missing title');
  assert.ok(book.author?.trim(), `Shelf book missing author: ${book.title}`);
  assert.ok(book.language?.trim(), `Shelf book missing language: ${book.title}`);
  assert.ok(validGroups.has(book.filterGroup), `Unexpected filterGroup for ${book.title}: ${book.filterGroup}`);
  assert.ok(/^#[0-9A-Fa-f]{6}$/.test(book.spineColor), `Invalid spineColor for ${book.title}: ${book.spineColor}`);
  if (book.filterGroup === 'Dark Romance') {
    assert.equal(book.isAdult, true, `Dark Romance book must set isAdult: true (${book.title})`);
    assert.ok(book.contentWarning?.trim(), `Dark Romance book missing contentWarning (${book.title})`);
  }
  const key = `${book.title.trim()}::${book.author.trim()}`;
  assert.ok(!seenBookKeys.has(key), `Duplicate shelf book: ${key}`);
  seenBookKeys.add(key);
  groupCounts[book.filterGroup] = (groupCounts[book.filterGroup] ?? 0) + 1;
}

assert.equal(groupCounts['Dark Romance'], 6, 'Expected 6 Dark Romance books');
assert.equal(groupCounts['Psychology'], 6, 'Expected 6 Psychology books');
assert.equal(groupCounts['Discipline'], 7, 'Expected 7 Discipline books');

console.log(`PASS: Verified ${shelfConfig.books.length} shelf books (Dark Romance=6, Psychology=6, Discipline=7).`);

// Validate config/suggestions.json
const suggestionsPath = path.resolve(process.cwd(), 'config', 'suggestions.json');
const suggestionsConfig = JSON.parse(fs.readFileSync(suggestionsPath, 'utf-8')) as {
  suggestions: Array<{ label: string; query: string; isAdult?: boolean }>;
};

assert.equal(suggestionsConfig.suggestions.length, 7, 'Expected 7 Home page suggestions');
const seenSuggestionLabels = new Set<string>();
for (const item of suggestionsConfig.suggestions) {
  assert.ok(item.label?.trim(), 'Suggestion missing label');
  assert.ok(item.query?.trim(), `Suggestion missing query for ${item.label}`);
  assert.ok(!seenSuggestionLabels.has(item.label), `Duplicate suggestion label: ${item.label}`);
  seenSuggestionLabels.add(item.label);
  if (item.label.includes('(18+)')) {
    assert.equal(item.isAdult, true, `18+ suggestion must set isAdult: true (${item.label})`);
    assert.ok(!item.query.includes('(18+)'), `Search query should omit (18+) suffix (${item.label})`);
  }
}

console.log(`PASS: Verified ${suggestionsConfig.suggestions.length} Home page suggestions.`);

// Validate Supabase pgvector migration
const pgvectorMigrationPath = path.resolve(
  process.cwd(),
  'database',
  'migrations',
  '002_pgvector_embeddings.sql',
);
const pgvectorSql = fs.readFileSync(pgvectorMigrationPath, 'utf-8');
assert.ok(pgvectorSql.includes('create extension if not exists vector'), 'Missing pgvector extension');
assert.ok(pgvectorSql.includes('vector(768)'), 'Expected 768-dimension embedding vector');
assert.ok(pgvectorSql.includes('using hnsw'), 'Expected HNSW index for fast cosine search');
assert.ok(pgvectorSql.includes('function public.match_books'), 'Missing match_books RPC');

// Confirm secret env var names never appear in frontend client files
function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const clientFiles = listFilesRecursive(path.resolve(process.cwd(), 'src'));
for (const file of clientFiles) {
  const content = fs.readFileSync(file, 'utf-8');
  assert.ok(!content.includes('GEMINI_API_KEY'), `Secret name leaked into client file: ${file}`);
  assert.ok(!content.includes('SUPABASE_SERVICE_ROLE_KEY'), `Secret name leaked into client file: ${file}`);
  assert.ok(!content.includes('@google/genai'), `Gemini SDK must stay server-side only: ${file}`);
}

console.log('PASS: Verified Supabase pgvector migration and backend-only key hygiene.');

