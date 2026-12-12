import React, { useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  RecaptchaVerifier,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  type ConfirmationResult,
} from 'firebase/auth';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Bluetooth,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { auth, firebaseConfigError } from '../lib/firebase';
import { resolveLoginEmail } from '../lib/domain';
import { authenticateWithPasskey, isWebAuthnSupported } from '../lib/webauthn';

interface LoginViewProps {
  onSwitchToSignup: (preVerifiedPhone?: string) => void;
}

type LoginMethod = 'password' | 'phone' | 'passkey' | 'qr' | 'bluetooth';

interface BluetoothDeviceInfo {
  id: string;
  name: string;
  gattConnected: boolean;
}

export const LoginView: React.FC<LoginViewProps> = ({ onSwitchToSignup }) => {
  const [method, setMethod] = useState<LoginMethod>('password');
  const [emailInput, setEmailInput] = useState('');
  const [password, setPassword] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [phoneChannel, setPhoneChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
  const [whatsappOtpSent, setWhatsappOtpSent] = useState(false);
  const [verifiedWhatsappPhone, setVerifiedWhatsappPhone] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // QR Code Sign-In state
  const [qrSessionId, setQrSessionId] = useState<string | null>(null);
  const [qrSecret, setQrSecret] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrApproveUrl, setQrApproveUrl] = useState<string | null>(null);
  const [qrStatusText, setQrStatusText] = useState<string>('');

  // Web Bluetooth state
  const [bluetoothDevice, setBluetoothDevice] = useState<BluetoothDeviceInfo | null>(null);

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    return () => {
      if (recaptchaRef.current) {
        try {
          recaptchaRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaRef.current = null;
      }
    };
  }, []);

  // Poll QR session status when active
  useEffect(() => {
    if (method !== 'qr' || !qrSessionId || !qrSecret) return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/qr/status/${encodeURIComponent(qrSessionId)}`, {
          headers: { 'x-qr-secret': qrSecret },
        });
        if (!res.ok) {
          if (res.status === 404 && !cancelled) {
            setQrStatusText('QR session expired. Generate a new QR code.');
            setQrSessionId(null);
          }
          return;
        }
        const data = (await res.json()) as {
          status: string;
          approvedByUid?: string;
          approvedByEmail?: string;
          customToken?: string | null;
          requiresServiceAccountForCustomToken?: boolean;
        };
        if (cancelled) return;
        if (data.status === 'approved') {
          window.clearInterval(timer);
          if (data.customToken && auth) {
            setQrStatusText('QR approved. Signing into Firebase session...');
            await signInWithCustomToken(auth, data.customToken);
          } else {
            setQrStatusText(
              `QR approved by ${data.approvedByEmail || data.approvedByUid}. To complete cross-device sign-in automatically, set FIREBASE_SERVICE_ACCOUNT_JSON in server secrets so Custom Tokens can be minted.`
            );
          }
        }
      } catch {
        // Keep polling on transient network issue
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [method, qrSessionId, qrSecret]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError || !auth) {
      setError('Firebase not configured, please add config');
      return;
    }
    if (!emailInput.trim() || !password) {
      setError('Enter your Socializor email (or Gmail) and password.');
      return;
    }

    const { firebaseEmail, usedDomainMapping } = resolveLoginEmail(emailInput);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, firebaseEmail, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setError(
        usedDomainMapping
          ? `${msg} (Tried mapped Gmail ${firebaseEmail}. You can also enter your original Gmail directly.)`
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError(null);
    setInfoMsg(null);
    if (!auth) {
      setError('Firebase not configured, please add config');
      return;
    }
    if (!emailInput.trim()) {
      setError('Enter your email address above first to receive a password reset link.');
      return;
    }
    const { firebaseEmail } = resolveLoginEmail(emailInput);
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, firebaseEmail);
      setInfoMsg(`Password reset email sent to ${firebaseEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError || !auth) {
      setError('Firebase not configured, please add config');
      return;
    }
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError || !auth) {
      setError('Firebase not configured, please add config');
      return;
    }
    const cleanPhone = phoneInput.trim();
    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      setError('Enter a valid E.164 phone number (e.g. +8801712345678).');
      return;
    }
    setLoading(true);
    try {
      auth.useDeviceLanguage();
      if (recaptchaRef.current) {
        try {
          recaptchaRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaRef.current = null;
      }
      const container = document.getElementById('login-recaptcha-container');
      if (container) container.innerHTML = '';
      const verifier = new RecaptchaVerifier(auth, 'login-recaptcha-container', {
        size: 'normal',
      });
      recaptchaRef.current = verifier;
      const res = await signInWithPhoneNumber(auth, cleanPhone, verifier);
      setConfirmationResult(res);
      setInfoMsg(`Verification code sent to ${cleanPhone}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send SMS OTP.';
      if (msg.toLowerCase().includes('region')) {
        setError(
          `${msg} — Enable your country/region under Firebase Console -> Authentication -> Settings -> SMS region policy.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (!confirmationResult) {
      setError('Request an OTP code first.');
      return;
    }
    setLoading(true);
    try {
      await confirmationResult.confirm(otpInput.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendWhatsAppOtp = async () => {
    setError(null);
    setInfoMsg(null);
    const cleanPhone = phoneInput.trim();
    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      setError('Enter a valid E.164 phone number (e.g. +8801643421957).');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: cleanPhone }),
      });
      const data = (await res.json()) as { sent?: boolean; messageId?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send WhatsApp OTP.');
      }
      setWhatsappOtpSent(true);
      setInfoMsg(
        `WhatsApp OTP sent to ${cleanPhone} via Meta Cloud API${data.messageId ? ` (Message ID: ${data.messageId})` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send WhatsApp OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyWhatsAppOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (!whatsappOtpSent) {
      setError('Send a WhatsApp OTP first.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: phoneInput.trim(),
          otp: otpInput.trim(),
        }),
      });
      const data = (await res.json()) as { verified?: boolean; phone?: string; error?: string };
      if (!res.ok || !data.verified) {
        throw new Error(data.error || 'WhatsApp OTP verification failed.');
      }
      const verifiedNum = data.phone || phoneInput.trim();
      setVerifiedWhatsappPhone(verifiedNum);
      setInfoMsg(
        `WhatsApp number ${verifiedNum} is verified! Continue with your Email & Password (or Google) to sign in, or create a new account using this verified number.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WhatsApp OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeySignIn = async () => {
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError) {
      setError('Firebase not configured, please add config');
      return;
    }
    if (!isWebAuthnSupported()) {
      setError('WebAuthn / Passkeys are not supported in this browser or security context.');
      return;
    }
    setLoading(true);
    try {
      const assertion = await authenticateWithPasskey();
      setInfoMsg(
        `WebAuthn credential verified by authenticator (Credential ID: ${assertion.credentialId.slice(0, 18)}...). Passwordless Firebase session exchange requires FIREBASE_SERVICE_ACCOUNT_JSON on the server; sign in with Google, Email, or Phone if not yet configured.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateQr = async () => {
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/qr/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceLabel: navigator.userAgent.slice(0, 60),
        }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error || 'Failed to create QR session.');
      }
      const data = (await res.json()) as {
        sessionId: string;
        readSecret: string;
        expiresAtMs: number;
      };
      const approveUrl = `${window.location.origin}/?qr_approve=${encodeURIComponent(data.sessionId)}`;
      const qrImg = await QRCode.toDataURL(approveUrl, {
        width: 220,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrSessionId(data.sessionId);
      setQrSecret(data.readSecret);
      setQrApproveUrl(approveUrl);
      setQrDataUrl(qrImg);
      setQrStatusText('Waiting for approval from a signed-in Socializor session...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate QR login code.');
    } finally {
      setLoading(false);
    }
  };

  const handleBluetoothScan = async () => {
    setError(null);
    setInfoMsg(null);
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (options: {
          acceptAllDevices?: boolean;
          optionalServices?: string[];
        }) => Promise<{
          id: string;
          name?: string;
          gatt?: {
            connected: boolean;
            connect: () => Promise<{ connected: boolean }>;
          };
        }>;
      };
    };

    if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== 'function') {
      setError(
        'Web Bluetooth API is not supported in this browser or context (requires Chromium-based browser over HTTPS).'
      );
      return;
    }

    setLoading(true);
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
      setBluetoothDevice({
        id: device.id,
        name: device.name || 'Unnamed Bluetooth Device',
        gattConnected,
      });
      setInfoMsg(
        `Detected Bluetooth device "${device.name || device.id}". Sign in above to bind this trusted hardware device to your Socializor profile.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bluetooth scan cancelled or failed.');
    } finally {
      setLoading(false);
    }
  };

  const tabs: { id: LoginMethod; label: string; icon: React.ReactNode }[] = [
    { id: 'password', label: 'Email', icon: <Mail className="w-3.5 h-3.5" /> },
    { id: 'phone', label: 'Phone OTP', icon: <Phone className="w-3.5 h-3.5" /> },
    { id: 'passkey', label: 'Passkey', icon: <Fingerprint className="w-3.5 h-3.5" /> },
    { id: 'qr', label: 'QR Code', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'bluetooth', label: 'Bluetooth', icon: <Bluetooth className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
      <div className="mb-6">
        <p className="text-xs font-medium text-blue-600 mb-1">account.socializor.xyz</p>
        <h2 className="font-display text-2xl font-bold text-slate-900">Sign in to Socializor</h2>
        <p className="text-sm text-slate-500 mt-1">
          One authenticated identity for GEN Z VID, Daily, Banglabook, Cloud, Store, and PMB SIAM Official.
        </p>
      </div>

      {firebaseConfigError && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{firebaseConfigError}</span>
        </div>
      )}

      {/* Primary Google Sign-In */}
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading || Boolean(firebaseConfigError)}
        className="w-full py-2.5 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 inline-flex items-center justify-center gap-2.5 transition-colors"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
          />
        </svg>
        Continue with Google
      </button>

      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-white px-3 text-slate-400">or choose sign-in method</span>
        </div>
      </div>

      {/* Method Selector */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg mb-5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setMethod(tab.id);
              setError(null);
              setInfoMsg(null);
            }}
            className={`flex-1 min-w-[84px] py-2 px-2.5 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              method === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {infoMsg && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>{infoMsg}</span>
        </div>
      )}

      {/* a) Socializor Email + Password */}
      {method === 'password' && (
        <form onSubmit={handlePasswordLogin} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              Socializor Email or Gmail
            </label>
            <input
              id="login-email"
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="name@socializor.xyz or name@gmail.com"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <button
                type="button"
                onClick={handlePasswordReset}
                className="text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                Forgot password?
              </button>
            </div>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || Boolean(firebaseConfigError)}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Sign in with Email
          </button>
        </form>
      )}

      {/* c) Phone + OTP (WhatsApp Cloud API or Firebase SMS) */}
      {method === 'phone' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setPhoneChannel('whatsapp');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors ${
                phoneChannel === 'whatsapp'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              WhatsApp OTP (Meta Cloud API)
            </button>
            <button
              type="button"
              onClick={() => {
                setPhoneChannel('sms');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors ${
                phoneChannel === 'sms'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Firebase SMS OTP
            </button>
          </div>

          <div>
            <label htmlFor="login-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
              Phone number (E.164 format)
            </label>
            <div className="flex gap-2">
              <input
                id="login-phone"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+8801643421957"
                className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={phoneChannel === 'whatsapp' ? handleSendWhatsAppOtp : handleSendPhoneOtp}
                disabled={loading || (phoneChannel === 'sms' && Boolean(firebaseConfigError))}
                className="px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {phoneChannel === 'whatsapp' ? 'Send WhatsApp OTP' : 'Send SMS OTP'}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              {phoneChannel === 'whatsapp'
                ? 'Dynamic recipient: works with whichever 5 numbers are active in your Meta Test Recipient list.'
                : 'Uses Firebase Phone Auth SMS (requires SMS region enabled in Firebase Console).'}
            </p>
          </div>

          {phoneChannel === 'sms' && <div id="login-recaptcha-container" className="min-h-[1px]" />}

          {((phoneChannel === 'whatsapp' && whatsappOtpSent) ||
            (phoneChannel === 'sms' && confirmationResult)) && (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <label htmlFor="login-otp" className="block text-sm font-medium text-slate-700">
                6-digit {phoneChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'} verification code
              </label>
              <div className="flex gap-2">
                <input
                  id="login-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={phoneChannel === 'whatsapp' ? handleVerifyWhatsAppOtp : handleVerifyPhoneOtp}
                  disabled={loading}
                  className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {phoneChannel === 'whatsapp' ? 'Verify WhatsApp OTP' : 'Verify & Sign in'}
                </button>
              </div>
            </div>
          )}

          {phoneChannel === 'whatsapp' && verifiedWhatsappPhone && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMethod('password');
                  setError(null);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Sign in with Email &amp; Password
              </button>
              <button
                type="button"
                onClick={() => onSwitchToSignup(verifiedWhatsappPhone)}
                className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                Create Account with {verifiedWhatsappPhone}
              </button>
            </div>
          )}
        </div>
      )}

      {/* d) Passkey / WebAuthn */}
      {method === 'passkey' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            <p className="font-medium text-slate-900 mb-1">WebAuthn Biometric & Hardware Passkeys</p>
            <p>
              Authenticates directly via <code className="font-mono text-xs">navigator.credentials.get</code> using
              Touch ID, Face ID, Windows Hello, or a FIDO2 security key.
            </p>
          </div>
          <button
            type="button"
            onClick={handlePasskeySignIn}
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            Authenticate with Passkey
          </button>
        </div>
      )}

      {/* e) QR Code Sign-In */}
      {method === 'qr' && (
        <div className="space-y-4">
          {!qrDataUrl ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Generate a unique one-time QR session token. Scan it from another device already signed into
                Socializor Account to approve sign-in here.
              </p>
              <button
                type="button"
                onClick={handleGenerateQr}
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                Generate QR Login Code
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center space-y-3">
              <img
                src={qrDataUrl}
                alt="Socializor QR sign-in code"
                className="w-52 h-52 border border-slate-200 rounded-xl p-2 bg-white"
              />
              <p className="text-xs font-mono text-slate-500">Session ID: {qrSessionId}</p>
              <p className="text-sm text-slate-700">{qrStatusText}</p>
              {qrApproveUrl && (
                <p className="text-xs text-slate-500 break-all max-w-md font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  {qrApproveUrl}
                </p>
              )}
              <button
                type="button"
                onClick={handleGenerateQr}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Regenerate QR Code
              </button>
            </div>
          )}
        </div>
      )}

      {/* f) Web Bluetooth Device Connect */}
      {method === 'bluetooth' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            <p className="font-medium text-slate-900 mb-1">Web Bluetooth Trusted Device Scan</p>
            <p>
              Uses <code className="font-mono text-xs">navigator.bluetooth.requestDevice</code> to discover nearby
              Bluetooth Low Energy hardware keys or trusted devices.
            </p>
          </div>
          <button
            type="button"
            onClick={handleBluetoothScan}
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bluetooth className="w-4 h-4" />}
            Scan Nearby Bluetooth Devices
          </button>
          {bluetoothDevice && (
            <div className="rounded-xl border border-slate-200 p-4 text-sm space-y-1">
              <p className="font-medium text-slate-900">{bluetoothDevice.name}</p>
              <p className="text-xs font-mono text-slate-500">ID: {bluetoothDevice.id}</p>
              <p className="text-xs text-slate-600">
                GATT status: {bluetoothDevice.gattConnected ? 'Connected' : 'Discovered (GATT idle)'}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="mt-7 pt-5 border-t border-slate-200 flex items-center justify-between text-sm">
        <span className="text-slate-500">New to Socializor?</span>
        <button
          type="button"
          onClick={() => onSwitchToSignup()}
          className="font-semibold text-blue-600 hover:text-blue-700"
        >
          Create account
        </button>
      </div>
    </div>
  );
};
