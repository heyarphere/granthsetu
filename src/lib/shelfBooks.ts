import rawShelfBooks from '../../config/shelf-books.json';

export type ShelfFilterGroup = 'All' | 'Dark Romance' | 'Psychology' | 'Discipline';

export interface ShelfBook {
  title: string;
  author: string;
  language: string;
  filterGroup: Exclude<ShelfFilterGroup, 'All'>;
  spineColor: string;
  accentColor?: string;
  query?: string;
  height?: number;
  width?: number;
  depth?: number;
  tilt?: number;
  isAdult?: boolean;
  contentWarning?: string;
  note?: string;
}

export const SHELF_BOOKS: ShelfBook[] = (rawShelfBooks.books as ShelfBook[]).map((book) => ({
  ...book,
  accentColor: book.accentColor || '#E8CC8C',
  query: book.query || `${book.title} ${book.author}`,
}));

export const SHELF_FILTER_GROUPS: ShelfFilterGroup[] = [
  'All',
  'Dark Romance',
  'Psychology',
  'Discipline',
];
