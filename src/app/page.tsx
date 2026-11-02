import Link from 'next/link';
import { HeroPreview } from '@/components/landing/HeroPreview';
import { Icon } from '@/components/Icon';
import { Shape } from '@/components/StatusMark';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { supabaseEnv } from '@/lib/supabase/env';

// The preview's dates are relative to today, so render per request.
export const dynamic = 'force-dynamic';

const PROBLEMS = [
  {
    key: 'structure',
    title: 'See the whole event at once',
    body: 'Every team and sub-team on one tree, with who leads each. A team shows the worst status below it, so trouble rises to the top on its own.',
  },
  {
    key: 'accountability',
    title: 'Nothing slips quietly',
    body: 'Every task has an owner and a date. A reminder goes out before it is due; overdue work goes to the person above, then to the coordinator.',
  },
  {
    key: 'contribution',
    title: 'Easy to pitch in',
    body: 'Small jobs go on an open board, and anyone claims one with a tap. Asking for more time, for help or to hand a task over is one request.',
  },
  {
    key: 'imbalance',
    title: 'Fair shares, in plain numbers',
    body: 'Heads see who has nothing assigned and who carries far more than the team’s average, so work is shared out before someone burns out.',
  },
] as const;

/** Small drawings made from the app's own parts, one per problem. */
function Sketch({ kind }: { kind: (typeof PROBLEMS)[number]['key'] }) {
  if (kind === 'structure')
    return (
      <div className="sketch sketchTree" aria-hidden="true">
        <span className="st top blocked">Show Management</span>
        <span className="st kid">
          <Shape health="ok" /> Pronites
        </span>
        <span className="st kid">
          <Shape health="ok" /> Comedy Night
        </span>
        <span className="st kid">
          <Shape health="blocked" /> Stage &amp; sound
        </span>
      </div>
    );
  if (kind === 'accountability')
    return (
      <div className="sketch sketchLadder" aria-hidden="true">
        <span>
          <Icon name="bell" size={14} /> Pooja · due tomorrow
        </span>
        <span>
          <Icon name="arrowR" size={14} /> Dhruv · overdue 1 day
        </span>
        <span className="hot">
          <Icon name="arrowR" size={14} /> Aditi · still untouched
        </span>
      </div>
    );
  if (kind === 'contribution')
    return (
      <div className="sketch sketchBoard" aria-hidden="true">
        <span className="row">
          <span>Label cable runs at the OAT</span>
          <b>Claim</b>
        </span>
        <span className="row">
          <span>Proofread the Pronite poster</span>
          <b>Claim</b>
        </span>
      </div>
    );
  return (
    <div className="sketch sketchLoad" aria-hidden="true">
      {[
        ['Ishaan', 92, true],
        ['Aman', 34, false],
        ['Zoya', 34, false],
        ['Karthik', 8, false],
      ].map(([n, w, hot]) => (
        <span key={n as string} className="loadRow">
          <span>{n}</span>
          <i className={hot ? 'hot' : ''} style={{ width: `${w}%` }} />
        </span>
      ))}
      <em style={{ left: '40%' }} />
    </div>
  );
}

export default function Home() {
  const signInReady = supabaseEnv() !== null;
  const today = new Date().toISOString().slice(0, 10);
  const primary = signInReady ? (
    <Link className="button large" href="/spaces">
      Sign in with Google
    </Link>
  ) : (
    <Link className="button large" href="/demo">
      Open the demo
    </Link>
  );

  return (
    <div className="land">
      <header className="landTop">
        <Link href="/" className="landBrand" aria-label="Sangam home">
          <span className="logo" aria-hidden="true">
            S
          </span>
          Sangam
        </Link>
        <nav className="landNav" aria-label="On this page">
          <a href="#why">Why Sangam</a>
          <a href="#how">How it works</a>
          <a href="#privacy">Privacy</a>
        </nav>
        <div className="landEnd">
          <ThemeSwitch />
          {signInReady && (
            <Link className="button secondary" href="/spaces">
              Sign in
            </Link>
          )}
        </div>
      </header>

      <main>
        <section className="hero">
          <p className="eyebrowLine">For fests, clubs and group projects</p>
          <h1>Who owns what, what is stuck, and what to do next.</h1>
          <p className="heroLede">
            Sangam puts a whole fest or project on one page: a tree of every team, early warnings when work slips, and an open board anyone can pick work
            from. Made for phones first.
          </p>
          <div className="buttonRow heroCtas">
            {primary}
            {signInReady && (
              <Link className="button large secondary" href="/demo">
                Open the demo
                <Icon name="arrowR" size={16} />
              </Link>
            )}
          </div>
          <p className="heroNote">Free to use. The demo uses Antaragni’s team names with made-up people and tasks.</p>
          <HeroPreview today={today} />
        </section>

        <section className="landSection" id="why" aria-labelledby="why-title">
          <h2 id="why-title" className="sectionTitle">
            Four things that go wrong in every big event
            <span>and what Sangam does about each</span>
          </h2>
          <div className="problemGrid">
            {PROBLEMS.map((p, i) => (
              <article key={p.key} className="problem">
                <Sketch kind={p.key} />
                <span className="problemNo mono">0{i + 1}</span>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landSection" id="how" aria-labelledby="how-title">
          <h2 id="how-title" className="sectionTitle">
            Running in an evening
            <span>three steps, no training</span>
          </h2>
          <ol className="steps">
            <li>
              <b>Make a space</b>
              <p>Name the fest and set the date. Start from the college fest template, with nine teams and 24 sub-teams ready to rename.</p>
            </li>
            <li>
              <b>Share one link</b>
              <p>Paste the invite in your team group. People join in a tap, and you place them in their teams.</p>
            </li>
            <li>
              <b>Run it from your phone</b>
              <p>My day lists what is yours, soonest first. Group chats follow the reporting lines by themselves: every head has a group of everyone below.</p>
            </li>
          </ol>
        </section>

        <section className="landSection dayBand" aria-labelledby="day-title">
          <div className="dayText">
            <h2 id="day-title" className="sectionTitle">
              On the day itself
              <span>when the plan meets the crowd</span>
            </h2>
            <ul className="ticksList">
              <li>A countdown, and what is on now and next</li>
              <li>The run of show, with a line at the current time and a flag on anything running late</li>
              <li>A live status board for every team</li>
              <li>A contact sheet of numbers people chose to share</li>
              <li>A printed copy of all of it, for when the network gives up</li>
            </ul>
          </div>
          <div className="dayCard" aria-hidden="true">
            <span className="label">Evening of the fest</span>
            <b className="dayBig">Pronite 1</b>
            <ol>
              <li className="past">
                <span className="mono">17:30</span> Line check <em>done</em>
              </li>
              <li className="now">
                <span className="mono">18:15</span> Gates open, wristbands on <em>live</em>
              </li>
              <li className="nowLine">
                <span>Now</span>
              </li>
              <li>
                <span className="mono">19:00</span> Opening act
              </li>
              <li className="late">
                <span className="mono">19:45</span> Headliner sound check <em>late</em>
              </li>
            </ol>
          </div>
        </section>

        <section className="landSection" id="privacy" aria-labelledby="privacy-title">
          <h2 id="privacy-title" className="sectionTitle">
            What is private, exactly
            <span>stated plainly, without the fine print</span>
          </h2>
          <div className="privacyGrid">
            <div>
              <h3>
                <Icon name="shield" size={18} /> Private messages
              </h3>
              <p>
                End-to-end encrypted in your browser. Nobody else can read them: not the coordinator, not the heads, not whoever runs Sangam. The server still
                sees who wrote to whom, and when. The encryption uses an audited library, but Sangam itself has not been independently audited.
              </p>
            </div>
            <div>
              <h3>
                <Icon name="chat" size={18} /> Group chats
              </h3>
              <p>
                Encrypted in transit and at rest, and only people in the group can open them. They are not end-to-end encrypted: whoever runs the Sangam database
                could read them.
              </p>
            </div>
            <div>
              <h3>
                <Icon name="eye" size={18} /> The tree
              </h3>
              <p>
                The coordinator decides who sees the whole tree. By default, heads see everything and everyone else sees their own branch: the teams above them
                and everything below.
              </p>
            </div>
          </div>
        </section>

        <section className="landEnd2">
          <h2>See it with real team names</h2>
          <p>The demo is the full app with sample data. Switch person to see what a head, a sub-head or a volunteer sees.</p>
          <div className="buttonRow">
            <Link className="button large" href="/demo">
              Open the demo
            </Link>
            {signInReady && (
              <Link className="button large secondary" href="/spaces">
                Sign in with Google
              </Link>
            )}
          </div>
          {!signInReady && <p className="heroNote">Sign-in appears here once a Supabase project is connected.</p>}
        </section>
      </main>

      <footer className="landFoot">
        <span className="landBrand small">
          <span className="logo" aria-hidden="true">
            S
          </span>
          Sangam
        </span>
        <span>Coordination for fests, clubs and group projects.</span>
        <nav aria-label="Footer">
          <Link href="/demo">Demo</Link>
          {signInReady && <Link href="/spaces">Sign in</Link>}
          <a href="#privacy">Privacy</a>
        </nav>
      </footer>
    </div>
  );
}
