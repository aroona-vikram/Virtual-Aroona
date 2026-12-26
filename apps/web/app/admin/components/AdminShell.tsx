'use client';

import { usePathname, useRouter } from 'next/navigation';
import { adminFetch } from '../../lib/api';

// ─── Nav structure ────────────────────────────────────────────────────────────
// Chat and Voice sections are fully separate — shared KB only.

const NAV_SHARED = [
  { href: '/admin',          label: 'Dashboard',     icon: '⬡' },
  { href: '/admin/knowledge', label: 'Knowledge Base', icon: '📚' },
  { href: '/admin/data-sources', label: 'Data Sources', icon: '🔌' },
  { href: '/admin/session-analytics', label: 'Session Analytics', icon: '🧠' },
];

const NAV_CHAT = [
  { href: '/admin/system-prompt', label: 'System Prompt', icon: '✏️' },
  { href: '/admin/playground',    label: 'Playground',    icon: '🧪' },
  { href: '/admin/analytics',     label: 'Analytics',     icon: '📊' },
  { href: '/admin/handoffs',      label: 'Handoffs',      icon: '✉️' },
];

const NAV_VOICE = [
  { href: '/admin/voice-system-prompt', label: 'System Prompt', icon: '✏️' },
  { href: '/admin/voice-analytics',     label: 'Analytics',     icon: '📞' },
];

function NavItem({ href, label, icon }: { href: string; label: string; icon: string }) {
  const pathname = usePathname();
  const active = href === '/admin'
    ? pathname === '/admin'
    : pathname?.startsWith(href);

  return (
    <a
      href={href}
      className="flex items-center gap-3 px-4 py-2.5 mx-2 rounded-lg text-sm"
      style={{
        background: active ? '#22263a' : 'transparent',
        color: active ? '#e8eaf0' : '#8b90a7',
        textDecoration: 'none',
        transition: 'background 0.1s, color 0.1s',
      }}
      onMouseEnter={(e) => {
        if (!active) (e.currentTarget as HTMLAnchorElement).style.color = '#c4c8da';
      }}
      onMouseLeave={(e) => {
        if (!active) (e.currentTarget as HTMLAnchorElement).style.color = '#8b90a7';
      }}
    >
      <span className="text-base w-5 flex-shrink-0 text-center">{icon}</span>
      {label}
    </a>
  );
}

function NavSection({ label }: { label: string }) {
  return (
    <div
      className="px-6 pt-4 pb-1.5 text-xs font-semibold tracking-wider uppercase"
      style={{ color: '#4a4f6a' }}
    >
      {label}
    </div>
  );
}

// ─── Shell ────────────────────────────────────────────────────────────────────

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  async function logout() {
    await adminFetch('/admin/logout', { method: 'POST' });
    router.push('/admin/login');
  }

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: '#0f1117', color: '#e8eaf0' }}>
      {/* Sidebar */}
      <aside
        className="w-56 flex-shrink-0 flex flex-col"
        style={{ background: '#1a1d27', borderRight: '1px solid #2e3347' }}
      >
        {/* Logo */}
        <div className="px-5 py-4" style={{ borderBottom: '1px solid #2e3347' }}>
          <div className="text-sm font-semibold" style={{ color: '#e8eaf0' }}>Virtual Aroona</div>
          <div className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>Admin Panel</div>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-2 overflow-y-auto">
          {/* General */}
          {NAV_SHARED.map((item) => <NavItem key={item.href} {...item} />)}

          <div style={{ height: '1px', background: '#2e3347', margin: '8px 16px' }} />

          {/* Chat agent */}
          <NavSection label="Chat Agent" />
          {NAV_CHAT.map((item) => <NavItem key={item.href} {...item} />)}

          <div style={{ height: '1px', background: '#2e3347', margin: '8px 16px' }} />

          {/* Voice agent */}
          <NavSection label="Voice Agent" />
          {NAV_VOICE.map((item) => <NavItem key={item.href} {...item} />)}
        </nav>

        {/* Logout */}
        <div className="p-3" style={{ borderTop: '1px solid #2e3347' }}>
          <button
            onClick={logout}
            className="w-full text-left px-4 py-2.5 rounded-lg text-sm cursor-pointer"
            style={{ color: '#8b90a7', background: 'transparent' }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#e8eaf0'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = '#8b90a7'; }}
          >
            ← Log out
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
