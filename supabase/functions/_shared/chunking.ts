export interface ExtractedSegment {
  text: string;
  pageNumber: number | null;
  sectionTitle: string | null;
}

export interface ChunkRecord {
  content: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  chunkIndex: number;
}

export interface ChunkOptions {
  chunkSize?: number;
  overlap?: number;
}

/**
 * Splits extracted segments into overlapping chunks while strictly preserving
 * real source provenance (pageNumber for PDF; sectionTitle for TXT/MD/DOCX).
 * Never invents page numbers.
 */
export function chunkSegments(
  segments: ExtractedSegment[],
  options: ChunkOptions = {},
): ChunkRecord[] {
  const chunkSize = options.chunkSize ?? 1100;
  const overlap = Math.min(options.overlap ?? 180, Math.floor(chunkSize / 3));

  const chunks: ChunkRecord[] = [];
  let chunkIndex = 0;

  for (const segment of segments) {
    const cleaned = segment.text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
    if (!cleaned) continue;

    if (cleaned.length <= chunkSize) {
      chunks.push({
        content: cleaned,
        pageNumber: segment.pageNumber,
        sectionTitle: segment.sectionTitle,
        chunkIndex: chunkIndex++,
      });
      continue;
    }

    let start = 0;
    while (start < cleaned.length) {
      let end = Math.min(start + chunkSize, cleaned.length);

      if (end < cleaned.length) {
        // Prefer breaking cleanly on paragraph, sentence, or space boundary.
        const windowStart = Math.max(start + Math.floor(chunkSize * 0.6), start + 1);
        const slice = cleaned.slice(windowStart, end);
        const paraBreak = slice.lastIndexOf('\n\n');
        const lineBreak = slice.lastIndexOf('\n');
        const sentenceBreak = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '));
        const spaceBreak = slice.lastIndexOf(' ');

        if (paraBreak !== -1) {
          end = windowStart + paraBreak;
        } else if (lineBreak !== -1) {
          end = windowStart + lineBreak;
        } else if (sentenceBreak !== -1) {
          end = windowStart + sentenceBreak + 1;
        } else if (spaceBreak !== -1) {
          end = windowStart + spaceBreak;
        }
      }

      const content = cleaned.slice(start, end).trim();
      if (content) {
        chunks.push({
          content,
          pageNumber: segment.pageNumber,
          sectionTitle: segment.sectionTitle,
          chunkIndex: chunkIndex++,
        });
      }

      if (end >= cleaned.length) break;
      const nextStart = Math.max(end - overlap, start + 1);
      start = nextStart;
    }
  }

  return chunks;
}

/**
 * Extracts text segments from TXT or MD while preserving real heading/section
 * titles. Always sets pageNumber = null (never invents page numbers).
 */
export function extractTextOrMarkdown(rawText: string, fileType: 'txt' | 'md'): ExtractedSegment[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.trim()) {
    throw new Error('Document contains no readable text.');
  }

  // Reject binary-looking input
  if (normalized.includes('\u0000')) {
    throw new Error('File appears to contain binary data rather than UTF-8 text.');
  }

  const lines = normalized.split('\n');
  const segments: ExtractedSegment[] = [];
  let currentSection: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) {
      segments.push({
        text: joined,
        pageNumber: null,
        sectionTitle: currentSection,
      });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (fileType === 'md') {
      const mdHeading = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
      if (mdHeading) {
        flush();
        currentSection = mdHeading[2].trim().slice(0, 140);
        buffer.push(trimmed);
        continue;
      }
    } else {
      // Plain TXT section detection:
      // 1) Setext underline (next line === or ---)
      const nextLine = lines[i + 1]?.trim() ?? '';
      if (trimmed.length >= 3 && trimmed.length <= 100 && (/^={3,}$/.test(nextLine) || /^-{3,}$/.test(nextLine))) {
        flush();
        currentSection = trimmed.slice(0, 140);
        buffer.push(trimmed);
        i++; // skip underline
        continue;
      }
      // 2) Numbered section or ALL-CAPS short heading line
      const numberedHeading = /^(\d+(?:\.\d+)*\.?\s+[A-Z][^\n]{2,90})$/.exec(trimmed);
      const isCapsHeading =
        trimmed.length >= 4 &&
        trimmed.length <= 70 &&
        /^[A-Z0-9][A-Z0-9 &:/\-()]+$/.test(trimmed) &&
        /[A-Z]{3,}/.test(trimmed);

      if (
        (numberedHeading && !trimmed.endsWith('.')) ||
        isCapsHeading ||
        /^(Unit|Module|Chapter|Section)\s+\d+[:\s-]/i.test(trimmed)
      ) {
        flush();
        currentSection = trimmed.slice(0, 140);
        buffer.push(trimmed);
        continue;
      }
    }

    buffer.push(line);
  }

  flush();
  return segments;
}

/**
 * Decodes XML entities inside DOCX word/document.xml text runs.
 */
export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Parses Word `word/document.xml` preserving real heading styles as sectionTitle.
 * Always sets pageNumber = null (never invents page numbers).
 */
export function parseDocxXml(xml: string): ExtractedSegment[] {
  const paragraphMatches = xml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) ?? [];
  const segments: ExtractedSegment[] = [];
  let currentSection: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) {
      segments.push({ text: joined, pageNumber: null, sectionTitle: currentSection });
    }
    buffer = [];
  };

  for (const para of paragraphMatches) {
    const styleMatch = /<w:pStyle[^>]*w:val="([^"]+)"/i.exec(para);
    const styleVal = styleMatch?.[1] ?? '';
    const isHeading = /^(Heading|Title|Subtitle)/i.test(styleVal);

    const textParts = para.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) ?? [];
    const text = textParts
      .map((tag) => {
        const inner = tag.replace(/^<w:t[^>]*>/, '').replace(/<\/w:t>$/, '');
        return decodeXmlEntities(inner);
      })
      .join('')
      .trim();

    if (!text) continue;

    if (isHeading) {
      flush();
      currentSection = text.slice(0, 140);
      buffer.push(text);
    } else {
      buffer.push(text);
    }
  }

  flush();
  if (segments.length === 0) {
    throw new Error('DOCX document contains no extractable text.');
  }
  return segments;
}
