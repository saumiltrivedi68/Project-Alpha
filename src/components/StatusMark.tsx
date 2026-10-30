import type { Health } from '@/lib/types';

export const HEALTH_LABEL: Record<Health, string> = {
  ok: 'On track',
  risk: 'At risk',
  blocked: 'Blocked',
};

/** A status as a shape plus a word, so it never depends on colour alone. */
export function StatusMark({ health, hideLabel = false }: { health: Health; hideLabel?: boolean }) {
  return (
    <span className={`mark ${health}`}>
      <span className="shape" aria-hidden="true" />
      {hideLabel ? <span className="sr-only">{HEALTH_LABEL[health]}</span> : HEALTH_LABEL[health]}
    </span>
  );
}
