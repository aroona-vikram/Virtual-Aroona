'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminShell from '../components/AdminShell';
import { adminJson, adminFetch, AuthError } from '../../lib/api';

// ─── Types ────────────────────────────────────────────────────────────────────

interface SourceRow {
  source_name: string;
  chunk_count: number;
  first_created: string;
}

interface ChunkRow {
  id: number;
  doc_title: string;
  source_name: string;
  preview: string;
  created_at: string;
}

interface ChunkFull {
  id: number;
  doc_title: string;
  content: string;
  source_name: string;
  created_at: string;
}

type PanelMode = 'none' | 'add' | 'edit' | 'upload';

const ACCEPTED = '.md,.txt,.docx,.pdf,.xlsx,.xls,.csv';

const FILE_ICONS: Record<string, string> = {
  md: '📝', txt: '📄', docx: '📘', pdf: '🔴', xlsx: '🟢', xls: '🟢', csv: '📊',
};

function fileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return FILE_ICONS[ext] ?? '📎';
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function KnowledgePage() {
  const router = useRouter();

  // Grouped document sources
  const [sources, setSources]         = useState<SourceRow[]>([]);
  const [loadingSrc, setLoadingSrc]   = useState(true);

  // Expanded source — shows its chunks
  const [expanded, setExpanded]         = useState<string | null>(null);
  const [expandedChunks, setExpandedChunks] = useState<ChunkRow[]>([]);
  const [loadingChunks, setLoadingChunks]   = useState(false);

  // Panel state
  const [panel, setPanel]           = useState<PanelMode>('none');
  const [editDoc, setEditDoc]       = useState<ChunkFull | null>(null);
  const [formTitle, setFormTitle]   = useState('');
  const [formContent, setFormContent] = useState('');
  const [saving, setSaving]         = useState(false);
  const [saveError, setSaveError]   = useState('');

  // Delete confirms
  const [deleteChunkId, setDeleteChunkId]     = useState<number | null>(null);
  const [deleteSource, setDeleteSource]       = useState<string | null>(null);

  // File upload
  const [dragOver, setDragOver]       = useState(false);
  const [uploadFile, setUploadFile]   = useState<File | null>(null);
  const [uploading, setUploading]     = useState(false);
  const [uploadResult, setUploadResult] = useState<string | null>(null);
  const [uploadError, setUploadError]   = useState('');
  const fileInputRef                    = useRef<HTMLInputElement>(null);

  // ── Load sources ────────────────────────────────────────────────────────────

  const loadSources = useCallback(() => {
    setLoadingSrc(true);
    adminJson<SourceRow[]>('/admin/knowledge/sources')
      .then((data) => {
        console.log('Loaded sources:', data);
        // Filter out sources with empty names
        const validSources = data.filter(src => src.source_name && src.source_name.trim() !== '');
        if (validSources.length !== data.length) {
          console.warn(`Filtered out ${data.length - validSources.length} sources with empty names`);
        }
        setSources(validSources);
      })
      .catch((err) => { 
        console.error('Error loading sources:', err);
        if (err instanceof AuthError) router.push('/admin/login'); 
      })
      .finally(() => setLoadingSrc(false));
  }, [router]);

  useEffect(() => { loadSources(); }, [loadSources]);

  // ── Expand source ───────────────────────────────────────────────────────────

  async function toggleSource(name: string) {
    if (expanded === name) { setExpanded(null); setExpandedChunks([]); return; }
    setExpanded(name);
    setLoadingChunks(true);
    try {
      const all = await adminJson<ChunkRow[]>('/admin/knowledge');
      setExpandedChunks(all.filter((c) => c.source_name === name));
    } catch (err) {
      if (err instanceof AuthError) router.push('/admin/login');
    } finally {
      setLoadingChunks(false);
    }
  }

  // ── Edit chunk ──────────────────────────────────────────────────────────────

  async function openEdit(id: number) {
    setSaveError('');
    try {
      const doc = await adminJson<ChunkFull>(`/admin/knowledge/${id}`);
      setEditDoc(doc);
      setFormTitle(doc.doc_title);
      setFormContent(doc.content);
      setPanel('edit');
    } catch (err) {
      if (err instanceof AuthError) router.push('/admin/login');
    }
  }

  function openAdd() {
    setFormTitle(''); setFormContent(''); setEditDoc(null); setSaveError('');
    setPanel('add');
  }

  async function handleSave() {
    if (!formTitle.trim() || !formContent.trim()) return;
    setSaving(true); setSaveError('');
    try {
      if (panel === 'add') {
        await adminJson('/admin/knowledge', { method: 'POST', body: JSON.stringify({ title: formTitle.trim(), content: formContent.trim() }) });
      } else if (panel === 'edit' && editDoc) {
        await adminJson(`/admin/knowledge/${editDoc.id}`, { method: 'PUT', body: JSON.stringify({ title: formTitle.trim(), content: formContent.trim() }) });
      }
      setPanel('none');
      loadSources();
      if (expanded) { setExpanded(null); setExpandedChunks([]); }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    } finally { setSaving(false); }
  }

  // ── Delete chunk ────────────────────────────────────────────────────────────

  async function handleDeleteChunk(id: number) {
    try {
      await adminFetch(`/admin/knowledge/${id}`, { method: 'DELETE' });
      setDeleteChunkId(null);
      loadSources();
      if (expanded) {
        setExpandedChunks((prev) => prev.filter((c) => c.id !== id));
      }
    } catch (err) {
      if (err instanceof AuthError) router.push('/admin/login');
    }
  }

  // ── Delete whole source ─────────────────────────────────────────────────────

  async function handleDeleteSource(name: string) {
    if (!name || name.trim() === '') {
      console.error('Cannot delete source: empty name');
      return;
    }
    try {
      await adminFetch(`/admin/knowledge/by-source/${encodeURIComponent(name)}`, { method: 'DELETE' });
      setDeleteSource(null);
      setExpanded(null);
      setExpandedChunks([]);
      loadSources();
    } catch (err) {
      console.error('Delete source error:', err);
      if (err instanceof AuthError) router.push('/admin/login');
    }
  }

  // ── File upload ─────────────────────────────────────────────────────────────

  function handleFileDrop(e: React.DragEvent) {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) { setUploadFile(file); setUploadError(''); setUploadResult(null); setPanel('upload'); }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) { setUploadFile(file); setUploadError(''); setUploadResult(null); setPanel('upload'); }
    e.target.value = '';
  }

  async function handleUpload() {
    if (!uploadFile) return;
    setUploading(true); setUploadError(''); setUploadResult(null);
    const formData = new FormData();
    formData.append('file', uploadFile);
    try {
      const res = await adminFetch('/admin/knowledge/upload', { method: 'POST', headers: {}, body: formData });
      if (!res.ok) {
        const d = await res.json() as { message?: string };
        setUploadError(d.message ?? 'Upload failed');
        return;
      }
      const data = await res.json() as { chunks_created: number; source_name: string };
      setUploadResult(`Uploaded "${data.source_name}" — ${data.chunks_created} chunk${data.chunks_created !== 1 ? 's' : ''} embedded.`);
      setUploadFile(null);
      loadSources();
    } catch {
      setUploadError('Upload failed — make sure the backend is running.');
    } finally { setUploading(false); }
  }

  const totalChunks = sources.reduce((s, r) => s + r.chunk_count, 0);

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <AdminShell>
      <div className="p-8 max-w-5xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-semibold" style={{ color: '#e8eaf0' }}>Knowledge Base</h1>
            <p className="text-xs mt-0.5" style={{ color: '#8b90a7' }}>
              {sources.length} document{sources.length !== 1 ? 's' : ''} · {totalChunks} chunk{totalChunks !== 1 ? 's' : ''}
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => { fileInputRef.current?.click(); }}
              className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
              style={{ background: '#22263a', color: '#e8eaf0', border: '1px solid #2e3347' }}>
              ↑ Upload file
            </button>
            <button onClick={openAdd}
              className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
              style={{ background: '#6c63ff', color: '#fff' }}>
              + Add manually
            </button>
          </div>
          <input ref={fileInputRef} type="file" accept={ACCEPTED} className="hidden" onChange={handleFileSelect} />
        </div>

        {/* Upload result banner */}
        {uploadResult && (
          <div className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center justify-between"
            style={{ background: 'rgba(74,222,128,0.08)', border: '1px solid rgba(74,222,128,0.25)', color: '#4ade80' }}>
            ✓ {uploadResult}
            <button onClick={() => setUploadResult(null)} style={{ background: 'none', border: 'none', color: '#4ade80', cursor: 'pointer' }}>✕</button>
          </div>
        )}

        {/* Drag-and-drop zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleFileDrop}
          className="mb-6 rounded-2xl flex flex-col items-center justify-center py-8 cursor-pointer"
          style={{
            border: `2px dashed ${dragOver ? '#6c63ff' : '#2e3347'}`,
            background: dragOver ? 'rgba(108,99,255,0.05)' : 'transparent',
            transition: 'all 0.15s',
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <span className="text-2xl mb-2">📂</span>
          <p className="text-sm" style={{ color: '#8b90a7' }}>
            Drag &amp; drop a file here, or <span style={{ color: '#6c63ff' }}>click to browse</span>
          </p>
          <p className="text-xs mt-1" style={{ color: '#4a4f6a' }}>
            Supported: .md, .txt, .docx, .pdf, .xlsx, .xls, .csv
          </p>
        </div>

        {/* Documents grouped by source */}
        {loadingSrc ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>Loading…</p>
        ) : sources.length === 0 ? (
          <p className="text-sm" style={{ color: '#8b90a7' }}>No documents yet. Upload a file or add one manually.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {sources.map((src) => {
              const isOpen = expanded === src.source_name;
              return (
                <div key={src.source_name} className="rounded-2xl overflow-hidden"
                  style={{ border: '1px solid #2e3347', background: '#0f1117' }}>

                  {/* Source header row */}
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="text-lg flex-shrink-0">{fileIcon(src.source_name)}</span>
                    <button onClick={() => toggleSource(src.source_name)}
                      className="flex-1 text-left cursor-pointer font-medium text-sm"
                      style={{ color: '#e8eaf0', background: 'none', border: 'none', padding: 0 }}>
                      {src.source_name}
                    </button>
                    <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0"
                      style={{ background: '#22263a', color: '#8b90a7' }}>
                      {src.chunk_count} chunk{src.chunk_count !== 1 ? 's' : ''}
                    </span>
                    <span className="text-xs flex-shrink-0 hidden sm:block"
                      style={{ color: '#4a4f6a' }}>{formatDate(src.first_created)}</span>
                    <button onClick={() => toggleSource(src.source_name)}
                      className="text-xs px-2 py-1 rounded cursor-pointer flex-shrink-0"
                      style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}>
                      {isOpen ? '▲ Collapse' : '▼ Expand'}
                    </button>
                    <button onClick={() => {
                      console.log('Delete source clicked for:', src.source_name, 'Type:', typeof src.source_name);
                      if (!src.source_name || src.source_name.trim() === '') {
                        console.error('Cannot delete: source name is empty or undefined');
                        return;
                      }
                      setDeleteSource(src.source_name);
                    }}
                      className="text-xs px-2 py-1 rounded cursor-pointer flex-shrink-0"
                      style={{ color: '#f87171', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}>
                      Delete all
                    </button>
                  </div>

                  {/* Expanded chunks */}
                  {isOpen && (
                    <div style={{ borderTop: '1px solid #2e3347' }}>
                      {loadingChunks ? (
                        <p className="text-xs px-4 py-3" style={{ color: '#8b90a7' }}>Loading chunks…</p>
                      ) : expandedChunks.length === 0 ? (
                        <p className="text-xs px-4 py-3" style={{ color: '#8b90a7' }}>No chunks found.</p>
                      ) : (
                        expandedChunks.map((chunk, ci) => (
                          <div key={chunk.id}
                            className="flex items-start gap-3 px-4 py-3"
                            style={{ borderTop: ci > 0 ? '1px solid #1a1d27' : undefined, background: '#13161f' }}>
                            <span className="text-xs font-mono mt-0.5 flex-shrink-0"
                              style={{ color: '#4a4f6a' }}>#{ci + 1}</span>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium mb-0.5" style={{ color: '#c4c8da' }}>
                                {chunk.doc_title}
                              </p>
                              <p className="text-xs truncate" style={{ color: '#8b90a7' }}>
                                {chunk.preview}
                              </p>
                            </div>
                            <div className="flex gap-1.5 flex-shrink-0">
                              <button onClick={() => openEdit(chunk.id)}
                                className="text-xs px-2 py-1 rounded cursor-pointer"
                                style={{ color: '#8b90a7', background: '#22263a', border: '1px solid #2e3347' }}>
                                Edit
                              </button>
                              <button onClick={() => setDeleteChunkId(chunk.id)}
                                className="text-xs px-2 py-1 rounded cursor-pointer"
                                style={{ color: '#f87171', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}>
                                ✕
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Upload panel ────────────────────────────────────────────────────── */}
      {panel === 'upload' && uploadFile && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ background: 'rgba(0,0,0,0.6)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setPanel('none'); }}>
          <div className="w-full max-w-md rounded-2xl p-6 flex flex-col gap-4"
            style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>Upload Document</h2>
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl"
              style={{ background: '#22263a', border: '1px solid #2e3347' }}>
              <span className="text-2xl">{fileIcon(uploadFile.name)}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate" style={{ color: '#e8eaf0' }}>{uploadFile.name}</p>
                <p className="text-xs" style={{ color: '#8b90a7' }}>
                  {(uploadFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <button onClick={() => { setUploadFile(null); setPanel('none'); }}
                style={{ color: '#8b90a7', background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: '#8b90a7' }}>
              The file will be extracted, split into chunks, and embedded into the knowledge base.
              All chunks will be grouped under the filename <strong style={{ color: '#c4c8da' }}>{uploadFile.name}</strong>.
            </p>
            {uploadError && <p className="text-xs" style={{ color: '#f87171' }}>{uploadError}</p>}
            <div className="flex gap-3 justify-end">
              <button onClick={() => { setUploadFile(null); setPanel('none'); }}
                className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>
                Cancel
              </button>
              <button onClick={handleUpload} disabled={uploading}
                className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer disabled:opacity-50"
                style={{ background: '#6c63ff', color: '#fff' }}>
                {uploading ? 'Uploading & embedding…' : 'Upload & Embed'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add / Edit panel ────────────────────────────────────────────────── */}
      {(panel === 'add' || panel === 'edit') && (
        <div className="fixed inset-0 flex items-end sm:items-center justify-center z-50 p-4"
          style={{ background: 'rgba(0,0,0,0.6)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setPanel('none'); }}>
          <div className="w-full max-w-2xl rounded-2xl p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
            <h2 className="text-base font-semibold" style={{ color: '#e8eaf0' }}>
              {panel === 'add' ? 'Add Document Chunk' : 'Edit Chunk'}
            </h2>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: '#8b90a7' }}>Title</label>
              <input value={formTitle} onChange={(e) => setFormTitle(e.target.value)}
                className="w-full rounded-xl px-4 py-3 text-sm outline-none"
                style={{ background: '#22263a', border: '1px solid #2e3347', color: '#e8eaf0' }}
                onFocus={(e) => { e.currentTarget.style.borderColor = '#6c63ff'; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = '#2e3347'; }}
                placeholder="e.g. Why RAG Instead of Fine-Tuning" />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: '#8b90a7' }}>Content</label>
              <textarea value={formContent} onChange={(e) => setFormContent(e.target.value)}
                rows={12} className="w-full rounded-xl px-4 py-3 text-sm outline-none resize-y font-mono"
                style={{ background: '#22263a', border: '1px solid #2e3347', color: '#e8eaf0' }}
                onFocus={(e) => { e.currentTarget.style.borderColor = '#6c63ff'; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = '#2e3347'; }}
                placeholder="Document content…" />
            </div>
            {saveError && <p className="text-xs" style={{ color: '#f87171' }}>{saveError}</p>}
            {panel === 'edit' && (
              <p className="text-xs" style={{ color: '#8b90a7' }}>Saving will re-embed this chunk.</p>
            )}
            <div className="flex gap-3 justify-end">
              <button onClick={() => setPanel('none')}
                className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>Cancel</button>
              <button onClick={handleSave} disabled={saving || !formTitle.trim() || !formContent.trim()}
                className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer disabled:opacity-50"
                style={{ background: '#6c63ff', color: '#fff' }}>
                {saving ? (panel === 'add' ? 'Embedding…' : 'Re-embedding…') : (panel === 'add' ? 'Add & Embed' : 'Save & Re-embed')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete chunk confirm ─────────────────────────────────────────────── */}
      {deleteChunkId !== null && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
            <h2 className="text-base font-semibold mb-2" style={{ color: '#e8eaf0' }}>Delete chunk?</h2>
            <p className="text-sm mb-6" style={{ color: '#8b90a7' }}>This removes the chunk and its embedding permanently.</p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setDeleteChunkId(null)} className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>Cancel</button>
              <button onClick={() => handleDeleteChunk(deleteChunkId)}
                className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
                style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete source confirm ────────────────────────────────────────────── */}
      {deleteSource !== null && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6" style={{ background: '#1a1d27', border: '1px solid #2e3347' }}>
            <h2 className="text-base font-semibold mb-2" style={{ color: '#e8eaf0' }}>Delete entire document?</h2>
            <p className="text-sm mb-2" style={{ color: '#8b90a7' }}>
              This will delete <strong style={{ color: '#e8eaf0' }}>{sources.find((s) => s.source_name === deleteSource)?.chunk_count ?? '?'} chunk(s)</strong> from:
            </p>
            <p className="text-sm mb-6 font-medium truncate" style={{ color: '#c4c8da' }}>{deleteSource}</p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setDeleteSource(null)} className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ background: '#22263a', color: '#8b90a7', border: '1px solid #2e3347' }}>Cancel</button>
              <button onClick={() => handleDeleteSource(deleteSource!)}
                className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
                style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}>
                Delete all chunks
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
