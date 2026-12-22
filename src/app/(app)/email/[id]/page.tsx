import { redirect } from 'next/navigation';
import { isUuid } from '@/lib/validate';

export const dynamic = 'force-dynamic';

/** Old thread URLs now open inside the wide email workspace. */
export default async function EmailThreadRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(isUuid(id) ? `/email?t=${id}` : '/email');
}
