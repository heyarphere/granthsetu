import type { ReactNode } from 'react';
import { Moon, Sun, User } from 'lucide-react';

export type RoutePath =
  | { page: 'home' }
  | { page: 'results'; query: string }
  | { page: 'book'; id: string }
  | { page: 'library' }
  | { page: 'paths'; goal?: string; share?: string; done?: string }
  | { page: 'shelf' }
  | { page: 'signin' }
  | { page: 'signup' }
  | { page: 'reset' }
  | { page: 'account' }
  | { page: 'read'; slug: string; startPage?: number }
  | { page: 'sources' }
  | { page: 'about' }
  | { page: 'privacy' }
  | { page: 'notfound' };

interface LayoutProps {
  route: RoutePath;
  isDark: boolean;
  accountLabel?: string;
  onToggleTheme: () => void;
  onNavigate: (hash: string) => void;
  children: ReactNode;
}

export function Layout({
  route,
  isDark,
  accountLabel,
  onToggleTheme,
  onNavigate,
  children,
}: LayoutProps) {
  const navItems = [
    { label: 'Search', hash: '#/', active: route.page === 'home' || route.page === 'results' || route.page === 'book' },
    { label: 'Library', hash: '#/library', active: route.page === 'library' || route.page === 'read' },
    { label: 'Paths', hash: '#/paths', active: route.page === 'paths' },
    { label: 'My Shelf', hash: '#/shelf', active: route.page === 'shelf' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/');
            }}
            className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            GranthSetu
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <a
                key={item.hash}
                href={item.hash}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.hash);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b ${
                  item.active
                    ? 'border-lapis text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Account action + theme toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={accountLabel ? '#/account' : '#/signin'}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(accountLabel ? '#/account' : '#/signin');
              }}
              aria-label={accountLabel ? `Account (${accountLabel})` : 'Sign in'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-2.5 sm:px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                route.page === 'signin' || route.page === 'signup' || route.page === 'account' || route.page === 'reset'
                  ? 'border-lapis bg-lapis/10 text-lapis'
                  : 'border-hairline bg-surface-elevated text-ink hover:bg-surface'
              }`}
            >
              <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline max-w-[96px] truncate">
                {accountLabel || 'Sign in'}
              </span>
            </a>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-2.5 sm:px-3 text-xs font-medium text-ink transition-colors hover:bg-surface whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        {/* Compact mobile navigation row */}
        <nav
          aria-label="Mobile navigation"
          className="no-scrollbar flex md:hidden items-center justify-start sm:justify-around gap-1 overflow-x-auto border-t border-hairline px-2 py-2 text-xs font-medium"
        >
          {navItems.map((item) => (
            <a
              key={item.hash}
              href={item.hash}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(item.hash);
              }}
              className={`whitespace-nowrap shrink-0 px-2.5 py-1 transition-colors ${
                item.active ? 'text-lapis font-semibold' : 'text-ink-muted'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="mt-20 border-t border-hairline bg-surface/50">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-serif text-sm font-semibold text-ink">GranthSetu</span>
            <span aria-hidden="true">·</span>
            <span>Open-source book link bridge (MIT)</span>
            <span aria-hidden="true">·</span>
            <span>No selling, payments, or pirated files</span>
          </div>
          <nav aria-label="Footer navigation" className="flex items-center gap-5">
            <a
              href="#/sources"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#/sources');
              }}
              className={`hover:text-ink transition-colors whitespace-nowrap ${
                route.page === 'sources' ? 'text-ink font-medium' : ''
              }`}
            >
              Sources
            </a>
            <a
              href="#/about"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#/about');
              }}
              className={`hover:text-ink transition-colors whitespace-nowrap ${
                route.page === 'about' ? 'text-ink font-medium' : ''
              }`}
            >
              About
            </a>
            <a
              href="#/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#/privacy');
              }}
              className={`hover:text-ink transition-colors whitespace-nowrap ${
                route.page === 'privacy' ? 'text-ink font-medium' : ''
              }`}
            >
              Privacy
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
