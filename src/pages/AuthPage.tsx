import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MailCheck,
  Trash2,
  X,
} from 'lucide-react';
import { BookLockAnimation } from '../components/BookLockAnimation.tsx';
import {
  doPasswordsMatch,
  evaluatePassword,
  isValidEmailFormat,
} from '../lib/passwordStrength.ts';
import { useAuth } from '../lib/supabaseAuth.tsx';

export type AuthView = 'signin' | 'signup' | 'reset' | 'account';

interface AuthPageProps {
  view: AuthView;
  onNavigate: (hash: string) => void;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
      />
      <path
        fill="#34A853"
        d="M3.5 7.4l3.2 2.4C7.6 7.9 9.6 6.4 12 6.4c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4c-3.7 0-6.9 2.1-8.5 5z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.6c2.6 0 4.8-.9 6.4-2.4l-3-2.5c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.5 8.8 5.5z"
      />
      <path
        fill="#4285F4"
        d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.3-1.1 2.4-2.1 3.1l3 2.5c1.8-1.7 2.8-4.2 2.8-7.9z"
      />
    </svg>
  );
}

function getRedirectUrl(marker: 'verified' | 'reset'): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/?auth=${marker}`;
}

export function AuthPage({ view, onNavigate }: AuthPageProps) {
  const {
    configured,
    loading: authLoading,
    user,
    displayName,
    passwordRecovery,
    clearPasswordRecovery,
    getClient,
    signOut,
    deleteAccount,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset'>(
    view === 'account' ? 'signin' : view,
  );

  // Form values stay strictly in component state — never stored in storage or logged.
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signupUnlockedName, setSignupUnlockedName] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (view === 'reset' || passwordRecovery) {
      setMode('reset');
    } else if (view === 'signup') {
      setMode('signup');
    } else if (view === 'signin') {
      setMode('signin');
    }
    setError(null);
    setNotice(null);
  }, [view, passwordRecovery]);

  // Clear password inputs whenever switching modes so values never linger.
  const switchMode = (next: 'signin' | 'signup' | 'forgot') => {
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirm(false);
    setError(null);
    setNotice(null);
    setSignupUnlockedName(null);
    setVerificationEmail(null);
    setMode(next);
    if (next === 'signin') onNavigate('#/signin');
    else if (next === 'signup') onNavigate('#/signup');
  };

  const evalResult = useMemo(() => evaluatePassword(password), [password]);
  const passwordsMatch = useMemo(
    () => doPasswordsMatch(password, confirmPassword),
    [password, confirmPassword],
  );
  const isStrongMode = mode === 'signup' || mode === 'reset';
  const cardIsStrong = isStrongMode && (evalResult.level === 'strong' || Boolean(signupUnlockedName));

  const strengthBarColor =
    evalResult.level === 'strong'
      ? 'bg-emerald-400'
      : evalResult.level === 'medium'
        ? 'bg-amber-400'
        : evalResult.level === 'weak'
          ? 'bg-rose-400'
          : 'bg-slate-700';

  const inputBorderClass = (highlightStrong = false) =>
    highlightStrong
      ? 'border-emerald-400/80 focus:border-emerald-300 focus:ring-2 focus:ring-emerald-400/25'
      : 'border-slate-700/90 focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20';

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setGoogleBusy(true);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet. See setup steps to connect your project.');
        return;
      }
      const { error: oauthErr } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getRedirectUrl('verified'),
        },
      });
      if (oauthErr) {
        setError(oauthErr.message);
      }
    } catch {
      setError('Could not start Google sign-in right now.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!isValidEmailFormat(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!evalResult.isValid) {
      setError('Password must be 10+ characters with uppercase, lowercase, and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet. You can still search and read freely without an account.');
        return;
      }

      const { data, error: signUpErr } = await client.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: { full_name: trimmedName },
          emailRedirectTo: getRedirectUrl('verified'),
        },
      });

      if (signUpErr) {
        setError(signUpErr.message);
        return;
      }

      // Immediately clear password values from state after successful submission.
      setPassword('');
      setConfirmPassword('');
      setSignupUnlockedName(trimmedName);

      if (!data.session) {
        setVerificationEmail(trimmedEmail);
        setNotice(
          `We sent a verification link to ${trimmedEmail}. Please verify your email before signing in.`,
        );
      } else {
        setNotice('Account created and ready! Your GranthSetu library card is unlocked.');
      }
    } catch {
      setError('Could not create your account right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!verificationEmail) return;
    setResendBusy(true);
    setError(null);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet.');
        return;
      }
      const { error: resendErr } = await client.auth.resend({
        type: 'signup',
        email: verificationEmail,
        options: { emailRedirectTo: getRedirectUrl('verified') },
      });
      if (resendErr) {
        setError(resendErr.message);
        return;
      }
      setNotice(`Verification email sent again to ${verificationEmail}.`);
    } catch {
      setError('Could not resend the verification email right now.');
    } finally {
      setResendBusy(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!isValidEmailFormat(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet. Search and reading still work without login.');
        return;
      }
      const { error: signInErr } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }
      setPassword('');
      onNavigate('#/account');
    } catch {
      setError('Could not sign in right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!isValidEmailFormat(trimmedEmail)) {
      setError('Please enter the email address linked to your account.');
      return;
    }

    setSubmitting(true);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet.');
        return;
      }
      const { error: resetErr } = await client.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: getRedirectUrl('reset'),
      });
      if (resetErr) {
        setError(resetErr.message);
        return;
      }
      setNotice(`If an account exists for ${trimmedEmail}, we sent a password reset link.`);
    } catch {
      setError('Could not send the password reset email right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!evalResult.isValid) {
      setError('Password must be 10+ characters with uppercase, lowercase, and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const client = await getClient();
      if (!client) {
        setError('Supabase Auth is not configured yet.');
        return;
      }
      const { error: updateErr } = await client.auth.updateUser({ password });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      clearPasswordRecovery();
      setNotice('Your password has been updated.');
      onNavigate('#/account');
    } catch {
      setError('Could not update your password right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    setSubmitting(true);
    const { error: outErr } = await signOut();
    setSubmitting(false);
    if (outErr) {
      setError(outErr);
      return;
    }
    onNavigate('#/signin');
  };

  const handleDeleteAccount = async () => {
    setError(null);
    setNotice(null);
    if (deleteConfirmText.trim() !== 'DELETE') {
      setError('Please type DELETE to confirm permanent account deletion.');
      return;
    }
    setDeleteBusy(true);
    const { error: delErr } = await deleteAccount();
    setDeleteBusy(false);
    if (delErr) {
      setError(delErr);
      return;
    }
    setShowDeleteConfirm(false);
    setDeleteConfirmText('');
    setNotice('Your account has been permanently deleted. Local device data (My Shelf and saved offline books) was not deleted.');
    setMode('signin');
    onNavigate('#/signin');
  };

  // Signed-in account / library card view (unless resetting password)
  if ((view === 'account' || (user && view !== 'reset' && !passwordRecovery && !signupUnlockedName))) {
    if (!authLoading && user) {
      const isVerified = Boolean(user.email_confirmed_at);
      return (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="mx-auto max-w-md px-4 pt-8 pb-24"
        >
          <div className="rounded-2xl border border-emerald-400/50 bg-[#0B172A] p-6 sm:p-7 text-slate-100 shadow-[0_24px_60px_rgba(6,13,26,0.45)]">
            <BookLockAnimation
              score={4}
              strength="strong"
              unlocked
              memberName={displayName}
              cardNote={isVerified ? 'Verified Reader Card' : 'Member Card'}
            />

            <div className="mt-6 text-center">
              <h1 className="font-serif text-2xl font-semibold text-white">
                Welcome, {displayName}
              </h1>
              <p className="mt-1 text-xs text-slate-300 break-all">{user.email}</p>
              <p
                className={`mt-2 inline-flex items-center gap-1.5 text-xs font-medium ${
                  isVerified ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {isVerified ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Email verified</span>
                  </>
                ) : (
                  <>
                    <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Please verify your email address</span>
                  </>
                )}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-100"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('#/shelf')}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-4 text-sm font-semibold text-[#0B172A] transition-colors hover:bg-[#E5C45B] cursor-pointer"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>Open My Shelf</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('#/library')}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl border border-slate-700 bg-slate-900/60 px-4 text-sm font-medium text-slate-100 hover:border-slate-500 cursor-pointer"
              >
                Browse Free Library
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={submitting || deleteBusy}
                className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-600 px-4 text-xs font-medium text-slate-200 hover:bg-slate-800/70 disabled:opacity-50 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{submitting ? 'Signing out…' : 'Sign out'}</span>
              </button>

              <div className="mt-4 border-t border-slate-800 pt-4">
                {!showDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setDeleteConfirmText('');
                      setShowDeleteConfirm(true);
                    }}
                    disabled={submitting || deleteBusy}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-rose-400/35 px-4 text-xs font-medium text-rose-200 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete account</span>
                  </button>
                ) : (
                  <div className="space-y-3 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3.5 text-left">
                    <p className="text-xs font-semibold text-rose-100">
                      Permanently delete your account?
                    </p>
                    <p className="text-[11px] leading-relaxed text-rose-100/85">
                      This removes your sign-in credentials and profile from Supabase Auth immediately after server verification. Your local My Shelf, highlights, and saved offline books remain on this device.
                    </p>
                    <div>
                      <label
                        htmlFor="delete-account-confirm"
                        className="block text-[11px] font-medium text-rose-100"
                      >
                        Type <span className="font-mono font-bold">DELETE</span> to confirm
                      </label>
                      <input
                        id="delete-account-confirm"
                        type="text"
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        autoComplete="off"
                        placeholder="DELETE"
                        className="mt-1.5 min-h-[40px] w-full rounded-lg border border-rose-400/40 bg-[#081224] px-3 text-xs text-white placeholder:text-slate-500 focus:border-rose-300 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteAccount()}
                        disabled={deleteBusy || deleteConfirmText.trim() !== 'DELETE'}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-500 px-3 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-45 cursor-pointer"
                      >
                        {deleteBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{deleteBusy ? 'Deleting…' : 'Confirm delete'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirm(false);
                          setDeleteConfirmText('');
                          setError(null);
                        }}
                        disabled={deleteBusy}
                        className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-600 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800/70 disabled:opacity-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      );
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-md px-4 pt-6 sm:pt-10 pb-24 scroll-pb-24"
    >
      {/* Dark Navy Card with green border when password is strong */}
      <div
        className={`rounded-2xl border bg-[#0B172A] p-5 sm:p-7 text-slate-100 shadow-[0_24px_60px_rgba(6,13,26,0.45)] transition-colors duration-200 ${
          cardIsStrong ? 'border-emerald-400 shadow-[0_0_0_1px_rgba(52,211,153,0.35),0_24px_60px_rgba(6,13,26,0.45)]' : 'border-[#1E3150]'
        }`}
      >
        {/* Unique "Book Lock" Animation */}
        <BookLockAnimation
          score={isStrongMode ? evalResult.score : password.length > 0 ? Math.max(1, evalResult.score) : 0}
          strength={isStrongMode ? evalResult.level : password.length > 0 ? 'weak' : 'empty'}
          unlocked={Boolean(signupUnlockedName)}
          memberName={signupUnlockedName ?? (name.trim() || 'Reader')}
          cardNote={verificationEmail ? 'Verify Email To Activate' : 'GranthSetu Library Card'}
        />

        <div className="mt-4 text-center">
          <h1 className="font-serif text-2xl sm:text-[28px] font-semibold tracking-tight text-white">
            {mode === 'signup'
              ? 'Create account'
              : mode === 'forgot'
                ? 'Forgot password'
                : mode === 'reset'
                  ? 'Set a new password'
                  : 'Sign in'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-300">
            {mode === 'signup'
              ? 'Optional account — searching and reading always work without login.'
              : mode === 'forgot'
                ? 'Enter your email and we will send a password reset link.'
                : mode === 'reset'
                  ? 'Choose a new strong password for your GranthSetu account.'
                  : 'Sign in to your GranthSetu account.'}
          </p>
        </div>

        {/* Mode Tabs (Create account / Sign in) */}
        {(mode === 'signin' || mode === 'signup') && !signupUnlockedName && (
          <div
            role="tablist"
            aria-label="Account mode"
            className="mt-5 grid grid-cols-2 rounded-xl border border-slate-700/80 bg-[#081224] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-[#162949] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'signin'
                  ? 'bg-[#162949] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign in
            </button>
          </div>
        )}

        {/* Unconfigured Supabase honest notice */}
        {configured === false && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100"
          >
            Supabase Auth is not connected in this environment yet. All book search, Free Library PDFs, offline reading, My Shelf, and Reading Paths continue to work without an account.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-100"
          >
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {/* Post-signup verification success state */}
        {signupUnlockedName ? (
          <div className="mt-5 space-y-3">
            {verificationEmail && (
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                disabled={resendBusy}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-700 bg-slate-900/60 px-4 text-xs font-medium text-slate-100 hover:border-slate-500 disabled:opacity-50 cursor-pointer"
              >
                {resendBusy ? 'Sending…' : 'Resend verification email'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('#/library')}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-semibold text-[#062018] hover:bg-emerald-300 cursor-pointer"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Start reading without waiting</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="inline-flex min-h-[40px] w-full items-center justify-center text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              Go to Sign in
            </button>
          </div>
        ) : (
          <>
            {/* Google Sign-In button on Sign in / Create account */}
            {(mode === 'signin' || mode === 'signup') && (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => void handleGoogle()}
                  disabled={googleBusy || submitting}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl border border-slate-600/80 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  {googleBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-slate-700" aria-hidden="true" />
                  ) : (
                    <GoogleMark />
                  )}
                  <span>Continue with Google</span>
                </button>

                <div className="my-4 flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="h-px flex-1 bg-slate-700/80" aria-hidden="true" />
                  <span>or with email</span>
                  <span className="h-px flex-1 bg-slate-700/80" aria-hidden="true" />
                </div>
              </div>
            )}

            {/* Main Form */}
            <form
              onSubmit={
                mode === 'signup'
                  ? handleSignUp
                  : mode === 'forgot'
                    ? handleForgotPassword
                    : mode === 'reset'
                      ? handleUpdatePassword
                      : handleSignIn
              }
              noValidate
              className="space-y-3.5"
            >
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-200 mb-1">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className={`min-h-[46px] w-full rounded-xl border bg-[#081224] px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none ${inputBorderClass(false)}`}
                  />
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-200 mb-1">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={`min-h-[46px] w-full rounded-xl border bg-[#081224] px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none ${inputBorderClass(false)}`}
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="auth-password" className="text-xs font-medium text-slate-200">
                      {mode === 'reset' ? 'New password' : 'Password'}
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11px] font-medium text-[#FDE68A] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isStrongMode ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isStrongMode ? 'Create a strong password' : 'Enter your password'}
                      className={`min-h-[46px] w-full rounded-xl border bg-[#081224] pl-3.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors ${inputBorderClass(
                        isStrongMode && evalResult.level === 'strong',
                      )}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {/* Strength bar + Rule checklist on Create account / Reset password */}
                  {isStrongMode && (
                    <div className="mt-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-400">Password strength</span>
                        <span
                          className={`font-semibold ${
                            evalResult.level === 'strong'
                              ? 'text-emerald-300'
                              : evalResult.level === 'medium'
                                ? 'text-amber-300'
                                : evalResult.level === 'weak'
                                  ? 'text-rose-300'
                                  : 'text-slate-500'
                          }`}
                        >
                          {evalResult.label || '—'}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-[width,background-color] duration-200 ${strengthBarColor}`}
                          style={{ width: `${Math.round(evalResult.progress * 100)}%` }}
                        />
                      </div>

                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                        {evalResult.rules.map((rule) => (
                          <li
                            key={rule.id}
                            className={`flex items-center gap-1.5 transition-colors ${
                              rule.passed ? 'text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {rule.passed ? (
                              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <X className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                            )}
                            <span>{rule.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {isStrongMode && (
                <div>
                  <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-200 mb-1">
                    Confirm password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-confirm"
                      name="confirmPassword"
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className={`min-h-[46px] w-full rounded-xl border bg-[#081224] pl-3.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors ${inputBorderClass(
                        passwordsMatch === true && evalResult.level === 'strong',
                      )}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      aria-label={showConfirm ? 'Hide confirmed password' : 'Show confirmed password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {passwordsMatch !== null && (
                    <p
                      aria-live="polite"
                      className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${
                        passwordsMatch ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {passwordsMatch ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Passwords match</span>
                        </>
                      ) : (
                        <>
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Passwords do not match</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googleBusy}
                className={`mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                  cardIsStrong
                    ? 'bg-emerald-400 text-[#062018] hover:bg-emerald-300'
                    : 'bg-[#D4AF37] text-[#0B172A] hover:bg-[#E5C45B]'
                }`}
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>
                  {mode === 'signup'
                    ? submitting
                      ? 'Creating account…'
                      : 'Create account'
                    : mode === 'forgot'
                      ? submitting
                        ? 'Sending link…'
                        : 'Send reset link'
                      : mode === 'reset'
                        ? submitting
                          ? 'Updating…'
                          : 'Update password'
                        : submitting
                          ? 'Signing in…'
                          : 'Sign in'}
                </span>
              </button>
            </form>

            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Back to Sign in
              </button>
            )}
          </>
        )}
      </div>

      <p className="mt-4 text-center text-xs text-ink-muted">
        Passwords are sent straight to Supabase Auth — GranthSetu never stores or logs them.{' '}
        <a
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('#/');
          }}
          className="text-lapis hover:underline"
        >
          Continue without login
        </a>
      </p>
    </motion.div>
  );
}
