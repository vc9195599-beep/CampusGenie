import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Eye,
  FileCheck2,
  Menu,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/authContext';
import type { useDocuments } from '../../hooks/useDocuments';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  AdminOverviewStats,
  DocumentRecord,
  EventRecord,
} from '../../types/database';
import { DocumentStatusBadge, ShareStatusBadge } from '../library/StatusBadge';
import { DocumentPreviewModal } from '../library/DocumentPreviewModal';
import { UploadModal } from '../library/UploadModal';

interface AdminDashboardProps {
  docs: ReturnType<typeof useDocuments>;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

type AdminTab = 'overview' | 'documents' | 'events' | 'usage';

export function AdminDashboard({
  docs,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: AdminDashboardProps) {
  const supabase = getSupabaseClient();
  const { user, isAdmin } = useAuth();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [docFilter, setDocFilter] = useState<'pending' | 'shared' | 'all'>('pending');
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [allDocs, setAllDocs] = useState<DocumentRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  // Event form state
  const [eventTitle, setEventTitle] = useState('');
  const [eventDesc, setEventDesc] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventVenue, setEventVenue] = useState('');
  const [editingEventId, setEditingEventId] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!supabase || !user || !isAdmin) return;
    setLoading(true);
    try {
      const [statsRes, docsRes, eventsRes] = await Promise.all([
        supabase.rpc('get_admin_overview_stats'),
        supabase
          .from('documents')
          .select('*')
          .eq('is_temporary', false)
          .order('updated_at', { ascending: false }),
        supabase.from('events').select('*').order('event_date', { ascending: true }),
      ]);

      if (statsRes.data && Array.isArray(statsRes.data) && statsRes.data[0]) {
        setStats(statsRes.data[0] as AdminOverviewStats);
      }
      if (docsRes.data) setAllDocs(docsRes.data as DocumentRecord[]);
      if (eventsRes.data) setEvents(eventsRes.data as EventRecord[]);
    } finally {
      setLoading(false);
    }
  }, [supabase, user, isAdmin]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  // Hard UI guard (actual enforcement is strictly in PostgreSQL RLS + Edge Functions).
  if (!user || !isAdmin) {
    return (
      <div className="flex h-full flex-col">
        <header className="flex h-14 items-center gap-2 border-b border-border px-4">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="text-sm font-semibold text-ink">Restricted Area</h1>
        </header>
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-red-500/5 p-6 text-center">
            <ShieldAlert className="mx-auto h-9 w-9 text-red-600 dark:text-red-400" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">Access denied</h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              This lightweight admin console is restricted to authorized administrators. Backend RLS policies and Edge Functions enforce this restriction regardless of URL route.
            </p>
            <Link
              to="/"
              className="mt-5 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Return to chat
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleReview = async (doc: DocumentRecord, action: 'approve' | 'reject' | 'revoke') => {
    if (!supabase) return;
    let reason: string | undefined;
    if (action === 'reject') {
      const input = window.prompt('Optional rejection reason:', 'Needs clearer formatting or policy confirmation.');
      if (input === null) return;
      reason = input;
    }

    const { data, error } = await supabase.functions.invoke<{ note?: string; error?: string }>(
      'review-document',
      { body: { documentId: doc.id, action, reason } },
    );

    if (error || data?.error) {
      setMessage(data?.error ?? error?.message ?? 'Review action failed.');
      return;
    }

    setMessage(data?.note ?? `Document "${doc.title}" updated (${action}).`);
    await Promise.all([loadAdminData(), docs.refresh()]);
  };

  const handleDeleteDoc = async (doc: DocumentRecord) => {
    if (!window.confirm(`Permanently delete "${doc.title}" and all derived chunks?`)) return;
    const { error } = await docs.deleteDocument(doc);
    setMessage(error ?? `Deleted "${doc.title}".`);
    await loadAdminData();
  };

  const handleEventSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const action = editingEventId ? 'update' : 'create';
    const { data, error } = await supabase.functions.invoke<{ error?: string }>('admin-events', {
      body: {
        action,
        id: editingEventId ?? undefined,
        title: eventTitle,
        description: eventDesc,
        eventDate,
        venue: eventVenue,
      },
    });
    if (error || data?.error) {
      setMessage(data?.error ?? error?.message ?? 'Could not save event.');
      return;
    }
    setEventTitle('');
    setEventDesc('');
    setEventDate('');
    setEventVenue('');
    setEditingEventId(null);
    setMessage(editingEventId ? 'Event updated.' : 'Draft event created.');
    await loadAdminData();
  };

  const handleEventAction = async (id: string, action: 'publish' | 'unpublish' | 'delete') => {
    if (!supabase) return;
    if (action === 'delete' && !window.confirm('Delete this event permanently?')) return;
    const { data, error } = await supabase.functions.invoke<{ error?: string }>('admin-events', {
      body: { action, id },
    });
    if (error || data?.error) {
      setMessage(data?.error ?? error?.message ?? 'Event action failed.');
      return;
    }
    setMessage(`Event updated (${action}).`);
    await loadAdminData();
  };

  const filteredDocs = allDocs.filter((d) => {
    if (docFilter === 'pending') return d.share_status === 'pending';
    if (docFilter === 'shared') return d.visibility === 'shared';
    return true;
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Visually separate restricted admin header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-rose-500/25 bg-rose-500/5 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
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
          <ShieldCheck className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <h1 className="truncate text-sm font-semibold text-ink">
            Admin Console
          </h1>
          <span className="hidden rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300 sm:inline">
            Restricted
          </span>
        </div>

        <button
          type="button"
          onClick={() => void loadAdminData()}
          disabled={loading}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted hover:text-ink"
          aria-label="Refresh admin data"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
        {message && (
          <div
            role="status"
            className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs text-ink"
          >
            <span>{message}</span>
            <button
              type="button"
              onClick={() => setMessage(null)}
              className="ml-3 font-medium text-ink-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
          {(
            [
              { id: 'overview', label: 'Overview', icon: ShieldCheck },
              { id: 'documents', label: 'Document Queue', icon: FileCheck2 },
              { id: 'events', label: 'Campus Events', icon: CalendarDays },
              { id: 'usage', label: 'Aggregate Usage', icon: BarChart3 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === id
                  ? 'bg-accent text-white'
                  : 'bg-surface-elevated text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {/* Overview */}
        {tab === 'overview' && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Total documents', value: stats?.total_documents ?? 0 },
              { label: 'Pending review', value: stats?.pending_review_documents ?? 0 },
              { label: 'Approved & Ready', value: stats?.approved_ready_documents ?? 0 },
              { label: 'Published events', value: `${stats?.published_events ?? 0} / ${stats?.total_events ?? 0}` },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-border bg-surface p-4"
              >
                <p className="text-xs text-ink-muted">{card.label}</p>
                <p className="mt-2 text-2xl font-semibold text-ink">{card.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Document Review Queue */}
        {tab === 'documents' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-border bg-surface-elevated p-1 text-xs font-medium">
                {(['pending', 'shared', 'all'] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setDocFilter(filter)}
                    className={`rounded-lg px-3 py-1 capitalize transition ${
                      docFilter === filter
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload official doc
              </button>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center text-xs text-ink-muted">
                No documents match this filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-ink">{doc.title}</p>
                        <DocumentStatusBadge status={doc.status} />
                        <ShareStatusBadge shareStatus={doc.share_status} />
                      </div>
                      <p className="mt-1 text-[11px] text-ink-subtle">
                        {doc.category} · {doc.file_type.toUpperCase()} · Visibility:{' '}
                        <span className="font-medium capitalize text-ink-muted">
                          {doc.visibility}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        Inspect
                      </button>

                      {doc.share_status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => void handleReview(doc, 'approve')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Approve
                        </button>
                      )}

                      {doc.share_status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleReview(doc, 'reject')}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 px-2.5 py-1 text-[11px] font-medium text-red-600 dark:text-red-400"
                        >
                          <XCircle className="h-3 w-3" aria-hidden="true" />
                          Reject
                        </button>
                      )}

                      {doc.visibility === 'shared' && (
                        <button
                          type="button"
                          onClick={() => void handleReview(doc, 'revoke')}
                          className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                        >
                          Revoke sharing
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleDeleteDoc(doc)}
                        className="rounded-lg p-1.5 text-ink-subtle hover:bg-red-500/10 hover:text-red-600"
                        aria-label={`Delete ${doc.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Events Manager */}
        {tab === 'events' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <form
              onSubmit={handleEventSubmit}
              className="space-y-3 rounded-2xl border border-border bg-surface p-4 lg:col-span-2"
            >
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Plus className="h-4 w-4 text-accent" aria-hidden="true" />
                {editingEventId ? 'Edit event' : 'Create campus event'}
              </h2>
              <input
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Event title"
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
              <textarea
                required
                rows={3}
                value={eventDesc}
                onChange={(e) => setEventDesc(e.target.value)}
                placeholder="Event description"
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
              <input
                type="datetime-local"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
              <input
                type="text"
                required
                value={eventVenue}
                onChange={(e) => setEventVenue(e.target.value)}
                placeholder="Venue"
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  {editingEventId ? 'Save changes' : 'Save as draft'}
                </button>
                {editingEventId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEventId(null);
                      setEventTitle('');
                      setEventDesc('');
                      setEventDate('');
                      setEventVenue('');
                    }}
                    className="rounded-xl border border-border px-3 py-2 text-xs text-ink-muted"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="space-y-2.5 lg:col-span-3">
              {events.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-xs text-ink-muted">
                  No events created yet.
                </div>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-2xl border border-border bg-surface p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-ink">{ev.title}</p>
                        <p className="mt-0.5 text-[11px] text-ink-subtle">
                          {new Date(ev.event_date).toLocaleString()} · {ev.venue}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          ev.status === 'published'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-ink-muted">{ev.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEventId(ev.id);
                          setEventTitle(ev.title);
                          setEventDesc(ev.description);
                          setEventDate(new Date(ev.event_date).toISOString().slice(0, 16));
                          setEventVenue(ev.venue);
                        }}
                        className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-ink-muted hover:text-ink"
                      >
                        Edit
                      </button>
                      {ev.status !== 'published' ? (
                        <button
                          type="button"
                          onClick={() => void handleEventAction(ev.id, 'publish')}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Publish
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleEventAction(ev.id, 'unpublish')}
                          className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] text-amber-700 dark:text-amber-300"
                        >
                          Unpublish
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleEventAction(ev.id, 'delete')}
                        className="rounded-lg px-2 py-1 text-[11px] text-red-600 hover:bg-red-500/10"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Aggregate Usage (NO private messages or secrets) */}
        {tab === 'usage' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-surface p-4">
                <p className="text-xs text-ink-muted">Total logged requests</p>
                <p className="mt-2 text-2xl font-semibold text-ink">
                  {stats?.total_requests ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-surface p-4">
                <p className="text-xs text-ink-muted">Total input tokens</p>
                <p className="mt-2 text-2xl font-semibold text-ink">
                  {(stats?.total_input_tokens ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-surface p-4">
                <p className="text-xs text-ink-muted">Total output tokens</p>
                <p className="mt-2 text-2xl font-semibold text-ink">
                  {(stats?.total_output_tokens ?? 0).toLocaleString()}
                </p>
              </div>
            </div>
            <p className="text-xs text-ink-subtle">
              Privacy note: Admin metrics display aggregate request and token totals only. Private student chat content and API secrets are never exposed here.
            </p>
          </div>
        )}
      </div>

      <DocumentPreviewModal
        document={previewDoc}
        onClose={() => setPreviewDoc(null)}
        getSignedUrl={docs.getSignedUrl}
      />

      <UploadModal
        isOpen={isUploadOpen}
        onClose={() => {
          setIsUploadOpen(false);
          void loadAdminData();
        }}
        fromChat={false}
        folders={docs.folders}
        findDuplicateByHash={docs.findDuplicateByHash}
        uploadSingleDocument={docs.uploadSingleDocument}
      />
    </div>
  );
}
