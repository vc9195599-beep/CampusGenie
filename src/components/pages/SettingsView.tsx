import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PanelLeftOpen,
  Shield,
  Sun,
  UserCheck,
} from 'lucide-react';
import { getPublicEnv } from '../../lib/env';
import { SUPPORTED_LANGUAGES } from '../../lib/constants';
import { useAuth } from '../../hooks/authContext';
import type { ThemeMode } from '../../types/chat';

interface SettingsViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  language: string;
  onLanguageChange: (code: string) => void;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

export function SettingsView({
  theme,
  onToggleTheme,
  language,
  onLanguageChange,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: SettingsViewProps) {
  const env = getPublicEnv();
  const {
    user,
    profile,
    roles,
    verificationStatus,
    canAccessSharedResources,
    openAuthModal,
    signOut,
    updateProfile,
  } = useAuth();

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [year, setYear] = useState(profile?.year ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setDepartment(profile?.department ?? '');
    setYear(profile?.year ?? '');
  }, [profile]);

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const result = await updateProfile({
        full_name: fullName,
        department,
        year,
      });
      if (result.error) {
        setFeedback({ type: 'error', text: result.error });
      } else {
        setFeedback({ type: 'success', text: result.message ?? 'Saved.' });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        {isSidebarCollapsed && (
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink lg:flex"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <h1 className="text-sm font-semibold text-ink sm:text-[15px]">Settings</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-2xl space-y-5">
          {/* Account & Verification */}
          <section className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-ink">Account &amp; Verification</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Role and college verification status are strictly enforced by the backend database.
                  </p>
                </div>
              </div>

              {user ? (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign in
                </button>
              )}
            </div>

            {user && (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-elevated p-3 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-ink-subtle">Email</p>
                    <p className="mt-0.5 truncate font-medium text-ink">{user.email}</p>
                  </div>
                  <div>
                    <p className="text-ink-subtle">Role (server-assigned)</p>
                    <p className="mt-0.5 font-medium capitalize text-ink">
                      {roles.length > 0 ? roles.join(', ') : 'student'}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-subtle">College verification</p>
                    <p
                      className={`mt-0.5 font-medium capitalize ${
                        verificationStatus === 'verified'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {verificationStatus}
                    </p>
                  </div>
                </div>

                {!canAccessSharedResources && (
                  <p className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    Your account is not yet verified for restricted shared institutional resources. You can still upload and query your own private documents once Stage 4–6 are connected.
                  </p>
                )}

                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div>
                    <label
                      htmlFor="settings-fullname"
                      className="mb-1 block text-xs font-medium text-ink-muted"
                    >
                      Full name
                    </label>
                    <input
                      id="settings-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="settings-department"
                        className="mb-1 block text-xs font-medium text-ink-muted"
                      >
                        Department
                      </label>
                      <input
                        id="settings-department"
                        type="text"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="settings-year"
                        className="mb-1 block text-xs font-medium text-ink-muted"
                      >
                        Year
                      </label>
                      <input
                        id="settings-year"
                        type="text"
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                        className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-ink"
                      />
                    </div>
                  </div>

                  {feedback && (
                    <div
                      role={feedback.type === 'error' ? 'alert' : 'status'}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                        feedback.type === 'error'
                          ? 'border border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-300'
                          : 'border border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {feedback.type === 'error' ? (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save profile'}
                  </button>
                </form>
              </div>
            )}
          </section>

          {/* Appearance */}
          <section className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">Appearance</h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Switch between light and dark interface themes.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs font-medium text-ink transition hover:border-accent/40"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    Light mode
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    Dark mode
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Language */}
          <section className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-ink">Response language</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Applied during grounded response translation in Stage 10 while preserving citations.
                  </p>
                </div>
              </div>
              <label htmlFor="language-select" className="sr-only">
                Select response language
              </label>
              <select
                id="language-select"
                value={language}
                onChange={(e) => onLanguageChange(e.target.value)}
                className="rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs font-medium text-ink"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Backend / Security status */}
          <section className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-start gap-2.5">
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-ink">Backend connection</h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Only public Supabase variables (<code>VITE_SUPABASE_URL</code> and{' '}
                  <code>VITE_SUPABASE_ANON_KEY</code>) are read by the browser. Gemini API keys and
                  service-role credentials stay strictly server-side in Edge Function secrets.
                </p>
                <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      env.isSupabaseConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-ink">
                    {env.isSupabaseConfigured
                      ? 'Supabase environment configured'
                      : 'Supabase not configured yet (copy .env.example to .env.local)'}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
