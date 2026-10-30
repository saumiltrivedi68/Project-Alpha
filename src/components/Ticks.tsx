import type { TaskMix } from '@/lib/health';

const ORDER: (keyof TaskMix)[] = ['done', 'blocked', 'overdue', 'open'];

export function mixSentence(mix: TaskMix): string {
  const parts = ORDER.filter((k) => mix[k] > 0).map((k) => `${mix[k]} ${k}`);
  return parts.length ? parts.join(', ') : 'No tasks';
}

/**
 * One small square per task: done, blocked, overdue, then open. Past `max`
 * tasks the squares would wrap into a wall, so it becomes a proportional bar.
 */
export function Ticks({ mix, max = 34, small = false }: { mix: TaskMix; max?: number; small?: boolean }) {
  const total = ORDER.reduce((sum, k) => sum + mix[k], 0);
  if (total === 0) return null;
  const label = mixSentence(mix);

  if (total > max) {
    return (
      <span className="mixBar" role="img" aria-label={label}>
        {ORDER.filter((k) => mix[k] > 0).map((k) => (
          <i key={k} className={k} style={{ flex: mix[k] }} />
        ))}
      </span>
    );
  }
  return (
    <span className={`ticks${small ? ' small' : ''}`} role="img" aria-label={label}>
      {ORDER.flatMap((k) => Array.from({ length: mix[k] }, (_, i) => <i key={`${k}${i}`} className={k} />))}
    </span>
  );
}
