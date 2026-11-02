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
  day: (
    <>
      <rect x="3" y="4.2" width="14" height="12.6" rx="1.4" />
      <path d="M3 8.2h14M6.8 2.6v3.2M13.2 2.6v3.2" />
    </>
  ),
  board: (
    <>
      <rect x="2.8" y="3.4" width="5.6" height="13.2" rx="1" />
      <rect x="11.6" y="3.4" width="5.6" height="8.6" rx="1" />
    </>
  ),
  clip: <path d="m15.6 9.4-5.8 5.8a3.6 3.6 0 0 1-5.1-5.1l6.2-6.2a2.4 2.4 0 0 1 3.4 3.4l-6 6a1.2 1.2 0 0 1-1.7-1.7l5.4-5.4" />,
  pin: <path d="M7.4 2.8h5.2M8.4 2.8l-.6 5.6-3 2.6v1.2h10.4V11l-3-2.6-.6-5.6M10 12.2v5" />,
  more: (
    <>
      <circle cx="4.6" cy="10" r=".9" />
      <circle cx="10" cy="10" r=".9" />
      <circle cx="15.4" cy="10" r=".9" />
    </>
  ),
  send: <path d="M3.2 10h8.4M3.2 10 2.4 3.4 17.6 10 2.4 16.6z" />,
  shield: <path d="M10 2.4 4 4.6v4.6c0 3.8 2.6 6.6 6 8.4 3.4-1.8 6-4.6 6-8.4V4.6z" />,
  megaphone: <path d="M3.4 8.2v3.6h2.8l7.4 3.8V4.4L6.2 8.2zM6.2 11.8l1 4.4h2.2l-.8-3.6M15.8 8v4" />,
  search: (
    <>
      <circle cx="8.6" cy="8.6" r="5.4" />
      <path d="m12.6 12.6 4.6 4.6" />
    </>
  ),
  load: <path d="M3.4 16.6h13.2M5.4 16.6V9.8M10 16.6V4.2M14.6 16.6v-4.4" />,
  theme: (
    <>
      <circle cx="10" cy="10" r="6.6" />
      <path d="M10 3.4v13.2A6.6 6.6 0 0 0 10 3.4z" fill="currentColor" />
    </>
  ),
  download: <path d="M10 3.4v9.4M6.2 9 10 12.8 13.8 9M3.8 16.4h12.4" />,
  flag: <path d="M4.6 17.4V3.2M4.6 3.8h9.8l-2.2 3.4 2.2 3.4H4.6" />,
  bell: <path d="M5 13.8V9a5 5 0 0 1 10 0v4.8l1.4 1.6H3.6zM8.2 17.4a1.9 1.9 0 0 0 3.6 0" />,
  chat: <path d="M3.4 4.4h13.2v9.2H9.2l-3.8 3v-3h-2z" />,
  list: <path d="M7.6 5.4h9M7.6 10h9M7.6 14.6h9M3.6 5.4h.1M3.6 10h.1M3.6 14.6h.1" />,
  close: <path d="M5.2 5.2l9.6 9.6M14.8 5.2l-9.6 9.6" />,
  edit: <path d="M12.6 3.8 16.2 7.4 7.4 16.2l-4 .4.4-4zM10.8 5.6l3.6 3.6" />,
  trash: <path d="M3.8 5.6h12.4M8 5.6V3.6h4v2M5.6 5.6l.8 10.8h7.2l.8-10.8M8.6 8.6v5M11.4 8.6v5" />,
  settings: (
    <>
      <path d="M3.4 6.4h13.2M3.4 13.6h13.2" />
      <circle cx="7.6" cy="6.4" r="2" fill="var(--panel)" />
      <circle cx="12.4" cy="13.6" r="2" fill="var(--panel)" />
    </>
  ),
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
  print: (
    <>
      <path d="M6 7.4V3.4h8v4M6 14H4.4a1.4 1.4 0 0 1-1.4-1.4V8.8a1.4 1.4 0 0 1 1.4-1.4h11.2a1.4 1.4 0 0 1 1.4 1.4v3.8a1.4 1.4 0 0 1-1.4 1.4H14" />
      <path d="M6 11.6h8v5H6z" />
    </>
  ),
  sidebar: (
    <>
      <rect x="2.8" y="3.6" width="14.4" height="12.8" rx="1.6" />
      <path d="M7.6 3.6v12.8" />
    </>
  ),
  help: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M7.9 7.9a2.2 2.2 0 1 1 3.1 2c-.6.3-1 .8-1 1.5v.4" />
      <circle cx="10" cy="14.2" r=".5" fill="currentColor" />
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
