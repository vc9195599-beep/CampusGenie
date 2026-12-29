import { NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpenText,
  CalendarDays,
  ChevronLeft,
  FileSearch,
  FolderOpen,
  GraduationCap,
  LogIn,
  LogOut,
  MessageSquarePlus,
  MessageSquareText,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationSummary, ThemeMode } from '../../types/chat';
import { APP_NAME } from '../../lib/constants';
import { useAuth } from '../../hooks/authContext';

interface SidebarProps {
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation?: (id: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

const navItems = [
  { to: '/library', label: 'Document Library', icon: FolderOpen },
  { to: '/study', label: 'Smart Study', icon: BookOpenText },
  { to: '/pyq', label: 'Smart PYQ Analyzer', icon: FileSearch },
  { to: '/planner', label: 'Study Planner', icon: GraduationCap },
  { to: '/events', label: 'Campus Events', icon: CalendarDays },
] as const;

export function Sidebar({
  conversations,
  activeConversationId,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  theme,
  onToggleTheme,
  isMobileOpen,
  onCloseMobile,
  isCollapsed,
  onToggleCollapse,
}: SidebarProps) {
  const navigate = useNavigate();
  const {
    user,
    profile,
    roles,
    isAdmin,
    verificationStatus,
    isLoading: isAuthLoading,
    openAuthModal,
    signOut,
  } = useAuth();

  const handleNewChat = () => {
    onNewChat();
    navigate('/');
    onCloseMobile();
  };

  const displayName =
    profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Student';
  const primaryRole = roles.includes('admin')
    ? 'admin'
    : roles.includes('faculty')
      ? 'faculty'
      : 'student';

  const sidebarContent = (
    <div className="flex h-full w-[272px] flex-col border-r border-border bg-sidebar">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between px-3.5">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-sidebar-hover"
          aria-label="CampusGenie Home"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white shadow-sm">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-ink">
            {APP_NAME}
          </span>
        </button>

        {/* Desktop collapse button */}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-sidebar-hover hover:text-ink lg:flex"
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Mobile close button */}
        <button
          type="button"
          onClick={onCloseMobile}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-sidebar-hover hover:text-ink lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Primary New Chat button */}
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm font-medium text-ink shadow-xs transition hover:border-accent/40 hover:bg-surface-elevated"
        >
          <MessageSquarePlus className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>New chat</span>
        </button>
      </div>

      {/* Supporting workspace links */}
      <nav aria-label="Workspace navigation" className="px-3 py-1.5">
        <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          Tools
        </p>
        <ul className="space-y-0.5">
          {navItems
            .filter(
              (item) =>
                !(isAdmin && (item.to === '/planner' || item.to === '/study' || item.to === '/pyq')),
            )
            .map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${
                    isActive
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink-muted hover:bg-sidebar-hover hover:text-ink'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            </li>
          ))}
          {isAdmin && (
            <li>
              <NavLink
                to="/admin"
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${
                    isActive
                      ? 'bg-rose-500/15 font-medium text-rose-700 dark:text-rose-300'
                      : 'text-rose-600 hover:bg-rose-500/10 dark:text-rose-400'
                  }`
                }
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Admin Console</span>
              </NavLink>
            </li>
          )}
        </ul>
      </nav>

      {/* Saved chat history */}
      <div className="mt-2 flex-1 overflow-y-auto px-3 py-2">
        <p className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          History
        </p>
        {conversations.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-relaxed text-ink-subtle">
            Your saved conversations will appear here.
            <span className="mt-1 block opacity-80">
              {user
                ? 'Start a normal chat to save it here. Temporary chats are never saved.'
                : 'Sign in to save and revisit conversations.'}
            </span>
          </div>
        ) : (
          <ul className="space-y-0.5" aria-label="Saved conversations">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              return (
                <li key={conv.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      navigate(`/chat/${conv.id}`);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg py-2 pl-2.5 pr-8 text-left text-sm transition ${
                      isActive
                        ? 'bg-sidebar-hover font-medium text-ink'
                        : 'text-ink-muted hover:bg-sidebar-hover hover:text-ink'
                    }`}
                  >
                    <MessageSquareText className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    <span className="truncate">{conv.title}</span>
                  </button>
                  {onDeleteConversation && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConversation(conv.id);
                      }}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-md text-ink-subtle opacity-0 transition hover:bg-red-500/10 hover:text-red-600 focus:opacity-100 group-hover:opacity-100 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer: theme + settings */}
      <div className="border-t border-border p-3">
        <div className="flex items-center gap-1.5">
          <NavLink
            to="/settings"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${
                isActive
                  ? 'bg-accent-soft font-medium text-accent'
                  : 'text-ink-muted hover:bg-sidebar-hover hover:text-ink'
              }`
            }
          >
            <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Settings</span>
          </NavLink>

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-sidebar-hover hover:text-ink"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="mt-2">
          {isAuthLoading ? (
            <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-ink-subtle">
              Checking session...
            </div>
          ) : user ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-ink">
                  {displayName}
                </p>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-ink-subtle">
                  <span className="capitalize">{primaryRole}</span>
                  <span>·</span>
                  <span
                    className={
                      verificationStatus === 'verified'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {verificationStatus}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                openAuthModal('signin');
                onCloseMobile();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent/40 hover:text-accent"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in / Create account</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
          isCollapsed ? 'w-0 overflow-hidden' : 'w-[272px]'
        }`}
        aria-hidden={isCollapsed}
      >
        {sidebarContent}
      </aside>

      {/* Mobile drawer overlay */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
