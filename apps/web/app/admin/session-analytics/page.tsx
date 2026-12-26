'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, AuthError } from '../../lib/api';

interface SessionAnalytics {
  id: number;
  session_id: string;
  source: 'voice' | 'chat';
  summary: string;
  caller_intent: string;
  topics: string[];
  interest_areas: string[];
  sentiment: string;
  outcome: string;
  turn_count: number;
  session_duration_minutes: number;
  created_at: string;
}

interface SessionAnalyticsSummary {
  total_sessions: number;
  voice_sessions: number;
  chat_sessions: number;
  avg_turns_per_session: number;
  avg_session_duration_minutes: number;
  last_7_days: number;
  last_30_days: number;
  top_intents: Array<{ intent: string; count: number }>;
  top_topics: Array<{ topic: string; count: number }>;
}

export default function SessionAnalyticsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<SessionAnalyticsSummary | null>(null);
  const [sessions, setSessions] = useState<SessionAnalytics[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'voice' | 'chat'>('all');

  useEffect(() => {
    loadData();
  }, [page, sourceFilter]);

  async function loadData() {
    try {
      setLoading(true);

      // Load summary
      const summaryData = await adminJson<SessionAnalyticsSummary>('/admin/session-analytics/summary');
      setSummary(summaryData);

      // Load sessions
      const params = new URLSearchParams({
        page: page.toString(),
        limit: '20',
      });
      if (sourceFilter !== 'all') {
        params.set('source', sourceFilter);
      }

      const sessionsData = await adminJson<{
        sessions: SessionAnalytics[];
        total: number;
        page: number;
        limit: number;
      }>(`/admin/session-analytics/sessions?${params}`);

      setSessions(sessionsData.sessions);
      setTotalPages(Math.ceil(sessionsData.total / 20));

    } catch (err) {
      if (err instanceof AuthError) router.push('/admin/login');
    } finally {
      setLoading(false);
    }
  }

  const formatDuration = (minutes: number) => {
    if (minutes < 1) return '<1min';
    if (minutes < 60) return `${Math.round(minutes)}min`;
    return `${Math.floor(minutes / 60)}h ${Math.round(minutes % 60)}min`;
  };

  const formatIntent = (intent: string) => {
    return intent.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  return (
    <AdminShell>
      <div className="p-8 max-w-7xl">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-base">📊</span>
            <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Session Analytics</h1>
          </div>
          <p className="text-xs" style={{ color: '#8b90a7' }}>
            AI-powered insights from voice and chat conversations
          </p>
        </div>

        {loading && !summary ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : (
          <>
            {/* Summary Cards */}
            {summary && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <div className="text-2xl font-bold mb-1" style={{ color: '#e8eaf0' }}>
                    {summary.total_sessions}
                  </div>
                  <div className="text-xs" style={{ color: '#8b90a7' }}>Total Sessions</div>
                  <div className="text-xs mt-2" style={{ color: '#6c63ff' }}>
                    {summary.voice_sessions} voice · {summary.chat_sessions} chat
                  </div>
                </div>

                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <div className="text-2xl font-bold mb-1" style={{ color: '#e8eaf0' }}>
                    {summary.avg_turns_per_session.toFixed(1)}
                  </div>
                  <div className="text-xs" style={{ color: '#8b90a7' }}>Avg Turns/Session</div>
                </div>

                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <div className="text-2xl font-bold mb-1" style={{ color: '#e8eaf0' }}>
                    {formatDuration(summary.avg_session_duration_minutes)}
                  </div>
                  <div className="text-xs" style={{ color: '#8b90a7' }}>Avg Duration</div>
                </div>

                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <div className="text-2xl font-bold mb-1" style={{ color: '#e8eaf0' }}>
                    {summary.last_7_days}
                  </div>
                  <div className="text-xs" style={{ color: '#8b90a7' }}>Last 7 Days</div>
                  <div className="text-xs mt-2" style={{ color: '#8b90a7' }}>
                    {summary.last_30_days} last 30 days
                  </div>
                </div>
              </div>
            )}

            {/* Top Intents and Topics */}
            {summary && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <h3 className="text-sm font-semibold mb-3" style={{ color: '#e8eaf0' }}>Top Caller Intents</h3>
                  <div className="space-y-2">
                    {summary.top_intents.map((intent, i) => (
                      <div key={i} className="flex justify-between items-center">
                        <span className="text-xs" style={{ color: '#8b90a7' }}>
                          {formatIntent(intent.intent)}
                        </span>
                        <span className="text-xs font-mono" style={{ color: '#e8eaf0' }}>
                          {intent.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl p-4" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
                  <h3 className="text-sm font-semibold mb-3" style={{ color: '#e8eaf0' }}>Popular Topics</h3>
                  <div className="space-y-2">
                    {summary.top_topics.map((topic, i) => (
                      <div key={i} className="flex justify-between items-center">
                        <span className="text-xs" style={{ color: '#8b90a7' }}>
                          {topic.topic}
                        </span>
                        <span className="text-xs font-mono" style={{ color: '#e8eaf0' }}>
                          {topic.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Filters */}
            <div className="flex items-center gap-4 mb-4">
              <div className="flex items-center gap-2">
                <label className="text-xs" style={{ color: '#8b90a7' }}>Source:</label>
                <select
                  value={sourceFilter}
                  onChange={(e) => {
                    setSourceFilter(e.target.value as 'all' | 'voice' | 'chat');
                    setPage(1);
                  }}
                  className="text-xs px-2 py-1 rounded"
                  style={{ background: '#2e3347', border: '1px solid #4a5568', color: '#e8eaf0' }}
                >
                  <option value="all">All Sessions</option>
                  <option value="voice">Voice Only</option>
                  <option value="chat">Chat Only</option>
                </select>
              </div>
            </div>

            {/* Sessions List */}
            <div className="space-y-4">
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className="rounded-2xl p-4"
                  style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs px-2 py-1 rounded" style={{
                        background: session.source === 'voice' ? 'rgba(34, 197, 94, 0.1)' : 'rgba(59, 130, 246, 0.1)',
                        color: session.source === 'voice' ? '#22c55e' : '#3b82f6'
                      }}>
                        {session.source}
                      </span>
                      <span className="text-xs font-mono" style={{ color: '#8b90a7' }}>
                        {session.session_id.slice(0, 8)}...
                      </span>
                    </div>
                    <div className="text-xs" style={{ color: '#8b90a7' }}>
                      {new Date(session.created_at).toLocaleDateString()} · 
                      {session.turn_count} turns · 
                      {formatDuration(session.session_duration_minutes)}
                    </div>
                  </div>

                  <div className="mb-3">
                    <div className="text-sm mb-1" style={{ color: '#e8eaf0' }}>
                      {session.summary}
                    </div>
                    <div className="flex items-center gap-4 text-xs" style={{ color: '#8b90a7' }}>
                      <span>Intent: {formatIntent(session.caller_intent)}</span>
                      <span>Sentiment: {session.sentiment}</span>
                      <span>Outcome: {formatIntent(session.outcome)}</span>
                    </div>
                  </div>

                  {session.topics.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {session.topics.slice(0, 5).map((topic, i) => (
                        <span
                          key={i}
                          className="text-xs px-2 py-1 rounded"
                          style={{ background: 'rgba(108, 99, 255, 0.1)', color: '#6c63ff' }}
                        >
                          {topic}
                        </span>
                      ))}
                      {session.topics.length > 5 && (
                        <span className="text-xs" style={{ color: '#8b90a7' }}>
                          +{session.topics.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {sessions.length === 0 && !loading && (
                <div className="text-center py-8">
                  <p className="text-sm" style={{ color: '#8b90a7' }}>
                    No session analytics found.
                  </p>
                </div>
              )}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 mt-8">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-xs rounded disabled:opacity-50"
                  style={{ background: '#2e3347', border: '1px solid #4a5568', color: '#e8eaf0' }}
                >
                  Previous
                </button>
                <span className="text-xs px-3" style={{ color: '#8b90a7' }}>
                  Page {page} of {totalPages}
                </span>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1 text-xs rounded disabled:opacity-50"
                  style={{ background: '#2e3347', border: '1px solid #4a5568', color: '#e8eaf0' }}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}