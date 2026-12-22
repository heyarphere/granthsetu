/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Layout, type RoutePath } from './components/Layout.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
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

export default function App() {
  const [route, setRoute] = useState<RoutePath>(() => parseHashRoute(window.location.hash));
  const [isDark, setIsDark] = useState<boolean>(getInitialDarkMode);
  const [smartSearch, setSmartSearch] = useState<boolean>(getInitialSmartSearch);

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
        : route.page;

  return (
    <MotionConfig reducedMotion="user">
      <Layout
        route={route}
        isDark={isDark}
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
              />
            )}
            {route.page === 'results' && (
              <ResultsPage
                query={route.query}
                smartSearch={smartSearch}
                onToggleSmartSearch={handleToggleSmartSearch}
                onSearch={handleSearch}
                onSelectBook={handleSelectBook}
              />
            )}
            {route.page === 'book' && <BookPage bookId={route.id} onBack={handleBack} />}
            {route.page === 'sources' && <SourcesPage />}
            {route.page === 'about' && <AboutPage onNavigate={navigate} />}
            {route.page === 'privacy' && <PrivacyPage />}
            {route.page === 'notfound' && (
              <NotFoundPage onSearch={handleSearch} onHome={() => navigate('#/')} />
            )}
          </motion.div>
        </AnimatePresence>
      </Layout>
    </MotionConfig>
  );
}
