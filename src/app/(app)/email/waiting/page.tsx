import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { daysAgo } from '@/lib/utils';
import { getWorkspaceContext, scope } from '@/lib/workspace';
import { PageHeader } from '@/components/PageHeader';

export const dynamic = 'force-dynamic';

export default async function WaitingForPage() {
  const supabase = await createClient();
  const ws = await getWorkspaceContext();
  const { data: rows } = await scope(
    supabase
      .from('email_threads')
      .select('id, subject, waiting_since, ai_recommended_action, contacts(name, email), companies(name), opportunities(title)')
      .not('waiting_since', 'is', null)
      .order('waiting_since'),
    ws,
  );

  return (
    <div className="page">
      <PageHeader
        title="Waiting for a reply"
        subtitle="Every relationship where you're waiting on someone else to respond. A reply clears the item automatically."
        back="/email"
        backLabel="Email"
      />
      <div className="panel py-1">
        {!rows?.length && <div className="empty-state"><div className="title">Nothing pending</div>You&apos;re not waiting on anyone right now.</div>}
        {rows?.map((r: any) => {
          const days = daysAgo(r.waiting_since);
          return (
            <Link key={r.id} href={`/email?folder=waiting&t=${r.id}`} className="email-list-item block">
              <div className="row1">
                <span>{r.contacts?.name || r.contacts?.email || r.companies?.name || 'Unknown'}{r.companies?.name && r.contacts?.name ? ` · ${r.companies.name}` : ''}</span>
                <span className={`time font-bold ${days > 5 ? 'text-red' : 'text-amber'}`}>{days} day{days === 1 ? '' : 's'}</span>
              </div>
              <div className="subject">{r.subject}</div>
              <div className="preview">
                {r.ai_recommended_action || `Waiting for response on ${r.subject}`}{r.opportunities?.title ? ` — ${r.opportunities.title}` : ''}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
