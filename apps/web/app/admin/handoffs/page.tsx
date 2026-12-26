'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, adminFetch, AuthError } from '../../lib/api';

// ─── Types ────────────────────────────────────────────────────────────────────

interface HandoffRow {
  id: number;
  session_id: string;
  trigger_reason: string;
  triggering_question: string;
  contact_name: string | null;
  contact_email: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

interface HandoffsPage {
  total: number;
  page: number;
  limit: number;
  handoffs: HandoffRow[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_OPTIONS = ['new', 'contacted', 'resolved'] as const;

const STATUS_STYLES: Record<string, { label: string; color: string; bg: string; bold?: boolean }> = {
  new:       { label: 'New',       color: '#fff',    bg: '#6c63ff', bold: true },
  contacted: { label: 'Contacted', color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
  resolved:  { label: 'Resolved',  color: '#4ade80', bg: 'rgba(74,222,128,0.10)' },
};

const REASON_LABELS: Record<string, string> = {
  low_confidence: '🔍 Low confidence',
  user_requested: '✋ User requested',
  proactive:      '📬 Proactive',
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-AU', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'resolved', label: 'Resolved' },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function HandoffsPage() {
  const router = useRouter();
  const [data, setData] = useState<HandoffsPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const load = useCallback((p: number, status: string) => {
    setLoading(true);
    const qs = status ? `&status=${status}` : '';
    adminJson<HandoffsPage>(`/admin/handoffs?page=${p}&limit=50${qs}`)
      .then(setData)
      .catch((err) => { if (err instanceof AuthError) router.push('/admin/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  useEffect(() => { load(page, statusFilter); }, [page, statusFilter, load]);

  async function updateStatus(id: number, status: string) {
    setUpdatingId(id);
    try {
      await adminFetch(`/admin/handoffs/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      // Optimistically update in place
      setData((prev) =>
        prev
          ? {
              ...prev,
              handoffs: prev.handoffs.map((h) =>
                h.id === id ? { ...h, status } : h,
              ),
            }
          : prev,
      );
    } catch (err) {
      if (err instanceof AuthError) router.push('/admin/login');
    } finally {
      setUpdatingId(null);
    }
  }

  const newCount = data?.handoffs.filter((h) => h.status === 'new').length ?? 0;
  const totalPages = data ? Math.ceil(data.total / data.limit) : 1;

  return (
    <AdminShell>
      <div className="p-8 max-w-5xl">

        {/* Header */}
        <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Handoff Requests</h1>
              {newCount > 0 && (
                <span
                  className="text-xs px-2 py-0.5 rounded-full font-bold"
                  style={{ background: '#6c63ff', color: '#fff' }}
                >
                  {newCount} new
                </span>
              )}
            </div>
            <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
              {data ? `${data.total} total` : ''}
            </p>
          </div>

          {/* Status filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs" style={{ color: '#8b90a7' }}>Filter:</span>
            <div className="flex gap-1">
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => { setStatusFilter(opt.value); setPage(1); }}
                  className="text-xs px-3 py-1.5 rounded-lg cursor-pointer"
                  style={{
                    background: statusFilter === opt.value ? '#6c63ff' : '#22263a',
                    color:      statusFilter === opt.value ? '#fff'    : '#8b90a7',
                    border: '1px solid ' + (statusFilter === opt.value ? '#6c63ff' : '#2e3347'),
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : !data || data.handoffs.length === 0 ? (
          <div
            className="rounded-2xl p-10 text-center"
            style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
          >
            <p className="text-sm" style={{ color: '#8b90a7' }}>
              {statusFilter ? `No ${statusFilter} requests.` : 'No handoff requests yet.'}
            </p>
            <p className="text-xs mt-1" style={{ color: '#8b90a7' }}>
              They'll appear here when someone submits a contact form in the chat.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-2xl overflow-hidden mb-4" style={{ border: '1px solid #2e3347' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ background: '#1a1d27', color: '#8b90a7', borderBottom: '1px solid #2e3347' }}>
                    <th className="text-left px-4 py-3 font-medium">Contact</th>
                    <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Trigger</th>
                    <th className="text-left px-4 py-3 font-medium">Question</th>
                    <th className="text-left px-4 py-3 font-medium hidden sm:table-cell w-36">Date</th>
                    <th className="text-left px-4 py-3 font-medium w-36">Status</th>
                    <th className="px-4 py-3 w-12"></th>
                  </tr>
                </thead>
                <tbody>
                  {data.handoffs.map((row) => {
                    const isNew = row.status === 'new';
                    const statusStyle = STATUS_STYLES[row.status] ?? STATUS_STYLES.new;
                    const isExpanded = expandedId === row.id;

                    return (
                      <>
                        <tr
                          key={row.id}
                          style={{
                            borderBottom: isExpanded ? 'none' : '1px solid #2e3347',
                            background: isNew ? 'rgba(108,99,255,0.04)' : '#0f1117',
                          }}
                        >
                          {/* Contact info */}
                          <td className="px-4 py-3">
                            <div
                              className="font-medium text-sm"
                              style={{ color: isNew ? '#e8eaf0' : '#c4c8da', fontWeight: isNew ? 600 : 400 }}
                            >
                              {row.contact_name ?? <span style={{ color: '#8b90a7' }}>—</span>}
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
                              {row.contact_email ?? ''}
                            </div>
                          </td>

                          {/* Trigger reason */}
                          <td className="px-4 py-3 hidden md:table-cell">
                            <span className="text-xs" style={{ color: '#8b90a7' }}>
                              {REASON_LABELS[row.trigger_reason] ?? row.trigger_reason}
                            </span>
                          </td>

                          {/* Triggering question */}
                          <td className="px-4 py-3 max-w-xs">
                            <span
                              className="text-xs line-clamp-2"
                              style={{ color: '#c4c8da' }}
                            >
                              {row.triggering_question}
                            </span>
                          </td>

                          {/* Date */}
                          <td className="px-4 py-3 hidden sm:table-cell whitespace-nowrap" style={{ color: '#8b90a7', fontSize: '12px' }}>
                            {fmtDate(row.created_at)}
                          </td>

                          {/* Status selector */}
                          <td className="px-4 py-3">
                            <select
                              value={row.status}
                              disabled={updatingId === row.id}
                              onChange={(e) => updateStatus(row.id, e.target.value)}
                              className="text-xs px-2 py-1.5 rounded-lg outline-none cursor-pointer disabled:opacity-50"
                              style={{
                                background: statusStyle.bg,
                                color: statusStyle.color,
                                border: `1px solid ${statusStyle.color}40`,
                                fontWeight: statusStyle.bold ? 700 : 400,
                              }}
                            >
                              {STATUS_OPTIONS.map((s) => (
                                <option
                                  key={s}
                                  value={s}
                                  style={{ background: '#1a1d27', color: '#e8eaf0' }}
                                >
                                  {s.charAt(0).toUpperCase() + s.slice(1)}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Expand toggle */}
                          <td className="px-4 py-3 text-center">
                            <button
                              onClick={() => setExpandedId(isExpanded ? null : row.id)}
                              className="text-xs cursor-pointer"
                              style={{ color: '#8b90a7', background: 'none', border: 'none' }}
                              title={isExpanded ? 'Collapse' : 'View details'}
                            >
                              {isExpanded ? '▲' : '▼'}
                            </button>
                          </td>
                        </tr>

                        {/* Expanded detail row */}
                        {isExpanded && (
                          <tr
                            key={`${row.id}-detail`}
                            style={{ borderBottom: '1px solid #2e3347', background: '#13161f' }}
                          >
                            <td colSpan={6} className="px-6 py-4">
                              <div className="flex flex-col gap-3 text-xs">
                                <div>
                                  <span style={{ color: '#8b90a7' }}>Full question: </span>
                                  <span style={{ color: '#e8eaf0' }}>{row.triggering_question}</span>
                                </div>
                                {row.message && (
                                  <div>
                                    <span style={{ color: '#8b90a7' }}>Message: </span>
                                    <span style={{ color: '#e8eaf0' }}>{row.message}</span>
                                  </div>
                                )}
                                <div className="flex gap-6 flex-wrap">
                                  {row.contact_email && (
                                    <div>
                                      <span style={{ color: '#8b90a7' }}>Email: </span>
                                      <a
                                        href={`mailto:${row.contact_email}`}
                                        style={{ color: '#6c63ff' }}
                                      >
                                        {row.contact_email}
                                      </a>
                                    </div>
                                  )}
                                  <div>
                                    <span style={{ color: '#8b90a7' }}>Session: </span>
                                    <span style={{ color: '#8b90a7', fontFamily: 'monospace' }}>
                                      {row.session_id.slice(0, 12)}…
                                    </span>
                                  </div>
                                  <div>
                                    <span style={{ color: '#8b90a7' }}>Trigger: </span>
                                    <span style={{ color: '#c4c8da' }}>
                                      {REASON_LABELS[row.trigger_reason] ?? row.trigger_reason}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                  style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}
                >
                  ← Prev
                </button>
                <span className="text-xs" style={{ color: '#8b90a7' }}>
                  Page {page} of {totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                  style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}
                >
                  Next →
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
