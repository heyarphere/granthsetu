import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Bookshelf3D } from '../components/Bookshelf3D.tsx';
import { MobileBookshelf } from '../components/MobileBookshelf.tsx';
import { QuickReadPicker } from '../components/QuickReadPicker.tsx';
import { SearchBar } from '../components/SearchBar.tsx';
import { getSourcesApi } from '../lib/api.ts';
import type { SourceDefinition } from '../lib/types.ts';
import rawSuggestions from '../../config/suggestions.json';

interface HomePageProps {
  isDark: boolean;
  smartSearch: boolean;
  onToggleSmartSearch: (enabled: boolean) => void;
  onSearch: (query: string) => void;
  onNavigate: (hash: string) => void;
  onReadPdf: (slug: string, startPage?: number) => void;
}

interface SearchSuggestion {
  label: string;
  query: string;
  isAdult?: boolean;
}

const SEARCH_SUGGESTIONS: SearchSuggestion[] = rawSuggestions.suggestions as SearchSuggestion[];

export function HomePage({
  isDark,
  smartSearch,
  onToggleSmartSearch,
  onSearch,
  onNavigate,
  onReadPdf,
}: HomePageProps) {
  const [sources, setSources] = useState<SourceDefinition[]>([]);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    setIsMobile(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let active = true;
    getSourcesApi()
      .then((res) => {
        if (active) setSources(res.sources.filter((s) => s.enabled));
      })
      .catch(() => {
        // Keep page clean without blocking hero
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-10 pb-16 sm:pt-14 lg:pt-16">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-6 min-w-0 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wider text-ink-muted">
            Open-source book index · Hindi, English & world catalogs
          </p>

          <h1 className="mt-4 font-serif text-[clamp(2.25rem,4.4vw,3.75rem)] font-semibold leading-[1.08] tracking-tight text-ink">
            One search to bridge every legal place a book lives.
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-muted">
            Search by title, author, or ISBN. GranthSetu checks open libraries and catalogs, merges duplicate editions, and links you straight to legal free copies, library borrowing, or trusted bookstores.
          </p>

          <div className="mt-8 min-w-0">
            <SearchBar
              smartSearch={smartSearch}
              onToggleSmartSearch={onToggleSmartSearch}
              onSearch={onSearch}
            />
            <div className="mt-4 -mx-4 px-4 flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar md:mx-0 md:px-0 md:flex-wrap md:overflow-visible">
              <span className="shrink-0 pr-1 text-xs font-medium text-ink-muted">Try:</span>
              {SEARCH_SUGGESTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onSearch(item.query)}
                  className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-3.5 text-xs font-medium text-ink transition-colors hover:border-lapis hover:text-lapis active:scale-[0.98] cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={isMobile ? 'lg:col-span-6 w-full' : 'lg:col-span-6 h-[360px] sm:h-[420px] lg:h-[460px]'}>
          {isMobile ? (
            <MobileBookshelf isDark={isDark} onSelectQuery={onSearch} />
          ) : (
            <Bookshelf3D isDark={isDark} onSelectQuery={onSearch} />
          )}
        </div>
      </section>

      {/* Editorial 3-step strip */}
      <section className="mt-16 sm:mt-20 border-t border-hairline pt-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <p className="font-mono text-xs text-bronze tabular-nums">01</p>
            <h2 className="mt-2 font-serif text-xl font-semibold text-ink">Search in any script</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              Type a title, author name, or ISBN-10/13 in Hindi (देवनागरी), English, or other languages. We query Open Library, Google Books, and Project Gutenberg in parallel.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-bronze tabular-nums">02</p>
            <h2 className="mt-2 font-serif text-xl font-semibold text-ink">Pick the exact edition</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              Duplicate records across catalogs are merged using ISBN and normalized title matching so you can compare publication details before choosing a link.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-bronze tabular-nums">03</p>
            <h2 className="mt-2 font-serif text-xl font-semibold text-ink">Open verified legal links</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              We link directly to exact book pages when an API provides them. Otherwise we label the destination clearly as &ldquo;Search on &lt;site&gt;&rdquo; — no fake stock claims, no piracy.
            </p>
          </div>
        </div>
      </section>

      {/* Short Legal Reads (5 / 15 / 30 min estimates) */}
      <div className="mt-16 sm:mt-20">
        <QuickReadPicker compact onReadAtPage={(slug, page) => onReadPdf(slug, page)} />
      </div>

      {/* Live Source Directory Preview (from config/sources.json) */}
      <section className="mt-16 sm:mt-20 border-t border-hairline pt-10">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
              Configured sources
            </h2>
            <p className="mt-2 max-w-xl text-sm text-ink-muted">
              Every destination below comes directly from one configuration file (<span className="font-mono text-xs text-ink">config/sources.json</span>). Edit that file to add, disable, or reorder sites.
            </p>
          </div>
          <a
            href="#/sources"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/sources');
            }}
            className="inline-flex items-center gap-1 text-sm font-medium text-lapis hover:underline whitespace-nowrap shrink-0"
          >
            <span>Inspect all sources</span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-hairline">
          {sources.map((src) => (
            <a
              key={src.id}
              href={src.homepage}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex flex-col justify-between border-r border-b border-hairline bg-surface-elevated p-5 transition-colors hover:bg-surface"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                  <span>{src.category}</span>
                  <span className="font-mono tabular-nums">#{src.priority}</span>
                </div>
                <h3 className="mt-2 font-serif text-lg font-semibold text-ink group-hover:text-lapis transition-colors">
                  {src.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted line-clamp-2">
                  {src.note}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-ink-muted group-hover:text-lapis">
                Open homepage
                <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
