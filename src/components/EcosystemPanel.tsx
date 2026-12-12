import React, { useCallback, useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  OperationType,
  db,
  handleFirestoreError,
} from '../lib/firebase';
import {
  ECOSYSTEM_PLATFORMS,
  decodeJwt,
  getSSOToken,
  requestCustomSSOToken,
} from '../lib/sso';
import { isSafeHttpUrl } from '../lib/domain';
import type { DecodedJwt, EcosystemPlatform, LinkedAppRecord } from '../types/account';

interface EcosystemPanelProps {
  uid: string;
  linkedApps: LinkedAppRecord[];
}

export const EcosystemPanel: React.FC<EcosystemPanelProps> = ({ uid, linkedApps }) => {
  const [ssoToken, setSsoToken] = useState<string>('');
  const [decoded, setDecoded] = useState<DecodedJwt | null>(null);
  const [loadingToken, setLoadingToken] = useState(false);
  const [verifyingServer, setVerifyingServer] = useState(false);
  const [serverVerifyResult, setServerVerifyResult] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);
  const [customTokenResult, setCustomTokenResult] = useState<{
    customToken?: string;
    error?: string;
  } | null>(null);
  const [mintingCustom, setMintingCustom] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshIdToken = useCallback(async (force = false) => {
    setLoadingToken(true);
    setError(null);
    try {
      const token = await getSSOToken(force);
      setSsoToken(token);
      setDecoded(decodeJwt(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to retrieve Firebase ID Token.');
    } finally {
      setLoadingToken(false);
    }
  }, []);

  useEffect(() => {
    refreshIdToken(false);
  }, [refreshIdToken]);

  const handleLaunchPlatform = async (platform: EcosystemPlatform) => {
    if (!db) return;
    setError(null);
    try {
      const freshToken = await getSSOToken(false);
      setSsoToken(freshToken);
      setDecoded(decodeJwt(freshToken));

      const appPath = `users/${uid}/linked_apps/${platform.id}`;
      const existing = linkedApps.find((a) => a.appId === platform.id);
      try {
        if (existing) {
          await updateDoc(doc(db, 'users', uid, 'linked_apps', platform.id), {
            appName: platform.name,
            appUrl: platform.url,
            lastAuthorizedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'users', uid, 'linked_apps', platform.id), {
            uid,
            appId: platform.id,
            appName: platform.name,
            appUrl: platform.url,
            lastAuthorizedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        }
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, appPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize platform launch.');
    }
  };

  const handleRevokeApp = async (appId: string) => {
    if (!db) return;
    const appPath = `users/${uid}/linked_apps/${appId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'linked_apps', appId));
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.DELETE, appPath);
    }
  };

  const handleVerifyOnServer = async () => {
    if (!ssoToken) return;
    setVerifyingServer(true);
    setServerVerifyResult(null);
    try {
      const res = await fetch('/api/sso/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: ssoToken }),
      });
      const data = (await res.json()) as {
        valid?: boolean;
        claims?: { sub?: string; email?: string; exp?: number };
        error?: string;
      };
      if (res.ok && data.valid) {
        setServerVerifyResult({
          valid: true,
          message: `Cryptographic RS256 signature verified on server for UID ${data.claims?.sub}`,
        });
      } else {
        setServerVerifyResult({
          valid: false,
          message: data.error || 'Token verification failed.',
        });
      }
    } catch (err) {
      setServerVerifyResult({
        valid: false,
        message: err instanceof Error ? err.message : 'Server verification failed.',
      });
    } finally {
      setVerifyingServer(false);
    }
  };

  const handleRequestCustomToken = async () => {
    setMintingCustom(true);
    setCustomTokenResult(null);
    try {
      const res = await requestCustomSSOToken();
      setCustomTokenResult(res);
    } catch (err) {
      setCustomTokenResult({
        error: err instanceof Error ? err.message : 'Failed to request custom token.',
      });
    } finally {
      setMintingCustom(false);
    }
  };

  const handleCopyToken = async () => {
    if (!ssoToken) return;
    await navigator.clipboard.writeText(ssoToken);
    setCopiedToken(true);
    window.setTimeout(() => setCopiedToken(false), 2000);
  };

  const expIso = decoded?.payload.exp
    ? new Date(decoded.payload.exp * 1000).toLocaleString()
    : 'Unavailable';
  const iatIso = decoded?.payload.iat
    ? new Date(decoded.payload.iat * 1000).toLocaleString()
    : 'Unavailable';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Socializor SSO Ecosystem &amp; Linked Apps
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Launch any of the 6 Socializor platforms with your live signed Firebase ID Token via{' '}
            <code className="font-mono text-xs text-slate-800">?token=...</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refreshIdToken(true)}
          disabled={loadingToken}
          className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          {loadingToken ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Refresh SSO Token
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* 6 Ecosystem Platforms */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {ECOSYSTEM_PLATFORMS.map((platform) => {
          const linked = linkedApps.find((a) => a.appId === platform.id);
          const launchHref =
            ssoToken && isSafeHttpUrl(platform.url)
              ? `${platform.url}?token=${encodeURIComponent(ssoToken)}`
              : platform.url;

          return (
            <div
              key={platform.id}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-2">
                  <span>{platform.category}</span>
                  {linked ? (
                    <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Connected
                    </span>
                  ) : (
                    <span>Not launched yet</span>
                  )}
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900">{platform.name}</h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{platform.domain}</p>
                <p className="text-sm text-slate-600 mt-2.5 leading-relaxed">
                  {platform.description}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <a
                  href={launchHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleLaunchPlatform(platform)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  Open with SSO
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                {linked && (
                  <button
                    type="button"
                    onClick={() => handleRevokeApp(platform.id)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Real SSO Token Inspection Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900">
              SSO Token Inspection
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Decoded directly from <code className="font-mono">getSSOToken()</code> (real Firebase
              Auth RS256 ID Token)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyToken}
              disabled={!ssoToken}
              className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedToken ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copied JWT
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy ID Token
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleVerifyOnServer}
              disabled={!ssoToken || verifyingServer}
              className="px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {verifyingServer ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              Verify Signature
            </button>
            <button
              type="button"
              onClick={handleRequestCustomToken}
              disabled={!ssoToken || mintingCustom}
              className="px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {mintingCustom ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              Inspect Custom Token
            </button>
          </div>
        </div>

        {serverVerifyResult && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
              serverVerifyResult.valid
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {serverVerifyResult.valid ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            )}
            <span>{serverVerifyResult.message}</span>
          </div>
        )}

        {customTokenResult && (
          <div
            className={`rounded-xl border p-3.5 text-xs ${
              customTokenResult.customToken
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {customTokenResult.customToken ? (
              <div className="space-y-1">
                <p className="font-semibold">Server-minted Firebase Custom Token (1h TTL):</p>
                <p className="font-mono break-all">{customTokenResult.customToken}</p>
              </div>
            ) : (
              <p>{customTokenResult.error}</p>
            )}
          </div>
        )}

        {decoded && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 border-t border-slate-200 pt-4 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">User UID (sub)</span>
              <span className="font-mono text-xs text-slate-900 break-all">
                {decoded.payload.sub || decoded.payload.user_id || 'N/A'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Authenticated Email / Phone</span>
              <span className="font-mono text-xs text-slate-900 break-all">
                {decoded.payload.email || decoded.payload.phone_number || 'N/A'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Sign-in Provider</span>
              <span className="font-mono text-xs text-slate-900">
                {decoded.payload.firebase?.sign_in_provider || 'N/A'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Issued At (iat)</span>
              <span className="font-mono text-xs text-slate-900 tabular-nums">{iatIso}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Expires At (exp)</span>
              <span className="font-mono text-xs text-slate-900 tabular-nums">{expIso}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Audience (aud)</span>
              <span className="font-mono text-xs text-slate-900">{decoded.payload.aud}</span>
            </div>
          </div>
        )}

        <div>
          <span className="text-xs text-slate-500 block mb-1.5">Raw Signed JWT</span>
          <pre className="text-[11px] font-mono bg-slate-950 text-slate-200 rounded-xl p-3.5 overflow-x-auto break-all whitespace-pre-wrap max-h-40">
            {ssoToken || 'Loading live Firebase token...'}
          </pre>
        </div>
      </div>
    </div>
  );
};
