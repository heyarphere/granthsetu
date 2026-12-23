import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  BookmarkPlus,
  Check,
  CloudOff,
  Copy,
  Link2,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { SaveToShelfButton } from '../components/SaveToShelfButton.tsx';
import { pdfBookToShelfSnapshot } from '../lib/myShelf.ts';
import { useOfflineBooks } from '../lib/offlineBooks.ts';
import { PDF_BOOKS } from '../lib/pdfLibrary.ts';
import {
  MAX_CUSTOM_STEPS,
  type PathLevel,
  type ReadingPath,
  buildReadingPathShareUrl,
  decodeSharedReadingPath,
  getResolvedReadingPaths,
  parseSharedDoneParam,
  resolveReadingPath,
  useCustomReadingPaths,
  useReadingPathProgress,
} from '../lib/readingPaths.ts';

interface ReadingPathsPageProps {
  initialGoal?: string;
  sharedEncoded?: string;
  sharedDone?: string;
  onReadPdf: (slug: string) => void;
  onSearch: (query: string) => void;
  onNavigate?: (hash: string) => void;
}

const LEVEL_COLORS: Record<PathLevel, string> = {
  Beginner: 'text-ink border-hairline bg-surface',
  Intermediate: 'text-lapis border-lapis/30 bg-lapis/8',
  Advanced: 'text-bronze border-bronze/35 bg-bronze/8',
};

interface DraftStep {
  localId: string;
  level: PathLevel;
  title: string;
  author: string;
  reason: string;
  pdfSlug?: string;
}

function makeDraftStep(level: PathLevel = 'Beginner'): DraftStep {
  return {
    localId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level,
    title: '',
    author: '',
    reason: '',
  };
}

export function ReadingPathsPage({
  initialGoal,
  sharedEncoded,
  sharedDone,
  onReadPdf,
  onSearch,
  onNavigate,
}: ReadingPathsPageProps) {
  const builtInPaths = useMemo(() => getResolvedReadingPaths(), []);
  const freePdfBooks = PDF_BOOKS;
  const { customPaths, save: saveCustomPath, remove: removeCustomPath } = useCustomReadingPaths();
  const { completedIds, isDone, toggle } = useReadingPathProgress();
  const { entries: offlineEntries } = useOfflineBooks();

  const decodedShared = useMemo(
    () => (sharedEncoded ? decodeSharedReadingPath(sharedEncoded) : null),
    [sharedEncoded],
  );
  const sharedLinkInvalid = Boolean(sharedEncoded && !decodedShared);

  const allPaths = useMemo(() => {
    const resolvedCustom = customPaths.map(resolveReadingPath);
    const merged = [...builtInPaths, ...resolvedCustom];
    if (decodedShared && !merged.some((p) => p.id === decodedShared.id)) {
      merged.unshift(resolveReadingPath(decodedShared));
    }
    return merged;
  }, [builtInPaths, customPaths, decodedShared]);

  const defaultActiveId = useMemo(() => {
    if (decodedShared) return decodedShared.id;
    if (initialGoal && builtInPaths.some((p) => p.id === initialGoal)) return initialGoal;
    return builtInPaths[0]?.id ?? 'discipline';
  }, [decodedShared, initialGoal, builtInPaths]);

  const [activeId, setActiveId] = useState<string>(defaultActiveId);
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [includeProgressInLink, setIncludeProgressInLink] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [shareHint, setShareHint] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  // Custom path builder state
  const [showBuilder, setShowBuilder] = useState(false);
  const [builderGoal, setBuilderGoal] = useState('');
  const [builderSubtitle, setBuilderSubtitle] = useState('');
  const [builderSteps, setBuilderSteps] = useState<DraftStep[]>([
    makeDraftStep('Beginner'),
    makeDraftStep('Intermediate'),
  ]);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const shareInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveId(defaultActiveId);
    setShowSharePanel(false);
    setCopiedUrl(false);
    setShareHint(null);
    setSavedNotice(false);
  }, [defaultActiveId]);

  const activePath = allPaths.find((p) => p.id === activeId) ?? allPaths[0];
  const isViewingSharedLink = Boolean(decodedShared && activePath?.id === decodedShared.id);
  const isAlreadySavedCustom = Boolean(
    activePath?.isCustom && customPaths.some((p) => p.id === activePath.id),
  );

  const senderCompletedIds = useMemo(() => {
    if (!sharedDone || !activePath || activePath.isCustom) return [];
    return parseSharedDoneParam(sharedDone, activePath);
  }, [sharedDone, activePath]);

  const completedCount = activePath
    ? activePath.steps.filter((s) => isDone(s.id)).length
    : 0;
  const totalCount = activePath?.steps.length ?? 0;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const shareUrl = useMemo(() => {
    if (!activePath) return '';
    return buildReadingPathShareUrl(activePath, undefined, {
      includeProgress: includeProgressInLink && !activePath.isCustom,
      completedStepIds: completedIds,
    });
  }, [activePath, includeProgressInLink, completedIds]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    setShareHint(null);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      shareInputRef.current?.focus();
      shareInputRef.current?.select();
      setShareHint('Select and copy the link above.');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !activePath || !canNativeShare) return;
    try {
      await navigator.share({
        title: `${activePath.goal} — GranthSetu Reading Path`,
        text: activePath.subtitle,
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const handleSaveSharedPath = () => {
    if (!activePath) return;
    saveCustomPath(activePath);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleDeleteCustom = (pathId: string) => {
    removeCustomPath(pathId);
    setActiveId(builtInPaths[0]?.id ?? 'discipline');
    setShowSharePanel(false);
  };

  const updateDraftStep = (localId: string, patch: Partial<DraftStep>) => {
    setBuilderSteps((prev) =>
      prev.map((step) => (step.localId === localId ? { ...step, ...patch } : step)),
    );
  };

  const moveDraftStep = (index: number, delta: -1 | 1) => {
    setBuilderSteps((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleCreateCustomPath = (e: React.FormEvent) => {
    e.preventDefault();
    setBuilderError(null);

    const goal = builderGoal.trim();
    if (goal.length < 3) {
      setBuilderError('Please enter a short goal name (at least 3 characters).');
      return;
    }

    const filledSteps = builderSteps
      .map((step) => ({
        ...step,
        title: step.title.trim(),
        author: step.author.trim(),
        reason: step.reason.trim(),
      }))
      .filter((step) => step.title.length > 0);

    if (filledSteps.length === 0) {
      setBuilderError('Add at least one book step with a title.');
      return;
    }
    if (filledSteps.some((s) => s.reason.length < 4)) {
      setBuilderError('Add a brief reason for why each book belongs in this path.');
      return;
    }

    const newPathId = `custom-${Date.now().toString(36)}`;
    const newPath: ReadingPath = {
      id: newPathId,
      goal,
      subtitle: builderSubtitle.trim() || 'Custom beginner → advanced reading sequence',
      description: 'Created locally on this device. Share it anytime using the link button below.',
      isCustom: true,
      steps: filledSteps.map((s, idx) => ({
        id: `${newPathId}-${idx + 1}`,
        level: s.level,
        title: s.title,
        author: s.author || 'Unknown author',
        reason: s.reason,
        searchQuery: `${s.title} ${s.author}`.trim(),
        ...(s.pdfSlug ? { pdfSlug: s.pdfSlug } : {}),
      })),
    };

    saveCustomPath(newPath);
    setActiveId(newPathId);
    setShowBuilder(false);
    setShowSharePanel(true);
    setCopiedUrl(false);
    setBuilderGoal('');
    setBuilderSubtitle('');
    setBuilderSteps([makeDraftStep('Beginner'), makeDraftStep('Intermediate')]);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-10 pb-20"
    >
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="max-w-3xl">
          <p className="text-xs text-ink-muted">
            Ordered beginner → advanced · Stored privately on this device
          </p>
          <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-ink">
            Reading Paths
          </h1>
          <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted">
            Choose a goal and follow a deliberate sequence from approachable starting books to deeper works — or build your own path and share it as a link.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowBuilder((prev) => !prev);
            setBuilderError(null);
          }}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-4 text-xs sm:text-sm font-medium text-ink hover:border-lapis whitespace-nowrap shrink-0 cursor-pointer"
        >
          {showBuilder ? (
            <>
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Close builder</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create custom path</span>
            </>
          )}
        </button>
      </div>

      {/* Invalid shared link warning */}
      {sharedLinkInvalid && (
        <div
          role="alert"
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-bronze/45 bg-bronze/10 px-4 py-3 text-sm text-ink"
        >
          <span>This shared reading path link looks incomplete or invalid. Showing built-in paths instead.</span>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('#/paths')}
              className="text-xs font-medium underline underline-offset-2 cursor-pointer"
            >
              Clear link
            </button>
          )}
        </div>
      )}

      {/* Custom path builder */}
      {showBuilder && (
        <form
          onSubmit={handleCreateCustomPath}
          className="mt-8 rounded-xl border border-hairline bg-surface-elevated p-5 space-y-5"
        >
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink">
              Build a shareable reading path
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Saved only in your browser. When you share it, the path is encoded directly in the link — no login or server storage required.
            </p>
          </div>

          {builderError && (
            <p role="alert" className="text-xs font-medium text-bronze">
              {builderError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-muted">
              <span>Goal title</span>
              <input
                type="text"
                value={builderGoal}
                onChange={(e) => setBuilderGoal(e.target.value)}
                maxLength={90}
                required
                placeholder="e.g. Start reading Indian history"
                className="min-h-[42px] rounded-md border border-hairline bg-canvas px-3 text-sm text-ink focus:border-lapis focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-muted">
              <span>Short subtitle (optional)</span>
              <input
                type="text"
                value={builderSubtitle}
                onChange={(e) => setBuilderSubtitle(e.target.value)}
                maxLength={140}
                placeholder="e.g. 3 approachable books in order"
                className="min-h-[42px] rounded-md border border-hairline bg-canvas px-3 text-sm text-ink focus:border-lapis focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-3">
            {builderSteps.map((step, index) => (
              <div
                key={step.localId}
                className="rounded-lg border border-hairline bg-canvas p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-bronze tabular-nums">
                      Step {index + 1}
                    </span>
                    <select
                      aria-label={`Step ${index + 1} difficulty`}
                      value={step.level}
                      onChange={(e) =>
                        updateDraftStep(step.localId, { level: e.target.value as PathLevel })
                      }
                      className="min-h-[34px] rounded border border-hairline bg-surface-elevated px-2 text-xs text-ink"
                    >
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                    </select>
                    <select
                      aria-label={`Pick a free PDF for step ${index + 1}`}
                      value={step.pdfSlug ?? ''}
                      onChange={(e) => {
                        const slug = e.target.value;
                        if (!slug) {
                          updateDraftStep(step.localId, { pdfSlug: undefined });
                          return;
                        }
                        const pdf = freePdfBooks.find((b) => b.slug === slug);
                        if (pdf) {
                          updateDraftStep(step.localId, {
                            pdfSlug: pdf.slug,
                            title: pdf.title,
                            author: pdf.author,
                          });
                        }
                      }}
                      className="min-h-[34px] max-w-[200px] rounded border border-hairline bg-surface-elevated px-2 text-xs text-ink"
                    >
                      <option value="">Any book (or pick free PDF)</option>
                      {freePdfBooks.map((pdf) => (
                        <option key={pdf.slug} value={pdf.slug}>
                          PDF: {pdf.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveDraftStep(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move step ${index + 1} up`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-hairline text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveDraftStep(index, 1)}
                      disabled={index === builderSteps.length - 1}
                      aria-label={`Move step ${index + 1} down`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-hairline text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBuilderSteps((prev) =>
                          prev.length > 1 ? prev.filter((s) => s.localId !== step.localId) : prev,
                        )
                      }
                      disabled={builderSteps.length <= 1}
                      aria-label={`Remove step ${index + 1}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-hairline text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={step.title}
                    onChange={(e) => updateDraftStep(step.localId, { title: e.target.value })}
                    maxLength={120}
                    required
                    placeholder="Book title"
                    aria-label={`Step ${index + 1} title`}
                    className="min-h-[38px] rounded-md border border-hairline bg-surface-elevated px-2.5 text-sm text-ink focus:border-lapis focus:outline-none"
                  />
                  <input
                    type="text"
                    value={step.author}
                    onChange={(e) => updateDraftStep(step.localId, { author: e.target.value })}
                    maxLength={90}
                    placeholder="Author"
                    aria-label={`Step ${index + 1} author`}
                    className="min-h-[38px] rounded-md border border-hairline bg-surface-elevated px-2.5 text-sm text-ink focus:border-lapis focus:outline-none"
                  />
                </div>

                <input
                  type="text"
                  value={step.reason}
                  onChange={(e) => updateDraftStep(step.localId, { reason: e.target.value })}
                  maxLength={260}
                  required
                  placeholder="Why read this book at this step?"
                  aria-label={`Step ${index + 1} reason`}
                  className="min-h-[38px] w-full rounded-md border border-hairline bg-surface-elevated px-2.5 text-xs sm:text-sm text-ink focus:border-lapis focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={builderSteps.length >= MAX_CUSTOM_STEPS}
              onClick={() => setBuilderSteps((prev) => [...prev, makeDraftStep('Advanced')])}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-canvas px-3.5 text-xs font-medium text-ink hover:border-lapis disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add step ({builderSteps.length}/{MAX_CUSTOM_STEPS})</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="min-h-[40px] rounded-md px-3 text-xs text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-lapis px-4 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save &amp; get share link</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Goal selector */}
      <div
        role="tablist"
        aria-label="Choose a reading goal"
        className="mt-8 no-scrollbar flex flex-nowrap overflow-x-auto sm:flex-wrap gap-2 pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {allPaths.map((path) => {
          const active = path.id === activePath?.id;
          const done = path.steps.filter((s) => isDone(s.id)).length;
          return (
            <button
              key={path.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveId(path.id);
                setShowSharePanel(false);
                setCopiedUrl(false);
                setShareHint(null);
              }}
              className={`min-h-[44px] rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                active
                  ? 'border-lapis bg-lapis text-white dark:text-[#0E0D0B]'
                  : 'border-hairline bg-surface-elevated text-ink-muted hover:text-ink hover:border-lapis/50'
              }`}
            >
              {path.isCustom ? `Shared/Custom: ${path.goal}` : path.goal} ({done}/{path.steps.length})
            </button>
          );
        })}
      </div>

      {activePath && (
        <section className="mt-8 border-t border-hairline pt-8">
          {/* Shared-path notice */}
          {isViewingSharedLink && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-lapis/30 bg-lapis/5 px-4 py-3 text-xs sm:text-sm text-ink">
              <span>You opened a shared reading path link. Checkmarks you tap stay private to your browser.</span>
              <div className="flex flex-wrap items-center gap-2">
                {!isAlreadySavedCustom ? (
                  <button
                    type="button"
                    onClick={handleSaveSharedPath}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-lapis px-3 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{savedNotice ? 'Saved!' : 'Save to my paths'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-lapis">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Saved on this device
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Optional sender-progress note on built-in shared links */}
          {senderCompletedIds.length > 0 && (
            <p className="mb-5 text-xs text-ink-muted">
              The person who shared this link had finished{' '}
              <strong className="text-ink tabular-nums">
                {senderCompletedIds.length} of {activePath.steps.length}
              </strong>{' '}
              steps ({senderCompletedIds
                .map((id) => {
                  const idx = activePath.steps.findIndex((s) => s.id === id);
                  return idx >= 0 ? `Step ${idx + 1}` : null;
                })
                .filter(Boolean)
                .join(', ')}). Your own progress below stays separate.
            </p>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
                {activePath.goal}
              </h2>
              <p className="mt-1 text-sm font-medium text-ink-muted">{activePath.subtitle}</p>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
                {activePath.description}
              </p>
            </div>

            <div className="flex flex-col sm:items-end gap-3 shrink-0">
              <div className="min-w-[170px] space-y-1.5">
                <p className="text-xs font-medium text-ink tabular-nums sm:text-right">
                  {completedCount} of {totalCount} completed ({pct}%)
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-hairline">
                  <div
                    className="h-full bg-lapis transition-[width] duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowSharePanel((prev) => !prev);
                    setCopiedUrl(false);
                    setShareHint(null);
                  }}
                  aria-expanded={showSharePanel}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3.5 text-xs font-medium text-ink hover:border-lapis whitespace-nowrap cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Share link</span>
                </button>

                {isAlreadySavedCustom && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustom(activePath.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3 text-xs font-medium text-ink-muted hover:text-ink hover:border-bronze whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Inline shareable link bar */}
          {showSharePanel && (
            <div className="mt-5 rounded-lg border border-hairline bg-surface-elevated p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-ink">
                  Share this reading path as a link
                </p>
                {!activePath.isCustom && completedCount > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeProgressInLink}
                      onChange={(e) => setIncludeProgressInLink(e.target.checked)}
                      className="h-3.5 w-3.5 accent-lapis"
                    />
                    <span>Include my completed steps ({completedCount})</span>
                  </label>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={shareInputRef}
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Shareable reading path link"
                  className="min-h-[42px] flex-1 min-w-0 rounded-md border border-hairline bg-canvas px-3 font-mono text-xs text-ink focus:border-lapis focus:outline-none"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md bg-lapis px-4 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover whitespace-nowrap cursor-pointer"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy link</span>
                      </>
                    )}
                  </button>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-hairline bg-canvas px-3.5 text-xs font-medium text-ink hover:border-lapis whitespace-nowrap cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share…</span>
                    </button>
                  )}
                </div>
              </div>

              {shareHint && <p className="text-xs text-ink-muted">{shareHint}</p>}
              {activePath.isCustom && (
                <p className="text-[11px] text-ink-muted">
                  This custom path is stored right inside the link — anyone who opens it can read and save it locally without signing in.
                </p>
              )}
            </div>
          )}

          {/* Ordered steps */}
          <ol className="mt-8 divide-y divide-hairline border-y border-hairline">
            {activePath.steps.map((step, index) => {
              const done = isDone(step.id);
              const savedOffline = step.verifiedPdf
                ? Boolean(offlineEntries[step.verifiedPdf.slug])
                : false;
              const senderFinished = senderCompletedIds.includes(step.id);
              return (
                <li key={step.id} className="py-6 flex flex-col sm:flex-row gap-4 sm:gap-6">
                  <div className="flex sm:flex-col items-center sm:items-start gap-2.5 sm:w-28 shrink-0">
                    <span className="font-mono text-xs text-bronze tabular-nums">
                      Step {index + 1}
                    </span>
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${LEVEL_COLORS[step.level]}`}
                    >
                      {step.level}
                    </span>
                    {senderFinished && (
                      <span className="text-[11px] text-ink-muted">Sender done</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-3">
                    <div>
                      <h3 className="font-serif text-xl sm:text-2xl font-semibold text-ink leading-snug">
                        {step.title}
                      </h3>
                      <p className="mt-0.5 text-sm text-ink-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{step.author}</span>
                        {step.verifiedPdf && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-xs text-lapis font-medium">
                              Verified legal PDF ({step.verifiedPdf.fileSizeLabel})
                            </span>
                          </>
                        )}
                        {savedOffline && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-xs text-ink">
                              <CloudOff className="h-3 w-3" aria-hidden="true" />
                              Saved offline
                            </span>
                          </>
                        )}
                      </p>
                      <p className="mt-2.5 text-sm leading-relaxed text-ink-muted max-w-2xl">
                        <strong className="font-medium text-ink">Why this step:</strong>{' '}
                        {step.reason}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggle(step.id)}
                        aria-pressed={done}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          done
                            ? 'border-lapis bg-lapis/10 text-lapis'
                            : 'border-hairline bg-surface-elevated text-ink-muted hover:text-ink hover:border-lapis'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{done ? 'Completed' : 'Mark done'}</span>
                      </button>

                      {step.verifiedPdf ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onReadPdf(step.verifiedPdf!.slug)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-lapis px-3.5 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Read PDF</span>
                          </button>
                          <SaveToShelfButton book={pdfBookToShelfSnapshot(step.verifiedPdf)} />
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSearch(step.searchQuery)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-3.5 text-xs font-medium text-ink hover:border-lapis whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Search className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Find legal copies</span>
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </motion.div>
  );
}
