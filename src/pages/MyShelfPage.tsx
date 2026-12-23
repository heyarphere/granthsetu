import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { BookCover } from '../components/BookCover.tsx';
import { OfflineBookButton } from '../components/OfflineBookButton.tsx';
import {
  SHELF_STATUS_LABELS,
  SHELF_STATUS_OPTIONS,
  type ShelfBookItem,
  type ShelfStatus,
  useMyShelf,
} from '../lib/myShelf.ts';
import { useOfflineBooks } from '../lib/offlineBooks.ts';
import { findPdfBookBySlug, formatBytes } from '../lib/pdfLibrary.ts';
import { warmPdfWorker } from '../lib/pdfWorkerWarm.ts';
import { computeProgressPercent, useAllReaderProgress } from '../lib/readerProgress.ts';

interface MyShelfPageProps {
  onOpenBook: (bookId: string) => void;
  onReadPdf: (slug: string) => void;
  onNavigate: (hash: string) => void;
}

type ShelfTab =
  | { kind: 'all' }
  | { kind: 'status'; status: ShelfStatus }
  | { kind: 'list'; listId: string };

export function MyShelfPage({ onOpenBook, onReadPdf, onNavigate }: MyShelfPageProps) {
  const { items, lists, setStatus, toggleList, removeBook, createList, updateList, deleteList } =
    useMyShelf();
  const allProgress = useAllReaderProgress();
  const { entries: offlineEntries } = useOfflineBooks();

  const [tab, setTab] = useState<ShelfTab>({ kind: 'all' });
  const [filterText, setFilterText] = useState('');

  // Custom list create / edit / delete states (no window.alert / window.confirm)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [openListPickerBookId, setOpenListPickerBookId] = useState<string | null>(null);

  const activeList = useMemo(() => {
    if (tab.kind !== 'list') return undefined;
    return lists.find((l) => l.id === tab.listId);
  }, [tab, lists]);

  const effectiveTab: ShelfTab =
    tab.kind === 'list' && !activeList ? { kind: 'all' } : tab;

  const statusCounts = useMemo(() => {
    const counts: Record<ShelfStatus, number> = {
      want_to_read: 0,
      reading: 0,
      finished: 0,
    };
    for (const item of items) {
      if (item.status) counts[item.status] += 1;
    }
    return counts;
  }, [items]);

  const listCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const list of lists) map.set(list.id, 0);
    for (const item of items) {
      for (const lid of item.listIds) {
        map.set(lid, (map.get(lid) ?? 0) + 1);
      }
    }
    return map;
  }, [items, lists]);

  const scopedItems = useMemo(() => {
    const base = items.filter((item) => {
      if (effectiveTab.kind === 'status') return item.status === effectiveTab.status;
      if (effectiveTab.kind === 'list') return item.listIds.includes(effectiveTab.listId);
      return true;
    });
    return [...base].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [items, effectiveTab]);

  const visibleItems = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return scopedItems;
    return scopedItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.authors.some((a) => a.toLowerCase().includes(q)),
    );
  }, [scopedItems, filterText]);

  const handleCreateList = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createList(newName, newDesc);
    if (res.error) {
      setCreateError(res.error);
      return;
    }
    setNewName('');
    setNewDesc('');
    setCreateError(null);
    setShowCreateForm(false);
    if (res.list) {
      setTab({ kind: 'list', listId: res.list.id });
    }
  };

  const startEditingList = (listId: string, name: string, description?: string) => {
    setEditingListId(listId);
    setEditName(name);
    setEditDesc(description ?? '');
    setEditError(null);
    setConfirmDeleteListId(null);
  };

  const handleUpdateList = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingListId) return;
    const res = updateList(editingListId, editName, editDesc);
    if (res.error) {
      setEditError(res.error);
      return;
    }
    setEditingListId(null);
    setEditError(null);
  };

  const handleDeleteList = (listId: string) => {
    deleteList(listId);
    setConfirmDeleteListId(null);
    setEditingListId(null);
    if (tab.kind === 'list' && tab.listId === listId) {
      setTab({ kind: 'all' });
    }
  };

  const renderCover = (item: ShelfBookItem) => {
    if (item.coverUrl) {
      return <BookCover title={item.title} author={item.authors[0]} coverUrl={item.coverUrl} size="sm" />;
    }
    if (item.spineColor) {
      return (
        <div
          className="flex w-20 sm:w-24 aspect-[2/3] shrink-0 flex-col justify-between rounded-r-md rounded-l-xs p-2.5 text-left shadow-sm"
          style={{
            backgroundColor: item.spineColor,
            color: item.accentColor || '#E8D4A2',
          }}
          aria-label={`Cover for ${item.title}`}
        >
          <span className="h-px w-full bg-current opacity-40" />
          <p className="font-serif text-[11px] font-semibold leading-snug line-clamp-4">
            {item.title}
          </p>
          <span className="text-[9px] opacity-80 line-clamp-1">{item.authors[0]}</span>
        </div>
      );
    }
    return <BookCover title={item.title} author={item.authors[0]} size="sm" />;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-10 pb-20"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-xs text-ink-muted tabular-nums">
            Stored on this device · No login required · {items.length}{' '}
            {items.length === 1 ? 'book' : 'books'} saved
          </p>
          <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-ink">
            My Shelf
          </h1>
          <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted">
            Keep track of books you want to read, are reading, or have finished — and organize your own custom lists privately in this browser.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((prev) => !prev);
            setCreateError(null);
          }}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-lapis px-4 py-2 text-xs sm:text-sm font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New list</span>
        </button>
      </div>

      {/* Inline Create Custom List Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateList}
          className="mt-6 rounded-xl border border-hairline bg-surface-elevated p-5 max-w-xl space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold text-ink">Create a custom list</h2>
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setCreateError(null);
              }}
              aria-label="Close new list form"
              className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <label htmlFor="shelf-new-list-name" className="block text-xs font-medium text-ink mb-1">
              List name
            </label>
            <input
              id="shelf-new-list-name"
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (createError) setCreateError(null);
              }}
              maxLength={50}
              placeholder="e.g. Hindi classics, Exam prep, Comfort reads"
              className="w-full min-h-[44px] rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-lapis focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="shelf-new-list-desc" className="block text-xs font-medium text-ink mb-1">
              Short note (optional)
            </label>
            <input
              id="shelf-new-list-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              maxLength={140}
              placeholder="What this list is for"
              className="w-full min-h-[44px] rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-lapis focus:outline-none"
            />
          </div>
          {createError && <p className="text-xs text-bronze">{createError}</p>}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setCreateError(null);
              }}
              className="min-h-[44px] rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-canvas cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
            >
              Create list
            </button>
          </div>
        </form>
      )}

      {/* Reading Status + Custom List Filter Bar */}
      <div className="mt-8 border-b border-hairline pb-4 space-y-3">
        <div
          role="tablist"
          aria-label="Reading shelves and custom lists"
          className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab.kind === 'all'}
            onClick={() => setTab({ kind: 'all' })}
            className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
              effectiveTab.kind === 'all'
                ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            All ({items.length})
          </button>

          {SHELF_STATUS_OPTIONS.map((opt) => {
            const active = effectiveTab.kind === 'status' && effectiveTab.status === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab({ kind: 'status', status: opt.value })}
                className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                  active
                    ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                    : 'bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label} ({statusCounts[opt.value]})
              </button>
            );
          })}

          {lists.map((list) => {
            const active = effectiveTab.kind === 'list' && effectiveTab.listId === list.id;
            return (
              <button
                key={list.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab({ kind: 'list', listId: list.id })}
                className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer border ${
                  active
                    ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                    : 'border-hairline bg-surface-elevated text-ink-muted hover:text-ink'
                }`}
              >
                {list.name} ({listCounts.get(list.id) ?? 0})
              </button>
            );
          })}
        </div>

        {/* Optional filter input when a shelf holds several books */}
        {scopedItems.length >= 4 && (
          <div className="relative max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter books on this shelf…"
              aria-label="Filter saved books"
              className="w-full min-h-[40px] rounded-md border border-hairline bg-surface-elevated pl-9 pr-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-lapis focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Custom list header (rename / delete) */}
      {activeList && (
        <section className="mt-6 rounded-xl border border-hairline bg-surface-elevated p-5">
          {editingListId === activeList.id ? (
            <form onSubmit={handleUpdateList} className="space-y-3 max-w-xl">
              <p className="text-xs font-medium text-ink-muted">Edit list details</p>
              <input
                type="text"
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value);
                  if (editError) setEditError(null);
                }}
                maxLength={50}
                aria-label="Edit list name"
                className="w-full min-h-[44px] rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-lapis focus:outline-none"
              />
              <input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                maxLength={140}
                placeholder="Optional short note"
                aria-label="Edit list note"
                className="w-full min-h-[44px] rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-lapis focus:outline-none"
              />
              {editError && <p className="text-xs text-bronze">{editError}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="min-h-[40px] rounded-md bg-lapis px-4 py-1.5 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                >
                  Save changes
                </button>
                <button
                  type="button"
                  onClick={() => setEditingListId(null)}
                  className="min-h-[40px] rounded-md border border-hairline bg-surface px-4 py-1.5 text-xs font-medium text-ink cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-serif text-2xl font-semibold text-ink">{activeList.name}</h2>
                {activeList.description && (
                  <p className="mt-1 text-sm text-ink-muted max-w-prose">{activeList.description}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    startEditingList(activeList.id, activeList.name, activeList.description)
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-lapis cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                {confirmDeleteListId === activeList.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDeleteList(activeList.id)}
                      className="min-h-[40px] rounded-md bg-bronze px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteListId(null)}
                      className="min-h-[40px] rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs text-ink cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteListId(activeList.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete list</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Book rows / Empty states */}
      {visibleItems.length === 0 ? (
        <section className="mt-10 rounded-xl border border-hairline bg-surface-elevated p-8 sm:p-10 text-center">
          <h2 className="font-serif text-2xl font-semibold text-ink">
            {items.length === 0
              ? 'Your shelf is empty'
              : filterText.trim()
                ? 'No saved books match your filter'
                : effectiveTab.kind === 'list' && activeList
                  ? `No books in “${activeList.name}” yet`
                  : effectiveTab.kind === 'status'
                    ? `No books marked “${SHELF_STATUS_LABELS[effectiveTab.status]}”`
                    : 'No books here yet'}
          </h2>
          <p className="mt-2 mx-auto max-w-md text-sm text-ink-muted leading-relaxed">
            {items.length === 0
              ? 'Tap “Save” on any book in Search results, Book details, or the Free Library to organize your reading here — no account needed.'
              : filterText.trim()
                ? 'Clear the filter box to see every saved book on this shelf.'
                : 'Open any book in Search or the Free Library and choose this shelf or list.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {filterText.trim() ? (
              <button
                type="button"
                onClick={() => setFilterText('')}
                className="min-h-[44px] rounded-md border border-hairline bg-surface px-5 py-2 text-xs sm:text-sm font-medium text-ink hover:bg-canvas cursor-pointer"
              >
                Clear filter
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('#/library')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-lapis px-5 py-2 text-xs sm:text-sm font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Browse Free Library</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('#/')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-hairline bg-surface px-5 py-2 text-xs sm:text-sm font-medium text-ink hover:border-lapis cursor-pointer"
                >
                  <span>Search books</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </section>
      ) : (
        <ul className="mt-6 divide-y divide-hairline border-b border-hairline">
          {visibleItems.map((item) => {
            const verifiedPdf = item.pdfSlug ? findPdfBookBySlug(item.pdfSlug) : undefined;
            const pdfProgress = verifiedPdf ? allProgress[verifiedPdf.slug] : undefined;
            const pdfTotal = verifiedPdf ? pdfProgress?.totalPages || verifiedPdf.pageCount : 0;
            const pdfPct = pdfProgress ? computeProgressPercent(pdfProgress.lastPage, pdfTotal) : 0;
            const listNames = item.listIds
              .map((lid) => lists.find((l) => l.id === lid)?.name)
              .filter((n): n is string => Boolean(n));
            const pickerOpen = openListPickerBookId === item.id;

            return (
              <li key={item.id} className="py-6">
                <div className="flex flex-col sm:flex-row gap-5">
                  <button
                    type="button"
                    onClick={() => onOpenBook(item.id)}
                    className="self-start cursor-pointer focus-visible:outline-2 focus-visible:outline-lapis rounded-md"
                    aria-label={`Open details for ${item.title}`}
                  >
                    {renderCover(item)}
                  </button>

                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {item.status ? SHELF_STATUS_LABELS[item.status] : 'Custom list only'}
                        {item.language ? ` · ${item.language.toUpperCase()}` : ''}
                        {item.firstPublishYear ? ` · ${item.firstPublishYear}` : ''}
                        {verifiedPdf ? ' · Verified legal PDF' : ''}
                        {verifiedPdf && offlineEntries[verifiedPdf.slug]
                          ? ` · Saved offline (${formatBytes(offlineEntries[verifiedPdf.slug].sizeBytes)})`
                          : ''}
                      </p>

                      <h3 className="mt-1 font-serif text-xl sm:text-2xl font-semibold text-ink leading-snug">
                        <button
                          type="button"
                          onClick={() => onOpenBook(item.id)}
                          className="text-left hover:text-lapis hover:underline underline-offset-4 cursor-pointer"
                        >
                          {item.title}
                        </button>
                      </h3>
                      <p className="mt-0.5 text-sm text-ink-muted">{item.authors.join(', ')}</p>

                      {listNames.length > 0 && (
                        <p className="mt-2 text-xs text-ink-muted">
                          Lists: <span className="text-ink">{listNames.join(' · ')}</span>
                        </p>
                      )}

                      {pdfProgress && verifiedPdf && (
                        <div className="mt-2.5 max-w-xs space-y-1">
                          <p className="text-[11px] text-ink tabular-nums">
                            Page {pdfProgress.lastPage} of {pdfTotal} · {pdfPct}%
                            {pdfProgress.highlights.length > 0
                              ? ` · ${pdfProgress.highlights.length} ${pdfProgress.highlights.length === 1 ? 'highlight' : 'highlights'}`
                              : ''}
                          </p>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-hairline">
                            <div
                              className="h-full bg-lapis transition-[width] duration-200"
                              style={{ width: `${pdfPct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions row */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={`status-${item.id}`} className="sr-only">
                        Reading status for {item.title}
                      </label>
                      <select
                        id={`status-${item.id}`}
                        value={item.status ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          setStatus(item, v ? (v as ShelfStatus) : null);
                        }}
                        className="min-h-[40px] rounded-md border border-hairline bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink focus:border-lapis focus:outline-none cursor-pointer"
                      >
                        <option value="">No status</option>
                        {SHELF_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {verifiedPdf && (
                        <>
                          <button
                            type="button"
                            onClick={() => onReadPdf(verifiedPdf.slug)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-lapis px-3.5 py-1.5 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{pdfProgress ? 'Resume PDF' : 'Read PDF'}</span>
                          </button>
                          <OfflineBookButton
                            book={verifiedPdf}
                            compact
                            onWarmReader={warmPdfWorker}
                          />
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenBook(item.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink hover:border-lapis whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Details</span>
                      </button>

                      {lists.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOpenListPickerBookId(pickerOpen ? null : item.id)}
                          aria-expanded={pickerOpen}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink hover:border-lapis whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>{pickerOpen ? 'Done' : 'Lists'}</span>
                        </button>
                      )}

                      {effectiveTab.kind === 'list' && activeList ? (
                        <button
                          type="button"
                          onClick={() => toggleList(item, activeList.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-ink-muted hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove from list</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeBook(item.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-ink-muted hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    {/* Inline custom list picker for this book */}
                    {pickerOpen && lists.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-hairline">
                        {lists.map((list) => {
                          const included = item.listIds.includes(list.id);
                          return (
                            <button
                              key={list.id}
                              type="button"
                              onClick={() => toggleList(item, list.id)}
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                included
                                  ? 'border-lapis bg-lapis/10 text-lapis'
                                  : 'border-hairline bg-surface text-ink-muted hover:text-ink'
                              }`}
                            >
                              {included && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                              <span>{list.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Privacy notice */}
      <section className="mt-14 border-t border-hairline pt-6 text-xs text-ink-muted max-w-2xl">
        <p>
          Everything on My Shelf stays strictly in this browser&apos;s <code className="font-mono text-ink">localStorage</code>. Clearing browser data will remove your saved shelves and custom lists.
        </p>
      </section>
    </motion.div>
  );
}
