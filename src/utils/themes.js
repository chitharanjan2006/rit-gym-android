export const APP_THEMES = [
  {
    id: 'crimson',
    name: 'Crimson Power',
    tag: 'Signature Red & Obsidian',
    metaColor: '#0F1013',
    swatches: ['#0F1013', '#C91F35', '#E6394E'],
  },
  {
    id: 'cobalt',
    name: 'Electric Blue',
    tag: 'Cobalt & Deep Navy',
    metaColor: '#0B111E',
    swatches: ['#0B111E', '#2563EB', '#3B82F6'],
  },
  {
    id: 'emerald',
    name: 'Emerald Force',
    tag: 'Athletic Carbon Green',
    metaColor: '#091310',
    swatches: ['#091310', '#059669', '#10B981'],
  },
  {
    id: 'violet',
    name: 'Royal Purple',
    tag: 'Imperial Midnight',
    metaColor: '#100C1A',
    swatches: ['#100C1A', '#7C3AED', '#8B5CF6'],
  },
  {
    id: 'amber',
    name: 'Amber Energy',
    tag: 'Championship Gold',
    metaColor: '#14110B',
    swatches: ['#14110B', '#D97706', '#F59E0B'],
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
