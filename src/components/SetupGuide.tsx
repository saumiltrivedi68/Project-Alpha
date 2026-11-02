'use client';

import { useEffect, useState } from 'react';
import type { SetupProgress, SetupStepId } from '@/lib/setup';
import { Icon } from './Icon';

const ACTION: Record<SetupStepId, string> = {
  date: 'Set the date',
  teams: 'Add a team',
  heads: 'Choose a head',
  invite: 'Copy invite link',
  place: 'Open people',
  task: 'Add a task',
};

const hiddenKey = (spaceId: string) => `sangam.setup.hidden.${spaceId}`;

export function setupHidden(spaceId: string): boolean {
  try {
    return window.localStorage.getItem(hiddenKey(spaceId)) === '1';
  } catch {
    return false;
  }
}

/**
 * The coordinator's first steps, each ticking itself off from what is in the
 * space. Hidden for good once every step is done, or when dismissed.
 */
export function SetupGuide({
  spaceId,
  spaceName,
  progress,
  onAction,
}: {
  spaceId: string;
  spaceName: string;
  progress: SetupProgress;
  onAction: (step: SetupStepId) => void;
}) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(setupHidden(spaceId)), [spaceId]);
  if (hidden || progress.complete) return null;

  const hide = () => {
    try {
      window.localStorage.setItem(hiddenKey(spaceId), '1');
    } catch {
      // Storage blocked: hidden for this visit only.
    }
    setHidden(true);
  };
  const pct = Math.round((100 * progress.done) / progress.steps.length);

  return (
    <section className="panel setup" aria-labelledby="setup-title">
      <div className="setupHead">
        <div>
          <h2 id="setup-title">Get {spaceName} ready</h2>
          <p className="muted">
            {progress.done} of {progress.steps.length} done. Each step ticks itself off as you go.
          </p>
        </div>
        <span className="progress setupBar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Setup progress">
          <i style={{ width: `${pct}%` }} />
        </span>
        <button type="button" className="button quiet small" onClick={hide}>
          Hide
        </button>
      </div>
      <ol className="setupSteps">
        {progress.steps.map((step, i) => (
          <li key={step.id} className={`${step.done ? 'done' : ''}${progress.next === step.id ? ' next' : ''}`}>
            <span className="setupMark" aria-hidden="true">
              {step.done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <span className="setupText">
              <b>
                {step.title}
                <span className="sr-only">{step.done ? ', done' : ', to do'}</span>
              </b>
              <span>{step.detail}</span>
            </span>
            {!step.done && (
              <button
                type="button"
                className={`button small${progress.next === step.id ? '' : ' secondary'}`}
                onClick={() => onAction(step.id)}
              >
                {step.id === 'invite' && <Icon name="copy" size={15} />}
                {ACTION[step.id]}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
