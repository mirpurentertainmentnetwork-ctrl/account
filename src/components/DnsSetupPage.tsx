import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Globe,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { getRequiredDnsRecords, SOCIALIZOR_DOMAIN } from '../lib/domain';
import { activeFirebaseProjectId, activeFirestoreDatabaseId } from '../lib/firebase';
import type { DnsCheckResponse } from '../types/account';
import workerCode from '../../worker.js?raw';

export const DnsSetupPage: React.FC = () => {
  const records = getRequiredDnsRecords();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [dnsCheck, setDnsCheck] = useState<DnsCheckResponse | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      setCheckError('Clipboard access was denied by the browser.');
    }
  };

  const handleLiveDnsCheck = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetch('/api/dns/check');
      if (!res.ok) {
        throw new Error(`DNS check endpoint returned ${res.status}`);
      }
      const data = (await res.json()) as DnsCheckResponse;
      setDnsCheck(data);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Live DNS query failed.');
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadWorker = () => {
    const blob = new Blob([workerCode], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'worker.js';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            DNS &amp; Cloudflare Email Routing
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Add these records in Cloudflare DNS for{' '}
            <span className="font-mono text-slate-900">{SOCIALIZOR_DOMAIN}</span> to activate email
            forwarding and custom domain SSO.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLiveDnsCheck}
          disabled={checking}
          className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          {checking ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Check Live DNS
        </button>
      </div>

      {checkError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{checkError}</span>
        </div>
      )}

      {dnsCheck && (
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-slate-400" />
          <span className="tabular-nums">
            Last live DNS lookup against 1.1.1.1 / 8.8.8.8 at{' '}
            {new Date(dnsCheck.checkedAt).toLocaleTimeString()}
          </span>
        </div>
      )}

      {/* Required DNS Records Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Required DNS Records for {SOCIALIZOR_DOMAIN}
          </h3>
          <span className="text-xs text-slate-500">Status reflects real live DNS queries</span>
        </div>

        <div className="divide-y divide-slate-200">
          {records.map((rec) => {
            const checkResult = dnsCheck?.records[rec.id];
            const isVerified = Boolean(checkResult?.verified);
            return (
              <div key={rec.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-sm">
                    <span className="font-mono font-semibold text-slate-900">{rec.type}</span>
                    <span className="text-slate-300">/</span>
                    <span className="font-mono text-slate-700">{rec.name}</span>
                    {rec.priority && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          Priority {rec.priority}
                        </span>
                      </>
                    )}
                    <span className="text-slate-300">·</span>
                    <span className="text-xs text-slate-500">TTL {rec.ttl}</span>
                  </div>

                  {isVerified ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Verified in live DNS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                      <Clock className="w-4 h-4 text-amber-600" />
                      Pending - Waiting for user to add in Cloudflare
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <code className="text-xs font-mono text-slate-800 break-all">{rec.value}</code>
                  <button
                    type="button"
                    onClick={() => handleCopy(rec.id, rec.value)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {copiedId === rec.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                <p className="text-xs text-slate-500">{rec.purpose}</p>

                {checkResult && (
                  <div className="text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                    Live lookup:{' '}
                    {checkResult.found.length > 0
                      ? checkResult.found.join(' | ')
                      : `No matching records (${checkResult.error || 'empty'})`}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Cloudflare Email Routing Worker */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Cloudflare Email Routing Worker (worker.js)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Forwards incoming <span className="font-mono">@socializor.xyz</span> emails to each
              user&apos;s <span className="font-mono">original_gmail</span> in Firestore.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('worker', workerCode)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedId === 'worker' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy worker.js
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadWorker}
              className="px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download worker.js
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div>
              <span className="text-slate-500 block">FIREBASE_PROJECT_ID</span>
              <span className="font-mono font-medium text-slate-900">
                {activeFirebaseProjectId || 'Not configured'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">FIREBASE_DATABASE_ID</span>
              <span className="font-mono font-medium text-slate-900">
                {activeFirestoreDatabaseId || 'Not configured'}
              </span>
            </div>
          </div>

          <pre className="text-xs font-mono bg-slate-950 text-slate-100 rounded-xl p-4 overflow-x-auto max-h-80 leading-relaxed">
            <code>{workerCode}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
