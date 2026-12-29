// Shared display helpers. Presentation only — no data transformation that the
// API does not already provide.

export const fmtDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
};

export const fmtTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

/** "90" → "1 h 30 min", "45" → "45 min" */
export const fmtDuration = (mins?: number | null): string => {
  const n = Number(mins);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
};

/** seconds → MM:SS, or HH:MM:SS past an hour */
export const fmtClock = (secs: number): string => {
  const safe = Math.max(0, Math.floor(secs));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/** Exam window: "12 Mar 2026, 10:00 – 12 Mar 2026, 12:00" */
export const fmtWindow = (starts?: string | null, ends?: string | null): string => {
  if (!starts || !ends) return '—';
  const s = new Date(starts);
  const e = new Date(ends);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '—';
  const sameDay = s.toDateString() === e.toDateString();
  return sameDay ? `${fmtDate(starts)}, ${fmtTime(starts)} – ${fmtTime(ends)}` : `${fmtDateTime(starts)} – ${fmtDateTime(ends)}`;
};

/** Pass mark used across the student and admin result views. */
export const PASS_MARK = 50;

export const pct = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const scoreTone = (percentage: number): 'ok' | 'warn' | 'bad' =>
  percentage >= 75 ? 'ok' : percentage >= PASS_MARK ? 'warn' : 'bad';

export const initials = (name?: string | null): string =>
  (name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '—';
