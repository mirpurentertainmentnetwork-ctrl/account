import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, QrCode, X } from 'lucide-react';
import { getSSOToken } from '../lib/sso';

interface QrApproveModalProps {
  initialSessionId?: string;
  userEmail: string;
  onClose: () => void;
}

export const QrApproveModal: React.FC<QrApproveModalProps> = ({
  initialSessionId = '',
  userEmail,
  onClose,
}) => {
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!sessionId.trim()) {
      setError('Enter the QR session ID to approve.');
      return;
    }
    setLoading(true);
    try {
      const idToken = await getSSOToken(true);
      const res = await fetch('/api/qr/approve', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId: sessionId.trim() }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        customTokenMinted?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || 'Failed to approve QR session.');
      }
      setSuccessMsg(
        body.customTokenMinted
          ? 'Session approved and Firebase Custom Token dispatched to the requesting device.'
          : 'Session approved with your verified Firebase ID token. Note: FIREBASE_SERVICE_ACCOUNT_JSON is required on the server for cross-device Custom Token exchange.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-blue-600" />
            <h3 className="font-display text-lg font-bold text-slate-900">Approve QR Sign-In</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 mb-4">
          Approve a pending login request using your active Firebase session ({userEmail}).
        </p>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleApprove} className="space-y-4">
          <div>
            <label htmlFor="qr-session-input" className="block text-sm font-medium text-slate-700 mb-1.5">
              QR Session ID
            </label>
            <input
              id="qr-session-input"
              type="text"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              placeholder="Paste QR session UUID"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              Approve Device
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
