'use client';

import { useRef } from 'react';
import { Briefcase } from 'lucide-react';
import { setWorkspace } from '@/lib/actions/workspaces';

export type WorkspaceOption = { id: string; name: string; color: string | null };

export function WorkspaceSwitcher({
  workspaces,
  activeId,
}: {
  workspaces: WorkspaceOption[];
  activeId: string | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const active = workspaces.find((w) => w.id === activeId);

  return (
    <form ref={formRef} action={setWorkspace} className="ws-switch" title="Switch business">
      <Briefcase size={14} strokeWidth={1.8} aria-hidden />
      <span className="ws-dot" style={{ background: active?.color || '#9aa3ad' }} />
      <select
        name="workspace"
        defaultValue={activeId ?? 'all'}
        onChange={() => formRef.current?.requestSubmit()}
        aria-label="Active business"
      >
        <option value="all">All businesses</option>
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>{w.name}</option>
        ))}
      </select>
    </form>
  );
}
