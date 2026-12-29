import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildContextPrompt } from '../functions/_shared/rag.ts';
import { buildPyqAnalysisReport, EXACT_YEAR_NOT_AVAILABLE_MESSAGE } from '../functions/_shared/pyq.ts';
import { computeStudyDashboardMetrics } from '../../src/lib/studyMetrics.ts';
import { MAX_IMAGE_SIZE_BYTES, validateImageFile } from '../../src/lib/imageValidation.ts';

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('frontend src/ contains zero hardcoded secrets or server-only key names', () => {
  const files = walkFiles(path.resolve('src'));
  assert.ok(files.length > 10);
  const forbidden = [
    /GEMINI_API_KEY/,
    /SUPABASE_SERVICE_ROLE_KEY/,
    /AIza[0-9A-Za-z_-]{30,}/,
    /sb_secret_[0-9A-Za-z_-]{16,}/,
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.equal(
        pattern.test(content),
        false,
        `Potential secret pattern ${pattern} found in ${path.relative(process.cwd(), file)}`,
      );
    }
  }
});

test('frontend src/ contains zero unsafe DOM sinks (dangerouslySetInnerHTML, innerHTML, eval)', () => {
  const files = walkFiles(path.resolve('src'));
  const unsafe = [
    /dangerouslySetInnerHTML/,
    /\.innerHTML\s*=/,
    /\bdocument\.write\s*\(/,
    /\beval\s*\(/,
    /\bnew\s+Function\s*\(/,
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of unsafe) {
      assert.equal(
        pattern.test(content),
        false,
        `Unsafe DOM/eval pattern ${pattern} found in ${path.relative(process.cwd(), file)}`,
      );
    }
  }
});

test('all Edge Functions enforce CORS preflight handling and requireAuth', () => {
  const functionsRoot = path.resolve('supabase/functions');
  const fnDirs = fs
    .readdirSync(functionsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => d.name)
    .sort();

  assert.equal(fnDirs.length, 14, `Expected 14 Edge Functions, found ${fnDirs.length}: ${fnDirs.join(', ')}`);

  for (const fn of fnDirs) {
    const indexFile = path.join(functionsRoot, fn, 'index.ts');
    assert.equal(fs.existsSync(indexFile), true, `Missing index.ts for ${fn}`);
    const code = fs.readFileSync(indexFile, 'utf8');
    assert.match(code, /handleCorsPreflight\s*\(/, `${fn} missing handleCorsPreflight`);
    assert.match(code, /requireAuth\s*\(/, `${fn} missing requireAuth`);
  }
});

test('on-device translation files never reference cloud translation APIs', () => {
  const translationFiles = [
    path.resolve('src/lib/onDeviceTranslation.ts'),
    path.resolve('src/lib/markdownPreserver.ts'),
    path.resolve('src/workers/nllbTranslation.worker.ts'),
  ];
  const cloudPatterns = [
    /generativelanguage\.googleapis\.com/i,
    /translation\.googleapis\.com/i,
    /translate\.googleapis\.com/i,
    /functions\.invoke\(\s*['"]translate-answer['"]/i,
  ];
  for (const file of translationFiles) {
    const content = fs.readFileSync(file, 'utf8');
    for (const p of cloudPatterns) {
      assert.equal(p.test(content), false, `Cloud translation endpoint ${p} found in ${file}`);
    }
  }
});

test('exact fallback messages match identically between frontend constants and backend RAG helper', () => {
  const constants = fs.readFileSync(path.resolve('src/lib/constants.ts'), 'utf8');
  const rag = fs.readFileSync(path.resolve('supabase/functions/_shared/rag.ts'), 'utf8');
  const notFound = "I couldn't find this information in the available documents.";
  const outOfScope =
    "This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents.";

  assert.equal(constants.includes(notFound), true);
  assert.equal(rag.includes(notFound), true);
  assert.equal(constants.includes(outOfScope), true);
  assert.equal(rag.includes(outOfScope), true);
});

test('validateImageFile rejects empty, oversized (10MB+1), header-mismatch, and MIME-mismatch files', async () => {
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  const validJpeg = new File([jpegBytes], 'notice.jpg', { type: 'image/jpeg' });
  const okRes = await validateImageFile(validJpeg);
  assert.equal(okRes.valid, true);

  const emptyFile = new File([], 'empty.jpg', { type: 'image/jpeg' });
  assert.equal((await validateImageFile(emptyFile)).valid, false);

  const oversized = new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], 'huge.png', {
    type: 'image/png',
  });
  const overRes = await validateImageFile(oversized);
  assert.equal(overRes.valid, false);
  if (!overRes.valid) assert.match(overRes.error, /10 MB/);

  const spoofedExt = new File([pngBytes], 'fake.jpg', { type: 'image/jpeg' });
  assert.equal((await validateImageFile(spoofedExt)).valid, false);

  const wrongMime = new File([jpegBytes], 'notice.jpg', { type: 'image/png' });
  assert.equal((await validateImageFile(wrongMime)).valid, false);
});

test('buildContextPrompt enforces maxContextChars budget and maps sequential chunk refs', () => {
  const chunks = [
    {
      chunk_id: 'id-1',
      document_id: 'd1',
      title: 'Doc 1',
      category: 'Notes',
      file_type: 'md',
      visibility: 'private',
      page_number: null,
      section_title: 'Intro',
      chunk_index: 0,
      content: 'A'.repeat(200),
      similarity: 0.9,
    },
    {
      chunk_id: 'id-2',
      document_id: 'd2',
      title: 'Doc 2',
      category: 'Notes',
      file_type: 'pdf',
      visibility: 'shared',
      page_number: 3,
      section_title: null,
      chunk_index: 0,
      content: 'B'.repeat(400),
      similarity: 0.85,
    },
  ];
  const { prompt, refMap } = buildContextPrompt('What is A?', chunks, 350);
  assert.equal(refMap.size, 1);
  assert.equal(refMap.has('C1'), true);
  assert.equal(refMap.has('C2'), false);
  assert.equal(prompt.includes('id="C1"'), true);
  assert.equal(prompt.includes('locator='), false);
});

test('empty-input resilience for Smart Study metrics and PYQ analysis report (no NaN)', () => {
  const study = computeStudyDashboardMetrics([]);
  assert.equal(study.testsCompleted, 0);
  assert.equal(study.totalQuestionsAttempted, 0);
  assert.equal(study.averageScore, 0);
  assert.equal(Number.isNaN(study.averageScore), false);
  assert.deepEqual(study.weakTopics, []);

  const pyq = buildPyqAnalysisReport([]);
  assert.equal(pyq.totalQuestions, 0);
  assert.equal(pyq.hasYearInfo, false);
  assert.equal(pyq.yearMessage, EXACT_YEAR_NOT_AVAILABLE_MESSAGE);
  assert.deepEqual(pyq.repeatedGroups, []);
});
