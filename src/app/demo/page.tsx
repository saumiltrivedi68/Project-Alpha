import { SpaceView } from '@/components/SpaceView';
import { demoSnapshot } from '@/lib/demo';

// The demo's due dates are relative to today, so render per request.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Demo, Sangam' };

export default function DemoPage() {
  const today = new Date().toISOString().slice(0, 10);
  return <SpaceView snapshot={demoSnapshot(today)} backHref="/" backLabel="Home" />;
}
