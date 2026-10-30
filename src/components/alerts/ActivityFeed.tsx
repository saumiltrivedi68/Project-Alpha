'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { type ActivityEntry, type ActivityKind, demoActivity, describeActivity } from '@/lib/activity';
import { createClient } from '@/lib/supabase/client';
import { readableTasks } from '@/lib/views';
import { useEdit } from '../edit/EditContext';

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

/** What changed recently, in the parts of the space this person can see. */
export function ActivityFeed() {
  const { snapshot, open } = useEdit();
  const [rows, setRows] = useState<ActivityEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const readable = useMemo(() => new Set(readableTasks(snapshot).map((t) => t.id)), [snapshot]);

  useEffect(() => {
    if (snapshot.demo) {
      setRows(demoActivity(snapshot));
      return;
    }
    let live = true;
    void createClient()
      .from('activity')
      .select('id, kind, actor_member_id, task_id, node_id, subject_member_id, detail, created_at')
      .eq('space_id', snapshot.space.id)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error: e }) => {
        if (!live) return;
        if (e) return setError('Activity could not be loaded. Try again in a moment.');
        setRows(
          (data ?? []).map((r) => ({
            id: r.id,
            kind: r.kind as ActivityKind,
            actorMemberId: r.actor_member_id,
            taskId: r.task_id,
            nodeId: r.node_id,
            subjectMemberId: r.subject_member_id,
            detail: (r.detail ?? {}) as Record<string, unknown>,
            createdAt: r.created_at,
          })),
        );
      });
    return () => {
      live = false;
    };
  }, [snapshot]);

  if (error) return <p className="formError">{error}</p>;
  if (!rows) return <p className="muted">Loading…</p>;
  if (rows.length === 0) return <p className="muted">Nothing has happened yet in the parts of this space you can see.</p>;

  return (
    <div className="activity">
      {rows.map((e, i) => {
        const line = describeActivity(e, snapshot.members, snapshot.me.id);
        const newDay = i === 0 || dayOf(rows[i - 1].createdAt) !== dayOf(e.createdAt);
        return (
          <Fragment key={e.id}>
            {newDay && <h4 className="label">{dayOf(e.createdAt)}</h4>}
            <p className={`activityLine ${e.kind}`}>
              <span className="mono ts">{timeOf(e.createdAt)}</span>
              <span>
                <b>{line.who}</b> {line.before}{' '}
                {line.title &&
                  (line.taskId && readable.has(line.taskId) ? (
                    <button type="button" className="linkish" onClick={() => open({ kind: 'task', taskId: line.taskId! })}>
                      {line.title}
                    </button>
                  ) : (
                    <i>{line.title}</i>
                  ))}
                {line.after}
              </span>
            </p>
          </Fragment>
        );
      })}
      <p className="hint">Only changes to tasks and teams you can see are listed.</p>
    </div>
  );
}
