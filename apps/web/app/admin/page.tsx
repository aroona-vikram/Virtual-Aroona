'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from './components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

interface Stats { knowledgeCount: number; }

const SHARED_CARDS = [
  { href: '/admin/knowledge',    icon: '📚', label: 'Knowledge Base', desc: 'Add, edit, and delete knowledge documents — shared by both agents' },
  { href: '/admin/data-sources', icon: '🔌', label: 'Data Sources',   desc: 'Manage integrations (LinkedIn, GitHub, RSS)' },
];

const CHAT_CARDS = [
  { href: '/admin/system-prompt', icon: '✏️', label: 'System Prompt', desc: 'Edit the chat agent persona and behaviour rules' },
  { href: '/admin/playground',    icon: '🧪', label: 'Playground',    desc: 'Test queries and inspect retrieved chunks' },
  { href: '/admin/analytics',     icon: '📊', label: 'Analytics',     desc: 'Conversation tracking, sessions, and knowledge gaps' },
  { href: '/admin/handoffs',      icon: '✉️', label: 'Handoffs',      desc: 'Contact requests submitted through the chat widget' },
];

const VOICE_CARDS = [
  { href: '/admin/voice-system-prompt', icon: '✏️', label: 'System Prompt', desc: 'Edit the voice agent persona — spoken-word tuned, separate from chat' },
  { href: '/admin/voice-analytics',     icon: '📞', label: 'Analytics',     desc: 'Voice session tracking and questions the agent failed to answer' },
];

function Card({ href, icon, label, desc }: { href: string; icon: string; label: string; desc: string }) {
  return (
    <a href={href} style={{ background: '#1a1d27', border: '1px solid #2e3347', textDecoration: 'none' }}
      className="flex items-start gap-4 p-5 rounded-2xl"
      onMouseEnter={(e) => { (e.currentTarget as HTMLAnchorElement).style.borderColor = '#6c63ff'; }}
      onMouseLeave={(e) => { (e.currentTarget as HTMLAnchorElement).style.borderColor = '#2e3347'; }}>
      <span className="text-2xl mt-0.5">{icon}</span>
      <div>
        <div className="text-sm font-medium mb-1" style={{ color: '#e8eaf0' }}>{label}</div>
        <div className="text-xs leading-relaxed" style={{ color: '#8b90a7' }}>{desc}</div>
      </div>
    </a>
  );
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    adminJson<{ id: number }[]>('/admin/knowledge')
      .then((rows) => setStats({ knowledgeCount: rows.length }))
      .catch((err) => { if (err instanceof AuthError) router.push('/admin/login'); });
  }, [router]);

  return (
    <AdminShell>
      <div className="p-8 max-w-4xl">
        <h1 className="text-xl font-semibold mb-1" style={{ color: '#e8eaf0' }}>Dashboard</h1>
        <p className="text-sm mb-8" style={{ color: '#8b90a7' }}>
          {stats
            ? `${stats.knowledgeCount} document${stats.knowledgeCount !== 1 ? 's' : ''} in the shared knowledge base`
            : 'Loading…'}
        </p>

        {/* Shared */}
        <section className="mb-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: '#4a4f6a' }}>Shared</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {SHARED_CARDS.map((c) => <Card key={c.href} {...c} />)}
          </div>
        </section>

        {/* Chat Agent */}
        <section className="mb-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: '#4a4f6a' }}>Chat Agent</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {CHAT_CARDS.map((c) => <Card key={c.href} {...c} />)}
          </div>
        </section>

        {/* Voice Agent */}
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: '#4a4f6a' }}>Voice Agent</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {VOICE_CARDS.map((c) => <Card key={c.href} {...c} />)}
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
