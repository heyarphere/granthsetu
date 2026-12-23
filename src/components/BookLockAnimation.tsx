import { memo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { PasswordStrengthLevel } from '../lib/passwordStrength.ts';

interface BookLockAnimationProps {
  /** Only numeric score (0..4) is passed — never the password string itself. */
  score: number;
  strength: PasswordStrengthLevel;
  /** True after account creation succeeds so the book opens & shows the library card. */
  unlocked?: boolean;
  /** Display name printed on the reader's library card after unlock. */
  memberName?: string;
  /** Optional subtitle printed under the card name. */
  cardNote?: string;
}

/**
 * "Book Lock" bespoke animation:
 * - Closed navy book sits above the form.
 * - As password rules pass (0..4), a golden bookmark fills and a brass clasp forms.
 * - Once account creation succeeds, the book opens, pages turn, and a library card rises.
 * - Never accepts or renders the password value. Respects reduced motion.
 */
export const BookLockAnimation = memo(function BookLockAnimation({
  score,
  strength,
  unlocked = false,
  memberName = 'Reader',
  cardNote = 'GranthSetu Library Card',
}: BookLockAnimationProps) {
  const reduceMotion = useReducedMotion();
  const clampedScore = Math.max(0, Math.min(4, Math.round(score)));
  const fillRatio = clampedScore / 4;
  const isStrong = strength === 'strong' || unlocked;
  const displayMember = memberName.trim().slice(0, 32) || 'Reader';

  const statusText = unlocked
    ? 'Book unlocked — welcome to GranthSetu'
    : strength === 'empty'
      ? 'Closed book lock'
      : strength === 'weak'
        ? 'Lock forming — keep strengthening'
        : strength === 'medium'
          ? 'Almost sealed — one more rule'
          : 'Golden clasp sealed — strong password';

  return (
    <div
      className="relative mx-auto flex flex-col items-center justify-center select-none"
      aria-live="polite"
      aria-label={statusText}
    >
      <div
        className="relative flex h-32 sm:h-36 w-full max-w-[260px] items-center justify-center"
        style={{ perspective: '900px' }}
      >
        {/* Subtle ambient halo behind the book */}
        <motion.div
          aria-hidden="true"
          animate={{
            opacity: unlocked ? 0.45 : isStrong ? 0.35 : 0.14 + fillRatio * 0.16,
            scale: unlocked ? 1.08 : 0.96 + fillRatio * 0.06,
          }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.4, ease: 'easeOut' }}
          className={`pointer-events-none absolute inset-x-6 top-6 bottom-4 rounded-full blur-2xl ${
            isStrong ? 'bg-emerald-400/35' : 'bg-amber-400/25'
          }`}
        />

        <AnimatePresence mode="wait">
          {!unlocked ? (
            <motion.div
              key="closed-book"
              initial={reduceMotion ? false : { opacity: 0.9, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.25 }}
              className="relative h-24 w-44 sm:h-28 sm:w-48"
            >
              {/* Page edge stack (bottom/right thickness) */}
              <div
                aria-hidden="true"
                className="absolute inset-x-1.5 bottom-0 top-1 rounded-r-md rounded-l-sm bg-gradient-to-r from-[#D9D1C3] via-[#F2ECE1] to-[#E2DACB] shadow-[0_14px_28px_rgba(0,0,0,0.45)]"
              />

              {/* Closed Navy Hardcover */}
              <motion.div
                animate={{
                  borderColor: isStrong
                    ? 'rgba(52, 211, 153, 0.85)'
                    : strength === 'medium'
                      ? 'rgba(245, 188, 78, 0.65)'
                      : 'rgba(148, 163, 184, 0.35)',
                }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.28 }}
                className="relative h-[92%] w-[95%] rounded-l-md rounded-r-lg border bg-gradient-to-br from-[#122646] via-[#0F1F3A] to-[#081224] shadow-inner overflow-visible"
              >
                {/* Spine ridge */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-3.5 rounded-l-md border-r border-white/10 bg-gradient-to-r from-black/35 via-white/5 to-transparent"
                />

                {/* Embossed inner cover frame */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-2.5 left-5 right-3.5 rounded border border-[#D4AF37]/25"
                />

                {/* Minimal emblem */}
                <svg
                  viewBox="0 0 80 48"
                  className="absolute left-1/2 top-1/2 h-9 w-16 -translate-x-1/2 -translate-y-1/2 opacity-80"
                  aria-hidden="true"
                >
                  <path
                    d="M12 34 C22 28, 34 28, 40 34 C46 28, 58 28, 68 34"
                    fill="none"
                    stroke={isStrong ? '#6EE7B7' : '#D4AF37'}
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M16 26 C24 21, 34 21, 40 26 C46 21, 56 21, 64 26"
                    fill="none"
                    stroke={isStrong ? '#34D399' : '#EAB308'}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    opacity="0.7"
                  />
                  <circle
                    cx="40"
                    cy="14"
                    r="3.2"
                    fill={isStrong ? '#6EE7B7' : '#F6C95E'}
                    opacity={0.45 + fillRatio * 0.55}
                  />
                </svg>

                {/* Golden Bookmark ribbon filling vertically from top */}
                <div
                  aria-hidden="true"
                  className="absolute -top-0.5 right-6 h-20 w-4 overflow-hidden"
                >
                  {/* Unfilled ribbon track */}
                  <div
                    className="h-full w-full bg-[#1E2F4D]/90"
                    style={{
                      clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%)',
                    }}
                  />
                  {/* Golden fill driven by password score */}
                  <motion.div
                    initial={false}
                    animate={{ scaleY: fillRatio }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 260, damping: 24 }
                    }
                    className={`absolute inset-0 origin-top ${
                      isStrong
                        ? 'bg-gradient-to-b from-[#FDE68A] via-[#F5C542] to-[#34D399]'
                        : 'bg-gradient-to-b from-[#FDE68A] via-[#E5B84B] to-[#B7791F]'
                    }`}
                    style={{
                      clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%)',
                    }}
                  />
                </div>

                {/* Forming Brass Clasp on the right edge */}
                <div
                  aria-hidden="true"
                  className="absolute -right-2.5 top-1/2 -translate-y-1/2 flex items-center"
                >
                  {/* Strap base */}
                  <motion.div
                    initial={false}
                    animate={{
                      scaleX: clampedScore === 0 ? 0.2 : 0.35 + fillRatio * 0.65,
                      opacity: clampedScore === 0 ? 0.28 : 1,
                    }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 280, damping: 24 }
                    }
                    className={`h-7 w-7 origin-left rounded-r-md border ${
                      isStrong
                        ? 'border-emerald-300 bg-gradient-to-r from-[#D4AF37] via-[#FDE68A] to-[#6EE7B7] shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                        : 'border-[#EAB308]/80 bg-gradient-to-r from-[#855B15] via-[#E5B84B] to-[#FDE68A]'
                    } flex items-center justify-center`}
                  >
                    {/* Keyhole / clasp pin forms when Medium → Strong */}
                    <motion.span
                      initial={false}
                      animate={{
                        scale: clampedScore >= 3 ? 1 : 0,
                        opacity: clampedScore >= 3 ? 1 : 0,
                      }}
                      transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
                      className={`h-2.5 w-2.5 rounded-full ${
                        isStrong ? 'bg-[#0B172A]' : 'bg-[#3B2506]'
                      }`}
                    />
                  </motion.div>
                </div>
              </motion.div>
            </motion.div>
          ) : (
            <motion.div
              key="open-book"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.35, ease: 'easeOut' }}
              className="relative flex h-28 w-60 items-end justify-center"
              style={{ transformStyle: 'preserve-3d' }}
            >
              {/* Open book spread base */}
              <div className="relative h-20 w-56 rounded-md border border-[#D4AF37]/50 bg-[#0A1629] shadow-[0_18px_34px_rgba(0,0,0,0.5)] flex overflow-visible">
                {/* Left open cover/page */}
                <motion.div
                  initial={reduceMotion ? false : { rotateY: 45, opacity: 0.7 }}
                  animate={{ rotateY: 0, opacity: 1 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full w-1/2 origin-right rounded-l border-r border-[#C8BFB0] bg-gradient-to-r from-[#E6DEC8] to-[#FAF7F0]"
                />
                {/* Right open cover/page */}
                <motion.div
                  initial={reduceMotion ? false : { rotateY: -45, opacity: 0.7 }}
                  animate={{ rotateY: 0, opacity: 1 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full w-1/2 origin-left rounded-r bg-gradient-to-l from-[#E6DEC8] to-[#FAF7F0]"
                />

                {/* Turning pages (disabled under reduced motion) */}
                {!reduceMotion && (
                  <>
                    <motion.div
                      aria-hidden="true"
                      initial={{ rotateY: 0, opacity: 0.95 }}
                      animate={{ rotateY: -175, opacity: 0 }}
                      transition={{ duration: 0.65, delay: 0.12, ease: 'easeInOut' }}
                      className="absolute inset-y-0.5 right-0.5 w-[48%] origin-left rounded-r bg-[#FCFBF8] border border-[#D6CEC0]"
                    />
                    <motion.div
                      aria-hidden="true"
                      initial={{ rotateY: 0, opacity: 0.95 }}
                      animate={{ rotateY: -175, opacity: 0 }}
                      transition={{ duration: 0.65, delay: 0.28, ease: 'easeInOut' }}
                      className="absolute inset-y-0.5 right-0.5 w-[48%] origin-left rounded-r bg-[#F5EFE2] border border-[#D6CEC0]"
                    />
                  </>
                )}

                {/* Rising Library Card with user's name */}
                <motion.div
                  initial={reduceMotion ? false : { y: 14, opacity: 0, scale: 0.9 }}
                  animate={{ y: -22, opacity: 1, scale: 1 }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { delay: 0.42, type: 'spring', stiffness: 220, damping: 20 }
                  }
                  className="absolute left-1/2 -translate-x-1/2 top-0 w-44 rounded-lg border border-emerald-300/70 bg-gradient-to-br from-[#102647] via-[#0C1B33] to-[#081224] px-3.5 py-2.5 text-center shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
                >
                  <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#FDE68A]">
                    {cardNote}
                  </p>
                  <p className="mt-1 truncate font-serif text-sm font-semibold text-white">
                    {displayMember}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-emerald-300">
                    Unlocked ✓
                  </p>
                </motion.div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p className="mt-1 text-[11px] font-medium text-slate-300/90 text-center">
        {statusText}
      </p>
    </div>
  );
});
