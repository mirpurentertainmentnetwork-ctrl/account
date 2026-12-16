import React, { useState } from 'react';
import { createUserWithEmailAndPassword, updateProfile, deleteUser, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, firebaseConfigError } from '../lib/firebase';
import { SOCIALIZOR_DOMAIN } from '../lib/domain';
import type { UserProfile } from '../types/account';

interface SignupFlowProps {
  onSwitchToLogin: () => void;
  onSignupComplete?: () => void;
}

function sanitizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/\.{2,}/g, '.').replace(/^[._-]+|[._-]+$/g, '').slice(0, 32);
}

export const SignupFlow: React.FC<SignupFlowProps> = ({ onSwitchToLogin, onSignupComplete }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const domainEmail = username ? `${sanitizeUsername(username)}@${SOCIALIZOR_DOMAIN}` : '';

  async function ensureCloudflareRule(local: string, uid: string, displayName: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch('/api/mail/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, username: local, displayName }),
      });
      if (res.ok) return { ok: true };
      const data = await res.json().catch(() => ({}));
      // If rule already exists, treat as success (repair path)
      const msg = String(data.error || '');
      if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exists') || msg.toLowerCase().includes('duplicate')) {
        return { ok: true };
      }
      return { ok: false, error: msg || `Provision failed (${res.status})` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanUser = sanitizeUsername(username);
    if (!name.trim() || !cleanUser || !password) { setError('Please fill all fields'); return; }
    if (cleanUser.length < 3) { setError('Username must be at least 3 characters'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    if (firebaseConfigError || !auth || !db) { setError('Firebase not configured'); return; }

    const email = `${cleanUser}@${SOCIALIZOR_DOMAIN}`;
    setLoading(true);
    let createdUser: import('firebase/auth').User | null = null;

    try {
      // Try to create Firebase user
      let uid: string;
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        createdUser = cred.user;
        uid = cred.user.uid;
        await updateProfile(cred.user, { displayName: name.trim() });
      } catch (err: any) {
        if (err?.code === 'auth/email-already-in-use') {
          // Firebase user exists — try to sign in and repair Cloudflare if needed
          try {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            uid = cred.user.uid;
            createdUser = null; // already existed
          } catch {
            setError('This username is taken and the password does not match. Try signing in or use a different username.');
            return;
          }
        } else {
          throw err;
        }
      }

      // Ensure Cloudflare rule exists (create or accept existing)
      const cf = await ensureCloudflareRule(cleanUser, uid!, name.trim());
      if (!cf.ok) {
        // Roll back only if WE created the Firebase user in this attempt
        if (createdUser) {
          try { await deleteUser(createdUser); } catch { /* best effort */ }
        }
        setError(`Could not set up mail routing: ${cf.error}. Please try again.`);
        return;
      }

      // Save / update profile
      const parts = name.trim().split(/\s+/);
      const firstName = parts[0] || 'User';
      const lastName = parts.slice(1).join(' ') || firstName;
      const profile: UserProfile = {
        uid: uid!,
        firstName,
        lastName,
        displayName: name.trim(),
        original_gmail: email, // domain email satisfies the rule
        domain_email: email,
        emailForwardingEnabled: true,
        createdAt: serverTimestamp() as any,
        updatedAt: serverTimestamp() as any,
      };
      try {
        await setDoc(doc(db, 'users', uid!), profile, { merge: true });
      } catch (writeErr) {
        if (createdUser) {
          try { await deleteUser(createdUser); } catch { /* best effort */ }
        }
        throw new Error('Could not save profile. Please try again.');
      }

      const saved = JSON.parse(localStorage.getItem('socializor_saved_accounts_v1') || '[]');
      const filtered = saved.filter((a: any) => a.email !== email);
      filtered.unshift({ email, displayName: name.trim(), lastUsed: Date.now() });
      localStorage.setItem('socializor_saved_accounts_v1', JSON.stringify(filtered.slice(0, 8)));

      onSignupComplete?.();
    } catch (err) {
      if (createdUser) {
        try { await deleteUser(createdUser); } catch { /* best effort */ }
      }
      setError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <h1 className="text-2xl font-semibold text-center mb-2">Create account</h1>
        <p className="text-sm text-slate-500 text-center mb-6">
          Choose a username. You'll get {domainEmail || 'username@socializor.xyz'}
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className="w-full h-12 px-4 rounded-lg border border-slate-300" required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Username</label>
            <div className="flex">
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className="flex-1 h-12 px-4 rounded-l-lg border border-slate-300" required />
              <span className="h-12 px-3 flex items-center bg-slate-100 border border-l-0 border-slate-300 rounded-r-lg text-sm text-slate-600">@{SOCIALIZOR_DOMAIN}</span>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" className="w-full h-12 px-4 rounded-lg border border-slate-300" required />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading} className="w-full h-12 bg-blue-600 text-white rounded-lg font-semibold disabled:opacity-60">
            {loading ? 'Creating...' : 'Create account'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account? <button type="button" onClick={onSwitchToLogin} className="text-blue-600 hover:underline">Sign in</button>
        </p>
      </div>
    </div>
  );
};
