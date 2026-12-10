export const APP_THEMES = [
  {
    id: 'crimson',
    name: 'RIT Crimson',
    tag: 'Signature Red',
    metaColor: '#111113',
    swatches: ['#111113', '#C91F35', '#F04452'],
  },
  {
    id: 'cobalt',
    name: 'Electric Cobalt',
    tag: 'Pro Blue',
    metaColor: '#0B1120',
    swatches: ['#0B1120', '#2563EB', '#60A5FA'],
  },
  {
    id: 'emerald',
    name: 'Emerald Pulse',
    tag: 'Athletic Green',
    metaColor: '#0A1512',
    swatches: ['#0A1512', '#059669', '#34D399'],
  },
  {
    id: 'amber',
    name: 'Solar Gold',
    tag: 'Champion Gold',
    metaColor: '#151109',
    swatches: ['#151109', '#D97706', '#FBBF24'],
  },
  {
    id: 'violet',
    name: 'Royal Violet',
    tag: 'Cyber Purple',
    metaColor: '#120D1D',
    swatches: ['#120D1D', '#7C3AED', '#A78BFA'],
  },
  {
    id: 'light',
    name: 'Daylight Light',
    tag: 'Clean White',
    metaColor: '#F5F6FA',
    swatches: ['#F5F6FA', '#FFFFFF', '#C91F35'],
  },
];

const THEME_STORAGE_KEY = 'ritMobileTheme';

export function getSavedTheme() {
  if (typeof window === 'undefined') return 'crimson';
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return APP_THEMES.some((t) => t.id === saved) ? saved : 'crimson';
}

export function applyAppTheme(themeId) {
  const valid = APP_THEMES.find((t) => t.id === themeId) || APP_THEMES[0];
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', valid.id);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', valid.metaColor);
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(THEME_STORAGE_KEY, valid.id);
  }
  return valid.id;
}
