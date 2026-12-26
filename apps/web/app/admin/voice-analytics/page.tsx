'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

interface Summary {
  totalTurns: number;
  uniqueSessions: number;
  last7Days: number;
  last30Days: number;
  avgLatencyMs?: number;
  avgSttMs?: number;
  avgLlmMs?: number;
  avgTtsMs?: number;
}

interface SessionRow {
  session_id: string;
  first_question: string;
  turn_count: number;
  last_activity: string;
  avg_latency_ms?: number;
}

interface SessionsPage {
  total: number;
  page: number;
  limit: number;
  sessions: SessionRow[];
}

interface UnansweredRow {
  id: number;
  session_id: string;
  question: string;
  answer: string;
  stt_raw?: string | null;
  latency_ms?: number;
  stt_ms?: number;
  llm_ms?: number;
  tts_ms?: number;
  created_at: string;
}

interface UnansweredPage {
  total: number;
  turns: UnansweredRow[];
}

interface TurnRow {
  id: number;
  session_id: string;
  question: string;
  answer: string;
  stt_raw: string | null;
  latency_ms?: number;
  stt_ms?: number;
  llm_ms?: number;
  tts_ms?: number;
  created_at: string;
}

interface SessionDetail {
  sessionId: string;
  turnCount: number;
  turns: TurnRow[];
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl p-5 flex flex-col gap-1" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
      <span className="text-xs" style={{ color: '#8b90a7' }}>{label}</span>
      <span className="text-2xl font-bold" style={{ color: '#e8eaf0' }}>{value}</span>
      {sub && <span className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>{sub}</span>}
    </div>
  );
}

export default function VoiceAnalyticsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sessionsPage, setSessionsPage] = useState<SessionsPage | null>(null);
  const [unanswered, setUnanswered] = useState<UnansweredPage | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const handleAuth = useCallback(
    (err: unknown) => { if (err instanceof AuthError) router.push('/admin/login'); },
    [router],
  );

  useEffect(() => {
    Promise.all([
      adminJson<Summary>('/admin/voice-analytics/summary'),
      adminJson<UnansweredPage>('/admin/voice-analytics/unanswered?limit=50'),
    ])
      .then(([s, u]) => { setSummary(s); setUnanswered(u); })
      .catch(handleAuth)
      .finally(() => setLoading(false));
  }, [handleAuth]);

  const loadSessions = useCallback((p: number) => {
    setLoadingSessions(true);
    adminJson<SessionsPage>(`/admin/voice-analytics/sessions?page=${p}&limit=20`)
      .then(setSessionsPage)
      .catch(handleAuth)
      .finally(() => setLoadingSessions(false));
  }, [handleAuth]);

  useEffect(() => { loadSessions(page); }, [page, loadSessions]);

  async function openSession(sessionId: string) {
    setLoadingDetail(true);
    try {
      const detail = await adminJson<SessionDetail>(`/admin/voice-analytics/sessions/${sessionId}`);
      setSessionDetail(detail);
    } catch (err) { handleAuth(err); }
    finally { setLoadingDetail(false); }
  }

  const totalPages = sessionsPage ? Math.ceil(sessionsPage.total / sessionsPage.limit) : 1;

  return (
    <AdminShell>
      <div className="p-8 max-w-5xl">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-base">📞</span>
            <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Voice Analytics</h1>
          </div>
          <p className="text-xs" style={{ color: '#8b90a7' }}>Session, latency, and turn tracking for the voice agent</p>
        </div>

        {/* Summary cards */}
        {loading ? (
          <p className="text-sm mb-8" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : summary ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-10">
            <StatCard label="Total turns"      value={summary.totalTurns} />
            <StatCard label="Unique sessions"  value={summary.uniqueSessions} />
            <StatCard label="Last 7 days"      value={summary.last7Days} />
            <StatCard label="Last 30 days"     value={summary.last30Days} />
            <StatCard
              label="Avg Response Time"
              value={summary.avgLatencyMs && summary.avgLatencyMs > 0 ? `${(summary.avgLatencyMs / 1000).toFixed(2)}s` : '—'}
              sub={summary.avgLatencyMs && summary.avgLatencyMs > 0 ? `STT: ${summary.avgSttMs || 0}ms · LLM: ${summary.avgLlmMs || 0}ms · TTS: ${summary.avgTtsMs || 0}ms` : undefined}
            />
          </div>
        ) : null}

        {/* Unanswered / knowledge gaps */}
        <section className="mb-10">
          <div className="flex items-baseline gap-3 mb-3">
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>Questions Agent Couldn&apos;t Answer</h2>
            {unanswered && <span className="text-xs" style={{ color: '#8b90a7' }}>{unanswered.total} found</span>}
          </div>
          <p className="text-xs mb-4 leading-relaxed" style={{ color: '#8b90a7' }}>
            Turns where the agent said it didn&apos;t have the detail — likely knowledge base gaps.
          </p>
          {!loading && (!unanswered || unanswered.turns.length === 0) ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>No unanswered questions yet.</p>
          ) : (
            <div className="rounded-2xl overflow-hidden" style={{ border: '1px solid #2e3347' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ background: '#1a1d27', color: '#8b90a7', borderBottom: '1px solid #2e3347' }}>
                    <th className="text-left px-4 py-3 font-medium">Question asked</th>
                    <th className="text-left px-4 py-3 font-medium hidden sm:table-cell w-36">When</th>
                    <th className="px-4 py-3 w-20"></th>
                  </tr>
                </thead>
                <tbody>
                  {unanswered?.turns.map((row) => (
                    <tr key={row.id} style={{ borderBottom: '1px solid #2e3347', background: '#0f1117' }}>
                      <td className="px-4 py-3" style={{ color: '#e8eaf0' }}>{row.question}</td>
                      <td className="px-4 py-3 hidden sm:table-cell" style={{ color: '#8b90a7' }}>{fmtDate(row.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => openSession(row.session_id)}
                          className="text-xs px-2 py-1 rounded cursor-pointer"
                          style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}>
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

        {/* Sessions */}
        <section>
          <div className="flex items-baseline gap-3 mb-3">
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>Voice Sessions</h2>
            {sessionsPage && <span className="text-xs" style={{ color: '#8b90a7' }}>{sessionsPage.total} total</span>}
          </div>
          {loadingSessions ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
          ) : !sessionsPage || sessionsPage.sessions.length === 0 ? (
            <p className="text-sm" style={{ color: '#8b90a7' }}>No voice sessions yet.</p>
          ) : (
            <>
              <div className="rounded-2xl overflow-hidden mb-4" style={{ border: '1px solid #2e3347' }}>
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ background: '#1a1d27', color: '#8b90a7', borderBottom: '1px solid #2e3347' }}>
                      <th className="text-left px-4 py-3 font-medium hidden md:table-cell w-24">Session</th>
                      <th className="text-left px-4 py-3 font-medium">First question</th>
                      <th className="text-left px-4 py-3 font-medium w-20">Turns</th>
                      <th className="text-left px-4 py-3 font-medium w-24">Avg Latency</th>
                      <th className="text-left px-4 py-3 font-medium hidden sm:table-cell w-36">Last active</th>
                      <th className="px-4 py-3 w-20"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessionsPage.sessions.map((row) => (
                      <tr key={row.session_id} style={{ borderBottom: '1px solid #2e3347', background: '#0f1117' }}>
                        <td className="px-4 py-3 hidden md:table-cell font-mono" style={{ color: '#8b90a7', fontSize: '11px' }}>
                          {row.session_id.slice(0, 8)}…
                        </td>
                        <td className="px-4 py-3 max-w-xs" style={{ color: '#e8eaf0' }}>
                          <span className="line-clamp-2">{row.first_question}</span>
                        </td>
                        <td className="px-4 py-3" style={{ color: '#8b90a7' }}>{row.turn_count}</td>
                        <td className="px-4 py-3 text-xs font-mono" style={{ color: row.avg_latency_ms && row.avg_latency_ms > 0 ? '#68d391' : '#8b90a7' }}>
                          {row.avg_latency_ms && row.avg_latency_ms > 0 ? `${(row.avg_latency_ms / 1000).toFixed(2)}s` : '—'}
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell whitespace-nowrap" style={{ color: '#8b90a7' }}>
                          {fmtDate(row.last_activity)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => openSession(row.session_id)}
                            className="text-xs px-2 py-1 rounded cursor-pointer"
                            style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}>
                            Thread
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-3">
                  <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                    className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                    style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>← Prev</button>
                  <span className="text-xs" style={{ color: '#8b90a7' }}>Page {page} of {totalPages}</span>
                  <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                    className="px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                    style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>Next →</button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Session thread slide-over */}
      {(sessionDetail !== null || loadingDetail) && (
        <div className="fixed inset-0 flex justify-end z-50" style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setSessionDetail(null); }}>
          <div className="w-full max-w-2xl h-full flex flex-col overflow-hidden"
            style={{ background: '#1a1d27', borderLeft: '1px solid #2e3347' }}>
            <div className="px-6 py-4 flex items-center justify-between flex-shrink-0"
              style={{ borderBottom: '1px solid #2e3347' }}>
              <div>
                <h3 className="text-sm font-semibold" style={{ color: '#e8eaf0' }}>Voice Session Thread</h3>
                {sessionDetail && (
                  <p className="text-xs mt-0.5 font-mono" style={{ color: '#8b90a7' }}>
                    {sessionDetail.sessionId} · {sessionDetail.turnCount} turn{sessionDetail.turnCount !== 1 ? 's' : ''}
                  </p>
                )}
              </div>
              <button onClick={() => setSessionDetail(null)} className="text-lg cursor-pointer"
                style={{ color: '#8b90a7', background: 'none', border: 'none' }}>✕</button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {loadingDetail ? (
                <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
              ) : sessionDetail?.turns.length === 0 ? (
                <p className="text-sm" style={{ color: '#8b90a7' }}>No turns found.</p>
              ) : sessionDetail?.turns.map((turn) => (
                <div key={turn.id} className="mb-6 pb-6" style={{ borderBottom: '1px solid #2e3347' }}>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <p className="text-xs" style={{ color: '#8b90a7' }}>{fmtDate(turn.created_at)}</p>
                    {turn.latency_ms && turn.latency_ms > 0 ? (
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-mono"
                        style={{ background: '#22263a', border: '1px solid #2e3347', color: '#68d391' }}>
                        ⚡ {(turn.latency_ms / 1000).toFixed(2)}s
                        <span className="opacity-70 ml-1.5 hidden sm:inline">
                          (STT: {turn.stt_ms || 0}ms · LLM: {turn.llm_ms || 0}ms · TTS: {turn.tts_ms || 0}ms)
                        </span>
                      </span>
                    ) : null}
                  </div>
                  {turn.stt_raw && turn.stt_raw !== turn.question && (
                    <p className="text-xs mb-1 italic" style={{ color: '#8b90a7' }}>STT raw: &ldquo;{turn.stt_raw}&rdquo;</p>
                  )}
                  <div className="px-4 py-3 rounded-2xl rounded-br-sm text-sm mb-3 ml-8"
                    style={{ background: '#6c63ff', color: '#fff' }}>{turn.question}</div>
                  <div className="px-4 py-3 rounded-2xl rounded-bl-sm text-sm leading-relaxed"
                    style={{ background: '#22263a', border: '1px solid #2e3347', color: '#e8eaf0' }}>{turn.answer}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
