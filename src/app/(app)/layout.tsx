import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { getWorkspaceContext } from '@/lib/workspace';
import { getUserProfile, displayNameOf } from '@/lib/profile';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const ws = await getWorkspaceContext();
  const [{ count: unreadCount }, profile, { data: account }] = await Promise.all([
    supabase.from('notifications').select('*', { count: 'exact', head: true }).eq('is_read', false),
    getUserProfile(supabase, user.id),
    supabase.from('email_accounts').select('id').eq('user_id', user.id).maybeSingle(),
  ]);

  const userName = displayNameOf(user, profile);
  const userRole = profile?.job_title || (user.user_metadata?.role as string) || 'Owner';

  return (
    <AppShell
      userName={userName}
      userRole={userRole}
      unreadNotifications={unreadCount ?? 0}
      workspaces={ws.workspaces.map((w) => ({ id: w.id, name: w.name, color: w.color }))}
      activeWorkspaceId={ws.activeId}
      mailConnected={!!account}
    >
      {children}
    </AppShell>
  );
}
