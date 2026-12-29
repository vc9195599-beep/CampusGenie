import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXACT_STUDY_NOT_FOUND_MESSAGE,
  INITIAL_BCA_SUBJECTS,
  extractTopicsFromSyllabusRows,
  scoreTestSubmission,
  stripMcqAnswers,
  validateAndDedupeMcqs,
} from '../functions/_shared/study.ts';
import {
  MIN_QUESTIONS_FOR_PERFORMANCE_LABEL,
  classifyTopicAccuracy,
  computeStudyDashboardMetrics,
} from '../../src/lib/studyMetrics.ts';

function makeRefMap() {
  return new Map([
    [
      'C1',
      {
        chunk_id: 'chunk-1',
        document_id: 'doc-py-1',
        title: 'Python SEPBCADSCT 3.3 Syllabus',
        category: 'Syllabus',
        file_type: 'md',
        visibility: 'shared',
        page_number: 2,
        section_title: 'Loops and Functions',
        chunk_index: 0,
        content: 'Python supports for and while loops, and functions are defined using def.',
        similarity: 0.88,
      },
    ],
    [
      'C2',
      {
        chunk_id: 'chunk-2',
        document_id: 'doc-os-1',
        title: 'Operating System SEPBCADSCT 3.5 Notes',
        category: 'Notes',
        file_type: 'pdf',
        visibility: 'private',
        page_number: 5,
        section_title: 'CPU Scheduling',
        chunk_index: 1,
        content: 'Round Robin scheduling assigns a fixed time quantum to each process.',
        similarity: 0.85,
      },
    ],
  ]);
}

test('INITIAL_BCA_SUBJECTS includes Python, Advanced Java, and Operating System', () => {
  assert.equal(INITIAL_BCA_SUBJECTS.length, 3);
  assert.equal(INITIAL_BCA_SUBJECTS[0].code, 'SEPBCADSCT 3.3');
  assert.equal(INITIAL_BCA_SUBJECTS[1].code, 'SEPBCADSCT 3.4');
  assert.equal(INITIAL_BCA_SUBJECTS[2].code, 'SEPBCADSCT 3.5');
  assert.equal(
    EXACT_STUDY_NOT_FOUND_MESSAGE,
    "I couldn't find this in the college documents.",
  );
});

test('extractTopicsFromSyllabusRows extracts only real headings and dedupes them', () => {
  const topics = extractTopicsFromSyllabusRows([
    {
      section_title: 'Unit 1: Python Basics',
      content: '# Unit 1: Python Basics\nSome body sentence that is not a heading.\n## Loops and Functions\n- Variables',
    },
    {
      section_title: 'Unit 1: python basics',
      content: 'Module 2: File Handling\nPage 2\nDemo Sample',
    },
  ]);

  assert.deepEqual(topics, [
    'Unit 1: Python Basics',
    'Loops and Functions',
    'Module 2: File Handling',
  ]);
});

test('validateAndDedupeMcqs enforces 4 unique options, valid index, valid DB ref, and deduplication', () => {
  const refMap = makeRefMap();
  const validated = validateAndDedupeMcqs(
    [
      // Valid
      {
        question: 'Which keyword is used to define a function in Python?',
        options: ['func', 'def', 'function', 'define'],
        correctIndex: 1,
        explanation: 'Functions in Python are defined using the def keyword.',
        sourceRef: 'C1',
      },
      // Duplicate question (different casing/punctuation) -> dropped
      {
        question: 'which keyword is used to define a function in python',
        options: ['a', 'b', 'c', 'd'],
        correctIndex: 1,
        explanation: 'Duplicate.',
        sourceRef: 'C1',
      },
      // Hallucinated sourceRef -> dropped
      {
        question: 'What is Round Robin scheduling quantum?',
        options: ['Fixed', 'Random', 'Infinite', 'Zero'],
        correctIndex: 0,
        explanation: 'Uses a fake source.',
        sourceRef: 'C99',
      },
      // Duplicate options -> dropped
      {
        question: 'Which scheduling uses a fixed time quantum?',
        options: ['Round Robin', 'Round Robin', 'FIFO', 'SJF'],
        correctIndex: 0,
        explanation: 'Duplicate option.',
        sourceRef: 'C2',
      },
      // Out of range correctIndex -> dropped
      {
        question: 'Invalid index question example in OS?',
        options: ['A', 'B', 'C', 'D'],
        correctIndex: 4,
        explanation: 'Invalid index.',
        sourceRef: 'C2',
      },
      // Second valid with script tag neutralized in explanation
      {
        question: 'Which scheduling algorithm assigns a fixed time quantum to each process?',
        options: ['FCFS', 'SJF', 'Round Robin', 'Priority'],
        correctIndex: 2,
        explanation: 'Round Robin assigns a fixed time quantum. <script>alert(1)</script>',
        sourceRef: 'c2',
      },
    ],
    refMap,
    5,
  );

  assert.equal(validated.length, 2);
  assert.equal(validated[0].id, 'q-1');
  assert.equal(validated[0].citation.documentId, 'doc-py-1');
  assert.equal(validated[0].citation.pageNumber, 2);
  assert.equal(validated[1].id, 'q-2');
  assert.equal(validated[1].citation.documentId, 'doc-os-1');
  assert.equal(validated[1].explanation.includes('<script>'), false);
});

test('stripMcqAnswers removes answer keys, explanations, and citations before sending test', () => {
  const refMap = makeRefMap();
  const validated = validateAndDedupeMcqs(
    [
      {
        question: 'Which keyword is used to define a function in Python?',
        options: ['func', 'def', 'function', 'define'],
        correctIndex: 1,
        explanation: 'Functions use def.',
        sourceRef: 'C1',
      },
    ],
    refMap,
    5,
  );

  const stripped = stripMcqAnswers(validated);
  assert.equal(stripped.length, 1);
  assert.equal('correctIndex' in stripped[0], false);
  assert.equal('explanation' in stripped[0], false);
  assert.equal('citation' in stripped[0], false);
  assert.deepEqual(Object.keys(stripped[0]).sort(), ['id', 'options', 'question']);
});

test('scoreTestSubmission calculates correct, incorrect, unanswered, and percentage accurately', () => {
  const refMap = makeRefMap();
  const validated = validateAndDedupeMcqs(
    [
      {
        question: 'Which keyword defines a function in Python?',
        options: ['func', 'def', 'fn', 'lambda'],
        correctIndex: 1,
        explanation: 'Use def.',
        sourceRef: 'C1',
      },
      {
        question: 'Which scheduling algorithm uses a fixed time quantum?',
        options: ['Round Robin', 'FCFS', 'SJF', 'LIFO'],
        correctIndex: 0,
        explanation: 'Round Robin uses a fixed time quantum.',
        sourceRef: 'C2',
      },
      {
        question: 'What kind of loops does Python support per syllabus?',
        options: ['for and while', 'repeat only', 'until only', 'goto only'],
        correctIndex: 0,
        explanation: 'Python supports for and while loops.',
        sourceRef: 'C1',
      },
      {
        question: 'What is another name for non-existing bad input test?',
        options: ['Opt 1', 'Opt 2', 'Opt 3', 'Opt 4'],
        correctIndex: 3,
        explanation: 'Testing invalid selection.',
        sourceRef: 'C1',
      },
    ],
    refMap,
    5,
  );

  const summary = scoreTestSubmission(validated, {
    'q-1': 1, // correct
    'q-2': 2, // incorrect
    'q-3': null, // unanswered
    'q-4': 99, // invalid index treated as unanswered
  });

  assert.equal(summary.totalQuestions, 4);
  assert.equal(summary.correctAnswers, 1);
  assert.equal(summary.incorrectAnswers, 1);
  assert.equal(summary.unanswered, 2);
  assert.equal(summary.scorePercentage, 25);
  assert.equal(summary.feedback[0].isCorrect, true);
  assert.equal(summary.feedback[1].isCorrect, false);
  assert.equal(summary.feedback[1].correctAnswer, 'Round Robin');
  assert.equal(summary.feedback[2].selectedAnswer, null);
  assert.equal(summary.feedback[3].selectedAnswer, null);
});

test('classifyTopicAccuracy & computeStudyDashboardMetrics handle thresholds and retesting', () => {
  assert.equal(
    classifyTopicAccuracy(MIN_QUESTIONS_FOR_PERFORMANCE_LABEL - 1, 0),
    'Insufficient attempts',
  );
  assert.equal(classifyTopicAccuracy(3, 49.9), 'Weak');
  assert.equal(classifyTopicAccuracy(3, 50), 'Needs Improvement');
  assert.equal(classifyTopicAccuracy(3, 79.9), 'Needs Improvement');
  assert.equal(classifyTopicAccuracy(3, 80), 'Strong');

  const initial = computeStudyDashboardMetrics([
    {
      id: 'a1',
      user_id: 'u1',
      test_id: 't1',
      subject: 'Python',
      topic: 'Loops',
      difficulty: 'Easy',
      total_questions: 5,
      correct_answers: 2,
      incorrect_answers: 3,
      unanswered: 0,
      score_percentage: 40,
      created_at: '2026-12-29T10:00:00Z',
    },
    {
      id: 'a2',
      user_id: 'u1',
      test_id: 't2',
      subject: 'Operating System',
      topic: 'CPU Scheduling',
      difficulty: 'Medium',
      total_questions: 2,
      correct_answers: 0,
      incorrect_answers: 2,
      unanswered: 0,
      score_percentage: 0,
      created_at: '2026-12-29T10:05:00Z',
    },
  ]);

  assert.equal(initial.testsCompleted, 2);
  assert.equal(initial.weakTopics.length, 1);
  assert.equal(initial.weakTopics[0].topic, 'Loops');
  // Only 2 questions attempted in CPU Scheduling -> must NOT be labeled Weak
  const osStat = initial.topicStats.find((t) => t.topic === 'CPU Scheduling');
  assert.equal(osStat?.label, 'Insufficient attempts');

  // After retest scoring 5/5 in Python Loops -> combined 7/10 = 70% (Needs Improvement)
  const updated = computeStudyDashboardMetrics([
    {
      id: 'a1',
      user_id: 'u1',
      test_id: 't1',
      subject: 'Python',
      topic: 'Loops',
      difficulty: 'Easy',
      total_questions: 5,
      correct_answers: 2,
      incorrect_answers: 3,
      unanswered: 0,
      score_percentage: 40,
      created_at: '2026-12-29T10:00:00Z',
    },
    {
      id: 'a3',
      user_id: 'u1',
      test_id: 't3',
      subject: 'Python',
      topic: 'Loops',
      difficulty: 'Medium',
      total_questions: 5,
      correct_answers: 5,
      incorrect_answers: 0,
      unanswered: 0,
      score_percentage: 100,
      created_at: '2026-12-29T10:15:00Z',
    },
  ]);

  assert.equal(updated.weakTopics.length, 0);
  assert.equal(updated.needsImprovementTopics.length, 1);
  assert.equal(updated.needsImprovementTopics[0].accuracyPercentage, 70);
  assert.equal(updated.averageScore, 70);
});
