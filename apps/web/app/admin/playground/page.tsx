'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, adminFetch, AuthError } from '../../lib/api';

interface Chunk {
  doc_title: string;
  similarity: string;
  preview: string;
  content: string;
}

interface PlaygroundMessage {
  role: 'user' | 'assistant';
  question?: string;
  content: string;
  sources?: string[];
  chunks?: Chunk[];
  error?: boolean;
}

export default function PlaygroundPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<PlaygroundMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expandedChunks, setExpandedChunks] = useState<Record<number, boolean>>({});
  const [expandedContent, setExpandedContent] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Verify auth on mount
  useEffect(() => {
    adminFetch('/admin/knowledge')
      .then((res) => { if (res.status === 401) router.push('/admin/login'); })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function handleSubmit() {
    const q = input.trim();
    if (!q || loading) return;
    setInput('');
    const userMsg: PlaygroundMessage = { role: 'user', content: q };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const data = await adminJson<{
        answer: string;
        sources: string[];
        chunks: Chunk[];
      }>('/admin/playground/chat', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.answer, sources: data.sources, chunks: data.chunks },
      ]);
    } catch (err) {
      if (err instanceof AuthError) { router.push('/admin/login'); return; }
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: err instanceof Error ? err.message : 'Error', error: true },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }

  function toggleChunks(idx: number) {
    setExpandedChunks((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }

  function toggleContent(key: string) {
    setExpandedContent((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <AdminShell>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div
          className="px-6 py-4 flex-shrink-0"
          style={{ borderBottom: '1px solid #2e3347' }}
        >
          <h1 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>Playground</h1>
          <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
            Test retrieval quality — responses include raw retrieved chunks and similarity scores
          </p>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {messages.length === 0 && (
            <p className="text-sm text-center mt-16" style={{ color: '#8b90a7' }}>
              Ask a question to inspect what gets retrieved
            </p>
          )}

          {messages.map((msg, i) => (
            <div key={i} className="mb-6">
              {msg.role === 'user' ? (
                <div className="flex justify-end">
                  <div
                    className="max-w-xl px-4 py-3 rounded-2xl rounded-br-sm text-sm"
                    style={{ background: '#6c63ff', color: '#fff' }}
                  >
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-w-2xl">
                  {/* Answer bubble */}
                  <div
                    className="px-4 py-3 rounded-2xl rounded-bl-sm text-sm leading-relaxed"
                    style={{
                      background: msg.error ? 'rgba(239,68,68,0.08)' : '#1a1d27',
                      border: `1px solid ${msg.error ? 'rgba(239,68,68,0.3)' : '#2e3347'}`,
                      color: msg.error ? '#f87171' : '#e8eaf0',
                    }}
                  >
                    {msg.content}
                  </div>

                  {/* Chunks inspector */}
                  {msg.chunks && msg.chunks.length > 0 && (
                    <div>
                      <button
                        onClick={() => toggleChunks(i)}
                        className="text-xs px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5"
                        style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}
                      >
                        {expandedChunks[i] ? '▾' : '▸'}
                        {msg.chunks.length} retrieved chunk{msg.chunks.length !== 1 ? 's' : ''}
                        <span style={{ color: '#6c63ff' }}>
                          (top: {msg.chunks[0]?.similarity})
                        </span>
                      </button>

                      {expandedChunks[i] && (
                        <div className="mt-2 flex flex-col gap-2">
                          {msg.chunks.map((chunk, ci) => {
                            const contentKey = `${i}-${ci}`;
                            const showFull = expandedContent[contentKey];
                            return (
                              <div
                                key={ci}
                                className="rounded-xl p-4"
                                style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
                              >
                                <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                                  <span className="text-xs font-medium" style={{ color: '#e8eaf0' }}>
                                    {chunk.doc_title}
                                  </span>
                                  <span
                                    className="text-xs px-2 py-0.5 rounded-full font-mono"
                                    style={{ background: '#22263a', color: '#6c63ff' }}
                                  >
                                    similarity: {chunk.similarity}
                                  </span>
                                </div>
                                <p className="text-xs leading-relaxed" style={{ color: '#8b90a7', fontFamily: 'monospace' }}>
                                  {showFull ? chunk.content : chunk.preview}
                                </p>
                                {chunk.content.length > 300 && (
                                  <button
                                    onClick={() => toggleContent(contentKey)}
                                    className="text-xs mt-2 cursor-pointer"
                                    style={{ color: '#6c63ff', background: 'none', border: 'none', padding: 0 }}
                                  >
                                    {showFull ? 'Show less' : 'Show full content'}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 mb-6">
              <div
                className="px-4 py-3 rounded-2xl rounded-bl-sm"
                style={{ background: '#1a1d27', border: '1px solid #2e3347' }}
              >
                <div className="flex gap-1.5">
                  {[0, 160, 320].map((delay) => (
                    <span
                      key={delay}
                      className="w-2 h-2 rounded-full animate-bounce"
                      style={{ background: '#8b90a7', animationDelay: `${delay}ms` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div
          className="px-6 py-4 flex-shrink-0"
          style={{ borderTop: '1px solid #2e3347', background: '#1a1d27' }}
        >
          <div className="flex gap-3 items-end max-w-3xl">
            <div
              className="flex-1 flex items-end rounded-2xl px-4 py-3"
              style={{ background: '#22263a', border: '1px solid #2e3347' }}
              onFocusCapture={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = '#6c63ff'; }}
              onBlurCapture={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = '#2e3347'; }}
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
                }}
                rows={1}
                placeholder="Ask a test question…"
                className="flex-1 bg-transparent resize-none outline-none text-sm"
                style={{ color: '#e8eaf0', caretColor: '#6c63ff', maxHeight: '120px' }}
                disabled={loading}
              />
            </div>
            <button
              onClick={handleSubmit}
              disabled={!input.trim() || loading}
              className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: '#6c63ff', color: '#fff' }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
