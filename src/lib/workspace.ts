import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/validate';

export const WORKSPACE_COOKIE = 'rx_ws';

export type Workspace = {
  id: string;
  name: string;
  color: string | null;
  industry: string | null;
  description: string | null;
  ai_email_instructions: string | null;
  signature: string | null;
  is_default: boolean | null;
};

export type WorkspaceContext = {
  workspaces: Workspace[];
  /** The selected business, or null when "All businesses" is selected. */
  active: Workspace | null;
  activeId: string | null;
  /** Workspace that new records are filed under (selected one, else the default). */
  writeId: string | null;
};

/** Resolves the current workspace from the cookie. Call from server components/actions. */
export async function getWorkspaceContext(): Promise<WorkspaceContext> {
  const supabase = await createClient();
  const { data } = await supabase.from('workspaces').select('*').order('created_at');
  const workspaces = (data ?? []) as Workspace[];

  const cookieStore = await cookies();
  const raw = cookieStore.get(WORKSPACE_COOKIE)?.value;
  const active = isUuid(raw) ? workspaces.find((w) => w.id === raw) ?? null : null;
  const fallback = workspaces.find((w) => w.is_default) ?? workspaces[0] ?? null;

  return {
    workspaces,
    active,
    activeId: active?.id ?? null,
    writeId: active?.id ?? fallback?.id ?? null,
  };
}

/** Applies the workspace filter to a Supabase query builder when a business is selected. */
export function scope<T>(query: T, ctx: WorkspaceContext): T {
  return ctx.activeId ? (query as any).eq('workspace_id', ctx.activeId) : query;
}
