import JSZip from 'npm:jszip@3.10.1';
import { extractText as extractPdfText } from 'npm:unpdf@0.12.1';
import {
  extractTextOrMarkdown,
  parseDocxXml,
  type ExtractedSegment,
} from './chunking.ts';

const MAX_PDF_PAGES = 200;
const MAX_DOCX_ENTRIES = 500;
const MAX_DOCX_XML_BYTES = 15 * 1024 * 1024; // 15 MB uncompressed XML cap (zip-bomb defense)
const MAX_TOTAL_EXTRACTED_CHARS = 1_500_000;

function enforceExtractedSize(segments: ExtractedSegment[]): ExtractedSegment[] {
  const total = segments.reduce((sum, s) => sum + s.text.length, 0);
  if (total > MAX_TOTAL_EXTRACTED_CHARS) {
    throw new Error(
      `Extracted text exceeds safety limit (${MAX_TOTAL_EXTRACTED_CHARS.toLocaleString()} characters).`,
    );
  }
  return segments;
}

export async function extractDocumentSegments(
  bytes: Uint8Array,
  fileType: 'pdf' | 'docx' | 'txt' | 'md',
): Promise<ExtractedSegment[]> {
  if (bytes.byteLength === 0) {
    throw new Error('Stored file is empty.');
  }

  if (fileType === 'txt' || fileType === 'md') {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const rawText = decoder.decode(bytes);
    return enforceExtractedSize(extractTextOrMarkdown(rawText, fileType));
  }

  if (fileType === 'pdf') {
    const header = String.fromCharCode(...bytes.slice(0, 5));
    if (header !== '%PDF-') {
      throw new Error('File header is not a valid PDF document.');
    }

    const result = await extractPdfText(bytes, { mergePages: false });
    const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];

    if (pages.length > MAX_PDF_PAGES) {
      throw new Error(`PDF exceeds the ${MAX_PDF_PAGES}-page MVP safety limit.`);
    }

    const segments: ExtractedSegment[] = [];
    for (let i = 0; i < pages.length; i++) {
      const pageText = (pages[i] ?? '').trim();
      if (!pageText) continue;
      segments.push({
        text: pageText,
        pageNumber: i + 1, // Real 1-indexed PDF page number
        sectionTitle: null,
      });
    }

    if (segments.length === 0) {
      throw new Error(
        'No extractable text found in this PDF. Scanned/image-only PDFs require OCR, which is not supported in the MVP.',
      );
    }

    return enforceExtractedSize(segments);
  }

  if (fileType === 'docx') {
    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error('File header is not a valid DOCX archive.');
    }

    const zip = await JSZip.loadAsync(bytes);
    const entryNames = Object.keys(zip.files);
    if (entryNames.length > MAX_DOCX_ENTRIES) {
      throw new Error('DOCX archive contains too many entries and was rejected for safety.');
    }

    const docXmlFile = zip.file('word/document.xml');
    if (!docXmlFile) {
      throw new Error('Invalid DOCX structure: missing word/document.xml.');
    }

    // Reject potential decompression bombs before inflating full XML into memory.
    const meta = docXmlFile as unknown as { _data?: { uncompressedSize?: number } };
    const uncompressedSize = meta._data?.uncompressedSize;
    if (typeof uncompressedSize === 'number' && uncompressedSize > MAX_DOCX_XML_BYTES) {
      throw new Error('DOCX content exceeds the 15 MB uncompressed safety limit.');
    }

    const xmlBytes = await docXmlFile.async('uint8array');
    if (xmlBytes.byteLength > MAX_DOCX_XML_BYTES) {
      throw new Error('DOCX content exceeds the 15 MB uncompressed safety limit.');
    }

    const xml = new TextDecoder('utf-8', { fatal: false }).decode(xmlBytes);
    return enforceExtractedSize(parseDocxXml(xml));
  }

  throw new Error(`Unsupported file type: ${fileType}`);
}
