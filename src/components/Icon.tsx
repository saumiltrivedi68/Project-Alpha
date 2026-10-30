import type { ReactNode } from 'react';

/* One icon set, drawn for Sangam on a 20px grid with a 1.6px stroke. */
const PATHS = {
  tree: (
    <>
      <rect x="7.6" y="2.6" width="4.8" height="3.6" rx=".6" />
      <rect x="2.4" y="13.8" width="4.8" height="3.6" rx=".6" />
      <rect x="12.8" y="13.8" width="4.8" height="3.6" rx=".6" />
      <path d="M10 6.2v3.8M4.8 13.8V10h10.4v3.8" />
    </>
  ),
  spaces: (
    <>
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </>
  ),
  home: <path d="M3.2 9.2 10 3.4l6.8 5.8M5.2 7.6v9h9.6v-9M8.4 16.6v-4.8h3.2v4.8" />,
  back: <path d="M12.6 4.2 6.8 10l5.8 5.8" />,
  chevR: <path d="m7.6 5 5 5-5 5" />,
  chevD: <path d="m5 7.6 5 5 5-5" />,
  arrowR: <path d="M3.6 10h12M11.4 5.6 15.8 10l-4.4 4.4" />,
  plus: <path d="M10 3.6v12.8M3.6 10h12.8" />,
  copy: (
    <>
      <rect x="6.6" y="6.6" width="10" height="10" rx="1.2" />
      <path d="M13.4 6.6V4.6a1.2 1.2 0 0 0-1.2-1.2H4.6a1.2 1.2 0 0 0-1.2 1.2v7.6a1.2 1.2 0 0 0 1.2 1.2h2" />
    </>
  ),
  check: <path d="m4.4 10.4 3.6 3.6 7.6-8" />,
  eye: (
    <>
      <path d="M2 10s3-5.6 8-5.6 8 5.6 8 5.6-3 5.6-8 5.6S2 10 2 10z" />
      <circle cx="10" cy="10" r="2.4" />
    </>
  ),
  logout: <path d="M8 3.4H4.4v13.2H8M12.6 6.4 16.2 10l-3.6 3.6M16 10H7.6" />,
  people: (
    <>
      <circle cx="7.4" cy="7" r="2.8" />
      <path d="M2.6 16.4a4.8 4.8 0 0 1 9.6 0M13 4.4a2.8 2.8 0 0 1 0 5.4M14.6 12a4.8 4.8 0 0 1 2.8 4.4" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** A decorative icon, or a labelled one when `label` is given. */
export function Icon({ name, size = 20, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      className="ico"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {PATHS[name]}
    </svg>
  );
}
