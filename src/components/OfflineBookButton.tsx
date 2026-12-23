import { useState } from 'react';
import { Check, CloudOff, Loader2, Trash2 } from 'lucide-react';
import { formatBytes } from '../lib/pdfLibrary.ts';
import {
  isEligibleForOffline,
  removeOfflineBook,
  saveBookOffline,
  useOfflineBooks,
  useOnlineStatus,
} from '../lib/offlineBooks.ts';
import type { PdfBookRecord } from '../lib/types.ts';

interface OfflineBookButtonProps {
  book: PdfBookRecord;
  compact?: boolean;
  onWarmReader?: () => void;
}

export function OfflineBookButton({
  book,
  compact = false,
  onWarmReader,
}: OfflineBookButtonProps) {
  const { entries, supported } = useOfflineBooks();
  const isOnline = useOnlineStatus();
  const [savingPct, setSavingPct] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isEligibleForOffline(book) || !supported) {
    return null;
  }

  const savedEntry = entries[book.slug];

  const handleSave = async () => {
    setError(null);
    setSavingPct(0);
    // Best-effort warm PDF.js worker into the app-shell cache so the reader opens offline
    // even if the user saves a book before ever opening the reader.
    onWarmReader?.();
    const res = await saveBookOffline(book, (pct) => setSavingPct(pct));
    setSavingPct(null);
    if (!res.ok && res.error) {
      setError(res.error);
    }
  };

  const handleRemove = async () => {
    setError(null);
    setRemoving(true);
    await removeOfflineBook(book.slug);
    setRemoving(false);
  };

  const btnHeight = compact ? 'min-h-[40px]' : 'min-h-[44px]';

  if (savedEntry) {
    return (
      <div className="inline-flex flex-col items-start gap-1">
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex ${btnHeight} items-center gap-1.5 rounded-md border border-lapis/30 bg-lapis/8 px-3 text-xs font-medium text-lapis whitespace-nowrap shrink-0 tabular-nums`}
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Offline · {formatBytes(savedEntry.sizeBytes)}</span>
          </span>
          <button
            type="button"
            onClick={() => void handleRemove()}
            disabled={removing}
            aria-label={`Remove offline copy of ${book.title}`}
            className={`inline-flex ${btnHeight} items-center gap-1 rounded-md border border-hairline bg-surface-elevated px-2.5 text-xs text-ink-muted hover:text-ink hover:border-bronze/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50`}
          >
            {removing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Remove</span>
          </button>
        </div>
        {error && <p className="text-[11px] text-bronze">{error}</p>}
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={savingPct !== null || !isOnline}
        title={!isOnline ? 'Reconnect to save this book for offline reading' : undefined}
        className={`inline-flex ${btnHeight} items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3.5 text-xs font-medium text-ink hover:bg-surface hover:border-lapis transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tabular-nums`}
      >
        {savingPct !== null ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
            <span>Saving… {savingPct}%</span>
          </>
        ) : (
          <>
            <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {!isOnline
                ? 'Connect to save'
                : `Save offline (${book.fileSizeLabel})`}
            </span>
          </>
        )}
      </button>
      {error && <p className="text-[11px] text-bronze max-w-[260px]">{error}</p>}
    </div>
  );
}
