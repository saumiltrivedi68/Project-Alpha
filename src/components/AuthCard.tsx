import Link from 'next/link';
import type { ReactNode } from 'react';

/** A quiet, centred card for sign-in and joining: the mark, a heading, and one thing to do. */
export function AuthCard({ title, lede, children, foot }: { title: string; lede: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="authPage">
      <Link href="/" className="landBrand" aria-label="Sangam home">
        <span className="logo" aria-hidden="true">
          S
        </span>
        Sangam
      </Link>
      <section className="authCard">
        <h1>{title}</h1>
        <p className="authLede">{lede}</p>
        <div className="authBody">{children}</div>
      </section>
      {foot && <p className="authFoot">{foot}</p>}
    </main>
  );
}
