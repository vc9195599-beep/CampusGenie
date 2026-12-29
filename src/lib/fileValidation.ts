import { MAX_FILE_SIZE_BYTES } from './constants';
import type { DocumentCategory, DocumentFileType } from '../types/database';

export const ALLOWED_MIME_BY_EXT: Record<DocumentFileType, string[]> = {
  pdf: ['application/pdf'],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
  ],
  txt: ['text/plain'],
  md: ['text/markdown', 'text/x-markdown', 'text/plain'],
};

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Notes',
  'Syllabus',
  'Question Papers',
  'Timetables',
  'Notices',
  'Handbook',
  'General',
];

export interface ValidatedFileInfo {
  fileType: DocumentFileType;
  mimeType: string;
  sanitizedFileName: string;
  suggestedTitle: string;
  suggestedCategory: DocumentCategory;
}

export function getExtension(fileName: string): DocumentFileType | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.md')) return 'md';
  return null;
}

export function sanitizeStorageFileName(fileName: string, fileType: DocumentFileType): string {
  const base = fileName
    .replace(/[/\\]/g, '_')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 80);
  return `${base || 'document'}.${fileType}`;
}

export function sanitizeDisplayTitle(fileName: string): string {
  const withoutPath = fileName.split(/[/\\]/).pop() ?? fileName;
  const withoutExt = withoutPath.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Untitled document').slice(0, 200);
}

/**
 * Deterministic keyword-based auto-categorizer so uploads receive a helpful
 * initial category without an extra LLM call.
 */
export function autoCategorizeDocument(fileName: string): DocumentCategory {
  const lower = fileName.toLowerCase();
  if (/syllabus|curriculum|course[-_ ]?outline/.test(lower)) return 'Syllabus';
  if (/question|qp|exam[-_ ]?paper|midterm|endterm|past[-_ ]?paper|pyq/.test(lower)) {
    return 'Question Papers';
  }
  if (/timetable|time[-_ ]?table|schedule|calendar/.test(lower)) return 'Timetables';
  if (/notice|circular|announcement|memo|event/.test(lower)) return 'Notices';
  if (/handbook|regulation|policy|rule|manual|guide/.test(lower)) return 'Handbook';
  if (/note|lecture|chapter|unit|summary|revision/.test(lower)) return 'Notes';
  return 'General';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Validates extension, size (<= 20 MB), MIME type, and actual file header / content bytes.
 */
export async function validateDocumentFile(
  file: File,
): Promise<{ valid: true; info: ValidatedFileInfo } | { valid: false; error: string }> {
  const fileType = getExtension(file.name);
  if (!fileType) {
    return {
      valid: false,
      error: 'Unsupported file type. Upload text-based PDF, DOCX, TXT, or MD files only.',
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'File is empty.' };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File exceeds the 20 MB working limit (${formatFileSize(file.size)}).`,
    };
  }

  const declaredMime = (file.type || '').toLowerCase();
  const allowedMimes = ALLOWED_MIME_BY_EXT[fileType];
  if (
    declaredMime &&
    declaredMime !== 'application/octet-stream' &&
    !allowedMimes.includes(declaredMime)
  ) {
    return {
      valid: false,
      error: `File MIME type (${declaredMime}) does not match .${fileType}.`,
    };
  }

  // Inspect actual file bytes (magic numbers / binary check)
  const sampleSize = Math.min(file.size, 4096);
  const headerBytes = new Uint8Array(await file.slice(0, sampleSize).arrayBuffer());

  if (fileType === 'pdf') {
    const sig = String.fromCharCode(...headerBytes.slice(0, 5));
    if (sig !== '%PDF-') {
      return {
        valid: false,
        error: 'This file does not appear to be a valid PDF document.',
      };
    }
  } else if (fileType === 'docx') {
    const isZip =
      headerBytes.length >= 4 &&
      headerBytes[0] === 0x50 &&
      headerBytes[1] === 0x4b &&
      (headerBytes[2] === 0x03 || headerBytes[2] === 0x05 || headerBytes[2] === 0x07) &&
      (headerBytes[3] === 0x04 || headerBytes[3] === 0x06 || headerBytes[3] === 0x08);
    if (!isZip) {
      return {
        valid: false,
        error: 'This file does not appear to be a valid DOCX archive.',
      };
    }
  } else {
    // Reject obvious binary files renamed to .txt or .md
    for (let i = 0; i < headerBytes.length; i++) {
      if (headerBytes[i] === 0x00) {
        return {
          valid: false,
          error: `This .${fileType} file contains binary data and cannot be ingested as text.`,
        };
      }
    }
  }

  const canonicalMime =
    fileType === 'pdf'
      ? 'application/pdf'
      : fileType === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : fileType === 'md'
          ? 'text/markdown'
          : 'text/plain';

  return {
    valid: true,
    info: {
      fileType,
      mimeType: canonicalMime,
      sanitizedFileName: sanitizeStorageFileName(file.name, fileType),
      suggestedTitle: sanitizeDisplayTitle(file.name),
      suggestedCategory: autoCategorizeDocument(file.name),
    },
  };
}
