import { type FormEvent, useEffect, useState } from 'react';
import { ArrowRight, Search, Sparkles } from 'lucide-react';

interface SearchBarProps {
  initialQuery?: string;
  placeholder?: string;
  compact?: boolean;
  smartSearch?: boolean;
  onToggleSmartSearch?: (enabled: boolean) => void;
  onSearch: (query: string) => void;
}

export function SearchBar({
  initialQuery = '',
  placeholder = 'Search by title, author, or ISBN (English, Hindi, more)...',
  compact = false,
  smartSearch = false,
  onToggleSmartSearch,
  onSearch,
}: SearchBarProps) {
  const [value, setValue] = useState(initialQuery);

  useEffect(() => {
    setValue(initialQuery);
  }, [initialQuery]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed.length >= 2) {
      onSearch(trimmed);
    }
  };

  return (
    <form onSubmit={handleSubmit} role="search" className="w-full">
      <div
        className={`flex items-center gap-2 rounded-lg border border-hairline bg-surface-elevated transition-colors focus-within:border-lapis ${
          compact ? 'px-3 py-1.5' : 'px-4 py-2.5'
        }`}
      >
        <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <input
          type="search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            smartSearch
              ? 'Describe a book or topic (falls back to normal search if needed)...'
              : placeholder
          }
          aria-label="Search books by title, author, or ISBN"
          minLength={2}
          maxLength={160}
          className={`w-full bg-transparent text-ink placeholder:text-ink-muted focus:outline-none ${
            compact ? 'text-sm py-1' : 'text-sm sm:text-base py-1'
          }`}
        />
        <button
          type="submit"
          disabled={value.trim().length < 2}
          className={`inline-flex items-center gap-1.5 rounded-md bg-lapis text-white dark:text-[#0E0D0B] font-medium transition-colors hover:bg-lapis-hover disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'px-3.5 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          }`}
        >
          <span>Search</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {onToggleSmartSearch && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            aria-checked={smartSearch}
            data-testid="smart-search-toggle"
            onClick={() => onToggleSmartSearch(!smartSearch)}
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-lg px-1 text-xs font-medium text-ink transition-colors hover:text-lapis cursor-pointer"
          >
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                smartSearch
                  ? 'border-lapis bg-lapis'
                  : 'border-hairline bg-surface'
              }`}
              aria-hidden="true"
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                  smartSearch
                    ? 'translate-x-4 bg-white dark:bg-[#0E0D0B]'
                    : 'translate-x-0.5 bg-ink-muted'
                }`}
              />
            </span>
            <Sparkles
              className={`h-3.5 w-3.5 shrink-0 ${smartSearch ? 'text-lapis' : 'text-ink-muted'}`}
              aria-hidden="true"
            />
            <span>Smart search by meaning</span>
            <span className="font-mono text-[11px] text-ink-muted">
              {smartSearch ? 'On' : 'Off'}
            </span>
          </button>
          <span className="text-[11px] text-ink-muted">
            Optional · finds books by topic or mood (normal search is default)
          </span>
        </div>
      )}
    </form>
  );
}
