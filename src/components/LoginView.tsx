import React, { useEffect, useState } from 'react';
import { signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { Loader2, AlertCircle, User, Plus } from 'lucide-react';
import { auth, firebaseConfigError } from '../lib/firebase';
import { resolveLoginEmail } from '../lib/domain';

interface LoginViewProps {
  onSwitchToSignup: (preVerifiedPhone?: string) => void;
}

interface SavedAccount {
  email: string; // domain email like name@socializor.xyz
  displayName?: string;
  lastUsed: number;
}

const SAVED_ACCOUNTS_KEY = 'socializor_saved_accounts_v1';

function loadSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SavedAccount[];
    return Array.isArray(list) ? list.sort((a, b) => b.lastUsed - a.lastUsed) : [];
  } catch {
    return [];
  }
}

function saveAccount(email: string, displayName?: string) {
  const list = loadSavedAccounts().filter((a) => a.email !== email);
  list.unshift({ email, displayName, lastUsed: Date.now() });
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 8)));
}

export const LoginView: React.FC<LoginViewProps> = ({ onSwitchToSignup }) => {
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [view, setView] = useState<'picker' | 'email' | 'password'>('picker');
  const [selectedEmail, setSelectedEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    setSavedAccounts(loadSavedAccounts());
  }, []);

  const doSignIn = async (domainEmail: string, pwd: string) => {
    if (firebaseConfigError || !auth) {
      setError('Firebase not configured');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { firebaseEmail } = resolveLoginEmail(domainEmail);
      const cred = await signInWithEmailAndPassword(auth, firebaseEmail, pwd);
      saveAccount(domainEmail, cred.user.displayName || undefined);
      setSavedAccounts(loadSavedAccounts());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
        setError('Wrong password or account not found');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAccount = (acc: SavedAccount) => {
    setSelectedEmail(acc.email);
    setPassword('');
    setError(null);
    setView('password');
  };

  const handleUseAnother = () => {
    setSelectedEmail('');
    setPassword('');
    setError(null);
    setView('email');
  };

  const handleEmailNext = (e: React.FormEvent) => {
    e.preventDefault();
    const email = selectedEmail.trim().toLowerCase();
    if (!email.endsWith('@socializor.xyz')) {
      setError('Use your Socializor account (name@socializor.xyz)');
      return;
    }
    setError(null);
    setView('password');
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    void doSignIn(selectedEmail, password);
  };

  const handleForgot = async () => {
    if (!selectedEmail || !auth) return;
    setLoading(true);
    setError(null);
    try {
      const { firebaseEmail } = resolveLoginEmail(selectedEmail);
      await sendPasswordResetEmail(auth, firebaseEmail);
      setInfoMsg('Password reset email sent.');
    } catch {
      setError('Could not send reset email');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[420px] mx-auto">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-8 pt-8 pb-4 text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-blue-50 mb-4">
            <User className="w-7 h-7 text-blue-600" />
          </div>
          <h1 className="text-2xl font-normal text-slate-900">Sign in</h1>
          <p className="mt-1 text-sm text-slate-600">with your Socializor Account</p>
        </div>

        <div className="px-8 pb-8">
          {view === 'picker' && (
            <div className="space-y-1">
              {savedAccounts.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">No saved accounts on this device.</p>
              ) : (
                savedAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => handleSelectAccount(acc)}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-slate-50 text-left transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-medium shrink-0">
                      {(acc.displayName || acc.email)[0]?.toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {acc.displayName || acc.email.split('@')[0]}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{acc.email}</p>
                    </div>
                  </button>
                ))
              )}

              <button
                type="button"
                onClick={handleUseAnother}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-slate-50 text-left mt-2"
              >
                <div className="w-10 h-10 rounded-full border border-slate-300 flex items-center justify-center shrink-0">
                  <Plus className="w-5 h-5 text-slate-500" />
                </div>
                <span className="text-sm font-medium text-blue-600">Use another account</span>
              </button>

              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={() => onSwitchToSignup()}
                  className="text-sm text-blue-600 hover:underline"
                >
                  Create account
                </button>
              </div>
            </div>
          )}

          {view === 'email' && (
            <form onSubmit={handleEmailNext} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
                <input
                  type="email"
                  autoFocus
                  value={selectedEmail}
                  onChange={(e) => setSelectedEmail(e.target.value)}
                  placeholder="name@socializor.xyz"
                  className="w-full px-4 py-3 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
              {error && (
                <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-2">
                <button type="button" onClick={() => setView('picker')} className="text-sm text-blue-600 hover:underline">
                  Back
                </button>
                <button type="submit" className="px-6 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
                  Next
                </button>
              </div>
            </form>
          )}

          {view === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div className="flex items-center gap-2 text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2.5">
                <span className="truncate flex-1">{selectedEmail}</span>
                <button type="button" onClick={() => setView(savedAccounts.length ? 'picker' : 'email')} className="text-blue-600 hover:underline text-xs font-medium">
                  Change
                </button>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
                <input
                  type="password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
              <button type="button" onClick={handleForgot} className="text-sm text-blue-600 hover:underline">
                Forgot password?
              </button>
              {error && (
                <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {infoMsg && <div className="text-sm text-green-700 bg-green-50 rounded-lg p-3">{infoMsg}</div>}
              <div className="flex items-center justify-between pt-2">
                <button type="button" onClick={() => setView('picker')} className="text-sm text-blue-600 hover:underline">
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Sign in
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
