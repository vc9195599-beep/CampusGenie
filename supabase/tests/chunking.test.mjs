import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkSegments,
  extractTextOrMarkdown,
  parseDocxXml,
} from '../functions/_shared/chunking.ts';

test('TXT extraction preserves real sections and never invents page numbers', () => {
  const sample = `ATTENDANCE POLICY
Students must maintain at least 75% attendance.

1. Exam Eligibility
Students below 75% attendance require documented condonation.
`;
  const segments = extractTextOrMarkdown(sample, 'txt');
  assert.equal(segments.length, 2);
  assert.equal(segments[0].sectionTitle, 'ATTENDANCE POLICY');
  assert.equal(segments[0].pageNumber, null);
  assert.equal(segments[1].sectionTitle, '1. Exam Eligibility');
  assert.equal(segments[1].pageNumber, null);
});

test('MD extraction preserves markdown headings without fake page numbers', () => {
  const sample = `# Course Syllabus

Overview paragraph.

## Grading Criteria
- Midterm: 30%
- Final: 50%
- Labs: 20%
`;
  const segments = extractTextOrMarkdown(sample, 'md');
  assert.equal(segments.length, 2);
  assert.equal(segments[0].sectionTitle, 'Course Syllabus');
  assert.equal(segments[0].pageNumber, null);
  assert.equal(segments[1].sectionTitle, 'Grading Criteria');
  assert.equal(segments[1].pageNumber, null);
});

test('TXT extraction rejects binary null bytes and empty input', () => {
  assert.throws(() => extractTextOrMarkdown('   \n  ', 'txt'), /no readable text/i);
  assert.throws(() => extractTextOrMarkdown('abc\u0000def', 'txt'), /binary data/i);
});

test('DOCX XML extraction preserves Heading styles and decodes entities', () => {
  const xml = `
    <w:document><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Lab Rules &amp; Safety</w:t></w:r></w:p>
      <w:p><w:r><w:t>Always wear closed-toe shoes.</w:t></w:r></w:p>
    </w:body></w:document>
  `;
  const segments = parseDocxXml(xml);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].sectionTitle, 'Lab Rules & Safety');
  assert.equal(segments[0].pageNumber, null);
  assert.match(segments[0].text, /closed-toe shoes/);
});

test('chunkSegments overlaps long text and keeps sequential chunkIndex and provenance', () => {
  const longText = Array.from(
    { length: 40 },
    (_, i) => `Sentence number ${i + 1} explains an important campus rule clearly.`,
  ).join(' ');

  const chunks = chunkSegments(
    [{ text: longText, pageNumber: 4, sectionTitle: null }],
    { chunkSize: 350, overlap: 60 },
  );

  assert.ok(chunks.length >= 4, `expected >=4 chunks, got ${chunks.length}`);
  chunks.forEach((chunk, idx) => {
    assert.equal(chunk.chunkIndex, idx);
    assert.equal(chunk.pageNumber, 4);
    assert.equal(chunk.sectionTitle, null);
  });
});
