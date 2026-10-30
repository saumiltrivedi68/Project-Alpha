'use client';

import { useEffect, useState } from 'react';
import { applyTheme, readTheme, THEME_LABEL, type ThemeChoice } from '@/lib/theme';
import { Icon } from './Icon';

const ORDER: ThemeChoice[] = ['system', 'dark', 'light'];

/** System, dark or light. `compact` is one button that steps through them, for the rail. */
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  useEffect(() => setChoice(readTheme()), []);
  const pick = (c: ThemeChoice) => {
    applyTheme(c);
    setChoice(c);
  };

  if (compact) {
    const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
    return (
      <button type="button" className="themeStep" onClick={() => pick(next)} title={`Theme: ${THEME_LABEL[choice]}. Switch to ${THEME_LABEL[next]}`}>
        <Icon name="theme" label={`Theme: ${THEME_LABEL[choice]}. Switch to ${THEME_LABEL[next]}`} />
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
