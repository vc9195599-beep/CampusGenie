import {
  sanitizeModelAnswer,
  type RetrievedChunk,
  type VerifiedCitation,
} from './rag.ts';

export const EXACT_STUDY_NOT_FOUND_MESSAGE =
  "I couldn't find this in the college documents.";

export interface BcaSubjectSeed {
  id: string;
  name: string;
  code: string;
  keywords: string[];
}

export const INITIAL_BCA_SUBJECTS: readonly BcaSubjectSeed[] = [
  {
    id: 'python-3-3',
    name: 'Python',
    code: 'SEPBCADSCT 3.3',
    keywords: ['python', 'sepbcadsct 3.3', '3.3'],
  },
  {
    id: 'adv-java-3-4',
    name: 'Advanced Java',
    code: 'SEPBCADSCT 3.4',
    keywords: ['advanced java', 'adv java', 'sepbcadsct 3.4', '3.4', 'jdbc', 'servlet', 'jsp'],
  },
  {
    id: 'os-3-5',
    name: 'Operating System',
    code: 'SEPBCADSCT 3.5',
    keywords: ['operating system', 'operating systems', 'sepbcadsct 3.5', '3.5'],
  },
] as const;

export const EXPLANATION_STYLES = new Set([
  'Simple English',
  'Beginner-friendly',
  'Detailed explanation',
  'Step-by-step explanation',
  'Short exam answer',
]);

export const NOTE_LENGTHS = new Set(['Short', 'Medium', 'Detailed']);
export const MCQ_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
export const MCQ_COUNTS = new Set([5, 10, 15]);

export interface StoredMcqQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  citation: VerifiedCitation;
}

export interface SanitizedMcqQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
}

export interface ScoredAnswerFeedback {
  questionId: string;
  question: string;
  options: [string, string, string, string];
  selectedIndex: number | null;
  selectedAnswer: string | null;
  correctIndex: number;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
  citation: VerifiedCitation;
}

export interface TestScoreSummary {
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unanswered: number;
  scorePercentage: number;
  feedback: ScoredAnswerFeedback[];
}

function normalizeQuestionText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Extracts real topic headings ONLY from authorized syllabus chunks.
 * Never invents syllabus topics.
 */
export function extractTopicsFromSyllabusRows(
  rows: Array<{ section_title?: string | null; content?: string | null }>,
): string[] {
  const seen = new Set<string>();
  const topics: string[] = [];

  const pushTopic = (raw: string) => {
    const cleaned = raw
      .replace(/^#+\s*/, '')
      .replace(/^[-*•]\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    if (cleaned.length < 3 || cleaned.length > 100) return;
    if (/^(demo sample|note:|page \d+)$/i.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    topics.push(cleaned);
  };

  for (const row of rows) {
    if (row.section_title) {
      pushTopic(row.section_title);
    }
    if (row.content) {
      const lines = row.content.split('\n');
      for (const line of lines) {
        const t = line.trim();
        if (/^(#{1,3}\s+|Unit\s+\d+[:\s-]|Module\s+\d+[:\s-]|Chapter\s+\d+[:\s-])/i.test(t)) {
          pushTopic(t);
        }
      }
    }
    if (topics.length >= 40) break;
  }

  return topics;
}

/**
 * Strictly validates model-generated MCQs against database chunk refs,
 * enforces exactly 4 unique non-empty options, single valid correctIndex (0..3),
 * removes duplicate questions, and sanitizes all text.
 */
export function validateAndDedupeMcqs(
  rawList: unknown,
  refMap: Map<string, RetrievedChunk>,
  maxCount: number,
): StoredMcqQuestion[] {
  if (!Array.isArray(rawList)) return [];

  const seenQuestions = new Set<string>();
  const validated: StoredMcqQuestion[] = [];

  for (let i = 0; i < rawList.length; i++) {
    if (validated.length >= maxCount) break;
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const question = sanitizeModelAnswer(
      typeof rec.question === 'string' ? rec.question : '',
    ).slice(0, 400);
    if (question.length < 10) continue;

    const normQ = normalizeQuestionText(question);
    if (!normQ || seenQuestions.has(normQ)) continue;

    if (!Array.isArray(rec.options) || rec.options.length !== 4) continue;
    const opts = rec.options.map((o) =>
      sanitizeModelAnswer(typeof o === 'string' ? o : '').slice(0, 220),
    );
    if (opts.some((o) => !o)) continue;
    const uniqueOpts = new Set(opts.map((o) => o.toLowerCase()));
    if (uniqueOpts.size !== 4) continue;

    const correctIndex = Number(rec.correctIndex);
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      continue;
    }

    const rawRef = typeof rec.sourceRef === 'string' ? rec.sourceRef.trim().toUpperCase() : '';
    const chunk = refMap.get(rawRef);
    // Strict grounding gate: drop any question without a valid DB chunk citation!
    if (!chunk) continue;

    const explanation = sanitizeModelAnswer(
      typeof rec.explanation === 'string' ? rec.explanation : '',
    ).slice(0, 500);
    if (!explanation) continue;

    seenQuestions.add(normQ);
    validated.push({
      id: `q-${validated.length + 1}`,
      question,
      options: opts as [string, string, string, string],
      correctIndex: correctIndex as 0 | 1 | 2 | 3,
      explanation,
      citation: {
        documentId: chunk.document_id,
        title: chunk.title,
        pageNumber: chunk.page_number,
        sectionTitle: chunk.section_title,
        chunkId: chunk.chunk_id,
      },
    });
  }

  return validated;
}

/** Strips answer keys and explanations before sending a Practice Test to the browser. */
export function stripMcqAnswers(questions: StoredMcqQuestion[]): SanitizedMcqQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options,
  }));
}

/**
 * Authoritative server-side grading against the stored answer key.
 * Never trusts scores or correct answers sent from the browser.
 */
export function scoreTestSubmission(
  storedQuestions: StoredMcqQuestion[],
  selectedByQuestionId: Record<string, unknown>,
): TestScoreSummary {
  let correctAnswers = 0;
  let incorrectAnswers = 0;
  let unanswered = 0;

  const feedback: ScoredAnswerFeedback[] = storedQuestions.map((q) => {
    const rawSelection = selectedByQuestionId[q.id];
    const hasSelection =
      rawSelection !== undefined &&
      rawSelection !== null &&
      Number.isInteger(Number(rawSelection)) &&
      Number(rawSelection) >= 0 &&
      Number(rawSelection) <= 3;

    const selectedIndex = hasSelection ? Number(rawSelection) : null;
    const isCorrect = selectedIndex === q.correctIndex;

    if (selectedIndex === null) {
      unanswered++;
    } else if (isCorrect) {
      correctAnswers++;
    } else {
      incorrectAnswers++;
    }

    return {
      questionId: q.id,
      question: q.question,
      options: q.options,
      selectedIndex,
      selectedAnswer: selectedIndex !== null ? q.options[selectedIndex] : null,
      correctIndex: q.correctIndex,
      correctAnswer: q.options[q.correctIndex],
      isCorrect,
      explanation: q.explanation,
      citation: q.citation,
    };
  });

  const totalQuestions = storedQuestions.length;
  const scorePercentage =
    totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 10000) / 100 : 0;

  return {
    totalQuestions,
    correctAnswers,
    incorrectAnswers,
    unanswered,
    scorePercentage,
    feedback,
  };
}
