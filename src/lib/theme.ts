/** System follows the device; dark and light override it. Kept per browser. */
export type ThemeChoice = 'system' | 'dark' | 'light';

export const THEME_KEY = 'sangam.theme';

export const THEME_LABEL: Record<ThemeChoice, string> = { system: 'System', dark: 'Dark', light: 'Light' };

/**
 * Runs before the page paints (see layout.tsx), so a chosen theme never
 * flashes the other one first. Plain ES5 on purpose: it is inlined as is.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export function readTheme(): ThemeChoice {
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    return t === 'dark' || t === 'light' ? t : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage blocked: the theme still applies for this visit.
  }
}
