/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Layout, type RoutePath } from './components/Layout.tsx';
import { OfflineStatusBanner } from './components/OfflineStatusBanner.tsx';
import { AuthProvider, useAuth } from './lib/supabaseAuth.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { LiveTranslatePage } from './pages/LiveTranslatePage.tsx';
import { MyShelfPage } from './pages/MyShelfPage.tsx';
import { PdfReaderPage } from './pages/PdfReaderPage.tsx';
import { ReadingPathsPage } from './pages/ReadingPathsPage.tsx';
import { ResultsPage } from './pages/ResultsPage.tsx';
import { SourcesPage } from './pages/SourcesPage.tsx';
import { AboutPage, NotFoundPage, PrivacyPage } from './pages/StaticPages.tsx';

function parseHashRoute(rawHash: string): RoutePath {
  const hash = rawHash.replace(/^#/, '') || '/';
  const [pathname, queryString] = hash.split('?');

  if (pathname === '/' || pathname === '') return { page: 'home' };
  if (pathname === '/search') {
    const params = new URLSearchParams(queryString || '');
    return { page: 'results', query: params.get('q') ?? '' };
  }
  if (pathname.startsWith('/book/')) {
    const id = decodeURIComponent(pathname.slice('/book/'.length));
    if (id) return { page: 'book', id };
  }
  if (pathname === '/library') return { page: 'library' };
  if (pathname === '/paths') {
    const params = new URLSearchParams(queryString || '');
    return {
      page: 'paths',
      goal: params.get('goal') ?? undefined,
      share: params.get('share') ?? undefined,
      done: params.get('done') ?? undefined,
    };
  }
  if (pathname === '/shelf') return { page: 'shelf' };
  if (pathname === '/translate') return { page: 'translate' };
  if (pathname === '/signin') return { page: 'signin' };
  if (pathname === '/signup') return { page: 'signup' };
  if (pathname === '/reset-password') return { page: 'reset' };
  if (pathname === '/account') return { page: 'account' };
  if (pathname.startsWith('/read/')) {
    const slug = decodeURIComponent(pathname.slice('/read/'.length));
    if (slug) {
      const params = new URLSearchParams(queryString || '');
      const rawPage = Number(params.get('page'));
      const startPage =
        Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : undefined;
      return { page: 'read', slug, startPage };
    }
  }
  if (pathname === '/sources') return { page: 'sources' };
  if (pathname === '/about') return { page: 'about' };
  if (pathname === '/privacy') return { page: 'privacy' };
  return { page: 'notfound' };
}

function getInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  const saved = window.localStorage.getItem('granthsetu-theme');
  if (saved === 'dark') return true;
  if (saved === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function getInitialSmartSearch(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem('granthsetu-smart-search') === 'on';
}

function AppShell() {
  const { user, displayName, passwordRecovery } = useAuth();
  const [route, setRoute] = useState<RoutePath>(() => parseHashRoute(window.location.hash));
  const [isDark, setIsDark] = useState<boolean>(getInitialDarkMode);
  const [smartSearch, setSmartSearch] = useState<boolean>(getInitialSmartSearch);

  useEffect(() => {
    if (passwordRecovery) {
      window.location.hash = '#/reset-password';
    }
  }, [passwordRecovery]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      window.localStorage.setItem('granthsetu-theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('granthsetu-theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = (hash: string) => {
    if (window.location.hash === hash) {
      setRoute(parseHashRoute(hash));
    } else {
      window.location.hash = hash;
    }
  };

  const handleToggleSmartSearch = (enabled: boolean) => {
    setSmartSearch(enabled);
    window.localStorage.setItem('granthsetu-smart-search', enabled ? 'on' : 'off');
  };

  const handleSearch = (query: string) => {
    const suffix = smartSearch ? '&smart=1' : '';
    navigate(`#/search?q=${encodeURIComponent(query)}${suffix}`);
  };

  const handleSelectBook = (id: string) => {
    navigate(`#/book/${encodeURIComponent(id)}`);
  };

  const handleReadPdf = (slug: string, startPage?: number) => {
    const suffix =
      typeof startPage === 'number' && Number.isFinite(startPage) && startPage >= 1
        ? `?page=${Math.floor(startPage)}`
        : '';
    navigate(`#/read/${encodeURIComponent(slug)}${suffix}`);
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigate('#/');
    }
  };

  const pageKey =
    route.page === 'results'
      ? `results-${route.query}`
      : route.page === 'book'
        ? `book-${route.id}`
        : route.page === 'paths'
          ? `paths-${route.goal ?? ''}-${route.share?.slice(0, 16) ?? ''}`
          : route.page;

  if (route.page === 'read') {
    return (
      <MotionConfig reducedMotion="user">
        <PdfReaderPage
          key={`${route.slug}:${route.startPage ?? 'resume'}`}
          slug={route.slug}
          startPage={route.startPage}
          onBack={handleBack}
          onGoLibrary={() => navigate('#/library')}
        />
        <OfflineStatusBanner onNavigate={navigate} />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <Layout
        route={route}
        isDark={isDark}
        accountLabel={user ? displayName.split(' ')[0] : undefined}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onNavigate={navigate}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={pageKey}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {route.page === 'home' && (
              <HomePage
                isDark={isDark}
                smartSearch={smartSearch}
                onToggleSmartSearch={handleToggleSmartSearch}
                onSearch={handleSearch}
                onNavigate={navigate}
                onReadPdf={handleReadPdf}
              />
            )}
            {route.page === 'results' && (
              <ResultsPage
                query={route.query}
                smartSearch={smartSearch}
                onToggleSmartSearch={handleToggleSmartSearch}
                onSearch={handleSearch}
                onSelectBook={handleSelectBook}
                onReadPdf={handleReadPdf}
              />
            )}
            {route.page === 'book' && (
              <BookPage
                bookId={route.id}
                onBack={handleBack}
                onReadPdf={handleReadPdf}
              />
            )}
            {route.page === 'library' && (
              <LibraryPage
                onReadPdf={handleReadPdf}
                onOpenBookDetails={(slug) => handleSelectBook(`pdf_${slug}`)}
              />
            )}
            {route.page === 'paths' && (
              <ReadingPathsPage
                initialGoal={route.goal}
                sharedEncoded={route.share}
                sharedDone={route.done}
                onReadPdf={handleReadPdf}
                onSearch={handleSearch}
                onNavigate={navigate}
              />
            )}
            {route.page === 'shelf' && (
              <MyShelfPage
                onOpenBook={handleSelectBook}
                onReadPdf={handleReadPdf}
                onNavigate={navigate}
              />
            )}
            {route.page === 'translate' && <LiveTranslatePage />}
            {route.page === 'signin' && <AuthPage view="signin" onNavigate={navigate} />}
            {route.page === 'signup' && <AuthPage view="signup" onNavigate={navigate} />}
            {route.page === 'reset' && <AuthPage view="reset" onNavigate={navigate} />}
            {route.page === 'account' && <AuthPage view="account" onNavigate={navigate} />}
            {route.page === 'sources' && <SourcesPage />}
            {route.page === 'about' && <AboutPage onNavigate={navigate} />}
            {route.page === 'privacy' && <PrivacyPage />}
            {route.page === 'notfound' && (
              <NotFoundPage onSearch={handleSearch} onHome={() => navigate('#/')} />
            )}
          </motion.div>
        </AnimatePresence>
      </Layout>
      <OfflineStatusBanner onNavigate={navigate} />
    </MotionConfig>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
