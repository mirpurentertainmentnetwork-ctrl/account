import React, { useEffect, useState } from 'react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Bluetooth,
  CheckCircle2,
  CreditCard,
  Download,
  Fingerprint,
  Globe,
  Home,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  Plus,
  QrCode,
  Shield,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from '../lib/firebase';
import { isSafeHttpUrl, sha256Hex } from '../lib/domain';
import { isWebAuthnSupported, registerPasskey } from '../lib/webauthn';
import type {
  AccountSection,
  BluetoothDeviceRecord,
  LinkedAppRecord,
  PasskeyCredentialRecord,
  SharedContactRecord,
  UserProfile,
} from '../types/account';
import { DnsSetupPage } from './DnsSetupPage';
import { EcosystemPanel } from './EcosystemPanel';
import { QrApproveModal } from './QrApproveModal';

interface ManageAccountProps {
  firebaseUser: User;
  profile: UserProfile;
  initialQrSessionId?: string;
}

const NAV_ITEMS: { id: AccountSection; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Home', icon: <Home className="w-4 h-4" /> },
  { id: 'personal', label: 'Personal Info', icon: <UserIcon className="w-4 h-4" /> },
  { id: 'security', label: 'Security & Sign-in', icon: <Shield className="w-4 h-4" /> },
  { id: 'privacy', label: 'Data & Privacy', icon: <Lock className="w-4 h-4" /> },
  { id: 'wallet', label: 'Wallet & Subscriptions', icon: <CreditCard className="w-4 h-4" /> },
  { id: 'apps', label: 'Linked Apps', icon: <Layers className="w-4 h-4" /> },
  { id: 'people', label: 'People & Sharing', icon: <Users className="w-4 h-4" /> },
  { id: 'dns', label: 'DNS & Email Routing', icon: <Globe className="w-4 h-4" /> },
];

export const ManageAccount: React.FC<ManageAccountProps> = ({
  firebaseUser,
  profile,
  initialQrSessionId,
}) => {
  const [section, setSection] = useState<AccountSection>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showQrModal, setShowQrModal] = useState(Boolean(initialQrSessionId));

  // Subcollections from real Firestore
  const [passkeys, setPasskeys] = useState<PasskeyCredentialRecord[]>([]);
  const [devices, setDevices] = useState<BluetoothDeviceRecord[]>([]);
  const [linkedApps, setLinkedApps] = useState<LinkedAppRecord[]>([]);
  const [contacts, setContacts] = useState<SharedContactRecord[]>([]);

  // Personal info form state synced with real Firestore profile
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [birthday, setBirthday] = useState(profile.birthday || '');
  const [gender, setGender] = useState(profile.gender || 'Prefer not to say');
  const [phoneNumber, setPhoneNumber] = useState(profile.phoneNumber || '');
  const [photoURL, setPhotoURL] = useState(profile.photoURL || firebaseUser.photoURL || '');

  // Security / Privacy / Wallet state
  const [recoveryEmail, setRecoveryEmail] = useState(profile.recoveryEmail || profile.original_gmail);
  const [preferredCurrency, setPreferredCurrency] = useState(profile.preferredCurrency || 'USD');
  const [passkeyDeviceName, setPasskeyDeviceName] = useState('');

  // People & Sharing form
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactRelationship, setContactRelationship] = useState('Trusted Contact');

  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  useEffect(() => {
    setFirstName(profile.firstName);
    setLastName(profile.lastName);
    setBirthday(profile.birthday || '');
    setGender(profile.gender || 'Prefer not to say');
    setPhoneNumber(profile.phoneNumber || '');
    setPhotoURL(profile.photoURL || firebaseUser.photoURL || '');
    setRecoveryEmail(profile.recoveryEmail || profile.original_gmail);
    setPreferredCurrency(profile.preferredCurrency || 'USD');
  }, [profile, firebaseUser.photoURL]);

  // Live Firestore subcollection listeners scoped strictly to authenticated owner uid
  useEffect(() => {
    if (!db || !firebaseUser.uid) return;
    const uid = firebaseUser.uid;

    const passkeysQ = query(
      collection(db, 'users', uid, 'passkeys'),
      where('uid', '==', uid),
      limit(20)
    );
    const unsubPasskeys = onSnapshot(
      passkeysQ,
      (snap) => {
        setPasskeys(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PasskeyCredentialRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/passkeys`)
    );

    const devicesQ = query(
      collection(db, 'users', uid, 'devices'),
      where('uid', '==', uid),
      limit(20)
    );
    const unsubDevices = onSnapshot(
      devicesQ,
      (snap) => {
        setDevices(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BluetoothDeviceRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/devices`)
    );

    const appsQ = query(
      collection(db, 'users', uid, 'linked_apps'),
      where('uid', '==', uid),
      limit(20)
    );
    const unsubApps = onSnapshot(
      appsQ,
      (snap) => {
        setLinkedApps(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LinkedAppRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/linked_apps`)
    );

    const contactsQ = query(
      collection(db, 'users', uid, 'contacts'),
      where('uid', '==', uid),
      limit(50)
    );
    const unsubContacts = onSnapshot(
      contactsQ,
      (snap) => {
        setContacts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SharedContactRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/contacts`)
    );

    return () => {
      unsubPasskeys();
      unsubDevices();
      unsubApps();
      unsubContacts();
    };
  }, [firebaseUser.uid]);

  const clearFeedback = () => {
    setStatusError(null);
    setStatusSuccess(null);
  };

  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!db || !auth?.currentUser) return;
    const fName = firstName.trim();
    const lName = lastName.trim();
    if (!fName || !lName) {
      setStatusError('First name and last name cannot be empty.');
      return;
    }
    const cleanPhoto = photoURL.trim();
    if (cleanPhoto && !isSafeHttpUrl(cleanPhoto)) {
      setStatusError('Profile photo URL must start with https:// or http://.');
      return;
    }

    const displayName = `${fName} ${lName}`;
    const userPath = `users/${firebaseUser.uid}`;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        firstName: fName,
        lastName: lName,
        displayName,
        birthday: birthday.trim(),
        gender: gender.trim(),
        phoneNumber: phoneNumber.trim(),
        photoURL: cleanPhoto,
        updatedAt: serverTimestamp(),
      });
      await updateProfile(auth.currentUser, {
        displayName,
        photoURL: cleanPhoto || null,
      });
      setStatusSuccess('Personal info updated in Firebase Auth & Firestore.');
    } catch (err) {
      if (err instanceof Error && err.message.includes('permission')) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
      setStatusError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleForwarding = async () => {
    clearFeedback();
    if (!db) return;
    const userPath = `users/${firebaseUser.uid}`;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        emailForwardingEnabled: !profile.emailForwardingEnabled,
        updatedAt: serverTimestamp(),
      });
      setStatusSuccess(
        !profile.emailForwardingEnabled
          ? `Forwarding enabled: ${profile.domain_email} -> ${profile.original_gmail}`
          : `Forwarding paused for ${profile.domain_email}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSecurityPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!db) return;
    const cleanRec = recoveryEmail.trim().toLowerCase();
    if (cleanRec && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRec)) {
      setStatusError('Enter a valid recovery email address.');
      return;
    }
    const userPath = `users/${firebaseUser.uid}`;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        recoveryEmail: cleanRec,
        twoFactorPhoneEnabled: !profile.twoFactorPhoneEnabled,
        updatedAt: serverTimestamp(),
      });
      setStatusSuccess('Security preferences saved to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCurrency = async (nextCurrency: string) => {
    clearFeedback();
    setPreferredCurrency(nextCurrency);
    if (!db) return;
    const userPath = `users/${firebaseUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        preferredCurrency: nextCurrency,
        updatedAt: serverTimestamp(),
      });
      setStatusSuccess(`Preferred billing currency saved as ${nextCurrency}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  };

  const handleRegisterPasskey = async () => {
    clearFeedback();
    if (!db) return;
    if (!isWebAuthnSupported()) {
      setStatusError('WebAuthn / Passkeys are not supported in this browser or context.');
      return;
    }
    setSaving(true);
    try {
      const reg = await registerPasskey({
        uid: firebaseUser.uid,
        email: profile.domain_email,
        displayName: profile.displayName,
        deviceName: passkeyDeviceName,
      });
      const passkeyDocId = await sha256Hex(reg.credentialId);
      const path = `users/${firebaseUser.uid}/passkeys/${passkeyDocId}`;
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'passkeys', passkeyDocId), {
          uid: firebaseUser.uid,
          credentialId: reg.credentialId,
          publicKeySpki: reg.publicKeySpki,
          algorithm: reg.algorithm,
          deviceName: reg.deviceName,
          createdAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, path);
      }
      setPasskeyDeviceName('');
      setStatusSuccess(`Passkey "${reg.deviceName}" registered and stored in Firestore.`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Passkey registration failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePasskey = async (passkeyId: string) => {
    clearFeedback();
    if (!db) return;
    const path = `users/${firebaseUser.uid}/passkeys/${passkeyId}`;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'passkeys', passkeyId));
      setStatusSuccess('Passkey removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handlePairBluetooth = async () => {
    clearFeedback();
    if (!db) return;
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (options: {
          acceptAllDevices?: boolean;
          optionalServices?: string[];
        }) => Promise<{
          id: string;
          name?: string;
          gatt?: { connected: boolean; connect: () => Promise<{ connected: boolean }> };
        }>;
      };
    };
    if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== 'function') {
      setStatusError(
        'Web Bluetooth API is not supported in this browser or context (requires Chromium over HTTPS).'
      );
      return;
    }

    setSaving(true);
    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['battery_service', 'device_information'],
      });
      let gattConnected = Boolean(device.gatt?.connected);
      if (device.gatt && !gattConnected) {
        try {
          const server = await device.gatt.connect();
          gattConnected = server.connected;
        } catch {
          gattConnected = false;
        }
      }
      const deviceDocId = await sha256Hex(device.id);
      const path = `users/${firebaseUser.uid}/devices/${deviceDocId}`;
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'devices', deviceDocId), {
          uid: firebaseUser.uid,
          deviceId: device.id,
          name: (device.name || 'Unnamed Bluetooth Device').slice(0, 120),
          gattConnected,
          pairedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, path);
      }
      setStatusSuccess(`Bluetooth device "${device.name || device.id}" saved to Firestore.`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Bluetooth pairing cancelled or failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDevice = async (docId: string) => {
    clearFeedback();
    if (!db) return;
    const path = `users/${firebaseUser.uid}/devices/${docId}`;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'devices', docId));
      setStatusSuccess('Trusted Bluetooth device removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!db) return;
    const name = contactName.trim();
    const email = contactEmail.trim().toLowerCase();
    const rel = contactRelationship.trim() || 'Trusted Contact';
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatusError('Enter a valid contact name and email address.');
      return;
    }
    const contactId = await sha256Hex(`${firebaseUser.uid}:${email}`);
    const path = `users/${firebaseUser.uid}/contacts/${contactId}`;
    setSaving(true);
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'contacts', contactId), {
        uid: firebaseUser.uid,
        name,
        email,
        relationship: rel,
        createdAt: serverTimestamp(),
      });
      setContactName('');
      setContactEmail('');
      setStatusSuccess(`${name} added to People & Sharing.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    clearFeedback();
    if (!db) return;
    const path = `users/${firebaseUser.uid}/contacts/${contactId}`;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'contacts', contactId));
      setStatusSuccess('Contact removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleDownloadDataArchive = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      firebaseUid: firebaseUser.uid,
      emailVerified: firebaseUser.emailVerified,
      profile,
      passkeys,
      devices,
      linkedApps,
      contacts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `socializor-account-${firebaseUser.uid}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  const realPhoto = profile.photoURL || firebaseUser.photoURL || '';
  const initials = (profile.displayName || profile.original_gmail || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              setSection('home');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Socializor Account
          </a>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setSection('home')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              section === 'home' ? 'text-blue-600' : ''
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setSection('security')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              section === 'security' ? 'text-blue-600' : ''
            }`}
          >
            Security
          </button>
          <button
            type="button"
            onClick={() => setSection('apps')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              section === 'apps' ? 'text-blue-600' : ''
            }`}
          >
            SSO Apps
          </button>
          <button
            type="button"
            onClick={() => setSection('dns')}
            className={`hover:text-slate-900 whitespace-nowrap shrink-0 ${
              section === 'dns' ? 'text-blue-600' : ''
            }`}
          >
            DNS Setup
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {realPhoto && isSafeHttpUrl(realPhoto) ? (
            <img
              src={realPhoto}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-slate-200"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center">
              {initials}
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </header>

      <div className="flex-1 max-w-[1360px] w-full mx-auto flex">
        {/* Left Sidebar */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-16 left-0 z-20 block w-64 bg-white border-r border-slate-200' : 'hidden'
          } lg:block lg:static lg:w-64 shrink-0 py-6 px-3`}
        >
          <nav className="space-y-1" aria-label="Account navigation">
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                    clearFeedback();
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-5 sm:p-8 lg:p-10">
          {statusError && (
            <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{statusError}</span>
            </div>
          )}

          {statusSuccess && (
            <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
              <span>{statusSuccess}</span>
            </div>
          )}

          {/* HOME */}
          {section === 'home' && (
            <div className="space-y-8">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-6">
                {realPhoto && isSafeHttpUrl(realPhoto) ? (
                  <img
                    src={realPhoto}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-slate-900 text-white text-2xl font-bold flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 truncate">
                    Welcome, {profile.displayName}
                  </h1>
                  <p className="text-sm font-mono text-blue-700 truncate">{profile.domain_email}</p>
                  <p className="text-xs text-slate-500 truncate">
                    Forwarded to {profile.original_gmail} · UID{' '}
                    <span className="font-mono">{firebaseUser.uid}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Domain Email Routing
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5">
                      Your public Socializor address{' '}
                      <span className="font-mono text-slate-900">{profile.domain_email}</span> is{' '}
                      {profile.emailForwardingEnabled ? 'configured to forward' : 'paused'} to{' '}
                      <span className="font-mono text-slate-900">{profile.original_gmail}</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('dns')}
                    className="self-start text-sm font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Open DNS &amp; Cloudflare Setup
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Ecosystem Single Sign-On
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5">
                      Launch GEN Z VID, Daily, Banglabook, Cloud, Store, and PMB SIAM Official using
                      your live Firebase ID Token.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('apps')}
                    className="self-start text-sm font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Launch Linked Apps ({linkedApps.length} connected)
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Security &amp; Passkeys
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5 tabular-nums">
                      {passkeys.length} WebAuthn passkeys registered · {devices.length} Bluetooth
                      devices paired · Email{' '}
                      {firebaseUser.emailVerified ? 'verified' : 'verification pending'}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('security')}
                    className="self-start text-sm font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Manage Security Methods
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Cross-Device QR Approval
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5">
                      Approve a sign-in request from another browser or desktop showing a
                      Socializor QR login code.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowQrModal(true)}
                    className="self-start text-sm font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Approve a QR Session
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PERSONAL INFO */}
          {section === 'personal' && (
            <div className="max-w-2xl space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="font-display text-2xl font-bold text-slate-900">Personal Info</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Changes sync directly to your Firestore profile and Firebase Auth account.
                </p>
              </div>

              <form
                onSubmit={handleSavePersonalInfo}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pi-first" className="block text-sm font-medium text-slate-700 mb-1.5">
                      First name
                    </label>
                    <input
                      id="pi-first"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      maxLength={80}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="pi-last" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Last name
                    </label>
                    <input
                      id="pi-last"
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      maxLength={80}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Socializor Domain Email
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={profile.domain_email}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Original Gmail
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={profile.original_gmail}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pi-bday" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Birthday
                    </label>
                    <input
                      id="pi-bday"
                      type="date"
                      value={birthday}
                      onChange={(e) => setBirthday(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="pi-gender" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Gender
                    </label>
                    <select
                      id="pi-gender"
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="Prefer not to say">Prefer not to say</option>
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Non-binary">Non-binary</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="pi-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Phone number
                  </label>
                  <input
                    id="pi-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+8801712345678"
                    maxLength={32}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="pi-photo" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Profile Photo URL (optional)
                  </label>
                  <input
                    id="pi-photo"
                    type="url"
                    value={photoURL}
                    onChange={(e) => setPhotoURL(e.target.value)}
                    placeholder="https://..."
                    maxLength={512}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SECURITY & SIGN-IN */}
          {section === 'security' && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    Security &amp; Sign-in
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Manage WebAuthn passkeys, trusted Bluetooth devices, QR approvals, and recovery.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  Approve QR Sign-In
                </button>
              </div>

              {/* Email verification & password reset */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Email Verification &amp; Password
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    Status:{' '}
                    <span
                      className={
                        firebaseUser.emailVerified
                          ? 'text-emerald-700 font-medium'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {firebaseUser.emailVerified ? 'Verified' : 'Pending email verification'}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!firebaseUser.emailVerified && firebaseUser.email && (
                    <button
                      type="button"
                      onClick={async () => {
                        clearFeedback();
                        try {
                          await sendEmailVerification(firebaseUser);
                          setStatusSuccess(`Verification email sent to ${firebaseUser.email}.`);
                        } catch (err) {
                          setStatusError(
                            err instanceof Error ? err.message : 'Could not send verification email.'
                          );
                        }
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                    >
                      Send Verification Email
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      clearFeedback();
                      if (!auth) return;
                      try {
                        await sendPasswordResetEmail(auth, profile.original_gmail);
                        setStatusSuccess(`Password reset email sent to ${profile.original_gmail}.`);
                      } catch (err) {
                        setStatusError(
                          err instanceof Error ? err.message : 'Failed to send reset email.'
                        );
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Send Password Reset
                  </button>
                </div>
              </div>

              {/* Passkeys */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                      <Fingerprint className="w-4 h-4 text-blue-600" />
                      Passkeys (WebAuthn)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Registers a real FIDO2 / WebAuthn public key credential and saves it to
                      Firestore.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={passkeyDeviceName}
                    onChange={(e) => setPasskeyDeviceName(e.target.value)}
                    placeholder="Device label (e.g. MacBook Touch ID)"
                    maxLength={120}
                    className="flex-1 px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={handleRegisterPasskey}
                    disabled={saving}
                    className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-4 h-4" />
                    Register Passkey
                  </button>
                </div>

                {passkeys.length === 0 ? (
                  <p className="text-sm text-slate-500">No passkeys registered yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {passkeys.map((pk) => (
                      <div key={pk.id} className="flex items-center justify-between gap-4 p-3.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{pk.deviceName}</p>
                          <p className="text-xs font-mono text-slate-500 truncate">
                            ID: {pk.credentialId} · Alg {pk.algorithm}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeletePasskey(pk.id)}
                          aria-label={`Delete ${pk.deviceName}`}
                          className="p-2 text-slate-400 hover:text-red-600 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bluetooth Trusted Devices */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                      <Bluetooth className="w-4 h-4 text-blue-600" />
                      Trusted Bluetooth Devices
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Uses Web Bluetooth API to discover and save nearby trusted hardware devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handlePairBluetooth}
                    disabled={saving}
                    className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Bluetooth className="w-4 h-4" />
                    Pair Bluetooth Device
                  </button>
                </div>

                {devices.length === 0 ? (
                  <p className="text-sm text-slate-500">No trusted Bluetooth devices paired.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {devices.map((dev) => (
                      <div key={dev.id} className="flex items-center justify-between gap-4 p-3.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{dev.name}</p>
                          <p className="text-xs font-mono text-slate-500 truncate">
                            {dev.deviceId} · {dev.gattConnected ? 'GATT connected' : 'Paired'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteDevice(dev.id)}
                          aria-label={`Remove ${dev.name}`}
                          className="p-2 text-slate-400 hover:text-red-600 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recovery Email & 2FA */}
              <form
                onSubmit={handleSaveSecurityPrefs}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
              >
                <h3 className="font-display text-base font-bold text-slate-900">
                  Recovery Email &amp; Phone 2FA
                </h3>
                <div>
                  <label htmlFor="sec-recovery" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Recovery email
                  </label>
                  <input
                    id="sec-recovery"
                    type="email"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    maxLength={254}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  Save &amp; Toggle Phone 2FA ({profile.twoFactorPhoneEnabled ? 'Enabled' : 'Disabled'})
                </button>
              </form>
            </div>
          )}

          {/* DATA & PRIVACY */}
          {section === 'privacy' && (
            <div className="max-w-2xl space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="font-display text-2xl font-bold text-slate-900">Data &amp; Privacy</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Control @socializor.xyz email forwarding and export your Firestore identity data.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                      <Mail className="w-4 h-4 text-blue-600" />
                      Cloudflare Email Routing Forwarding
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      When enabled, <code className="font-mono text-xs">worker.js</code> forwards
                      incoming mail from <span className="font-mono">{profile.domain_email}</span>{' '}
                      to <span className="font-mono">{profile.original_gmail}</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleForwarding}
                    disabled={saving}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                      profile.emailForwardingEnabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                    }`}
                  >
                    {profile.emailForwardingEnabled ? 'Active (Pause)' : 'Paused (Enable)'}
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Export Account Data
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    Download a JSON archive of your real Firestore profile, passkeys, devices,
                    linked apps, and contacts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadDataArchive}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Download JSON
                </button>
              </div>
            </div>
          )}

          {/* WALLET & SUBSCRIPTIONS (No fake balances or fake subscriptions) */}
          {section === 'wallet' && (
            <div className="max-w-2xl space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Wallet &amp; Subscriptions
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Real billing state for your Socializor identity. No payment gateway is connected yet.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500 block">Account Balance</span>
                    <span className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1 block">
                      0.00 {preferredCurrency}
                    </span>
                  </div>
                  <div className="border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500 block">Active Plan</span>
                    <span className="font-display text-lg font-bold text-slate-900 mt-1 block">
                      Free Identity Tier
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="wallet-currency" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Preferred billing currency (saved to Firestore)
                  </label>
                  <select
                    id="wallet-currency"
                    value={preferredCurrency}
                    onChange={(e) => handleSaveCurrency(e.target.value)}
                    className="w-full sm:w-56 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="BDT">BDT (৳)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>

                <p className="text-xs text-slate-500">
                  No payment methods or paid subscriptions exist on this account. Connect Stripe in
                  Socializor Store when ready to accept live payments.
                </p>
              </div>
            </div>
          )}

          {/* LINKED APPS & ECOSYSTEM SSO */}
          {section === 'apps' && <EcosystemPanel uid={firebaseUser.uid} linkedApps={linkedApps} />}

          {/* PEOPLE & SHARING */}
          {section === 'people' && (
            <div className="max-w-2xl space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  People &amp; Sharing
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Manage trusted contacts stored in your Firestore account.
                </p>
              </div>

              <form
                onSubmit={handleAddContact}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
              >
                <h3 className="font-display text-base font-bold text-slate-900">
                  Add Trusted Contact
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Full name"
                    maxLength={120}
                    className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="Email address"
                    maxLength={254}
                    className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    value={contactRelationship}
                    onChange={(e) => setContactRelationship(e.target.value)}
                    placeholder="Role (e.g. Family)"
                    maxLength={60}
                    className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Add Contact
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                {contacts.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    No shared contacts added yet. Add a contact above to store it in Firestore.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {contacts.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{c.name}</p>
                          <p className="text-xs font-mono text-slate-500 truncate">
                            {c.email} · {c.relationship}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(c.id)}
                          aria-label={`Remove ${c.name}`}
                          className="p-2 text-slate-400 hover:text-red-600 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* DNS & EMAIL ROUTING */}
          {section === 'dns' && <DnsSetupPage />}
        </main>
      </div>

      {showQrModal && (
        <QrApproveModal
          initialSessionId={initialQrSessionId}
          userEmail={profile.domain_email}
          onClose={() => setShowQrModal(false)}
        />
      )}
    </div>
  );
};
