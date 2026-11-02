/**
 * Light is the default. Dark and "system" (follow the device) are opt-in,
 * kept per browser. With no choice stored the page has no data-theme and the
 * light tokens on :root apply.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_KEY = 'sangam.theme';
/** The laptop sidebar can shrink to icons; also applied before paint. */
export const SIDEBAR_KEY = 'sangam.sidebar';

export const THEME_LABEL: Record<ThemeChoice, string> = { light: 'Light', dark: 'Dark', system: 'System' };

/**
 * Runs before the page paints (see layout.tsx), so a chosen theme never
 * flashes the other one first. Plain ES5 on purpose: it is inlined as is.
 */
export const THEME_SCRIPT = `try{var d=document.documentElement,t=localStorage.getItem('${THEME_KEY}');if(t==='dark'||t==='system')d.setAttribute('data-theme',t);if(localStorage.getItem('${SIDEBAR_KEY}')==='collapsed')d.setAttribute('data-sidebar','collapsed')}catch(e){}`;

export function readTheme(): ThemeChoice {
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    return t === 'dark' || t === 'system' ? t : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'light') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  try {
    if (choice === 'light') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage blocked: the theme still applies for this visit.
  }
  // Every theme control on the page follows, wherever the change came from.
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: choice }));
}

export const THEME_EVENT = 'sangam:theme';

export function sidebarCollapsed(): boolean {
  return document.documentElement.getAttribute('data-sidebar') === 'collapsed';
}

export function setSidebarCollapsed(collapsed: boolean): void {
  const root = document.documentElement;
  if (collapsed) root.setAttribute('data-sidebar', 'collapsed');
  else root.removeAttribute('data-sidebar');
  try {
    if (collapsed) window.localStorage.setItem(SIDEBAR_KEY, 'collapsed');
    else window.localStorage.removeItem(SIDEBAR_KEY);
  } catch {
    // Storage blocked: it still applies for this visit.
  }
}
