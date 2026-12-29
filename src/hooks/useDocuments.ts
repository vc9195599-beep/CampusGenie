import { useCallback, useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabaseClient';
import { useAuth } from './authContext';
import type {
  DocumentCategory,
  DocumentRecord,
  FolderRecord,
} from '../types/database';
import type { ValidatedFileInfo } from '../lib/fileValidation';

export interface UploadDocumentParams {
  file: File;
  info: ValidatedFileInfo;
  fileHash: string;
  category: DocumentCategory;
  folderId?: string | null;
  isTemporary: boolean;
  tempSessionToken?: string | null;
}

export interface UploadResult {
  document: DocumentRecord | null;
  error: string | null;
}

async function extractFunctionError(
  fnError: unknown,
): Promise<{ status: number | null; message: string | null }> {
  if (!fnError || typeof fnError !== 'object') {
    return { status: null, message: null };
  }
  const errObj = fnError as { name?: string; message?: string; context?: Response };
  if (errObj.name === 'FunctionsHttpError' && errObj.context) {
    const status = errObj.context.status;
    try {
      const payload = (await errObj.context.clone().json()) as { error?: string };
      return { status, message: payload?.error ?? errObj.message ?? null };
    } catch {
      return { status, message: errObj.message ?? null };
    }
  }
  return { status: null, message: errObj.message ?? null };
}

export function useDocuments() {
  const supabase = getSupabaseClient();
  const { user } = useAuth();

  const [privateDocs, setPrivateDocs] = useState<DocumentRecord[]>([]);
  const [sharedDocs, setSharedDocs] = useState<DocumentRecord[]>([]);
  const [tempDocs, setTempDocs] = useState<DocumentRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [docFolderMap, setDocFolderMap] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!supabase || !user) {
      setPrivateDocs([]);
      setSharedDocs([]);
      setTempDocs([]);
      setFolders([]);
      setDocFolderMap({});
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const [docsRes, foldersRes, linksRes] = await Promise.all([
        supabase
          .from('documents')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('folders')
          .select('*')
          .eq('user_id', user.id)
          .order('name', { ascending: true }),
        supabase.from('document_folders').select('document_id, folder_id'),
      ]);

      if (docsRes.error) throw new Error(docsRes.error.message);
      if (foldersRes.error) throw new Error(foldersRes.error.message);

      const allDocs = (docsRes.data ?? []) as DocumentRecord[];
      const now = Date.now();

      setPrivateDocs(allDocs.filter((d) => d.owner_id === user.id && !d.is_temporary));
      setTempDocs(
        allDocs.filter(
          (d) =>
            d.owner_id === user.id &&
            d.is_temporary &&
            (!d.expires_at || new Date(d.expires_at).getTime() > now),
        ),
      );
      setSharedDocs(
        allDocs.filter(
          (d) =>
            !d.is_temporary &&
            d.visibility === 'shared' &&
            d.share_status === 'approved' &&
            d.status === 'ready',
        ),
      );
      setFolders((foldersRes.data ?? []) as FolderRecord[]);

      const map: Record<string, string[]> = {};
      if (linksRes.data) {
        for (const row of linksRes.data as { document_id: string; folder_id: string }[]) {
          if (!map[row.document_id]) map[row.document_id] = [];
          map[row.document_id].push(row.folder_id);
        }
      }
      setDocFolderMap(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents.');
    } finally {
      setIsLoading(false);
    }
  }, [supabase, user]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const findDuplicateByHash = useCallback(
    (hash: string): DocumentRecord | undefined => {
      return [...privateDocs, ...tempDocs].find((d) => d.file_hash === hash);
    },
    [privateDocs, tempDocs],
  );

  const uploadSingleDocument = useCallback(
    async (params: UploadDocumentParams): Promise<UploadResult> => {
      if (!supabase || !user) {
        return {
          document: null,
          error: 'Sign in with a configured Supabase project before uploading documents.',
        };
      }

      // 1. Prefer server-side upload-document Edge Function so rate limits (30/10m)
      //    and per-user library quota (100 docs) are enforced authoritatively.
      let docId: string;
      let filePath: string;

      const { data: initData, error: initFnError } = await supabase.functions.invoke<{
        documentId?: string;
        filePath?: string;
        uploadToken?: string;
        error?: string;
      }>('upload-document', {
        body: {
          title: params.info.suggestedTitle,
          fileName: params.info.sanitizedFileName,
          fileType: params.info.fileType,
          fileSize: params.file.size,
          fileHash: params.fileHash,
          category: params.category,
          isTemporary: params.isTemporary,
          sessionToken: params.isTemporary ? params.tempSessionToken ?? null : null,
        },
      });

      if (!initFnError && initData?.documentId && initData.filePath && initData.uploadToken) {
        docId = initData.documentId;
        filePath = initData.filePath;

        const { error: signedUploadError } = await supabase.storage
          .from('campus-documents')
          .uploadToSignedUrl(filePath, initData.uploadToken, params.file, {
            contentType: params.info.mimeType,
          });

        if (signedUploadError) {
          await supabase
            .from('documents')
            .update({ status: 'failed', error_message: signedUploadError.message })
            .eq('id', docId);
          await refresh();
          return { document: null, error: signedUploadError.message };
        }
      } else if (initData?.error) {
        return { document: null, error: initData.error };
      } else {
        // Inspect FunctionsHttpError so real 4xx/429 rejections (rate limit, quota, validation)
        // NEVER silently fall back to direct client upload and bypass server controls.
        const parsedErr = await extractFunctionError(initFnError);
        if (parsedErr.status !== null && parsedErr.status !== 404) {
          return {
            document: null,
            error: parsedErr.message ?? `Upload rejected by server (HTTP ${parsedErr.status}).`,
          };
        }

        // Fallback ONLY when upload-document Edge Function is not deployed yet (404 / unreachable).
        docId = crypto.randomUUID();
        filePath = `${user.id}/${docId}/${params.info.sanitizedFileName}`;
        const expiresAt = params.isTemporary
          ? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
          : null;

        const { error: insertError } = await supabase
          .from('documents')
          .insert({
            id: docId,
            title: params.info.suggestedTitle,
            category: params.category,
            owner_id: user.id,
            visibility: 'private',
            share_status: 'not_submitted',
            file_path: filePath,
            file_type: params.info.fileType,
            file_size: params.file.size,
            file_hash: params.fileHash,
            status: 'uploading',
            is_temporary: params.isTemporary,
            session_token: params.isTemporary ? params.tempSessionToken ?? null : null,
            expires_at: expiresAt,
            uploaded_by: user.id,
          });

        if (insertError) {
          return {
            document: null,
            error: insertError.message ?? 'Could not create document record.',
          };
        }

        const { error: uploadError } = await supabase.storage
          .from('campus-documents')
          .upload(filePath, params.file, {
            contentType: params.info.mimeType,
            upsert: false,
          });

        if (uploadError) {
          await supabase
            .from('documents')
            .update({ status: 'failed', error_message: uploadError.message })
            .eq('id', docId);
          await refresh();
          return { document: null, error: uploadError.message };
        }
      }

      const { data: inserted } = await supabase
        .from('documents')
        .select('*')
        .eq('id', docId)
        .maybeSingle();

      if (!inserted) {
        await refresh();
        return { document: null, error: 'Document created but could not be reloaded.' };
      }

      // 3. Optional folder assignment for permanent uploads
      if (!params.isTemporary && params.folderId) {
        await supabase
          .from('document_folders')
          .insert({ document_id: docId, folder_id: params.folderId });
      }

      // 4. Transition to 'processing' and trigger server-side ingestion Edge Function (Stage 5)
      await supabase
        .from('documents')
        .update({ status: 'processing', error_message: null })
        .eq('id', docId);

      const { error: fnError } = await supabase.functions.invoke('process-document', {
        body: { documentId: docId },
      });

      if (fnError) {
        // Mark 'failed' (not stuck in 'processing') so the Retry button becomes available.
        const parsedErr = await extractFunctionError(fnError);
        await supabase
          .from('documents')
          .update({
            status: 'failed',
            error_message:
              parsedErr.message ??
              'Uploaded safely, but server processing could not run. Click Retry once the ingestion service is deployed.',
          })
          .eq('id', docId);
      }

      await refresh();
      return { document: inserted as DocumentRecord, error: null };
    },
    [supabase, user, refresh],
  );

  const retryProcessing = useCallback(
    async (documentId: string): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };

      await supabase
        .from('documents')
        .update({ status: 'processing', error_message: null })
        .eq('id', documentId);

      const { error: fnError } = await supabase.functions.invoke('process-document', {
        body: { documentId },
      });

      if (fnError) {
        const message =
          'Could not reach process-document Edge Function. Ensure Stage 5 Edge Functions are deployed.';
        await supabase
          .from('documents')
          .update({ status: 'failed', error_message: message })
          .eq('id', documentId);
        await refresh();
        return { error: message };
      }

      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const deleteDocument = useCallback(
    async (doc: DocumentRecord): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };

      // Prefer trusted delete-document Edge Function when deployed (removes storage + chunks + row atomically).
      const { error: fnError } = await supabase.functions.invoke('delete-document', {
        body: { documentId: doc.id },
      });

      if (fnError) {
        // Fallback cleanup using RLS-protected Storage + DB delete (cascades document_chunks).
        await supabase.storage.from('campus-documents').remove([doc.file_path]);
        const { error: dbError } = await supabase
          .from('documents')
          .delete()
          .eq('id', doc.id);
        if (dbError) return { error: dbError.message };
      }

      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const submitForSharing = useCallback(
    async (documentId: string): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };
      const { error: fnErr } = await supabase.functions.invoke('request-document-sharing', {
        body: { documentId, cancel: false },
      });
      if (fnErr) {
        const parsed = await extractFunctionError(fnErr);
        if (parsed.status !== null && parsed.status !== 404) {
          return { error: parsed.message ?? 'Could not submit sharing request.' };
        }
        const { error: updateErr } = await supabase
          .from('documents')
          .update({ share_status: 'pending' })
          .eq('id', documentId)
          .eq('owner_id', user.id);
        if (updateErr) return { error: updateErr.message };
      }
      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const cancelSharingRequest = useCallback(
    async (documentId: string): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };
      const { error: fnErr } = await supabase.functions.invoke('request-document-sharing', {
        body: { documentId, cancel: true },
      });
      if (fnErr) {
        const parsed = await extractFunctionError(fnErr);
        if (parsed.status !== null && parsed.status !== 404) {
          return { error: parsed.message ?? 'Could not cancel sharing request.' };
        }
        const { error: updateErr } = await supabase
          .from('documents')
          .update({ share_status: 'not_submitted' })
          .eq('id', documentId)
          .eq('owner_id', user.id);
        if (updateErr) return { error: updateErr.message };
      }
      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const createFolder = useCallback(
    async (name: string): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };
      const trimmed = name.trim();
      if (!trimmed) return { error: 'Folder name cannot be empty.' };
      const { error: insertErr } = await supabase
        .from('folders')
        .insert({ user_id: user.id, name: trimmed.slice(0, 80) });
      if (insertErr) return { error: insertErr.message };
      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const deleteFolder = useCallback(
    async (folderId: string): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };
      const { error: delErr } = await supabase
        .from('folders')
        .delete()
        .eq('id', folderId)
        .eq('user_id', user.id);
      if (delErr) return { error: delErr.message };
      await refresh();
      return { error: null };
    },
    [supabase, user, refresh],
  );

  const assignToFolder = useCallback(
    async (documentId: string, folderId: string | null): Promise<{ error: string | null }> => {
      if (!supabase || !user) return { error: 'Not signed in.' };
      // Clear existing folder assignment for this user's folders and apply the new one.
      const userFolderIds = folders.map((f) => f.id);
      if (userFolderIds.length > 0) {
        await supabase
          .from('document_folders')
          .delete()
          .eq('document_id', documentId)
          .in('folder_id', userFolderIds);
      }
      if (folderId) {
        const { error: insertErr } = await supabase
          .from('document_folders')
          .insert({ document_id: documentId, folder_id: folderId });
        if (insertErr) return { error: insertErr.message };
      }
      await refresh();
      return { error: null };
    },
    [supabase, user, folders, refresh],
  );

  const getSignedUrl = useCallback(
    async (filePath: string, expiresInSeconds = 120): Promise<{ url: string | null; error: string | null }> => {
      if (!supabase || !user) return { url: null, error: 'Not signed in.' };
      const { data, error: signErr } = await supabase.storage
        .from('campus-documents')
        .createSignedUrl(filePath, expiresInSeconds);
      if (signErr || !data?.signedUrl) {
        return { url: null, error: signErr?.message ?? 'Could not create signed download link.' };
      }
      return { url: data.signedUrl, error: null };
    },
    [supabase, user],
  );

  const cleanupTemporaryDocs = useCallback(
    async (sessionToken?: string | null) => {
      if (!supabase || !user) return;
      const targets = sessionToken
        ? tempDocs.filter((d) => d.session_token === sessionToken)
        : tempDocs;
      for (const doc of targets) {
        await deleteDocument(doc);
      }
    },
    [supabase, user, tempDocs, deleteDocument],
  );

  return {
    privateDocs,
    sharedDocs,
    tempDocs,
    folders,
    docFolderMap,
    isLoading,
    error,
    refresh,
    findDuplicateByHash,
    uploadSingleDocument,
    retryProcessing,
    deleteDocument,
    submitForSharing,
    cancelSharingRequest,
    createFolder,
    deleteFolder,
    assignToFolder,
    getSignedUrl,
    cleanupTemporaryDocs,
  };
}
