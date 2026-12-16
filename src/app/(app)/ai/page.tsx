import { createClient } from '@/lib/supabase/server';
import { getWorkspaceContext } from '@/lib/workspace';
import { AiBrainChat, type ChatMessage } from '@/components/AiBrainChat';
import { BackButton } from '@/components/BackButton';

export const dynamic = 'force-dynamic';

export default async function AiBrainPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; new?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const ws = await getWorkspaceContext();

  // Continue the latest conversation unless a fresh chat or a new question was requested.
  let conversationId: string | null = null;
  let messages: ChatMessage[] = [];
  if (user && !params.q && !params.new) {
    const { data: conv } = await supabase
      .from('ai_conversations')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (conv) {
      conversationId = conv.id;
      const { data: rows } = await supabase
        .from('ai_messages')
        .select('id, role, content')
        .eq('conversation_id', conv.id)
        .order('created_at')
        .limit(40);
      messages = (rows ?? []).map((r: any) => ({ id: r.id, role: r.role, content: r.content }));
    }
  }

  return (
    <div className="page page-fill">
      <div className="mb-3"><BackButton fallback="/" label="Command Center" /></div>
      <AiBrainChat
        key={`${conversationId ?? 'new'}-${params.q ?? ''}-${params.new ?? ''}`}
        initialQuestion={params.q}
        initialMessages={messages}
        initialConversationId={conversationId}
        scopeLabel={ws.active ? ws.active.name : 'All businesses'}
      />
    </div>
  );
}
