import { useCallback } from 'react';
import { getSupabaseClient } from '../lib/supabaseClient';
import { useAuth } from './authContext';
import type { ValidatedImageInfo } from '../lib/imageValidation';

export interface UploadedImageRecord {
  id: string;
  filePath: string;
  originalName: string;
  signedUrl: string | null;
}

export function useImages() {
  const supabase = getSupabaseClient();
  const { user } = useAuth();

  const uploadChatImage = useCallback(
    async (params: {
      file: File;
      info: ValidatedImageInfo;
      isTemporary: boolean;
      tempSessionToken: string;
      conversationId: string | null;
    }): Promise<{ image: UploadedImageRecord | null; error: string | null }> => {
      if (!supabase || !user) {
        return { image: null, error: 'Please sign in before uploading images.' };
      }

      const imageId = crypto.randomUUID();
      const filePath = `${user.id}/${imageId}/${params.info.sanitizedFileName}`;
      const expiresAt = params.isTemporary
        ? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
        : null;

      // 1. Upload bytes to private `campus-images` bucket (owner-only RLS)
      const { error: uploadErr } = await supabase.storage
        .from('campus-images')
        .upload(filePath, params.file, {
          contentType: params.info.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        return { image: null, error: uploadErr.message };
      }

      // 2. Insert metadata row into `chat_images` (owner-only RLS)
      const { error: insertErr } = await supabase.from('chat_images').insert({
        id: imageId,
        user_id: user.id,
        conversation_id: params.isTemporary ? null : params.conversationId,
        file_path: filePath,
        original_name: params.info.displayName,
        mime_type: params.info.mimeType,
        file_size: params.file.size,
        is_temporary: params.isTemporary,
        session_token: params.isTemporary ? params.tempSessionToken : null,
        expires_at: expiresAt,
      });

      if (insertErr) {
        await supabase.storage.from('campus-images').remove([filePath]);
        return { image: null, error: insertErr.message };
      }

      const { data: signed } = await supabase.storage
        .from('campus-images')
        .createSignedUrl(filePath, 300);

      return {
        image: {
          id: imageId,
          filePath,
          originalName: params.info.displayName,
          signedUrl: signed?.signedUrl ?? null,
        },
        error: null,
      };
    },
    [supabase, user],
  );

  const getSignedImageUrl = useCallback(
    async (imageId: string): Promise<string | null> => {
      if (!supabase || !user) return null;
      const { data: row } = await supabase
        .from('chat_images')
        .select('file_path')
        .eq('id', imageId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!row?.file_path) return null;
      const { data: signed } = await supabase.storage
        .from('campus-images')
        .createSignedUrl(row.file_path as string, 300);
      return signed?.signedUrl ?? null;
    },
    [supabase, user],
  );

  const cleanupTempImages = useCallback(
    async (sessionToken?: string | null) => {
      if (!supabase || !user) return;
      let query = supabase
        .from('chat_images')
        .select('id, file_path')
        .eq('user_id', user.id)
        .eq('is_temporary', true);
      if (sessionToken) {
        query = query.eq('session_token', sessionToken);
      }
      const { data: rows } = await query;
      if (!rows || rows.length === 0) return;

      await supabase.storage
        .from('campus-images')
        .remove(rows.map((r) => r.file_path as string));
      await supabase
        .from('chat_images')
        .delete()
        .in(
          'id',
          rows.map((r) => r.id as string),
        );
    },
    [supabase, user],
  );

  return {
    uploadChatImage,
    getSignedImageUrl,
    cleanupTempImages,
  };
}
