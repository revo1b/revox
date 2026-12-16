import { createClient } from '@/lib/supabase/server';
import { getWorkspaceContext, scope } from '@/lib/workspace';
import { BackButton } from '@/components/BackButton';
import { ContactsTable } from '@/components/ContactsTable';

export const dynamic = 'force-dynamic';

export default async function CustomersPage() {
  const supabase = await createClient();
  const ws = await getWorkspaceContext();
  const { data: rows } = await scope(
    supabase
      .from('contacts')
      .select('*, companies(name)')
      .eq('status', 'customer')
      .order('last_activity_at', { ascending: false, nullsFirst: false }),
    ws,
  );

  return (
    <div className="page">
      <div className="mb-3"><BackButton fallback="/" label="Command Center" /></div>
      <div className="profile-header">
        <div>
          <div className="page-title">Customers</div>
          <div className="page-subtitle">The relationships that are already generating revenue.</div>
        </div>
      </div>
      <ContactsTable rows={rows ?? []} />
    </div>
  );
}
