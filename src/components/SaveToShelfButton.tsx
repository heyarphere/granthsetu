import { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Check, Plus, Trash2, X } from 'lucide-react';
import {
  SHELF_STATUS_LABELS,
  SHELF_STATUS_OPTIONS,
  type ShelfBookSnapshot,
  useMyShelf,
} from '../lib/myShelf.ts';

interface SaveToShelfButtonProps {
  book: ShelfBookSnapshot;
  compact?: boolean;
  align?: 'left' | 'right';
}

export function SaveToShelfButton({
  book,
  compact = false,
  align = 'left',
}: SaveToShelfButtonProps) {
  const { lists, getItem, setStatus, toggleList, removeBook, createList } = useMyShelf();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [listError, setListError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const savedItem = getItem(book.id);
  const isSaved = Boolean(savedItem);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
        setListError(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setCreating(false);
        setListError(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (creating && inputRef.current) {
      inputRef.current.focus();
    }
  }, [creating]);

  const buttonLabel = (() => {
    if (!savedItem) return compact ? 'Save' : 'Save to shelf';
    if (savedItem.status) return SHELF_STATUS_LABELS[savedItem.status];
    const count = savedItem.listIds.length;
    return count === 1 ? 'In 1 list' : `In ${count} lists`;
  })();

  const handleCreateList = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createList(newListName);
    if (res.error) {
      setListError(res.error);
      return;
    }
    if (res.list) {
      toggleList(book, res.list.id);
    }
    setNewListName('');
    setListError(null);
    setCreating(false);
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="save-to-shelf-button"
        className={`inline-flex items-center gap-1.5 rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'min-h-[40px] px-3 py-1.5 text-xs' : 'min-h-[44px] px-4 py-2 text-xs sm:text-sm'
        } ${
          isSaved
            ? 'border-lapis bg-lapis/10 text-lapis hover:bg-lapis/15'
            : 'border-hairline bg-surface-elevated text-ink hover:bg-surface hover:border-lapis'
        }`}
      >
        {isSaved ? (
          <BookmarkCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Bookmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{buttonLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Save ${book.title} to My Shelf`}
          className={`fixed inset-x-4 bottom-4 z-50 sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:mt-2 sm:w-72 rounded-xl border border-hairline bg-surface-elevated p-4 shadow-xl text-left ${
            align === 'right' ? 'sm:right-0' : 'sm:left-0'
          }`}
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-hairline">
            <div className="min-w-0">
              <p className="font-serif text-sm font-semibold text-ink leading-snug truncate">
                {book.title}
              </p>
              <p className="text-[11px] text-ink-muted">Saved locally · No login</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close shelf menu"
              className="flex h-9 w-9 -mr-1.5 -mt-1.5 shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Reading status */}
          <div className="mt-3">
            <p className="text-[11px] font-medium text-ink-muted mb-1.5">Shelf status</p>
            <div className="space-y-1">
              {SHELF_STATUS_OPTIONS.map((option) => {
                const active = savedItem?.status === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setStatus(book, active ? null : option.value)}
                    className={`flex w-full min-h-[40px] items-center justify-between rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-lapis text-white dark:text-[#0E0D0B]'
                        : 'text-ink hover:bg-surface'
                    }`}
                  >
                    <span>{option.label}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom lists */}
          <div className="mt-4 pt-3 border-t border-hairline">
            <p className="text-[11px] font-medium text-ink-muted mb-1.5">Custom lists</p>
            {lists.length > 0 ? (
              <ul className="max-h-36 overflow-y-auto space-y-1">
                {lists.map((list) => {
                  const checked = savedItem?.listIds.includes(list.id) ?? false;
                  return (
                    <li key={list.id}>
                      <button
                        type="button"
                        onClick={() => toggleList(book, list.id)}
                        className="flex w-full min-h-[40px] items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs text-ink hover:bg-surface transition-colors cursor-pointer"
                      >
                        <span className="truncate">{list.name}</span>
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                              : 'border-hairline bg-canvas'
                          }`}
                          aria-hidden="true"
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-ink-muted py-1">No custom lists yet.</p>
            )}

            {creating ? (
              <form onSubmit={handleCreateList} className="mt-2 space-y-2">
                <label htmlFor={`new-list-${book.id}`} className="sr-only">
                  New list name
                </label>
                <input
                  id={`new-list-${book.id}`}
                  ref={inputRef}
                  type="text"
                  value={newListName}
                  onChange={(e) => {
                    setNewListName(e.target.value);
                    if (listError) setListError(null);
                  }}
                  maxLength={50}
                  placeholder="e.g. Weekend classics"
                  className="w-full min-h-[40px] rounded-md border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-lapis focus:outline-none"
                />
                {listError && (
                  <p className="text-[11px] text-bronze">{listError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(false);
                      setNewListName('');
                      setListError(null);
                    }}
                    className="min-h-[36px] rounded-md px-2.5 text-xs text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[36px] rounded-md bg-lapis px-3 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
                  >
                    Create &amp; add
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="mt-1.5 flex w-full min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-lapis hover:bg-surface transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New list</span>
              </button>
            )}
          </div>

          {isSaved && (
            <div className="mt-3 pt-2.5 border-t border-hairline">
              <button
                type="button"
                onClick={() => {
                  removeBook(book.id);
                  setOpen(false);
                }}
                className="flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-ink-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove from shelf</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
