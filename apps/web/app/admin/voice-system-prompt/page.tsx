'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

interface PromptData {
  prompt: string;
  updated_at: string | null;
}

export default function VoiceSystemPromptPage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [savedPrompt, setSavedPrompt] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    adminJson<PromptData>('/admin/voice-system-prompt')
      .then((data) => {
        setPrompt(data.prompt);
        setSavedPrompt(data.prompt);
        setUpdatedAt(data.updated_at);
      })
      .catch((err) => { if (err instanceof AuthError) router.push('/admin/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  async function handleSave() {
    setSaving(true); setError(''); setSaved(false);
    try {
      await adminJson('/admin/voice-system-prompt', {
        method: 'PUT',
        body: JSON.stringify({ prompt }),
      });
      setSavedPrompt(prompt);
      setUpdatedAt(new Date().toISOString());
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const isDirty = prompt !== savedPrompt;

  return (
    <AdminShell>
      <div className="p-8 max-w-3xl">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-base">🎙️</span>
            <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Voice System Prompt</h1>
          </div>
          {updatedAt && (
            <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
              Last updated {new Date(updatedAt).toLocaleString('en-AU')}
            </p>
          )}
        </div>

        <p className="text-xs mb-4 leading-relaxed" style={{ color: '#8b90a7' }}>
          This prompt is used exclusively by the voice agent. Keep it brief and spoken-word friendly —
          no bullet points or markdown. The voice service caches this on startup, so restart it after saving.
        </p>

        {loading ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : (
          <>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={10}
              className="w-full rounded-2xl px-4 py-4 text-sm leading-relaxed outline-none resize-y font-mono"
              style={{ background: '#1a1d27', border: '1px solid #2e3347', color: '#e8eaf0' }}
              onFocus={(e) => { e.currentTarget.style.borderColor = '#6c63ff'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = '#2e3347'; }}
            />
            {error && <p className="text-xs mt-2" style={{ color: '#f87171' }}>{error}</p>}
            <div className="flex items-center gap-4 mt-4">
              <button
                onClick={handleSave}
                disabled={saving || !isDirty}
                className="px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: '#6c63ff', color: '#fff' }}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              {saved && <span className="text-xs" style={{ color: '#4ade80' }}>✓ Saved — restart voice service to apply</span>}
              {isDirty && !saved && <span className="text-xs" style={{ color: '#8b90a7' }}>Unsaved changes</span>}
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}
