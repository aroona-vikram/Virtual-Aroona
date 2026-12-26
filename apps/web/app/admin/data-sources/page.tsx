'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

interface DataSource {
  id: number;
  type: string;
  name: string;
  status: string;
  description: string;
}

const TYPE_ICONS: Record<string, string> = {
  linkedin: '💼',
  github: '🐙',
  blog_rss: '📡',
  manual: '✋',
};

const STATUS_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  connected: { label: 'Connected', color: '#4ade80', bg: 'rgba(74,222,128,0.08)' },
  placeholder: { label: 'Not connected', color: '#8b90a7', bg: '#22263a' },
  not_connected: { label: 'Not connected', color: '#8b90a7', bg: '#22263a' },
};

export default function DataSourcesPage() {
  const router = useRouter();
  const [sources, setSources] = useState<DataSource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    adminJson<DataSource[]>('/admin/data-sources')
      .then(setSources)
      .catch((err) => { if (err instanceof AuthError) router.push('/admin/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  return (
    <AdminShell>
      <div className="p-8 max-w-3xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Data Sources</h1>
          <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
            Manage integrations for automatic knowledge ingestion
          </p>
        </div>

        {loading ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : (
          <div className="flex flex-col gap-3">
            {sources.map((src) => {
              const style = STATUS_STYLES[src.status] ?? STATUS_STYLES.not_connected;
              const icon = TYPE_ICONS[src.type] ?? '🔌';
              const isPlaceholder = src.status === 'placeholder' || src.status === 'not_connected';

              return (
                <div
                  key={src.id}
                  className="flex items-start gap-4 p-5 rounded-2xl"
                  style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
                >
                  <span className="text-2xl flex-shrink-0 mt-0.5">{icon}</span>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-sm font-medium" style={{ color: '#e8eaf0' }}>
                        {src.name}
                      </span>
                      <span
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{ background: style.bg, color: style.color }}
                      >
                        {style.label}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: '#8b90a7' }}>
                      {src.description}
                    </p>
                  </div>

                  <div className="flex-shrink-0">
                    {isPlaceholder ? (
                      <button
                        disabled
                        className="px-3 py-1.5 rounded-lg text-xs cursor-not-allowed opacity-40"
                        style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}
                        title="Coming soon"
                      >
                        Connect
                      </button>
                    ) : (
                      <span className="text-xs" style={{ color: '#4ade80' }}>✓ Active</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-xs mt-6 leading-relaxed" style={{ color: '#8b90a7' }}>
          LinkedIn, GitHub, and Blog RSS integrations are planned for a future phase.
          For now, use the Knowledge Base to add content manually.
        </p>
      </div>
    </AdminShell>
  );
}
