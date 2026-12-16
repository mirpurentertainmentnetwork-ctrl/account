import React from 'react';

const SERVICES = [
  { id: 'account', name: 'Account', url: 'https://account.socializor.xyz' },
  { id: 'mail', name: 'Mail', url: 'https://mail.socializor.xyz' },
  { id: 'cloud', name: 'Cloud', url: 'https://cloud.socializor.xyz' },
  { id: 'store', name: 'Store', url: 'https://store.socializor.xyz' },
  { id: 'banglabook', name: 'Banglabook', url: 'https://banglabook.socializor.xyz' },
  { id: 'daily', name: 'Daily', url: 'https://daily.socializor.xyz' },
];

interface Props {
  connectedIds: string[];
}

export const ServicesStatus: React.FC<Props> = ({ connectedIds }) => {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6">
      <h2 className="text-lg font-semibold mb-4">Your services</h2>
      <div className="space-y-3">
        {SERVICES.map((svc) => {
          const connected = connectedIds.includes(svc.id) || svc.id === 'account';
          return (
            <div key={svc.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
              <div>
                <p className="font-medium text-slate-900">{svc.name}</p>
                <p className="text-xs text-slate-500">{svc.url.replace('https://', '')}</p>
              </div>
              {connected ? (
                <span className="text-sm text-green-600 font-medium">Connected</span>
              ) : (
                <a
                  href={svc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-blue-600 hover:underline"
                >
                  Connect
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
