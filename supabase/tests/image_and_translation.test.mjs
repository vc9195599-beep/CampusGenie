import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectImageMimeFromMagicBytes,
  getImageExtension,
  sanitizeImageFileName,
} from '../../src/lib/imageValidation.ts';
import {
  maskProtectedSegments,
  restoreProtectedSegments,
  translateMarkdownBatchPreservingStructure,
  translateMarkdownPreservingStructure,
} from '../../src/lib/markdownPreserver.ts';
import { ON_DEVICE_LANGUAGES } from '../../src/lib/indianLanguages.ts';

test('detectImageMimeFromMagicBytes validates JPG, PNG, WEBP and rejects fakes', () => {
  assert.equal(
    detectImageMimeFromMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    'image/jpeg',
  );
  assert.equal(
    detectImageMimeFromMagicBytes(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ),
    'image/png',
  );
  assert.equal(
    detectImageMimeFromMagicBytes(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    ),
    'image/webp',
  );
  // Spoofed executable / plain text bytes rejected
  assert.equal(detectImageMimeFromMagicBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), null);
  assert.equal(detectImageMimeFromMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46])), null);
});

test('image extension & filename sanitizer allow only JPG/JPEG/PNG/WEBP and strip traversal', () => {
  assert.equal(getImageExtension('notice.JPG'), 'jpg');
  assert.equal(getImageExtension('diagram.jpeg'), 'jpeg');
  assert.equal(getImageExtension('board.png'), 'png');
  assert.equal(getImageExtension('slide.webp'), 'webp');
  assert.equal(getImageExtension('malware.svg'), null);
  assert.equal(getImageExtension('shell.php.jpg.exe'), null);
  assert.equal(sanitizeImageFileName('../../etc/passwd.png', 'png'), 'etc_passwd.png');
});

test('maskProtectedSegments and restore preserve code blocks, inline code, and URLs', () => {
  const input = 'Visit https://campus.example/exam and run `npm test`:\n```js\nconst x = 1;\n```';
  const { masked, tokens } = maskProtectedSegments(input);
  assert.equal(masked.includes('https://campus.example/exam'), false);
  assert.equal(masked.includes('const x = 1;'), false);
  // Simulate local NMT adding spaces around placeholder tokens
  const mangled = masked.replace('__CGKEEP_0__', '__ CGKEEP_0 __');
  const restored = restoreProtectedSegments(mangled, tokens);
  assert.match(restored, /https:\/\/campus\.example\/exam/);
  assert.match(restored, /`npm test`/);
  assert.match(restored, /const x = 1;/);
});

test('translateMarkdownPreservingStructure keeps headings, bullets, and tables intact', async () => {
  const md = '# Exam Notice\n- Date: 12 May\n- Venue: Hall A\n\n| Day | Subject |\n| --- | --- |\n| Mon | Math |';
  const translated = await translateMarkdownPreservingStructure(md, async (t) => `[HI:${t}]`);
  assert.match(translated, /^# \[HI:Exam Notice\]/m);
  assert.match(translated, /^- \[HI:Date: 12 May\]/m);
  assert.match(translated, /^\| --- \| --- \|$/m);
  assert.match(translated, /\[HI:Math\]/);
});

test('translateMarkdownBatchPreservingStructure deduplicates repeated segments in one batch call', async () => {
  const md = '| Day | Class |\n| --- | --- |\n| Mon | Math |\n| Tue | Math |';
  let batchCalls = 0;
  let capturedCount = 0;
  const out = await translateMarkdownBatchPreservingStructure(md, async (segments) => {
    batchCalls++;
    capturedCount = segments.length;
    return segments.map((s) => `T(${s})`);
  });
  assert.equal(batchCalls, 1);
  // Unique cells: Day, Class, Mon, Math, Tue (Math appears twice but translated once)
  assert.equal(capturedCount, 5);
  assert.equal((out.match(/T\(Math\)/g) ?? []).length, 2);
});

test('ON_DEVICE_LANGUAGES includes all 11 required Indian languages with native scripts and RTL Urdu', () => {
  assert.equal(ON_DEVICE_LANGUAGES.length, 11);
  const codes = ON_DEVICE_LANGUAGES.map((l) => l.code);
  for (const required of ['en', 'hi', 'kn', 'te', 'ta', 'ml', 'mr', 'bn', 'gu', 'pa', 'ur']) {
    assert.ok(codes.includes(required), `missing language code: ${required}`);
  }
  const urdu = ON_DEVICE_LANGUAGES.find((l) => l.code === 'ur');
  assert.equal(urdu?.dir, 'rtl');
  assert.equal(urdu?.nativeName, 'اردو');
});
