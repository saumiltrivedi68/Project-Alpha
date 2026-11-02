'use client';

import { useEffect, useState } from 'react';
import { applyTheme, readTheme, THEME_EVENT, THEME_LABEL, type ThemeChoice } from '@/lib/theme';
import { Icon } from './Icon';

const ORDER: ThemeChoice[] = ['light', 'dark', 'system'];

/** Light (default), dark or system. `compact` is one button that steps through them. */
export function ThemeSwitch({ compact = false, className = 'sideItem' }: { compact?: boolean; className?: string }) {
  const [choice, setChoice] = useState<ThemeChoice>('light');
  useEffect(() => {
    setChoice(readTheme());
    const follow = () => setChoice(readTheme());
    window.addEventListener(THEME_EVENT, follow);
    return () => window.removeEventListener(THEME_EVENT, follow);
  }, []);
  const pick = (c: ThemeChoice) => {
    applyTheme(c);
    setChoice(c);
  };

  if (compact) {
    const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
    const label = `Theme: ${THEME_LABEL[choice]}. Switch to ${THEME_LABEL[next]}`;
    return (
      <button type="button" className={className} onClick={() => pick(next)} title={label} aria-label={label}>
        <Icon name="theme" />
        <span className="sideText">Theme</span>
        <span className="sideText sideEnd sideMeta">{THEME_LABEL[choice]}</span>
      </button>
    );
  }
  return (
    <div className="themeSwitch" role="radiogroup" aria-label="Theme">
      {ORDER.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={choice === c} onClick={() => pick(c)}>
          {THEME_LABEL[c]}
        </button>
      ))}
    </div>
  );
}
