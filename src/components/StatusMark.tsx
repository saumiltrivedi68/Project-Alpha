import type { Health } from '@/lib/types';

export const HEALTH_LABEL: Record<Health, string> = {
  ok: 'On track',
  risk: 'At risk',
  blocked: 'Blocked',
};

/** Circle for on track, diamond for at risk, square for blocked. */
export function Shape({ health, size = 9 }: { health: Health; size?: number }) {
  return (
    <svg className={`shape ${health}`} width={size} height={size} viewBox="0 0 10 10" aria-hidden="true">
      {health === 'ok' && <circle cx="5" cy="5" r="4.2" />}
      {health === 'risk' && <path d="M5 .4 9.6 5 5 9.6.4 5z" />}
      {health === 'blocked' && <rect x=".9" y=".9" width="8.2" height="8.2" />}
    </svg>
  );
}

/** A status as a shape plus a word, so it never depends on colour alone. */
export function StatusMark({ health, hideLabel = false }: { health: Health; hideLabel?: boolean }) {
  return (
    <span className={`mark ${health}`}>
      <Shape health={health} />
      {hideLabel ? <span className="sr-only">{HEALTH_LABEL[health]}</span> : HEALTH_LABEL[health]}
    </span>
  );
}
