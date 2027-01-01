import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Music2, Sparkles } from 'lucide-react';
import { hapticDouble, hapticLight } from '../lib/haptics';

const INTEREST_OPTIONS = [
  'Telugu',
  'Hindi',
  'Tamil',
  'English Pop',
  'Lo-Fi Chill',
  'Melody',
  'Hip-Hop',
  'Electronic',
  'Late Night',
  'Devotional',
  'Classical',
  'Workout',
];

export function WelcomeModal({
  onComplete,
}: {
  onComplete: (displayName: string, interests: string[]) => void;
}) {
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  const toggleInterest = (item: string) => {
    hapticLight();
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item].slice(0, 8),
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    hapticDouble();
    onComplete(cleanName, selected);
  };

  return createPortal(
    <div className="welcome-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to OP Player">
      <form className="welcome-card" onSubmit={handleSubmit}>
        <div className="welcome-brand">
          <img src="/icon-192x192.png" alt="OP Player" />
          <div>
            <h2>Welcome to OP Player</h2>
            <span>Your music. Your atmosphere.</span>
          </div>
        </div>

        <label className="welcome-field">
          <span>What should we call you?</span>
          <input
            className="field-input"
            placeholder="Enter your display name"
            value={name}
            autoFocus
            maxLength={36}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>

        <div className="welcome-field">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} color="var(--bg-accent)" /> Pick a few vibes (optional)
          </span>
          <div className="chip-grid">
            {INTEREST_OPTIONS.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`chip ${selected.includes(tag) ? 'active' : ''}`}
                onClick={() => toggleInterest(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          className="pill-btn accent"
          style={{ width: '100%', height: 44, fontSize: '0.92rem' }}
          disabled={!name.trim()}
        >
          <Music2 size={16} /> Start Listening
        </button>
      </form>
    </div>,
    document.body,
  );
}
