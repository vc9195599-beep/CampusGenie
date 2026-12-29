import { AlertCircle, CheckCircle2, Clock3, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import type { DocumentShareStatus, DocumentStatus } from '../../types/database';

interface StatusBadgeProps {
  status: DocumentStatus;
}

export function DocumentStatusBadge({ status }: StatusBadgeProps) {
  switch (status) {
    case 'ready':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Ready
        </span>
      );
    case 'processing':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Processing
        </span>
      );
    case 'uploading':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Uploading
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300">
          <AlertCircle className="h-3 w-3" aria-hidden="true" />
          Failed
        </span>
      );
  }
}

interface ShareStatusBadgeProps {
  shareStatus: DocumentShareStatus;
  isTemporary?: boolean;
}

export function ShareStatusBadge({ shareStatus, isTemporary }: ShareStatusBadgeProps) {
  if (isTemporary) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
        <Clock3 className="h-3 w-3" aria-hidden="true" />
        Temporary
      </span>
    );
  }

  switch (shareStatus) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          Shared
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <Clock3 className="h-3 w-3" aria-hidden="true" />
          Pending review
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300">
          <XCircle className="h-3 w-3" aria-hidden="true" />
          Rejected
        </span>
      );
    default:
      return null;
  }
}
