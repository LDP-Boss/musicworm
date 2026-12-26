import { useState } from 'react';
import { AlertTriangle, Bug, ChevronDown, ChevronUp, Home, Trash2, X } from 'lucide-react';
import type { ApiDebugEntry, AppErrorRecord } from '@have-n/shared';
import type { AudioFrameStats } from '../lib/audioEngine';

export function NotFoundGlass({ onGoHome }: { onGoHome: () => void }) {
  return (
    <div className="not-found-view">
      <div className="not-found-card">
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '4rem',
            fontWeight: 700,
            background: 'linear-gradient(135deg, var(--bg-accent), var(--bg-accent-2))',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            lineHeight: 1,
          }}
        >
          404
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', margin: '12px 0 8px' }}>
          Frequency Lost
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', margin: '0 0 22px' }}>
          This route drifted beyond the Music Worm sanctuary. Head back to your live atmosphere.
        </p>
        <button type="button" className="pill-btn accent" onClick={onGoHome}>
          <Home size={15} /> Return to Now Playing
        </button>
      </div>
    </div>
  );
}

export function ErrorModal({
  error,
  onClose,
}: {
  error: AppErrorRecord | null;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!error) return null;

  return (
    <div className="error-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="error-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={20} color="#fb7185" />
            <div>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>{error.title}</h3>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {error.code || 'APP_EVENT'} · {error.timestamp}
              </span>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close error">
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
          {error.userMessage}
        </p>

        {error.technicalDetails && (
          <div>
            <button
              type="button"
              className="chip"
              onClick={() => setExpanded((v) => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {expanded ? 'Hide Technical Layer' : 'Inspect Technical Details'}
            </button>
            {expanded && (
              <pre
                style={{
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(0,0,0,0.45)',
                  fontSize: '0.7rem',
                  fontFamily: 'var(--font-mono)',
                  overflowX: 'auto',
                  maxHeight: 160,
                  color: '#fda4af',
                }}
              >
                {error.technicalDetails}
              </pre>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="pill-btn accent" onClick={onClose}>
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

export function DebugDrawer({
  open,
  entries,
  audioStats,
  onClear,
  onClose,
}: {
  open: boolean;
  entries: ApiDebugEntry[];
  audioStats: AudioFrameStats;
  onClear: () => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <aside className="debug-drawer" aria-label="API Debug Drawer">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderBottom: '1px solid rgba(103,232,249,0.2)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#67e8f9' }}>
          <Bug size={14} /> Music Worm Debug (?debug=1)
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="chip" onClick={onClear} style={{ padding: '4px 8px' }}>
            <Trash2 size={12} />
          </button>
          <button type="button" className="chip" onClick={onClose} style={{ padding: '4px 8px' }}>
            <X size={12} />
          </button>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          gap: 14,
          padding: '8px 14px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <span>BASS {(audioStats.bass * 100).toFixed(0)}%</span>
        <span>MID {(audioStats.mid * 100).toFixed(0)}%</span>
        <span>HIGH {(audioStats.high * 100).toFixed(0)}%</span>
        <span style={{ color: audioStats.isBeatHit ? '#34d399' : '#64748b' }}>
          {audioStats.isBeatHit ? 'BEAT HIT' : 'idle'}
        </span>
      </div>
      <div style={{ overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {entries.length === 0 ? (
          <div style={{ color: '#94a3b8' }}>No API requests logged yet. Try searching or changing tracks.</div>
        ) : (
          entries.map((e) => (
            <div
              key={e.id}
              style={{
                padding: '7px 9px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.04)',
                border: `1px solid ${e.error ? 'rgba(244,63,94,0.4)' : 'rgba(103,232,249,0.16)'}`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ color: e.error ? '#fb7185' : '#67e8f9' }}>
                  {e.method} {e.status || 'ERR'} · {e.latencyMs}ms {e.cache ? `[${e.cache}]` : ''}
                </span>
                <span style={{ color: '#64748b' }}>{e.timestamp}</span>
              </div>
              <div style={{ color: '#cbd5e1', wordBreak: 'break-all', marginTop: 2 }}>{e.url}</div>
              {e.error && <div style={{ color: '#fda4af', marginTop: 2 }}>{e.error}</div>}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
