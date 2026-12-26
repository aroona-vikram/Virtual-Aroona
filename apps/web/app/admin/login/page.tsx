'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { adminFetch } from '../../lib/api';

export default function AdminLoginPage() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await adminFetch('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });

      if (res.ok) {
        router.push('/admin');
      } else {
        const data = await res.json() as { message?: string };
        setError(data.message ?? 'Invalid password');
      }
    } catch {
      setError('Could not reach the backend. Make sure it\'s running.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: '#0f1117' }}
    >
      <div
        className="w-full max-w-sm rounded-2xl p-8"
        style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
      >
        <div className="mb-6 text-center">
          <div
            className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center text-lg font-bold"
            style={{ background: '#6c63ff', color: '#fff' }}
          >
            A
          </div>
          <h1 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>
            Admin Login
          </h1>
          <p className="text-xs mt-1" style={{ color: '#8b90a7' }}>
            Virtual Aroona admin panel
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: '#8b90a7' }}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
              className="w-full rounded-xl px-4 py-3 text-sm outline-none"
              style={{
                background: '#22263a',
                border: '1px solid #2e3347',
                color: '#e8eaf0',
                caretColor: '#6c63ff',
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = '#6c63ff'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = '#2e3347'; }}
            />
          </div>

          {error && (
            <p className="text-xs px-1" style={{ color: '#f87171' }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !password}
            className="w-full py-3 rounded-xl text-sm font-medium transition-opacity disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            style={{ background: '#6c63ff', color: '#fff' }}
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
