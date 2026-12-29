import { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  FolderPlus,
  Lock,
  LogIn,
  Menu,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../hooks/authContext';
import type { useDocuments } from '../../hooks/useDocuments';
import { DOCUMENT_CATEGORIES, formatFileSize } from '../../lib/fileValidation';
import type { DocumentCategory, DocumentRecord } from '../../types/database';
import { DocumentStatusBadge, ShareStatusBadge } from './StatusBadge';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { UploadModal } from './UploadModal';

interface DocumentLibraryProps {
  docs: ReturnType<typeof useDocuments>;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

export function DocumentLibrary({
  docs,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: DocumentLibraryProps) {
  const { user, isConfigured, canAccessSharedResources, openAuthModal } = useAuth();

  const [tab, setTab] = useState<'private' | 'shared'>('private');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory | 'All'>('All');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const activeList = tab === 'private' ? docs.privateDocs : docs.sharedDocs;

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeList.filter((doc) => {
      if (selectedCategory !== 'All' && doc.category !== selectedCategory) return false;
      if (tab === 'private' && selectedFolderId) {
        const assigned = docs.docFolderMap[doc.id] ?? [];
        if (!assigned.includes(selectedFolderId)) return false;
      }
      if (q) {
        return (
          doc.title.toLowerCase().includes(q) ||
          doc.category.toLowerCase().includes(q) ||
          doc.file_type.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeList, selectedCategory, tab, selectedFolderId, docs.docFolderMap, search]);

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const { error } = await docs.createFolder(trimmed);
    if (error) {
      setActionMessage(error);
    } else {
      setNewFolderName('');
      setActionMessage(`Created folder "${trimmed}".`);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    const { url, error } = await docs.getSignedUrl(doc.file_path);
    if (error || !url) {
      setActionMessage(error ?? 'Unable to generate download link.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDelete = async (doc: DocumentRecord) => {
    const confirmed = window.confirm(
      `Delete "${doc.title}"? This removes the original file, extracted text, chunks, and embeddings.`,
    );
    if (!confirmed) return;
    const { error } = await docs.deleteDocument(doc);
    setActionMessage(error ?? `Deleted "${doc.title}".`);
  };

  const handleShareToggle = async (doc: DocumentRecord) => {
    if (doc.share_status === 'pending') {
      const { error } = await docs.cancelSharingRequest(doc.id);
      setActionMessage(error ?? `Canceled sharing request for "${doc.title}".`);
    } else {
      const { error } = await docs.submitForSharing(doc.id);
      setActionMessage(
        error ??
          `Submitted "${doc.title}" for admin review. It remains private until approved and Ready.`,
      );
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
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

          <h1 className="truncate text-sm font-semibold text-ink sm:text-[15px]">
            Document Library
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void docs.refresh()}
            disabled={!user || docs.isLoading}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-ink-muted transition hover:bg-surface-elevated hover:text-ink disabled:opacity-40"
            aria-label="Refresh documents"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${docs.isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal('signin');
                return;
              }
              setIsUploadOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload
          </button>
        </div>
      </header>

      {/* Main body */}
      {!user ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-6 text-center">
            <Lock className="mx-auto h-8 w-8 text-accent" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">
              Sign in to manage documents
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {isConfigured
                ? 'Your uploaded PDF, DOCX, TXT, and MD files are stored in private, RLS-protected storage isolated to your account.'
                : 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local and apply migrations 0001–0003, then sign in to upload documents.'}
            </p>
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign in
            </button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
          {/* Action feedback */}
          {(actionMessage || docs.error) && (
            <div
              role="status"
              className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs text-ink"
            >
              <span>{docs.error ?? actionMessage}</span>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                className="ml-3 font-medium text-ink-muted hover:text-ink"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Tabs & Search */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex rounded-xl border border-border bg-surface-elevated p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setTab('private')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  tab === 'private'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                My private docs ({docs.privateDocs.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('shared')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  tab === 'shared'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Shared resources ({docs.sharedDocs.length})
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, category, type..."
                aria-label="Search documents"
                className="w-full rounded-xl border border-border bg-surface-elevated py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-subtle"
              />
            </div>
          </div>

          {tab === 'shared' && !canAccessSharedResources && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              Restricted shared college resources require a verified account. You can continue uploading and searching your own private documents.
            </div>
          )}

          {/* Category pills */}
          <div className="flex flex-wrap gap-1.5">
            {(['All', ...DOCUMENT_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  selectedCategory === cat
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Custom folders row (private tab) */}
          {tab === 'private' && (
            <div className="rounded-xl border border-border bg-surface-elevated p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(null)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    selectedFolderId === null
                      ? 'bg-accent text-white'
                      : 'bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  All folders
                </button>
                {docs.folders.map((folder) => (
                  <div
                    key={folder.id}
                    className={`inline-flex items-center rounded-lg border text-xs ${
                      selectedFolderId === folder.id
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border bg-surface text-ink-muted'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedFolderId(folder.id)}
                      className="px-2.5 py-1 font-medium"
                    >
                      {folder.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedFolderId === folder.id) setSelectedFolderId(null);
                        void docs.deleteFolder(folder.id);
                      }}
                      className="pr-1.5 opacity-60 hover:text-red-500 hover:opacity-100"
                      aria-label={`Delete folder ${folder.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}

                <div className="ml-auto flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCreateFolder();
                    }}
                    placeholder="New folder..."
                    aria-label="New folder name"
                    className="w-36 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink placeholder:text-ink-subtle"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateFolder()}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-accent/40"
                  >
                    <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Document list */}
          {filteredDocs.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 py-14 text-center">
              <FileText className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-ink">
                No documents found
              </p>
              <p className="mt-1 max-w-sm text-xs text-ink-muted">
                {tab === 'private'
                  ? 'Upload PDF, DOCX, TXT, or MD files (up to 20 MB each) to build your private searchable library.'
                  : 'Approved and Ready shared college documents will appear here once published by an admin.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredDocs.map((doc) => {
                const isOwner = doc.owner_id === user.id;
                const currentFolderId = (docs.docFolderMap[doc.id] ?? [])[0] ?? '';

                return (
                  <article
                    key={doc.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 transition hover:border-accent/35"
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                          {doc.title}
                        </h3>
                        <DocumentStatusBadge status={doc.status} />
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-subtle">
                        <span className="rounded bg-surface-elevated px-1.5 py-0.5 font-medium uppercase text-ink-muted">
                          {doc.file_type}
                        </span>
                        <span>{doc.category}</span>
                        <span>·</span>
                        <span>{formatFileSize(doc.file_size)}</span>
                        <ShareStatusBadge
                          shareStatus={doc.share_status}
                          isTemporary={doc.is_temporary}
                        />
                      </div>

                      {doc.error_message && (
                        <p className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                          {doc.error_message}
                        </p>
                      )}

                      {doc.rejection_reason && (
                        <p className="mt-2 rounded-lg border border-red-500/25 bg-red-500/5 px-2.5 py-1.5 text-[11px] text-red-700 dark:text-red-300">
                          Rejected: {doc.rejection_reason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-muted hover:bg-surface-elevated hover:text-ink"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(doc)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-muted hover:bg-surface-elevated hover:text-ink"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download
                        </button>

                        {isOwner && doc.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void docs.retryProcessing(doc.id)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-accent hover:bg-accent-soft"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            Retry
                          </button>
                        )}
                      </div>

                      {isOwner && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {docs.folders.length > 0 && !doc.is_temporary && (
                            <select
                              aria-label={`Assign folder for ${doc.title}`}
                              value={currentFolderId}
                              onChange={(e) =>
                                void docs.assignToFolder(doc.id, e.target.value || null)
                              }
                              className="rounded-md border border-border bg-surface-elevated px-1.5 py-0.5 text-[10px] text-ink-muted"
                            >
                              <option value="">No folder</option>
                              {docs.folders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}

                          {doc.visibility === 'private' && !doc.is_temporary && (
                            <button
                              type="button"
                              onClick={() => void handleShareToggle(doc)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-muted hover:bg-surface-elevated hover:text-accent"
                              title={
                                doc.share_status === 'pending'
                                  ? 'Cancel sharing request'
                                  : 'Request admin review to share'
                              }
                            >
                              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {doc.share_status === 'pending' ? 'Cancel share' : 'Share'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleDelete(doc)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-muted hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                            aria-label={`Delete ${doc.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <UploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        fromChat={false}
        folders={docs.folders}
        findDuplicateByHash={docs.findDuplicateByHash}
        uploadSingleDocument={docs.uploadSingleDocument}
      />

      <DocumentPreviewModal
        document={previewDoc}
        onClose={() => setPreviewDoc(null)}
        getSignedUrl={docs.getSignedUrl}
      />
    </div>
  );
}
