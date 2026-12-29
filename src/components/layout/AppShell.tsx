import { useEffect, useState, type ReactNode } from 'react';
import { Sidebar } from './Sidebar';
import type { ConversationSummary, ThemeMode } from '../../types/chat';

interface AppShellProps {
  children: (controls: {
    openMobileMenu: () => void;
    isSidebarCollapsed: boolean;
    toggleSidebarCollapse: () => void;
  }) => ReactNode;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation?: (id: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function AppShell({
  children,
  conversations,
  activeConversationId,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  theme,
  onToggleTheme,
}: AppShellProps) {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileOpen]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-surface text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewChat={onNewChat}
        onSelectConversation={onSelectConversation}
        onDeleteConversation={onDeleteConversation}
        theme={theme}
        onToggleTheme={onToggleTheme}
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
        isCollapsed={isCollapsed}
        onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
      />

      <main
        id="main-content"
        className="flex min-w-0 flex-1 flex-col bg-surface"
      >
        {children({
          openMobileMenu: () => setIsMobileOpen(true),
          isSidebarCollapsed: isCollapsed,
          toggleSidebarCollapse: () => setIsCollapsed((prev) => !prev),
        })}
      </main>
    </div>
  );
}
