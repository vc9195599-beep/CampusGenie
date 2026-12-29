import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, MapPin, Menu, PanelLeftOpen, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../hooks/authContext';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type { EventRecord } from '../../types/database';

interface CampusEventsViewProps {
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

export function CampusEventsView({
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: CampusEventsViewProps) {
  const supabase = getSupabaseClient();
  const { user, openAuthModal } = useAuth();

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const loadEvents = useCallback(async () => {
    if (!supabase || !user) {
      setEvents([]);
      return;
    }
    setLoading(true);
    try {
      // RLS ensures students receive ONLY status = 'published' rows.
      const { data } = await supabase
        .from('events')
        .select('*')
        .eq('status', 'published')
        .order('event_date', { ascending: true });
      if (data) setEvents(data as EventRecord[]);
    } finally {
      setLoading(false);
    }
  }, [supabase, user]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const filtered = events.filter((ev) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      ev.title.toLowerCase().includes(q) ||
      ev.description.toLowerCase().includes(q) ||
      ev.venue.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3 sm:px-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          {isSidebarCollapsed && (
            <button
              type="button"
              onClick={onToggleSidebarCollapse}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated lg:flex"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <h1 className="text-sm font-semibold text-ink sm:text-[15px]">Campus Events</h1>
        </div>

        {user && (
          <button
            type="button"
            onClick={() => void loadEvents()}
            disabled={loading}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-ink-muted hover:text-ink"
            aria-label="Refresh events"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
        {!user ? (
          <div className="m-auto w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-6 text-center">
            <CalendarDays className="mx-auto h-8 w-8 text-accent" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">Sign in to view campus events</h2>
            <p className="mt-2 text-xs text-ink-muted">
              Shows only verified events published by authorized administrators.
            </p>
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="mt-5 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Sign in
            </button>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl space-y-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search published events by title, venue, or description..."
                className="w-full rounded-xl border border-border bg-surface-elevated py-2 pl-9 pr-3 text-xs text-ink"
              />
            </div>

            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-ink-muted">
                No published campus events right now.
              </div>
            ) : (
              <div className="space-y-3">
                {filtered.map((ev) => (
                  <article
                    key={ev.id}
                    className="rounded-2xl border border-border bg-surface p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-base font-semibold text-ink">{ev.title}</h2>
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent">
                        <CalendarDays className="h-3 w-3" aria-hidden="true" />
                        {new Date(ev.event_date).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-ink-muted">{ev.description}</p>
                    <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-ink-subtle">
                      <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      {ev.venue}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
