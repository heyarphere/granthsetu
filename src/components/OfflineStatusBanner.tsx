import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { formatBytes } from '../lib/pdfLibrary.ts';
import { useOfflineBooks, useOnlineStatus, useServiceWorkerUpdate } from '../lib/offlineBooks.ts';

interface OfflineStatusBannerProps {
  onNavigate?: (hash: string) => void;
}

export function OfflineStatusBanner({ onNavigate }: OfflineStatusBannerProps) {
  const isOnline = useOnlineStatus();
  const { summary } = useOfflineBooks();
  const { updateReady, applyUpdate } = useServiceWorkerUpdate();
  const [dismissedUpdate, setDismissedUpdate] = useState(false);

  return (
    <div className="pointer-events-none fixed bottom-4 inset-x-4 z-40 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:max-w-sm">
      {updateReady && !dismissedUpdate && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-hairline bg-surface-elevated p-3.5 text-xs text-ink shadow-lg"
        >
          <RefreshCw className="h-4 w-4 shrink-0 text-lapis mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="font-medium text-ink leading-snug">
              A new version of GranthSetu is ready.
            </p>
            <p className="text-ink-muted leading-relaxed">
              Your saved offline books, shelves, and highlights stay intact when you update.
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={applyUpdate}
                className="min-h-[36px] rounded-md bg-lapis px-3 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
              >
                Update &amp; reload
              </button>
              <button
                type="button"
                onClick={() => setDismissedUpdate(true)}
                aria-label="Dismiss update notice"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border border-bronze/40 bg-surface-elevated px-3.5 py-2.5 text-xs text-ink shadow-lg"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-bronze mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">You&apos;re offline</p>
            <p className="mt-0.5 text-ink-muted leading-relaxed tabular-nums">
              {summary.savedCount > 0
                ? `${summary.savedCount} saved legal ${summary.savedCount === 1 ? 'book' : 'books'} (${formatBytes(summary.totalSavedBytes)}) ready to read offline.`
                : 'No books saved offline yet. Reconnect to save legal PDFs from the Free Library.'}
            </p>
            {onNavigate && summary.savedCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('#/library')}
                className="mt-1.5 text-xs font-medium text-lapis hover:underline cursor-pointer"
              >
                Open Free Library
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
