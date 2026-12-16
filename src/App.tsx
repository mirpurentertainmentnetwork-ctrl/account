import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, updateProfile, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, Loader2, Shield } from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  firebaseConfigError,
  handleFirestoreError,
  testConnection,
} from './lib/firebase';
import { generateDomainEmail } from './lib/domain';
import type { UserProfile } from './types/account';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { SignupFlow } from './components/SignupFlow';
import { ManageAccount } from './components/ManageAccount';

type PublicView = 'login' | 'signup';

export function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [publicView, setPublicView] = useState<PublicView>('login');
  const [preVerifiedPhone, setPreVerifiedPhone] = useState<string | undefined>(undefined);
  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Onboarding form for Phone-only sign-in users who don't have a Firestore doc yet
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);
  const [compFirstName, setCompFirstName] = useState('');
  const [compLastName, setCompLastName] = useState('');
  const [compGmail, setCompGmail] = useState('');
  const [savingCompletion, setSavingCompletion] = useState(false);

  const urlParams = new URLSearchParams(window.location.search);
  const qrApproveSessionId = urlParams.get('qr_approve') || undefined;

  useEffect(() => {
    testConnection().then((res) => {
      if (!res.ok && res.message) {
        setConnectionWarning(res.message);
      }
    });
  }, []);

  const loadOrBootstrapProfile = async (user: User) => {
    if (!db) return;
    setLoadingProfile(true);
    setProfileError(null);
    const userPath = `users/${user.uid}`;
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) {
        const data = snap.data() as any;
        // Normalize both old and new document shapes into UserProfile
        const normalized: UserProfile = {
          uid: data.uid || user.uid,
          firstName: data.firstName || data.name?.split(' ')[0] || 'User',
          lastName: data.lastName || data.name?.split(' ').slice(1).join(' ') || '',
          displayName: data.displayName || data.name || user.displayName || 'User',
          original_gmail: data.original_gmail || data.email || user.email || '',
          domain_email: data.domain_email || user.email || '',
          birthday: data.birthday || '',
          gender: data.gender || 'Prefer not to say',
          phoneNumber: data.phoneNumber || '',
          photoURL: data.photoURL || user.photoURL || '',
          emailForwardingEnabled: data.emailForwardingEnabled !== false,
          recoveryEmail: data.recoveryEmail || data.email || user.email || '',
          preferredCurrency: data.preferredCurrency || 'USD',
          twoFactorPhoneEnabled: data.twoFactorPhoneEnabled || false,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
        setProfile(normalized);
        setNeedsProfileCompletion(false);
        return;
      }

      // If user signed in with Google (has real email), auto-create real Firestore profile
      if (user.email) {
        const parts = (user.displayName || '').trim().split(/\s+/);
        const firstName = parts[0] || user.email.split('@')[0];
        const lastName = parts.slice(1).join(' ') || 'Member';
        const displayName = user.displayName?.trim() || `${firstName} ${lastName}`;
        const originalGmail = user.email.toLowerCase();
        const domainEmail = generateDomainEmail(originalGmail);

        const newProfile = {
          uid: user.uid,
          firstName,
          lastName,
          displayName,
          original_gmail: originalGmail,
          domain_email: domainEmail,
          birthday: '',
          gender: 'Prefer not to say',
          phoneNumber: user.phoneNumber || '',
          photoURL: user.photoURL || '',
          emailForwardingEnabled: true,
          recoveryEmail: originalGmail,
          preferredCurrency: 'USD',
          twoFactorPhoneEnabled: Boolean(user.phoneNumber),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db, 'users', user.uid), newProfile);
        const createdSnap = await getDoc(doc(db, 'users', user.uid));
        setProfile(createdSnap.data() as UserProfile);
        setNeedsProfileCompletion(false);
      } else {
        // Phone-only sign-in before step 5 signup completed
        setNeedsProfileCompletion(true);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('permission')) {
        handleFirestoreError(err, OperationType.GET, userPath);
      }
      setProfileError(err instanceof Error ? err.message : 'Unable to load account profile.');
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        loadOrBootstrapProfile(user);
      } else {
        setProfile(null);
        setNeedsProfileCompletion(false);
      }
    });
    return unsub;
  }, []);

  const handleCompletePhoneProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser) return;
    setProfileError(null);

    const fName = compFirstName.trim();
    const lName = compLastName.trim();
    const gmail = compGmail.trim().toLowerCase();
    if (!fName || !lName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) {
      setProfileError('Enter your real first name, last name, and email address.');
      return;
    }

    const displayName = `${fName} ${lName}`;
    const domainEmail = generateDomainEmail(gmail);
    setSavingCompletion(true);
    try {
      await updateProfile(firebaseUser, { displayName });
      await setDoc(doc(db, 'users', firebaseUser.uid), {
        uid: firebaseUser.uid,
        firstName: fName,
        lastName: lName,
        displayName,
        original_gmail: gmail,
        domain_email: domainEmail,
        birthday: '',
        gender: 'Prefer not to say',
        phoneNumber: firebaseUser.phoneNumber || '',
        photoURL: firebaseUser.photoURL || '',
        emailForwardingEnabled: true,
        recoveryEmail: gmail,
        preferredCurrency: 'USD',
        twoFactorPhoneEnabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await loadOrBootstrapProfile(firebaseUser);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}`);
    } finally {
      setSavingCompletion(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span>Checking Firebase Auth session...</span>
        </div>
      </div>
    );
  }

  // Authenticated & profile ready -> Manage Account view
  if (firebaseUser && profile && !needsProfileCompletion) {
    return (
      <ManageAccount
        firebaseUser={firebaseUser}
        profile={profile}
        initialQrSessionId={qrApproveSessionId}
      />
    );
  }

  // Authenticated via Phone OTP on login screen without a Firestore profile yet
  if (firebaseUser && needsProfileCompletion && publicView !== 'signup') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Complete your Socializor profile
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Phone <span className="font-mono">{firebaseUser.phoneNumber}</span> is verified.
              Provide your name and Gmail to generate your <span className="font-mono">@socializor.xyz</span>{' '}
              address.
            </p>
          </div>

          {profileError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{profileError}</span>
            </div>
          )}

          <form onSubmit={handleCompletePhoneProfile} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="First name"
                value={compFirstName}
                onChange={(e) => setCompFirstName(e.target.value)}
                className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <input
                type="text"
                placeholder="Last name"
                value={compLastName}
                onChange={(e) => setCompLastName(e.target.value)}
                className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <input
              type="email"
              placeholder="Your real Gmail (e.g. name@gmail.com)"
              value={compGmail}
              onChange={(e) => setCompGmail(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => auth && signOut(auth)}
                className="text-sm text-slate-600 hover:text-slate-900"
              >
                Sign out
              </button>
              <button
                type="submit"
                disabled={savingCompletion}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {savingCompletion ? 'Saving...' : 'Save & Continue'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (firebaseUser && loadingProfile && publicView !== 'signup') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span>Loading your Firestore identity profile...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Public Top Bar (3-zone contract) */}
      <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setPublicView('login')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 flex items-center gap-2"
        >
          <Shield className="w-5 h-5 text-blue-600" />
          Socializor Account
        </button>

        <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setPublicView('login')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              publicView === 'login' ? 'text-blue-600' : ''
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => setPublicView('signup')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              publicView === 'signup' ? 'text-blue-600' : ''
            }`}
          >
            Create Account
          </button>
        </nav>

        <button
          type="button"
          onClick={() => setPublicView(publicView === 'signup' ? 'login' : 'signup')}
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0"
        >
          {publicView === 'signup' ? 'Sign in' : 'Create account'}
        </button>
      </header>

      {(firebaseConfigError || connectionWarning || profileError) && (
        <div className="max-w-3xl mx-auto w-full px-6 pt-6">
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{firebaseConfigError || connectionWarning || profileError}</span>
          </div>
        </div>
      )}

      <main className="flex-1 flex items-center justify-center p-6 sm:p-10">
        {publicView === 'login' && (
          <LoginView
            onSwitchToSignup={(verifiedPhone) => {
              setPreVerifiedPhone(verifiedPhone);
              setPublicView('signup');
            }}
          />
        )}
        {publicView === 'signup' && (
          <SignupFlow
            preVerifiedPhone={preVerifiedPhone}
            onSwitchToLogin={() => {
              setPreVerifiedPhone(undefined);
              setPublicView('login');
            }}
            onSignupComplete={() => {
              setPreVerifiedPhone(undefined);
              if (firebaseUser) {
                loadOrBootstrapProfile(firebaseUser);
              }
            }}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
