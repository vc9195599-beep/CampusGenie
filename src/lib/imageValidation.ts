export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type SupportedImageExt = 'jpg' | 'jpeg' | 'png' | 'webp';

// Strict 10 MB working limit (never exceeds existing 20 MB document cap and stays safely within Gemini inline image limits).
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

export interface ValidatedImageInfo {
  ext: SupportedImageExt;
  mimeType: SupportedImageMime;
  sanitizedFileName: string;
  displayName: string;
}

export function getImageExtension(fileName: string): SupportedImageExt | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.jpg')) return 'jpg';
  if (lower.endsWith('.jpeg')) return 'jpeg';
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.webp')) return 'webp';
  return null;
}

export function detectImageMimeFromMagicBytes(bytes: Uint8Array): SupportedImageMime | null {
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function sanitizeImageFileName(fileName: string, ext: SupportedImageExt): string {
  const base = fileName
    .replace(/[/\\]/g, '_')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 60);
  return `${base || 'image'}.${ext === 'jpeg' ? 'jpg' : ext}`;
}

export async function validateImageFile(
  file: File,
): Promise<{ valid: true; info: ValidatedImageInfo } | { valid: false; error: string }> {
  const ext = getImageExtension(file.name);
  if (!ext) {
    return {
      valid: false,
      error: 'Unsupported image format. Please upload JPG, JPEG, PNG, or WEBP.',
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'Image file is empty or corrupted.' };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return {
      valid: false,
      error: `Image exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }

  const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const detectedMime = detectImageMimeFromMagicBytes(headerBytes);
  if (!detectedMime) {
    return {
      valid: false,
      error: 'File contents do not match a valid JPG, PNG, or WEBP image.',
    };
  }

  const expectedMime: SupportedImageMime =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  if (detectedMime !== expectedMime) {
    return {
      valid: false,
      error: `Image header (${detectedMime}) does not match file extension (.${ext}).`,
    };
  }

  const declaredMime = (file.type || '').toLowerCase();
  if (
    declaredMime &&
    declaredMime !== expectedMime &&
    !(expectedMime === 'image/jpeg' && declaredMime === 'image/jpg')
  ) {
    return {
      valid: false,
      error: `Image MIME type (${declaredMime}) does not match .${ext}.`,
    };
  }

  return {
    valid: true,
    info: {
      ext,
      mimeType: detectedMime,
      sanitizedFileName: sanitizeImageFileName(file.name, ext),
      displayName: (file.name.split(/[/\\]/).pop() ?? file.name).slice(0, 120),
    },
  };
}
