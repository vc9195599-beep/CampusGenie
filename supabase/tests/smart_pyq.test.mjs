import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXACT_YEAR_NOT_AVAILABLE_MESSAGE,
  PYQ_DISCLAIMER,
  buildPyqAnalysisReport,
  computeQuestionSimilarity,
  detectRepeatedQuestions,
  extractPyqQuestionsFromChunks,
  isPyqDocument,
} from '../functions/_shared/pyq.ts';

test('isPyqDocument matches Question Papers category and explicit PYQ filenames only', () => {
  assert.equal(isPyqDocument({ title: 'RCU 2024 Paper', category: 'Question Papers' }), true);
  assert.equal(isPyqDocument({ title: 'pyq.md', category: 'General' }), true);
  assert.equal(isPyqDocument({ title: 'BCA Previous Year Papers', category: 'Notes' }), true);
  assert.equal(isPyqDocument({ title: 'Student Personal Note', category: 'Notes' }), false);
});

test('extractPyqQuestionsFromChunks parses multi-subject PYQ markdown without inventing years', () => {
  const chunks = [
    {
      id: 'c1',
      document_id: 'doc-pyq-1',
      document_title: 'pyq.md',
      category: 'Question Papers',
      page_number: null,
      section_title: 'RCU BCA PYQ',
      chunk_index: 0,
      content: [
        '# Operating System – SEPBCADSCT 3.5',
        '## 2023',
        '1. Explain the functions of an operating system. (10 marks)',
        '2. What is CPU scheduling? Explain Round Robin scheduling. (10 marks)',
        '## 2024',
        'Q1. Explain the functions of an operating system. (10 marks)',
        'Q2. Discuss the functions of operating system in detail. (10 marks)',
        '# Python – SEPBCADSCT 3.3',
        '1. Explain loops and functions in Python. <script>alert(1)</script>',
        '2. Define list and tuple in Python. [2025] (5 marks)',
      ].join('\n'),
    },
  ];

  const osQuestions = extractPyqQuestionsFromChunks(chunks, {
    subjectFilter: {
      id: 'os-3-5',
      name: 'Operating System',
      code: 'SEPBCADSCT 3.5',
      keywords: ['operating system', 'sepbcadsct 3.5', '3.5'],
    },
  });
  assert.equal(osQuestions.length, 4);
  assert.equal(osQuestions[0].year, '2023');
  assert.equal(osQuestions[0].marks, '10 marks');
  assert.equal(osQuestions[2].year, '2024');
  assert.equal(osQuestions[0].citation.pageNumber, null);

  const allQuestions = extractPyqQuestionsFromChunks(chunks);
  assert.equal(allQuestions.length, 6);
  const pyFirst = allQuestions.find((q) => q.subject.startsWith('Python'));
  assert.ok(pyFirst);
  assert.equal(pyFirst.question.includes('<script>'), false);
  const pySecond = allQuestions.find((q) => q.question.includes('tuple'));
  assert.equal(pySecond?.year, '2025');
});

test('extractPyqQuestionsFromChunks keeps year null when absent (never invents years)', () => {
  const questions = extractPyqQuestionsFromChunks([
    {
      id: 'c-noyear',
      document_id: 'doc-2',
      document_title: 'Advanced Java PYQ',
      category: 'Question Papers',
      page_number: 1,
      section_title: 'Servlets',
      chunk_index: 0,
      content: '1. Explain the life cycle of a Servlet.\n2. Write a short note on JDBC drivers.',
    },
  ]);

  assert.equal(questions.length, 2);
  assert.equal(questions[0].year, null);
  assert.equal(questions[1].year, null);

  const report = buildPyqAnalysisReport(questions);
  assert.equal(report.hasYearInfo, false);
  assert.equal(report.yearMessage, EXACT_YEAR_NOT_AVAILABLE_MESSAGE);
  assert.deepEqual(report.availableYears, []);
  assert.equal(report.disclaimer, PYQ_DISCLAIMER);
});

test('detectRepeatedQuestions separates exact repeats, similar phrasings, and unrelated questions', () => {
  const questions = extractPyqQuestionsFromChunks([
    {
      id: 'c-rep',
      document_id: 'doc-os',
      document_title: 'OS PYQ',
      category: 'Question Papers',
      page_number: 2,
      section_title: 'Operating System – SEPBCADSCT 3.5',
      chunk_index: 0,
      content: [
        '## 2023',
        '1. Explain the functions of an operating system.',
        '## 2024',
        '1. Explain the functions of an operating system.',
        '## 2025',
        '1. Discuss the functions of an operating system.',
        '2. Explain the features of Python programming language.',
      ].join('\n'),
    },
  ]);

  const groups = detectRepeatedQuestions(questions);
  assert.equal(groups.length, 2);

  const osGrp = groups[0];
  assert.equal(osGrp.frequency, 3);
  assert.equal(osGrp.repetitionType, 'mixed');
  assert.equal(osGrp.importanceLabel, 'Frequently Repeated');
  assert.deepEqual(osGrp.years, ['2025', '2024', '2023']);

  const pyGrp = groups[1];
  assert.equal(pyGrp.frequency, 1);
  assert.equal(pyGrp.repetitionType, 'unique');
  assert.equal(pyGrp.importanceLabel, 'Found Once');

  // Unrelated questions stay far below similarity threshold
  const simUnrelated = computeQuestionSimilarity(
    'Explain the functions of an operating system.',
    'Explain the features of Python programming language.',
  );
  assert.ok(simUnrelated < 0.3);
});

test('buildPyqAnalysisReport calculates exact topic frequency and year-wise distribution', () => {
  const questions = extractPyqQuestionsFromChunks([
    {
      id: 'c-py',
      document_id: 'doc-py',
      document_title: 'Python SEPBCADSCT 3.3 PYQ',
      category: 'Question Papers',
      page_number: 1,
      section_title: 'Python – SEPBCADSCT 3.3',
      chunk_index: 0,
      content: [
        '## 2023',
        '1. Explain recursion in Python functions.',
        '2. Differentiate between for loop and while loop in Python.',
        '## 2024',
        '1. Explain recursion in Python functions.',
        '2. Write a Python program using functions to find factorial.',
        '3. Explain file handling modes in Python.',
      ].join('\n'),
    },
  ]);

  const report = buildPyqAnalysisReport(questions);
  assert.equal(report.totalQuestions, 5);
  assert.equal(report.hasYearInfo, true);
  assert.deepEqual(report.availableYears, ['2024', '2023']);

  const fnTopic = report.topicFrequencies.find((t) => t.topic === 'Functions');
  assert.ok(fnTopic);
  assert.equal(fnTopic.appearances, 3);
  assert.deepEqual(fnTopic.years, ['2024', '2023']);

  const y2024 = report.yearWise.find((y) => y.year === '2024');
  assert.equal(y2024?.questionCount, 3);
  const repeatedIn2024 = y2024?.questions.filter((q) => q.isRepeatedAcrossYears);
  assert.equal(repeatedIn2024?.length, 1);

  assert.equal(report.repeatedGroups.length, 1);
  assert.equal(report.repeatedGroups[0].importanceLabel, 'Appeared Multiple Times');
});
