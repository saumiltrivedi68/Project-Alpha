import type { MetadataRoute } from 'next';

/** Lets Sangam be installed on a phone's home screen, which iPhones need before they allow push alerts. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Sangam',
    short_name: 'Sangam',
    description: 'Who owns what, what is stuck, and what to do next, for a fest or a group project.',
    start_url: '/spaces',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
