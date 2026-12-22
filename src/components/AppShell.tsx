'use client';

import { useState } from 'react';
import { Sidebar, MobileNav } from './Sidebar';
import { Topbar } from './Topbar';
import { MailSync } from './MailSync';
import type { WorkspaceOption } from './WorkspaceSwitcher';

export function AppShell({
  userName,
  userRole,
  unreadNotifications,
  workspaces,
  activeWorkspaceId,
  mailConnected,
  children,
}: {
  userName: string;
  userRole: string;
  unreadNotifications: number;
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
  mailConnected: boolean;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="app-shell">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        userName={userName}
        userRole={userRole}
      />
      <div className="main">
        <Topbar
          onMenuClick={() => setSidebarOpen(true)}
          unreadNotifications={unreadNotifications}
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
        />
        {mailConnected && <MailSync />}
        {children}
      </div>
      <MobileNav />
    </div>
  );
}
