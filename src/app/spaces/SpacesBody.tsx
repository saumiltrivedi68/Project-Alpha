import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { PageTop } from '@/components/PageTop';
import { countdownLabel } from '@/lib/format';

const ROLE: Record<string, string> = { coordinator: 'Coordinator', head: 'Head', sub_head: 'Sub-head', member: 'Member' };

export interface SpaceRow {
  role: string;
  space: { id: string; name: string; event_date: string | null };
}

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The signed-in home: your spaces as cards, then making or joining one. */
export function SpacesBody({
  spaces,
  email,
  today,
  error,
  loadError,
  createAction,
  joinAction,
}: {
  spaces: SpaceRow[];
  email: string | null;
  today: string;
  error: string | null;
  loadError: boolean;
  createAction: (form: FormData) => void | Promise<void>;
  joinAction: (form: FormData) => void | Promise<void>;
}) {
  return (
    <main className="page wide">
      <PageTop>
        <form action="/auth/signout" method="post">
          <button type="submit" className="button secondary">
            <Icon name="logout" size={18} />
            Sign out
          </button>
        </form>
      </PageTop>
      <div className="spacesHead">
        <h1>Your spaces</h1>
        <p className="muted">{email ? `Signed in as ${email}` : 'Signed in'}</p>
      </div>

      {error && (
        <p className="formError" role="alert">
          {error}
        </p>
      )}
      {loadError && (
        <p className="formError" role="alert">
          Could not load your spaces. Please refresh.
        </p>
      )}

      {spaces.length === 0 && !loadError ? (
        <section className="empty">
          <h3>No spaces yet</h3>
          <p>Create one for your fest or project below, or paste the invite link someone sent you.</p>
        </section>
      ) : (
        <ul className="spaceCards">
          {spaces.map(({ role, space }) => {
            const countdown = countdownLabel(space.event_date, today);
            return (
              <li key={space.id}>
                <Link href={`/spaces/${space.id}`}>
                  <span className="spaceTop">
                    <span className="logo" aria-hidden="true">
                      {space.name.trim().charAt(0).toUpperCase() || 'S'}
                    </span>
                    <span className="tag">{ROLE[role] ?? 'Member'}</span>
                  </span>
                  <strong>{space.name}</strong>
                  <span className="spaceWhen">
                    {space.event_date ? (
                      <>
                        {longDate(space.event_date)}
                        {countdown && <b className="mono">{countdown.replace('T-', 'T−')}</b>}
                      </>
                    ) : (
                      'No event date yet'
                    )}
                  </span>
                  <span className="spaceGo">
                    Open
                    <Icon name="arrowR" size={16} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <div className="spaceForms">
        <section className="panel">
          <div className="panelHead">
            <h2>Create a space</h2>
          </div>
          <form action={createAction} className="form">
            <label>
              Name
              <input name="name" required maxLength={120} placeholder="Antaragni '26" />
            </label>
            <label>
              Event date (you can set it later)
              <input name="eventDate" type="date" />
            </label>
            <button type="submit" className="button">
              <Icon name="plus" size={16} />
              Create space
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panelHead">
            <h2>Join with an invite</h2>
          </div>
          <form action={joinAction} className="form">
            <label>
              Invite link or code
              <input name="code" required placeholder="Paste it here" autoComplete="off" />
            </label>
            <p className="hint">The coordinator of a space can copy its invite link from the space’s More menu.</p>
            <button type="submit" className="button secondary">
              Continue
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
