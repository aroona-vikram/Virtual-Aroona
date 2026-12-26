'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Summary {
  totalConversations: number;
  uniqueSessions: number;
  last7Days: number;
  last30Days: number;
}

interface SessionRow {
  session_id: string;
  first_question: string;
  message_count: number;
  min_similarity: number | null;
  last_activity: string;
}

interface ConversationsPage {
  total: number;
  page: number;
  limit: number;
  sessions: SessionRow[];
}

interface LowConfRow {
  id: number;
  session_id: string;
  question: string;
  top_similarity: number;
  created_at: string;
}

interface LowConfPage {
  threshold: number;
  total: number;
  conversations: LowConfRow[];
}

interface SessionMessage {
  id: number;
  question: string;
  answer: string;
  sources: string[];
  retrieved_similarity_scores: Array<{ doc_title: string; similarity: number }>;
  created_at: string;
}

interface SessionDetail {
  sessionId: string;
  messageCount: number;
  messages: SessionMessage[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function shortSession(id: string) {
  return id.slice(0, 8) + '…';
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-AU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function SimilarityBadge({ score }: { score: number | null }) {
  if (score === null) return <span style={{ color: '#8b90a7' }}>—</span>;
  const pct = Math.round(score * 100);
  const color = score < 0.4 ? '#f87171' : score < 0.6 ? '#fbbf24' : '#4ade80';
  return (
    <span
      className="text-xs px-2 py-0.5 rounded-full font-mono"
      style={{ background: `${color}18`, color }}
    >
      {pct}%
    </span>
  );
}

function StatCard({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div
      className="rounded-2xl p-5 flex flex-col gap-1"
      style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
    >
      <span className="text-xs" style={{ color: '#8b90a7' }}>{label}</span>
      <span className="text-2xl font-bold" style={{ color: '#e8eaf0' }}>{value}</span>
      {sub && <span className="text-xs" style={{ color: '#8b90a7' }}>{sub}</span>}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AnalyticsPage() {
  const router = useRouter();

  const [summary, setSummary] = useState<Summary | null>(null);
  const [convPage, setConvPage] = useState<ConversationsPage | null>(null);
  const [lowConf, setLowConf] = useState<LowConfPage | null>(null);
  const [page, setPage] = useState(1);
  const [loadingMain, setLoadingMain] = useState(true);
  const [loadingConv, setLoadingConv] = useState(false);

  // Expanded session thread panel
  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [expandedMessages, setExpandedMessages] = useState<Set<number>>(new Set());

  const handleAuthError = useCallback(
    (err: unknown) => { if (err instanceof AuthError) router.push('/admin/login'); },
    [router],
  );

  // Load summary + low-confidence once on mount
  useEffect(() => {
    Promise.all([
      adminJson<Summary>('/admin/analytics/summary'),
      adminJson<LowConfPage>('/admin/analytics/low-confidence?limit=50'),
    ])
      .then(([s, lc]) => { setSummary(s); setLowConf(lc); })
      .catch(handleAuthError)
      .finally(() => setLoadingMain(false));
  }, [handleAuthError]);

  // Load paginated conversations whenever page changes
  const loadConversations = useCallback((p: number) => {
    setLoadingConv(true);
    adminJson<ConversationsPage>(`/admin/analytics/conversations?page=${p}&limit=20`)
      .then(setConvPage)
      .catch(handleAuthError)
      .finally(() => setLoadingConv(false));
  }, [handleAuthError]);

  useEffect(() => { loadConversations(page); }, [page, loadConversations]);

  async function openSession(sessionId: string) {
    setLoadingSession(true);
    setExpandedMessages(new Set());
    try {
      const detail = await adminJson<SessionDetail>(`/admin/analytics/sessions/${sessionId}`);
      setSessionDetail(detail);
    } catch (err) {
      handleAuthError(err);
    } finally {
      setLoadingSession(false);
    }
  }

  function toggleMessage(id: number) {
    setExpandedMessages((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const totalPages = convPage ? Math.ceil(convPage.total / convPage.limit) : 1;

  return (
    <AdminShell>
      <div className="p-8 max-w-5xl">

        {/* ── Title ── */}
        <div className="mb-6">
          <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Analytics</h1>
          <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
            Anonymous session tracking — no personal data collected
          </p>
        </div>

        {/* ── Summary cards ── */}
        {loadingMain ? (
          <p className="text-sm mb-8" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : summary ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-10">
            <StatCard label="Total conversations" value={summary.totalConversations} />
            <StatCard label="Unique sessions"     value={summary.uniqueSessions} />
            <StatCard label="Last 7 days"         value={summary.last7Days} />
            <StatCard label="Last 30 days"        value={summary.last30Days} />
          </div>
        ) : null}

        {/* ── Low-confidence questions ── */}
        <section className="mb-10">
          <div className="flex items-baseline gap-3 mb-3">
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>
              Low Confidence Questions
            </h2>
            {lowConf && (
              <span className="text-xs" style={{ color: '#8b90a7' }}>
                below {Math.round(lowConf.threshold * 100)}% similarity · {lowConf.total} found
              </span>
            )}
          </div>
          <p className="text-xs mb-4 leading-relaxed" style={{ color: '#8b90a7' }}>
            These questions matched poorly with the knowledge base — likely gaps to fill.
            Use the Knowledge Base admin to add a document that answers them.
          </p>

          {loadingMain ? null : !lowConf || lowConf.conversations.length === 0 ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>No low-confidence questions yet.</p>
          ) : (
            <div className="rounded-2xl overflow-hidden" style={{ border: '1px solid #2e3347' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ background: '#1a1d27', color: '#8b90a7', borderBottom: '1px solid #2e3347' }}>
                    <th className="text-left px-4 py-3 font-medium">Question</th>
                    <th className="text-left px-4 py-3 font-medium w-24">Score</th>
                    <th className="text-left px-4 py-3 font-medium hidden sm:table-cell w-36">When</th>
                    <th className="px-4 py-3 w-20"></th>
                  </tr>
                </thead>
                <tbody>
                  {lowConf.conversations.map((row) => (
                    <tr
                      key={row.id}
                      style={{ borderBottom: '1px solid #2e3347', background: '#0f1117' }}
                    >
                      <td className="px-4 py-3" style={{ color: '#e8eaf0' }}>
                        {row.question}
                      </td>
                      <td className="px-4 py-3">
                        <SimilarityBadge score={row.top_similarity} />
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell" style={{ color: '#8b90a7' }}>
                        {fmtDate(row.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openSession(row.session_id)}
                          className="text-xs px-2 py-1 rounded cursor-pointer"
                          style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}
                        >
                          Thread
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ── Recent conversations ── */}
        <section>
          <div className="flex items-baseline gap-3 mb-3">
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>
              Recent Conversations
            </h2>
            {convPage && (
              <span className="text-xs" style={{ color: '#8b90a7' }}>
                {convPage.total} total
              </span>
            )}
          </div>

          {loadingConv ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
          ) : !convPage || convPage.sessions.length === 0 ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>No conversations yet.</p>
          ) : (
            <>
              <div className="rounded-2xl overflow-hidden mb-4" style={{ border: '1px solid #2e3347' }}>
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ background: '#1a1d27', color: '#8b90a7', borderBottom: '1px solid #2e3347' }}>
                      <th className="text-left px-4 py-3 font-medium hidden md:table-cell w-24">Session</th>
                      <th className="text-left px-4 py-3 font-medium">First question</th>
                      <th className="text-left px-4 py-3 font-medium w-24">Msgs</th>
                      <th className="text-left px-4 py-3 font-medium w-20">Score</th>
                      <th className="text-left px-4 py-3 font-medium hidden sm:table-cell w-36">Last active</th>
                      <th className="px-4 py-3 w-20"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {convPage.sessions.map((row) => (
                      <tr
                        key={row.session_id}
                        style={{ borderBottom: '1px solid #2e3347', background: '#0f1117' }}
                      >
                        <td className="px-4 py-3 hidden md:table-cell font-mono" style={{ color: '#8b90a7', fontSize: '11px' }}>
                          {shortSession(row.session_id)}
                        </td>
                        <td className="px-4 py-3 max-w-xs" style={{ color: '#e8eaf0' }}>
                          <span className="line-clamp-2">{row.first_question}</span>
                        </td>
                        <td className="px-4 py-3" style={{ color: '#8b90a7' }}>
                          {row.message_count}
                        </td>
                        <td className="px-4 py-3">
                          <SimilarityBadge score={row.min_similarity} />
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell whitespace-nowrap" style={{ color: '#8b90a7' }}>
                          {fmtDate(row.last_activity)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => openSession(row.session_id)}
                            className="text-xs px-2 py-1 rounded cursor-pointer"
                            style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}
                          >
                            Thread
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
                    className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}
                  >
                    Next →
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* ── Session thread panel (slide-over) ── */}
      {(sessionDetail !== null || loadingSession) && (
        <div
          className="fixed inset-0 flex justify-end z-50"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setSessionDetail(null); }}
        >
          <div
            className="w-full max-w-2xl h-full flex flex-col overflow-hidden"
            style={{ background: '#1a1d27', borderLeft: '1px solid #2e3347' }}
          >
            {/* Panel header */}
            <div
              className="px-6 py-4 flex items-center justify-between flex-shrink-0"
              style={{ borderBottom: '1px solid #2e3347' }}
            >
              <div>
                <h3 className="text-sm font-semibold" style={{ color: '#e8eaf0' }}>
                  Session Thread
                </h3>
                {sessionDetail && (
                  <p className="text-xs mt-0.5 font-mono" style={{ color: '#8b90a7' }}>
                    {sessionDetail.sessionId} · {sessionDetail.messageCount} message{sessionDetail.messageCount !== 1 ? 's' : ''}
                  </p>
                )}
              </div>
              <button
                onClick={() => setSessionDetail(null)}
                className="text-lg cursor-pointer"
                style={{ color: '#8b90a7', background: 'none', border: 'none' }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {loadingSession ? (
                <p className="text-sm" style={{ color: '#8b90a7' }}>Loading thread…</p>
              ) : sessionDetail?.messages.length === 0 ? (
                <p className="text-sm" style={{ color: '#8b90a7' }}>No messages found.</p>
              ) : (
                sessionDetail?.messages.map((msg) => {
                  const expanded = expandedMessages.has(msg.id);
                  const topScore = msg.retrieved_similarity_scores?.[0]?.similarity ?? null;

                  return (
                    <div
                      key={msg.id}
                      className="mb-6 pb-6"
                      style={{ borderBottom: '1px solid #2e3347' }}
                    >
                      {/* Timestamp */}
                      <p className="text-xs mb-3" style={{ color: '#8b90a7' }}>
                        {fmtDate(msg.created_at)}
                      </p>

                      {/* Question */}
                      <div
                        className="px-4 py-3 rounded-2xl rounded-br-sm text-sm mb-3 ml-8"
                        style={{ background: '#6c63ff', color: '#fff' }}
                      >
                        {msg.question}
                      </div>

                      {/* Answer */}
                      <div
                        className="px-4 py-3 rounded-2xl rounded-bl-sm text-sm leading-relaxed mb-2"
                        style={{ background: '#22263a', border: '1px solid #2e3347', color: '#e8eaf0' }}
                      >
                        {expanded ? msg.answer : msg.answer.slice(0, 240) + (msg.answer.length > 240 ? '…' : '')}
                        {msg.answer.length > 240 && (
                          <button
                            onClick={() => toggleMessage(msg.id)}
                            className="block text-xs mt-2 cursor-pointer"
                            style={{ color: '#6c63ff', background: 'none', border: 'none', padding: 0 }}
                          >
                            {expanded ? 'Show less' : 'Show full answer'}
                          </button>
                        )}
                      </div>

                      {/* Meta: sources + score */}
                      <div className="flex flex-wrap items-center gap-3 px-1">
                        <SimilarityBadge score={topScore} />
                        {msg.sources?.length > 0 && (
                          <span className="text-xs" style={{ color: '#8b90a7' }}>
                            {msg.sources.join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
