import { ArrowLeft } from 'lucide-react';
import { SearchBar } from '../components/SearchBar.tsx';

export function AboutPage({ onNavigate }: { onNavigate: (hash: string) => void }) {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 pt-12 pb-20">
      <p className="text-xs text-ink-muted">About GranthSetu</p>
      <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold text-ink">
        A quiet, honest bridge to books.
      </h1>

      <div className="mt-8 space-y-6 text-base leading-relaxed text-ink-muted max-w-prose">
        <p>
          GranthSetu (from Sanskrit/Hindi <em>granth</em>, book, and <em>setu</em>, bridge) is an open-source search interface for finding where a book can legally be read for free, borrowed from a library, inspected, or bought.
        </p>
        <p>
          It never sells books, processes payments, scrapes online stores, hosts copyrighted files, or links to pirate websites. Every outbound destination is verified and configured inside a single JSON file so anyone can audit or contribute a new legal source.
        </p>
      </div>

      <section className="mt-12 border-t border-hairline pt-8">
        <h2 className="font-serif text-2xl font-semibold text-ink">Core principles</h2>
        <dl className="mt-6 divide-y divide-hairline border-y border-hairline">
          <div className="py-4">
            <dt className="font-medium text-ink text-sm">Truthful labels</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              We link directly to a book page only when an API or identifier provides it. Otherwise we link to that site&apos;s search results and label it explicitly as &ldquo;Search on &lt;site&gt;&rdquo;.
            </dd>
          </div>
          <div className="py-4">
            <dt className="font-medium text-ink text-sm">Legal access only</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              Free-reading links point only to legitimate public-domain and library-lending services such as Project Gutenberg, Open Library, and the Internet Archive.
            </dd>
          </div>
          <div className="py-4">
            <dt className="font-medium text-ink text-sm">Built for learners</dt>
            <dd className="mt-1 text-sm text-ink-muted">
              The repository pairs small, readable TypeScript and Python FastAPI modules with a Supabase PostgreSQL schema, tests, CI workflow, and a plain-English <span className="font-mono text-xs text-ink">docs/LEARNING.md</span> guide.
            </dd>
          </div>
        </dl>
      </section>

      <div className="mt-10 flex flex-wrap gap-6 text-sm">
        <a
          href="#/sources"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('#/sources');
          }}
          className="text-lapis hover:underline"
        >
          View all sources
        </a>
        <a
          href="#/privacy"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('#/privacy');
          }}
          className="text-lapis hover:underline"
        >
          Read privacy policy
        </a>
      </div>
    </article>
  );
}

export function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 pt-12 pb-20">
      <p className="text-xs text-ink-muted">Privacy policy</p>
      <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold text-ink">
        Private by default. Optional accounts, zero tracking.
      </h1>

      <div className="mt-8 space-y-6 text-base leading-relaxed text-ink-muted max-w-prose">
        <p>
          GranthSetu is designed so you can search and read books without being tracked. There are no advertising scripts, no analytics cookies, and no browser fingerprinting, and creating an account is completely optional.
        </p>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">What the database stores</h2>
          <ul className="mt-3 space-y-2 text-sm list-disc list-inside">
            <li><strong className="text-ink">books</strong>: public bibliographic metadata returned by Open Library, Google Books, and Gutendex.</li>
            <li><strong className="text-ink">search_cache</strong>: temporary cached API responses that expire automatically so upstream APIs stay fast and polite.</li>
            <li><strong className="text-ink">click_events</strong>: only <code className="font-mono text-xs text-ink">book_id</code>, <code className="font-mono text-xs text-ink">source_id</code>, <code className="font-mono text-xs text-ink">link_type</code>, and a timestamp — never IP addresses, user IDs, or personal data.</li>
          </ul>
        </section>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">External sites</h2>
          <p className="mt-2 text-sm">
            When you click an outbound link, it opens in a new tab with <code className="font-mono text-xs text-ink">rel=&quot;noopener noreferrer&quot;</code>. Those websites operate under their own privacy policies and terms.
          </p>
        </section>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">Optional smart search by meaning</h2>
          <p className="mt-2 text-sm">
            Smart search is <strong className="text-ink">off by default</strong>. Normal title, author, and ISBN search never sends your query to an AI service. Only when you turn the toggle on does the backend send your search text to Gemini (<code className="font-mono text-xs text-ink">gemini-embedding-2</code>) to create a 768-dimension vector and match public book records stored in Supabase (<code className="font-mono text-xs text-ink">pgvector</code>). API keys stay strictly on the server, and normal search acts as the automatic fallback if AI, Supabase, or daily usage limits are reached.
          </p>
        </section>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">Local preferences &amp; offline reading</h2>
          <p className="mt-2 text-sm">
            Your light/dark theme choice, optional smart search toggle, My Shelf lists (Want to read, Reading, Finished, and custom lists), Reading Path step checkmarks and custom paths, and PDF reader data (last-read page, reading progress, bookmarks, private highlights, and reading mode) are stored only in your browser&apos;s <code className="font-mono text-xs text-ink">localStorage</code> and never tied to an account. Shared reading path links encode the path directly inside the link itself without saving anything on a server. Verified public-domain PDFs that you explicitly choose to save offline are stored only inside your browser&apos;s Cache API and can be removed at any time from the Free Library, Book details, My Shelf, or the PDF reader.
          </p>
        </section>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">Optional word meanings, page translation &amp; rate limits</h2>
          <p className="mt-2 text-sm">
            When you tap or submit a word in the PDF reader&apos;s dictionary popup, only that word and a short surrounding snippet are sent to our server to fetch its meaning in your chosen language (70 languages supported), without storing lookups under an account. When you open <strong className="text-ink">Translate page</strong> inside the reader, only the text of the current page is sent to our server to translate it into English, Hindi, German, or Japanese; nothing is saved under an account, and no microphone is ever used. Short-lived in-memory rate limits and daily caps protect these optional AI features from abuse and are never saved to a database.
          </p>
        </section>

        <section className="border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-semibold text-ink">Optional accounts &amp; account deletion (Supabase Auth)</h2>
          <p className="mt-2 text-sm">
            Searching, reading free PDFs, saving offline books, My Shelf, private highlights, and Reading Paths all work without an account. If you choose to create an account or sign in (email/password, email verification, password reset, or Google sign-in), your email, display name, and hashed password are managed strictly by Supabase Auth — GranthSetu never stores or logs your password.
          </p>
          <p className="mt-2 text-sm">
            You can permanently delete your account at any time from the <strong className="text-ink">Account</strong> page (<code className="font-mono text-xs text-ink">#/account</code>) by typing <code className="font-mono text-xs text-ink">DELETE</code>. Our server verifies your active sign-in token directly with Supabase Auth before deleting your account via Supabase&apos;s Admin API. Local browser data (My Shelf, highlights, reading progress, and saved offline PDFs) is stored only on your device and is not tied to your account.
          </p>
        </section>
      </div>
    </article>
  );
}

export function NotFoundPage({
  onSearch,
  onHome,
}: {
  onSearch: (q: string) => void;
  onHome: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 pt-20 pb-24 text-center">
      <p className="font-mono text-xs text-bronze tabular-nums">404</p>
      <h1 className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-ink">
        This shelf is empty.
      </h1>
      <p className="mt-3 text-sm text-ink-muted">
        The page you asked for does not exist in GranthSetu. Search for a book below or head back to the home catalog.
      </p>
      <div className="mt-8">
        <SearchBar onSearch={onSearch} />
      </div>
      <button
        type="button"
        onClick={onHome}
        className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-lapis hover:underline cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Return home</span>
      </button>
    </div>
  );
}
