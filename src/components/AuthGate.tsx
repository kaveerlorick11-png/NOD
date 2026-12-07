import React, { useEffect, useState } from 'react';
import {
  Cloud,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import {
  checkEmailAccess,
  formatApiError,
  getEmailFromPendingLink,
  registerWithEmailPassword,
  reloadSessionUser,
  SessionUser,
  signInWithEmailPassword,
  signOutUser,
} from '../services/authClient';

interface AuthGateProps {
  mode: 'signin' | 'verify-email' | 'unauthorized';
  userEmail?: string | null;
  userName?: string | null;
  initialEmailError?: string;
  onRetryCheck?: () => void;
  onSessionRefreshed?: (user: SessionUser) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  mode,
  userEmail,
  userName,
  initialEmailError = '',
  onRetryCheck,
  onSessionRefreshed,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialEmailError);
  const [infoMsg, setInfoMsg] = useState('');
  const [emailInput, setEmailInput] = useState(() => getEmailFromPendingLink());
  const [passwordInput, setPasswordInput] = useState('');
  const [authStep, setAuthStep] = useState<'email' | 'signin' | 'register'>('email');

  useEffect(() => {
    if (initialEmailError) {
      setErrorMsg(initialEmailError);
    }
  }, [initialEmailError]);

  const formatAuthError = (err: unknown, fallback: string): string => {
    const msg = formatApiError(err, fallback);
    if (msg.includes('invalid-credential')) {
      return 'Incorrect email or password for this workspace account.';
    }
    if (msg.includes('user-not-found')) {
      return 'No password has been set for this email yet. Click "First time signing in? Create password" below.';
    }
    if (msg.includes('email-already-in-use')) {
      return 'A password already exists for this email. Switch to Sign In and enter your password.';
    }
    if (msg.includes('weak-password')) {
      return 'Choose a password with at least 6 characters.';
    }
    return msg;
  };

  const handleFrontSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Enter your invited email address to sign in.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const check = await checkEmailAccess(cleanEmail);
      if (!check.provisioned) {
        setErrorMsg(
          `Your email (${cleanEmail}) has not been invited to this workspace yet. Ask an Administrator to invite you in Settings → People & Invites.`
        );
        return;
      }
      setEmailInput(cleanEmail);
      setPasswordInput('');
      setAuthStep(check.needsPasswordSetup ? 'register' : 'signin');
    } catch (err: unknown) {
      setErrorMsg(formatAuthError(err, 'Unable to verify email access.'));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!passwordInput) {
      setErrorMsg('Enter your password.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const user =
        authStep === 'register'
          ? await registerWithEmailPassword(cleanEmail, passwordInput)
          : await signInWithEmailPassword(cleanEmail, passwordInput);
      onSessionRefreshed?.(user);
    } catch (err: unknown) {
      setErrorMsg(formatAuthError(err, 'Authentication failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckAccess = async () => {
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const refreshed = await reloadSessionUser();
      if (refreshed?.emailVerified) {
        onSessionRefreshed?.(refreshed);
      } else {
        onRetryCheck?.();
      }
    } catch (err: unknown) {
      setErrorMsg(formatAuthError(err, 'Unable to refresh session.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    setAuthStep('email');
    setPasswordInput('');
    try {
      await signOutUser();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign out failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f3f6fa] flex flex-col justify-between font-sans text-[#263449]">
      {/* Brand Header Strip */}
      <header className="h-[63px] bg-[#14253d] text-white flex items-center justify-between px-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="bg-white rounded-[5px] px-1.5 py-1 flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/Nicholas_O_Dwyer_Logo_fbf1924d.jpg"
              alt="Nicholas O'Dwyer"
              className="h-[30px] w-auto object-contain block"
            />
          </span>
          <div className="flex flex-col">
            <span className="text-[17px] sm:text-[18px] font-bold tracking-tight text-white whitespace-nowrap">
              Nicholas O&apos;Dwyer
            </span>
            <small className="text-[11px] font-normal text-[#aec6e3] -mt-0.5 tracking-wide whitespace-nowrap">
              Information Delivery Plan (MIDP/TIDP)
            </small>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-[#9fc3ea] hidden sm:inline-flex items-center gap-1.5">
          <Cloud className="w-3.5 h-3.5" />
          Cloudflare Workers &amp; D1 Worksharing
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div className="max-w-md w-full bg-white border border-[#d9e2ed] rounded-[12px] p-7 sm:p-8 shadow-[0_14px_40px_rgba(20,37,61,0.08)]">
          {mode === 'signin' ? (
            <>
              <div className="flex flex-col items-center text-center mb-6 pb-5 border-b border-[#e4ecf5]">
                <img
                  src="/assets/aistudio/Nicholas_O_Dwyer_Logo_fbf1924d.jpg"
                  alt="Nicholas O'Dwyer"
                  className="h-[48px] w-auto object-contain mb-3"
                />
                <h1 className="text-[20px] font-bold text-[#14253d] m-0 tracking-tight">
                  Sign in to Workspace
                </h1>
                <p className="text-[12px] text-[#6c7e90] m-0 mt-1">
                  Nicholas O&apos;Dwyer MIDP &amp; TIDP registers · Cloudflare Access &amp; RBAC
                </p>
              </div>

              {errorMsg && (
                <div className="mb-4 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-medium leading-relaxed">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="mb-4 p-2.5 bg-[#f0faf5] border border-[#bfe7d3] text-[#197a54] rounded-[6px] text-[12px] font-medium leading-relaxed">
                  {infoMsg}
                </div>
              )}

              {authStep !== 'email' ? (
                <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                  <div className="flex items-center justify-between bg-[#f8fafc] border border-[#dce6f2] rounded-[6px] px-3 py-2 text-[12px]">
                    <span className="font-mono font-semibold text-[#14253d] truncate">
                      {emailInput}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthStep('email');
                        setPasswordInput('');
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[#2366a4] hover:underline font-semibold text-[11px] bg-transparent border-0 cursor-pointer shrink-0 ml-2"
                    >
                      Change
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="workspace-signin-password"
                      className="block text-[11px] font-bold uppercase tracking-wider text-[#6c7e90] mb-1.5"
                    >
                      {authStep === 'register' ? 'Create Workspace Password' : 'Password'}
                    </label>
                    <input
                      id="workspace-signin-password"
                      type="password"
                      required
                      autoFocus
                      minLength={6}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={
                        authStep === 'register'
                          ? 'Create a password (min 6 characters)'
                          : 'Enter your password'
                      }
                      className="w-full h-[40px] border border-[#cbd6e4] rounded-[6px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-[42px] bg-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-60 text-white border border-[#2366a4] rounded-[7px] font-bold text-[13px] cursor-pointer transition-colors shadow-sm"
                  >
                    {busy
                      ? 'Please wait...'
                      : authStep === 'register'
                      ? 'Create Password & Sign In'
                      : 'Sign In'}
                  </button>

                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setAuthStep(authStep === 'signin' ? 'register' : 'signin');
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[#2366a4] hover:underline font-semibold bg-transparent border-0 cursor-pointer p-0"
                    >
                      {authStep === 'signin'
                        ? 'First time signing in? Create password'
                        : 'Already have a password? Sign in'}
                    </button>
                    <span className="text-[#6c7e90]">
                      Protected by PBKDF2 + RBAC
                    </span>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleFrontSignIn} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="workspace-signin-email"
                      className="block text-[11px] font-bold uppercase tracking-wider text-[#6c7e90] mb-1.5"
                    >
                      Work Email Address
                    </label>
                    <input
                      id="workspace-signin-email"
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="name@nodwyer.com"
                      className="w-full h-[40px] border border-[#cbd6e4] rounded-[6px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-[42px] bg-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-60 text-white border border-[#2366a4] rounded-[7px] font-bold text-[13px] cursor-pointer transition-colors shadow-sm"
                  >
                    {busy ? 'Checking Access...' : 'Continue'}
                  </button>
                </form>
              )}
            </>
          ) : mode === 'verify-email' ? (
            <>
              <div className="w-12 h-12 rounded-full bg-[#eef5fc] border border-[#c7ddf3] text-[#2366a4] flex items-center justify-center mx-auto mb-4">
                <MailCheck className="w-5 h-5" />
              </div>

              <h1 className="text-[19px] font-bold text-[#14253d] text-center m-0">
                Confirm Workspace Session
              </h1>
              <p className="text-[13px] text-[#6c7e90] text-center mt-2 mb-5 leading-relaxed">
                Signed in as <strong className="text-[#14253d]">{userEmail}</strong>. Click
                below to verify your Cloudflare Access session.
              </p>

              {errorMsg && (
                <div className="mb-4 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCheckAccess}
                  className="w-full h-[40px] bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] font-bold text-[13px] cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{busy ? 'Checking...' : 'Continue to Workspace'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="w-full h-[38px] bg-white hover:enabled:bg-[#f8fafc] text-[#263449] border border-[#cbd6e4] rounded-[6px] font-bold text-[12px] cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Use Another Email</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="w-12 h-12 rounded-full bg-[#fff8e7] border border-[#f2dca6] text-[#a36c06] flex items-center justify-center mx-auto mb-4">
                <Lock className="w-5 h-5" />
              </div>

              <h1 className="text-[19px] font-bold text-[#14253d] text-center m-0">
                Workspace Access Required
              </h1>
              <p className="text-[13px] text-[#6c7e90] text-center mt-2 mb-5 leading-relaxed">
                Signed in as{' '}
                <strong className="text-[#14253d]">{userName || userEmail}</strong>
                {userEmail && userName ? ` (${userEmail})` : ''}. Your email has not been
                provisioned in this worksharing workspace yet.
              </p>

              <div className="bg-[#f8fafc] border border-[#dce6f2] rounded-[8px] p-3.5 text-[12px] text-[#475e77] mb-5 leading-relaxed">
                Ask a Workspace Administrator to add{' '}
                <span className="font-mono font-bold text-[#14253d]">{userEmail}</span> in{' '}
                <strong>Settings → People &amp; Invites</strong>.
              </div>

              {errorMsg && (
                <div className="mb-4 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2.5">
                {onRetryCheck && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onRetryCheck}
                    className="w-full h-[40px] bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] font-bold text-[13px] cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Check Access Again</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="w-full h-[40px] bg-white hover:enabled:bg-[#f8fafc] text-[#263449] border border-[#cbd6e4] rounded-[6px] font-bold text-[13px] cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Use Another Email</span>
                </button>
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="py-3 px-6 text-center text-[11px] text-[#6c7e90]">
        Nicholas O&apos;Dwyer · ISO 19650 Information Delivery Plan Worksharing (Cloudflare D1 &amp; R2)
      </footer>
    </div>
  );
};
