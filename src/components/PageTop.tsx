import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeSwitch } from './ThemeSwitch';

/** The bar above the standalone pages: the mark, the name, and anything on the right. */
export function PageTop({ children }: { children?: ReactNode }) {
  return (
    <div className="pageTop">
      <Link href="/" className="logoLink" aria-label="Sangam home">
        <span className="logo" aria-hidden="true">
          S
        </span>
      </Link>
      <span className="name">Sangam</span>
      <div className="end">
        <ThemeSwitch />
        {children}
      </div>
    </div>
  );
}
