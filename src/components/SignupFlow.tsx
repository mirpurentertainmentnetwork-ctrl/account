import React, { useEffect, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  linkWithCredential,
  sendEmailVerification,
  signInWithPhoneNumber,
  updateProfile,
  type ConfirmationResult,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import {
  OperationType,
  activeFirebaseProjectId,
  auth,
  db,
  firebaseConfigError,
  handleFirestoreError,
} from '../lib/firebase';
import { generateDomainEmail } from '../lib/domain';

interface SignupFlowProps {
  preVerifiedPhone?: string;
  onSwitchToLogin: () => void;
  onSignupComplete: () => void;
}

const STEPS = [
  'Name',
  'Gmail & Password',
  'Details',
  'Phone OTP',
  'Create Account',
];

export const SignupFlow: React.FC<SignupFlowProps> = ({
  preVerifiedPhone,
  onSwitchToLogin,
  onSignupComplete,
}) => {
  const [step, setStep] = useState<number>(1);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [originalGmail, setOriginalGmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [birthday, setBirthday] = useState('');
  const [gender, setGender] = useState('Prefer not to say');
  const [phoneNumber, setPhoneNumber] = useState(preVerifiedPhone || '');
  const [otpCode, setOtpCode] = useState('');

  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [phoneVerifiedUid, setPhoneVerifiedUid] = useState<string | null>(null);
  const [whatsappVerifiedPhone, setWhatsappVerifiedPhone] = useState<string | null>(
    preVerifiedPhone || null
  );
  const [otpChannel, setOtpChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
  const [whatsappOtpSent, setWhatsappOtpSent] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState<string>(preVerifiedPhone || '');
  const [smsRegionBlocked, setSmsRegionBlocked] = useState(false);
  const [emailVerificationFallback, setEmailVerificationFallback] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    return () => {
      if (recaptchaRef.current) {
        try {
          recaptchaRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        recaptchaRef.current = null;
      }
    };
  }, []);

  const previewDomainEmail = originalGmail.trim()
    ? generateDomainEmail(originalGmail)
    : 'yourname@socializor.xyz';

  const validateStep = (): boolean => {
    setError(null);
    if (step === 1) {
      if (!firstName.trim() || !lastName.trim()) {
        setError('Please enter both your first name and last name.');
        return false;
      }
    } else if (step === 2) {
      const emailTrim = originalGmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
        setError('Enter a valid real email address (e.g. yourname@gmail.com).');
        return false;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return false;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return false;
      }
    } else if (step === 3) {
      if (!birthday) {
        setError('Please select your date of birth.');
        return false;
      }
    } else if (step === 4) {
      if (!phoneVerifiedUid && !whatsappVerifiedPhone && !emailVerificationFallback) {
        setError('Complete WhatsApp OTP or Firebase Phone OTP verification before continuing.');
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep()) {
      setStep((s) => Math.min(5, s + 1));
    }
  };

  const handleBack = () => {
    setError(null);
    setInfoMsg(null);
    setStep((s) => Math.max(1, s - 1));
  };

  const handleSendOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError || !auth) {
      setError('Firebase not configured, please add config');
      return;
    }
    const cleanPhone = phoneNumber.trim();
    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      setError('Enter phone number in E.164 international format (e.g. +8801712345678 or +14155552671).');
      return;
    }

    setSendingOtp(true);
    setSmsRegionBlocked(false);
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
      const container = document.getElementById('signup-recaptcha-container');
      if (container) container.innerHTML = '';

      const verifier = new RecaptchaVerifier(auth, 'signup-recaptcha-container', {
        size: 'normal',
      });
      recaptchaRef.current = verifier;
      const result = await signInWithPhoneNumber(auth, cleanPhone, verifier);
      setConfirmationResult(result);
      setEmailVerificationFallback(false);
      setInfoMsg(`Verification SMS sent to ${cleanPhone} via Firebase Phone Auth.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('region')) {
        setSmsRegionBlocked(true);
        setError(
          `Firebase blocked SMS to this country/region (${msg}). Open Firebase Console -> Authentication -> Settings -> SMS region policy to allow your country code.`
        );
      } else if (msg.includes('operation-not-allowed') || msg.includes('configuration-not-found')) {
        setSmsRegionBlocked(true);
        setError(
          `${msg} — Enable Phone authentication in Firebase Console -> Authentication -> Sign-in method.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (!confirmationResult) {
      setError('Request an SMS verification code first.');
      return;
    }
    if (!otpCode.trim() || otpCode.trim().length < 6) {
      setError('Enter the 6-digit SMS code sent to your phone.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const cred = await confirmationResult.confirm(otpCode.trim());
      setPhoneVerifiedUid(cred.user.uid);
      setVerifiedPhone(cred.user.phoneNumber || phoneNumber.trim());
      setInfoMsg('Phone number verified with Firebase Phone Auth.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP code.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSendWhatsAppOtp = async () => {
    setError(null);
    setInfoMsg(null);
    const cleanPhone = phoneNumber.trim();
    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      setError('Enter phone number in E.164 international format (e.g. +8801643421957).');
      return;
    }
    setSendingOtp(true);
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
      setEmailVerificationFallback(false);
      setInfoMsg(
        `WhatsApp OTP sent to ${cleanPhone} via Meta Cloud API${data.messageId ? ` (Message ID: ${data.messageId})` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send WhatsApp OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyWhatsAppOtp = async () => {
    setError(null);
    setInfoMsg(null);
    if (!whatsappOtpSent) {
      setError('Send a WhatsApp OTP first.');
      return;
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Enter the 6-digit OTP sent to your WhatsApp.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await fetch('/api/whatsapp/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: phoneNumber.trim(),
          otp: otpCode.trim(),
        }),
      });
      const data = (await res.json()) as { verified?: boolean; phone?: string; error?: string };
      if (!res.ok || !data.verified) {
        throw new Error(data.error || 'Invalid WhatsApp OTP.');
      }
      const confirmedPhone = data.phone || phoneNumber.trim();
      setWhatsappVerifiedPhone(confirmedPhone);
      setVerifiedPhone(confirmedPhone);
      setInfoMsg(`WhatsApp number ${confirmedPhone} verified.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WhatsApp OTP verification failed.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleCreateAccount = async () => {
    setError(null);
    setInfoMsg(null);
    if (firebaseConfigError || !auth || !db) {
      setError('Firebase not configured, please add config');
      return;
    }

    const emailTrim = originalGmail.trim().toLowerCase();
    const displayName = `${firstName.trim()} ${lastName.trim()}`.trim();
    const domainEmail = generateDomainEmail(emailTrim);

    setCreatingAccount(true);
    try {
      let activeUser = auth.currentUser;

      if (phoneVerifiedUid && activeUser) {
        const emailCred = EmailAuthProvider.credential(emailTrim, password);
        try {
          await linkWithCredential(activeUser, emailCred);
        } catch (linkErr) {
          const msg = linkErr instanceof Error ? linkErr.message : String(linkErr);
          if (!msg.includes('provider-already-linked')) {
            throw linkErr;
          }
        }
      } else if (whatsappVerifiedPhone || emailVerificationFallback) {
        const cred = await createUserWithEmailAndPassword(auth, emailTrim, password);
        activeUser = cred.user;
      } else {
        setError('Phone verification session expired. Please return to Step 4 and verify your phone.');
        setCreatingAccount(false);
        return;
      }

      await updateProfile(activeUser, { displayName });
      sendEmailVerification(activeUser).catch(() => {
        // Non-blocking verification email trigger
      });

      const isPhoneVerified = Boolean(phoneVerifiedUid || whatsappVerifiedPhone);
      const userPath = `users/${activeUser.uid}`;
      try {
        await setDoc(doc(db, 'users', activeUser.uid), {
          uid: activeUser.uid,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          displayName,
          original_gmail: emailTrim,
          domain_email: domainEmail,
          birthday,
          gender,
          phoneNumber: isPhoneVerified
            ? verifiedPhone || whatsappVerifiedPhone || phoneNumber.trim()
            : phoneNumber.trim(),
          photoURL: activeUser.photoURL || '',
          emailForwardingEnabled: true,
          recoveryEmail: emailTrim,
          preferredCurrency: 'USD',
          twoFactorPhoneEnabled: isPhoneVerified,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, userPath);
      }

      onSignupComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Socializor account.');
    } finally {
      setCreatingAccount(false);
    }
  };

  return (
    <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
      <div className="mb-6">
        <p className="text-xs font-medium text-blue-600 mb-1">
          Step {step} of {STEPS.length} · {STEPS[step - 1]}
        </p>
        <h2 className="font-display text-2xl font-bold text-slate-900">
          Create your Socializor Account
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Includes your <span className="font-mono text-slate-700">@socializor.xyz</span> identity across all 6 platforms.
        </p>

        {/* Step progress bar */}
        <div className="grid grid-cols-5 gap-2 mt-5" aria-label="Signup progress">
          {STEPS.map((label, idx) => {
            const stepNum = idx + 1;
            const active = stepNum === step;
            const completed = stepNum < step || (stepNum === 4 && Boolean(phoneVerifiedUid));
            return (
              <div key={label} className="space-y-1.5">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    completed ? 'bg-emerald-600' : active ? 'bg-blue-600' : 'bg-slate-200'
                  }`}
                />
                <p
                  className={`text-[11px] truncate ${
                    active ? 'text-slate-900 font-medium' : 'text-slate-400'
                  }`}
                >
                  {label}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {firebaseConfigError && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{firebaseConfigError}</span>
        </div>
      )}

      {error && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {infoMsg && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>{infoMsg}</span>
        </div>
      )}

      {/* Step 1: First & Last Name */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="signup-first-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                First name
              </label>
              <input
                id="signup-first-name"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Enter first name"
                maxLength={80}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="signup-last-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Last name
              </label>
              <input
                id="signup-last-name"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Enter last name"
                maxLength={80}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Real Gmail + Password */}
      {step === 2 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="signup-gmail" className="block text-sm font-medium text-slate-700 mb-1.5">
              Your real Gmail address
            </label>
            <input
              id="signup-gmail"
              type="email"
              value={originalGmail}
              onChange={(e) => setOriginalGmail(e.target.value)}
              placeholder="you@gmail.com"
              maxLength={254}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                Generated Socializor address:{' '}
                <strong className="font-mono text-slate-900">{previewDomainEmail}</strong>
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Password (minimum 8 characters)
            </label>
            <div className="relative">
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="signup-confirm-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Confirm password
            </label>
            <input
              id="signup-confirm-password"
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>
        </div>
      )}

      {/* Step 3: Birthday & Gender */}
      {step === 3 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="signup-birthday" className="block text-sm font-medium text-slate-700 mb-1.5">
              Birthday
            </label>
            <input
              id="signup-birthday"
              type="date"
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>
          <div>
            <label htmlFor="signup-gender" className="block text-sm font-medium text-slate-700 mb-1.5">
              Gender
            </label>
            <select
              id="signup-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            >
              <option value="Prefer not to say">Prefer not to say</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Non-binary">Non-binary</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      )}

      {/* Step 4: WhatsApp Cloud API OTP or Firebase SMS OTP */}
      {step === 4 && (
        <div className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setOtpChannel('whatsapp');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors ${
                otpChannel === 'whatsapp'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              WhatsApp OTP (Meta Cloud API)
            </button>
            <button
              type="button"
              onClick={() => {
                setOtpChannel('sms');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors ${
                otpChannel === 'sms'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Firebase SMS OTP
            </button>
          </div>

          <div>
            <label htmlFor="signup-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
              Phone number (with country code)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="signup-phone"
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  disabled={Boolean(phoneVerifiedUid || whatsappVerifiedPhone)}
                  placeholder="+8801643421957"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-50"
                />
              </div>
              <button
                type="button"
                onClick={otpChannel === 'whatsapp' ? handleSendWhatsAppOtp : handleSendOtp}
                disabled={sendingOtp || Boolean(phoneVerifiedUid || whatsappVerifiedPhone)}
                className="px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 inline-flex items-center gap-2"
              >
                {sendingOtp && <Loader2 className="w-4 h-4 animate-spin" />}
                {otpChannel === 'whatsapp'
                  ? whatsappOtpSent
                    ? 'Resend WhatsApp'
                    : 'Send WhatsApp OTP'
                  : confirmationResult
                    ? 'Resend OTP'
                    : 'Send SMS OTP'}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              {otpChannel === 'whatsapp'
                ? 'Sends "Your OTP is {OTP}" dynamically to any number in your Meta Dashboard Test Recipient list.'
                : 'Uses real Firebase Phone Authentication SMS verification. Complete the reCAPTCHA below when prompted.'}
            </p>
          </div>

          {otpChannel === 'sms' && <div id="signup-recaptcha-container" className="min-h-[1px]" />}

          {((otpChannel === 'whatsapp' && whatsappOtpSent && !whatsappVerifiedPhone) ||
            (otpChannel === 'sms' && confirmationResult && !phoneVerifiedUid)) && (
            <div className="pt-2 border-t border-slate-200 space-y-3">
              <label htmlFor="signup-otp" className="block text-sm font-medium text-slate-700">
                Enter 6-digit {otpChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'} verification code
              </label>
              <div className="flex gap-2">
                <input
                  id="signup-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="6-digit code"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={otpChannel === 'whatsapp' ? handleVerifyWhatsAppOtp : handleVerifyOtp}
                  disabled={verifyingOtp}
                  className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 inline-flex items-center gap-2"
                >
                  {verifyingOtp && <Loader2 className="w-4 h-4 animate-spin" />}
                  Verify Code
                </button>
              </div>
            </div>
          )}

          {(phoneVerifiedUid || whatsappVerifiedPhone) && (
            <div className="flex items-center gap-2.5 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Verified phone ({whatsappVerifiedPhone ? 'WhatsApp' : 'Firebase SMS'}):{' '}
                <strong className="font-mono">{verifiedPhone || whatsappVerifiedPhone}</strong>
              </span>
            </div>
          )}

          {smsRegionBlocked && !phoneVerifiedUid && !whatsappVerifiedPhone && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3 text-xs text-amber-900">
              <p className="font-semibold text-sm">Enable SMS Region in Firebase Console</p>
              <p>
                Firebase blocks SMS delivery to regions not allowlisted in your project&apos;s{' '}
                <strong>SMS region policy</strong> (or switch to{' '}
                <strong>WhatsApp OTP (Meta Cloud API)</strong> above).
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {activeFirebaseProjectId && (
                  <a
                    href={`https://console.firebase.google.com/project/${activeFirebaseProjectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1.5"
                  >
                    Open Firebase SMS Region Policy
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEmailVerificationFallback(true);
                    setError(null);
                    setStep(5);
                  }}
                  className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  Continue with Email Verification Instead (Phone Unverified)
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 5: Review & Create Account */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 text-sm">
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-slate-500">Full name</span>
              <span className="font-medium text-slate-900">
                {firstName.trim()} {lastName.trim()}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-slate-500">Original Gmail</span>
              <span className="font-mono text-slate-900 truncate">{originalGmail.trim().toLowerCase()}</span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-slate-500">Socializor domain email</span>
              <span className="font-mono font-semibold text-blue-700 truncate">{previewDomainEmail}</span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-slate-500">Birthday / Gender</span>
              <span className="text-slate-900 tabular-nums">
                {birthday} · {gender}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-slate-500">Phone status</span>
              {phoneVerifiedUid || whatsappVerifiedPhone ? (
                <span className="font-mono text-emerald-700 inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  {verifiedPhone || whatsappVerifiedPhone} (Verified)
                </span>
              ) : (
                <span className="font-mono text-amber-700">
                  {phoneNumber.trim() || 'Not provided'} (Unverified · Email verification link will be sent)
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCreateAccount}
            disabled={creatingAccount || Boolean(firebaseConfigError)}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {creatingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
            Create Account
          </button>
        </div>
      )}

      {/* Navigation Footer */}
      <div className="mt-8 pt-5 border-t border-slate-200 flex items-center justify-between gap-4">
        {step > 1 ? (
          <button
            type="button"
            onClick={handleBack}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        ) : (
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            Sign in instead
          </button>
        )}

        {step < 5 && (
          <button
            type="button"
            onClick={handleNext}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            Next
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
