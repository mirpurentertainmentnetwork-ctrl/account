import React, { useState } from 'react';
import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, firebaseConfigError } from '../lib/firebase';
import { generateDomainEmail } from '../lib/domain';
import type { UserProfile } from '../types/account';

interface SignupFlowProps {
  onSwitchToLogin: () => void;
  onSignupComplete?: () => void;
}

export const SignupFlow: React.FC<SignupFlowProps> = ({ onSwitchToLogin, onSignupComplete }) => {
  const [name, setName] = useState('');
  const [gmail, setGmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !gmail.trim() || !password) {
      setError('Please fill all fields');
      return;
    }
    if (!gmail.toLowerCase().endsWith('@gmail.com')) {
      setError('Please use a Gmail address');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (firebaseConfigError || !auth || !db) {
      setError('Firebase not configured');
      return;
    }

    setLoading(true);
    try {
      const domainEmail = generateDomainEmail(gmail);
      const cred = await createUserWithEmailAndPassword(auth, gmail, password);
      await updateProfile(cred.user, { displayName: name.trim() });

      const profile: UserProfile = {
        uid: cred.user.uid,
        displayName: name.trim(),
        original_gmail: gmail.trim().toLowerCase(),
        domain_email: domainEmail,
        emailForwardingEnabled: true,
        createdAt: serverTimestamp() as any,
        updatedAt: serverTimestamp() as any,
      };

      await setDoc(doc(db, 'users', cred.user.uid), profile);

      // Save to localStorage for account picker
      const saved = JSON.parse(localStorage.getItem('socializor_saved_accounts_v1') || '[]');
      saved.unshift({ email: domainEmail, displayName: name.trim(), lastUsed: Date.now() });
      localStorage.setItem('socializor_saved_accounts_v1', JSON.stringify(saved.slice(0, 8)));

      onSignupComplete?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Signup failed';
      if (msg.includes('auth/email-already-in-use')) {
        setError('This Gmail is already registered');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <h1 className="text-2xl font-semibold text-center mb-2">Create account</h1>
        <p className="text-sm text-slate-500 text-center mb-6">
          You'll get a Socializor email like name@socializor.xyz
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              className="w-full h-12 px-4 rounded-lg border border-slate-300"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Gmail</label>
            <input
              type="email"
              value={gmail}
              onChange={(e) => setGmail(e.target.value)}
              placeholder="you@gmail.com"
              className="w-full h-12 px-4 rounded-lg border border-slate-300"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full h-12 px-4 rounded-lg border border-slate-300"
              required
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 bg-blue-600 text-white rounded-lg font-semibold disabled:opacity-60"
          >
            {loading ? 'Creating...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <button type="button" onClick={onSwitchToLogin} className="text-blue-600 hover:underline">
            Sign in
          </button>
        </p>
      </div>
    </div>
  );
};
