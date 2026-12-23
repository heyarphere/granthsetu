export type SourceCategory = 'Read free' | 'Borrow' | 'Buy' | 'Info';

export type LinkType = 'direct' | 'isbn' | 'search';

export type DirectField =
  | 'openlibrary_work_id'
  | 'google_books_id'
  | 'internet_archive_id'
  | 'gutenberg_id';

export interface SourceDefinition {
  id: string;
  name: string;
  category: SourceCategory;
  enabled: boolean;
  priority: number;
  homepage: string;
  note: string;
  directUrlTemplate?: string;
  directField?: DirectField;
  directLabel?: string;
  isbnUrlTemplate?: string;
  isbnLabel?: string;
  searchUrlTemplate: string;
  searchLabel: string;
  urlPatternVerified: boolean;
}

export interface SourcesConfig {
  version: string;
  description: string;
  placeholders: Record<string, string>;
  sources: SourceDefinition[];
}

export interface BookIdentifiers {
  isbn13?: string;
  isbn10?: string;
  openlibrary_work_id?: string;
  google_books_id?: string;
  internet_archive_id?: string;
  gutenberg_id?: string;
}

export interface BookRecord {
  id: string;
  title: string;
  subtitle?: string;
  authors: string[];
  firstPublishYear?: number;
  language?: string;
  languages: string[];
  isbn13?: string;
  isbn10?: string;
  publisher?: string;
  pageCount?: number;
  description?: string;
  subjects: string[];
  coverUrl?: string;
  identifiers: BookIdentifiers;
  dataSources: string[];
  hasVerifiedFreeCopy: boolean;
  hasBorrowableCopy: boolean;
  similarityScore?: number;
  matchType?: 'semantic' | 'keyword';
  pdfSlug?: string;
}

export interface PdfBookRecord {
  id: string;
  slug: string;
  title: string;
  originalTitle?: string;
  author: string;
  authorDeathYear: number;
  translator: string | null;
  editor: string | null;
  language: string;
  languageCode: string;
  firstPublishedYear: number;
  edition: string;
  description: string;
  pdfUrl: string;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  pageCount: number;
  sha256: string;
  license: string;
  licenseUrl: string;
  sourceName: string;
  sourceUrl: string;
  rightsIndia: string;
  rightsUS: string;
  verifiedDate: string;
  epubUrl?: string;
  epubSourceName?: string;
  spineColor: string;
  accentColor: string;
  matchTitles: string[];
  matchAuthors: string[];
}

export interface ResolvedSourceLink {
  sourceId: string;
  sourceName: string;
  category: SourceCategory;
  priority: number;
  url: string;
  label: string;
  linkType: LinkType;
  note: string;
  isVerifiedAvailability: boolean;
}

export interface BookDetailResponse {
  book: BookRecord;
  links: ResolvedSourceLink[];
  cached: boolean;
}

export interface ProviderStatus {
  provider: string;
  ok: boolean;
  count: number;
  error?: string;
  pending?: boolean;
  cached?: boolean;
}

export interface SearchResponse {
  query: string;
  total: number;
  results: BookRecord[];
  providers: ProviderStatus[];
  cached: boolean;
  searchMode?: 'standard' | 'semantic' | 'hybrid';
  smartSearchRequested?: boolean;
  fallbackReason?: string;
  gutenbergFallbackUrl?: string;
}

export interface SmartSearchStatus {
  available: boolean;
  geminiConfigured: boolean;
  supabaseConfigured: boolean;
  model: string;
  dimensions: number;
}
