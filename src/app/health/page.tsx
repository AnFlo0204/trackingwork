import { getAuthenticatedProfile } from '@/lib/auth';
import { HealthHub } from '@/components/HealthHub';

export const dynamic = 'force-dynamic';

export default async function HealthPage() {
  const me = await getAuthenticatedProfile();
  return <HealthHub initialAuthed={Boolean(me)} />;
}
