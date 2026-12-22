import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { getSourcesApi } from '../lib/api.ts';
import type { SourceDefinition } from '../lib/types.ts';

export function SourcesPage() {
  const [sources, setSources] = useState<SourceDefinition[]>([]);
  const [version, setVersion] = useState('1.0.0');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSourcesApi()
      .then((res) => {
        if (!active) return;
        setSources(res.sources);
        setVersion(res.version);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load sources.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-10 pb-20">
      <div className="max-w-2xl">
        <p className="text-xs text-ink-muted">Single-file registry · Version {version}</p>
        <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold text-ink">
          Sources configuration
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted">
          Every external site GranthSetu links to lives in one JSON file: <code className="font-mono text-xs text-ink bg-surface px-1.5 py-0.5 rounded">config/sources.json</code>. Adding, disabling, editing, or reordering a source requires zero frontend or backend code changes.
        </p>
      </div>

      {loading && (
        <div className="mt-10 space-y-3 animate-pulse">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 rounded bg-surface" />
          ))}
        </div>
      )}

      {error && (
        <p className="mt-8 text-sm text-bronze">{error}</p>
      )}

      {!loading && !error && (
        <div className="mt-10 overflow-x-auto border-y border-hairline">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-hairline text-xs text-ink-muted">
                <th className="py-3 pr-4 font-medium">Priority</th>
                <th className="py-3 pr-4 font-medium">Source</th>
                <th className="py-3 pr-4 font-medium">Category</th>
                <th className="py-3 pr-4 font-medium">Direct ID</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 font-medium">URL Template</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {sources.map((src) => (
                <tr key={src.id} className="align-top">
                  <td className="py-4 pr-4 font-mono text-xs tabular-nums text-ink-muted">
                    {src.priority}
                  </td>
                  <td className="py-4 pr-4">
                    <a
                      href={src.homepage}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-ink hover:text-lapis whitespace-nowrap"
                    >
                      {src.name}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                    <p className="mt-1 text-xs text-ink-muted max-w-xs">{src.note}</p>
                  </td>
                  <td className="py-4 pr-4 text-xs text-ink whitespace-nowrap">{src.category}</td>
                  <td className="py-4 pr-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                    {src.directField ?? (src.isbnUrlTemplate ? 'isbn' : 'search only')}
                  </td>
                  <td className="py-4 pr-4 text-xs whitespace-nowrap">
                    <span className={src.enabled ? 'text-ink' : 'text-ink-muted'}>
                      {src.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="py-4 font-mono text-[11px] text-ink-muted break-all min-w-[220px]">
                    {src.directUrlTemplate ?? src.isbnUrlTemplate ?? src.searchUrlTemplate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="mt-12 max-w-2xl">
        <h2 className="font-serif text-2xl font-semibold text-ink">How to add a new source</h2>
        <p className="mt-2 text-sm text-ink-muted leading-relaxed">
          Open <code className="font-mono text-xs text-ink">config/sources.json</code> and append one object to the <code className="font-mono text-xs text-ink">sources</code> array. Save the file — the API serves the updated list immediately on the next request.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg border border-hairline bg-surface p-4 font-mono text-xs leading-relaxed text-ink">
{`{
  "id": "standard-ebooks",
  "name": "Standard Ebooks",
  "category": "Read free",
  "enabled": true,
  "priority": 10,
  "homepage": "https://standardebooks.org",
  "note": "Carefully formatted public-domain editions.",
  "searchUrlTemplate": "https://standardebooks.org/ebooks?query={query}",
  "searchLabel": "Search on Standard Ebooks",
  "urlPatternVerified": true
}`}
        </pre>
      </section>
    </div>
  );
}
