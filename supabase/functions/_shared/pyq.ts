import {
  sanitizeModelAnswer,
  type VerifiedCitation,
} from './rag.ts';
import { INITIAL_BCA_SUBJECTS, type BcaSubjectSeed } from './study.ts';

export const EXACT_YEAR_NOT_AVAILABLE_MESSAGE =
  'Year information is not available in the uploaded documents.';

export const PYQ_DISCLAIMER =
  'These questions are based on previous-year papers. They are useful for revision but do not guarantee future examination questions.';

export const EVALUATION_LABELS = new Set([
  'Good Answer',
  'Partially Complete',
  'Needs Improvement',
  'Unable to Evaluate',
]);

export type ImportanceLabel =
  | 'Frequently Repeated'
  | 'Appeared Multiple Times'
  | 'Found Once';

export interface PyqChunkRow {
  id: string;
  document_id: string;
  document_title: string;
  category: string;
  page_number: number | null;
  section_title: string | null;
  chunk_index: number;
  content: string;
}

export interface ExtractedPyqQuestion {
  id: string;
  question: string;
  subject: string;
  topic: string;
  year: string | null;
  marks: string | null;
  questionNumber: string | null;
  section: string | null;
  citation: VerifiedCitation;
}

export interface RepeatedQuestionVariant {
  id: string;
  question: string;
  year: string | null;
  marks: string | null;
  questionNumber: string | null;
  matchType: 'exact' | 'similar';
  similarity: number;
  citation: VerifiedCitation;
}

export interface RepeatedQuestionGroup {
  groupId: string;
  primaryQuestion: string;
  subject: string;
  topic: string;
  repetitionType: 'exact' | 'similar' | 'mixed' | 'unique';
  frequency: number;
  years: string[];
  hasMissingYears: boolean;
  importanceLabel: ImportanceLabel;
  variants: RepeatedQuestionVariant[];
  citations: VerifiedCitation[];
}

export interface TopicFrequencyItem {
  topic: string;
  appearances: number;
  years: string[];
  questions: string[];
  citations: VerifiedCitation[];
}

export interface YearWiseQuestionItem {
  id: string;
  question: string;
  topic: string;
  marks: string | null;
  questionNumber: string | null;
  isRepeatedAcrossYears: boolean;
  appearedInYears: string[];
  citation: VerifiedCitation;
}

export interface YearWiseGroup {
  year: string;
  questionCount: number;
  topics: string[];
  questions: YearWiseQuestionItem[];
}

export interface PyqAnalysisReport {
  totalQuestions: number;
  availableYears: string[];
  hasYearInfo: boolean;
  yearMessage: string | null;
  unyearQuestionCount: number;
  repeatedGroups: RepeatedQuestionGroup[];
  exactRepeatGroups: RepeatedQuestionGroup[];
  similarRepeatGroups: RepeatedQuestionGroup[];
  topicFrequencies: TopicFrequencyItem[];
  yearWise: YearWiseGroup[];
  importantQuestions: RepeatedQuestionGroup[];
  allQuestions: ExtractedPyqQuestion[];
  disclaimer: string;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'in', 'on',
  'at', 'to', 'for', 'with', 'about', 'by', 'from', 'into', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might',
  'must', 'it', 'its', 'this', 'that', 'these', 'those', 'their', 'your',
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how',
  'explain', 'define', 'describe', 'discuss', 'write', 'state', 'list',
  'briefly', 'detail', 'detailed', 'short', 'note', 'notes', 'give', 'example',
  'examples', 'suitable', 'necessary', 'neat', 'diagram', 'any', 'two', 'three',
  'four', 'five', 'following', 'respect', 'differentiate', 'between', 'compare',
  'contrast', 'distinguish', 'illustrate', 'mention', 'enumerate',
]);

const QUESTION_PREFIX_RE =
  /^(?:\*\*|__)?(?:Q(?:uestion)?\.?\s*(\d{1,2}(?:\s*[a-z]|\([a-z]\))?)|(\d{1,2}(?:\.[a-z]|[a-z]|\([a-z]\))?))[).:\-]\s*(?:\*\*|__)?\s*/i;

const EXAM_VERB_RE =
  /^(?:what|how|why|when|where|which|explain|define|describe|discuss|write|state|list|compare|contrast|differentiate|distinguish|illustrate|mention|enumerate|justify|prove|derive|sketch|draw|develop|trace|evaluate|calculate|find|short\s+notes?\s+on|program\s+to)\b/i;

const MARKS_RE =
  /(?:\(|\[)\s*(\d{1,2}\s*(?:marks?|m))\s*(?:\)|\])/i;

const INLINE_YEAR_RE =
  /(?:\(|\[)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/-]*)?((?:19|20)\d{2})\s*(?:\)|\])/i;

const HEADING_YEAR_RE =
  /\b(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/-]*)?((?:19|20)\d{2})\b/i;

/**
 * Identifies PYQ documents by category ('Question Papers') or explicit title pattern
 * (e.g., pyq.md, previous-year papers, old question papers).
 */
export function isPyqDocument(doc: { title: string; category: string }): boolean {
  if (doc.category === 'Question Papers') return true;
  return /\b(pyq|pyqs|previous[\s_-]*year|question[\s_-]*paper|old[\s_-]*paper)\b/i.test(
    doc.title,
  );
}

export function matchSeedSubject(text: string): BcaSubjectSeed | null {
  const lower = text.toLowerCase();
  for (const seed of INITIAL_BCA_SUBJECTS) {
    if (seed.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return seed;
    }
  }
  return null;
}

function inferTopicFromText(
  question: string,
  sectionTitle: string | null,
  subjectLabel: string,
): string {
  // Prefer an explicit non-year, non-subject, non-section heading when informative
  if (sectionTitle) {
    const cleaned = sectionTitle
      .replace(/^#+\s*/, '')
      .replace(/\b(?:19|20)\d{2}\b/g, '')
      .replace(/\b(?:part|section)\s+[a-d]\b/gi, '')
      .replace(/SEPBCADSCT\s*\d\.\d/gi, '')
      .replace(/[-–:|()[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      cleaned.length >= 3 &&
      cleaned.length <= 80 &&
      !/^(pyq|previous year|question paper|important questions|sample|exam|paper)$/i.test(cleaned) &&
      cleaned.toLowerCase() !== subjectLabel.toLowerCase()
    ) {
      return cleaned;
    }
  }

  // Deterministic keyword extraction for common BCA Python / Java / OS topics
  const lower = question.toLowerCase();
  const topicPatterns: Array<[RegExp, string]> = [
    [/\b(for|while)\s+loop|\bloops?\b|\biteration\b/, 'Loops'],
    [/\bfunctions?\b|\brecursion\b|\bdef\b|\blambda\b/, 'Functions'],
    [/\blists?\b|\btuples?\b|\bdictionar(y|ies)\b|\bsets?\b/, 'Data Collections'],
    [/\bfile\s*handl|\bfiles?\b|\bread\b.*\bwrite\b/, 'File Handling'],
    [/\bexception\b|\btry\b.*\bexcept\b|\btry\b.*\bcatch\b/, 'Exception Handling'],
    [/\bstrings?\b|\bslicing\b/, 'Strings'],
    [/\bclass(es)?\b|\bobject\b|\boop\b|\binheritance\b|\bpolymorphism\b|\bencapsulation\b/, 'OOP Concepts'],
    [/\bjdbc\b|\bresultset\b|\bpreparedstatement\b|\bdriver\b/, 'JDBC'],
    [/\bservlet\b|\bdoget\b|\bdopost\b|\bhttpservlet\b/, 'Servlets'],
    [/\bjsp\b|\bjavaserver\b|\bscriptlet\b/, 'JSP'],
    [/\bjavabeans?\b|\bbeans?\b/, 'JavaBeans'],
    [/\brmi\b|\bsocket\b|\bnetworking\b/, 'Networking & RMI'],
    [/\bswing\b|\bawt\b|\bevent\s+handl/, 'GUI & Event Handling'],
    [/\bthread\b|\bmultithread|\bsynchronization\b/, 'Multithreading & Synchronization'],
    [/\bdeadlock\b|\bbanker/, 'Deadlocks'],
    [/\bcpu\s+schedul|\bround\s+robin\b|\bfcfs\b|\bsjf\b|\bscheduling\b/, 'CPU Scheduling'],
    [/\bprocess\b|\bpcb\b|\bcontext\s+switch/, 'Process Management'],
    [/\bpaging\b|\bsegmentation\b|\bvirtual\s+memory\b|\bmemory\s+management\b|\bthrashing\b/, 'Memory Management'],
    [/\bsemaphore\b|\bmutex\b|\bcritical\s+section\b|\bproducer\s+consumer\b/, 'Process Synchronization'],
    [/\bdisk\s+schedul|\bfile\s+system\b|\bi\/o\b/, 'File Systems & Storage'],
    [/\boperating\s+system\b|\bkernel\b|\bsystem\s+calls?\b|\barchitecture\b/, 'OS Fundamentals'],
  ];

  for (const [pattern, label] of topicPatterns) {
    if (pattern.test(lower)) return label;
  }

  return 'General';
}

function cleanQuestionText(raw: string): string {
  return sanitizeModelAnswer(
    raw
      .replace(/^\*\*|\*\*$/g, '')
      .replace(/^[-*•]\s+/, '')
      .replace(MARKS_RE, '')
      .replace(INLINE_YEAR_RE, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .replace(/[:\-]\s*$/, '')
    .trim();
}

function isLikelyQuestionLine(rawLine: string, hasNumberPrefix: boolean): boolean {
  const cleaned = cleanQuestionText(rawLine);
  if (cleaned.length < 15 || cleaned.length > 500) return false;
  if (/^(note|answer|instructions?|time|max\.?\s*marks?|subject|code|semester|course|university|date)\s*[:\-]/i.test(cleaned)) {
    return false;
  }
  if (cleaned.endsWith('?')) return true;
  if (hasNumberPrefix && EXAM_VERB_RE.test(cleaned)) return true;
  if (hasNumberPrefix && cleaned.length >= 22) return true;
  if (EXAM_VERB_RE.test(cleaned) && cleaned.length >= 24) return true;
  return false;
}

/**
 * Deterministically extracts structured PYQ questions from authorized document chunks.
 * Never invents examination years, marks, subjects, or questions.
 */
export function extractPyqQuestionsFromChunks(
  chunks: PyqChunkRow[],
  options?: { subjectFilter?: BcaSubjectSeed | { name: string; code?: string | null; keywords: string[] } | null },
): ExtractedPyqQuestion[] {
  const extracted: ExtractedPyqQuestion[] = [];
  let seq = 1;

  for (const chunk of chunks) {
    const docSeed = matchSeedSubject(`${chunk.document_title} ${chunk.section_title ?? ''}`);
    let currentSubject = docSeed ? `${docSeed.name} – ${docSeed.code}` : chunk.document_title;
    let currentSubjectSeed: BcaSubjectSeed | null = docSeed;

    let currentYear: string | null = null;
    const secYear = chunk.section_title ? HEADING_YEAR_RE.exec(chunk.section_title) : null;
    if (secYear) currentYear = secYear[1];
    else {
      const titleYear = HEADING_YEAR_RE.exec(chunk.document_title);
      if (titleYear) currentYear = titleYear[1];
    }

    let currentSection: string | null = chunk.section_title ?? null;
    let currentTopicHeading: string | null = chunk.section_title ?? null;

    const lines = chunk.content.split(/\r?\n/);

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;

      // Track markdown headings or explicit metadata headers
      if (/^#{1,4}\s+/.test(line) || /^(?:subject|course|paper)\s*[:\-]/i.test(line)) {
        const headingText = line.replace(/^#{1,4}\s+/, '').trim();
        const maybeSeed = matchSeedSubject(headingText);
        if (maybeSeed) {
          currentSubjectSeed = maybeSeed;
          currentSubject = `${maybeSeed.name} – ${maybeSeed.code}`;
        }
        const maybeYear = HEADING_YEAR_RE.exec(headingText);
        if (maybeYear) {
          currentYear = maybeYear[1];
        }
        if (/^(?:part|section)\s+[a-d]/i.test(headingText)) {
          currentSection = headingText.slice(0, 80);
        } else if (headingText.length >= 3 && headingText.length <= 100) {
          currentTopicHeading = headingText;
        }
        continue;
      }

      if (/^(?:year|exam\s*year|exam)\s*[:\-]/i.test(line)) {
        const y = HEADING_YEAR_RE.exec(line);
        if (y) currentYear = y[1];
        continue;
      }

      if (/^(?:part|section)\s+[a-d]\b/i.test(line)) {
        currentSection = line.slice(0, 80);
        continue;
      }

      if (/^topic\s*[:\-]/i.test(line)) {
        const topicVal = line.replace(/^topic\s*[:\-]\s*/i, '').trim();
        if (topicVal.length >= 2 && topicVal.length <= 100) {
          currentTopicHeading = topicVal;
        }
        continue;
      }

      // Skip markdown table separators and decorative dividers
      if (/^\|?[-:\s|]+\|?$/.test(line)) continue;

      // Strip leading bullet or number prefix
      let candidate = line.replace(/^[-*•]\s+/, '').trim();
      const prefixMatch = QUESTION_PREFIX_RE.exec(candidate);
      let questionNumber: string | null = null;
      if (prefixMatch) {
        questionNumber = (prefixMatch[1] ?? prefixMatch[2] ?? '').trim() || null;
        candidate = candidate.slice(prefixMatch[0].length).trim();
      }

      // Handle explicit Year: Question inline syntax like "2024: Explain loops in Python."
      let inlineYear: string | null = null;
      const yearPrefix = /^((?:19|20)\d{2})\s*[:\-–]\s+(.+)$/.exec(candidate);
      if (yearPrefix) {
        inlineYear = yearPrefix[1];
        candidate = yearPrefix[2].trim();
      }

      const inlineYearTag = INLINE_YEAR_RE.exec(candidate);
      if (inlineYearTag && !inlineYear) {
        inlineYear = inlineYearTag[1];
      }

      const marksMatch = MARKS_RE.exec(candidate);
      const marks = marksMatch ? marksMatch[1].replace(/\s+/g, ' ').trim() : null;

      if (!isLikelyQuestionLine(candidate, Boolean(prefixMatch))) continue;

      // Apply subject filter if requested (keeps multi-subject pyq.md cleanly separated)
      if (options?.subjectFilter) {
        const filterKws = options.subjectFilter.keywords;
        const subjectMatchText = `${currentSubject} ${chunk.document_title} ${currentSection ?? ''} ${currentTopicHeading ?? ''}`.toLowerCase();
        const matchesCurrent =
          (currentSubjectSeed &&
            options.subjectFilter.code &&
            currentSubjectSeed.code === options.subjectFilter.code) ||
          filterKws.some((kw) => subjectMatchText.includes(kw.toLowerCase()));
        if (!matchesCurrent) continue;
      }

      const cleanedQuestion = cleanQuestionText(candidate);
      if (cleanedQuestion.length < 15) continue;

      const resolvedTopic = inferTopicFromText(
        cleanedQuestion,
        currentTopicHeading,
        currentSubject,
      );

      extracted.push({
        id: `pyq-${seq++}`,
        question: cleanedQuestion,
        subject: currentSubject,
        topic: resolvedTopic,
        year: inlineYear ?? currentYear ?? null,
        marks,
        questionNumber,
        section: currentSection,
        citation: {
          documentId: chunk.document_id,
          title: chunk.document_title,
          pageNumber: chunk.page_number,
          sectionTitle: chunk.section_title,
          chunkId: chunk.id,
        },
      });
    }
  }

  return extracted;
}

export function normalizeQuestionForExactMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(QUESTION_PREFIX_RE, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractContentTokens(text: string): Set<string> {
  const tokens = normalizeQuestionForExactMatch(text).split(/\s+/);
  const out = new Set<string>();
  for (const tok of tokens) {
    if (tok.length <= 2) continue;
    if (STOPWORDS.has(tok)) continue;
    // Basic lightweight plural normalization so "loop"/"loops", "function"/"functions" align
    const stemmed =
      tok.length > 4 && tok.endsWith('s') && !tok.endsWith('ss')
        ? tok.slice(0, -1)
        : tok;
    out.add(stemmed);
  }
  return out;
}

export function computeQuestionSimilarity(a: string, b: string): number {
  const normA = normalizeQuestionForExactMatch(a);
  const normB = normalizeQuestionForExactMatch(b);
  if (normA && normA === normB) return 1;

  const setA = extractContentTokens(a);
  const setB = extractContentTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }

  // Require at least 2 shared meaningful domain tokens to prevent unrelated short questions merging
  if (intersection < 2) return 0;

  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function dedupeCitations(citations: VerifiedCitation[]): VerifiedCitation[] {
  const seen = new Set<string>();
  const out: VerifiedCitation[] = [];
  for (const c of citations) {
    const key = `${c.documentId}:${c.chunkId}:${c.pageNumber ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

function sortYearsDesc(years: Iterable<string>): string[] {
  return Array.from(new Set(years)).sort((a, b) => Number(b) - Number(a));
}

function classifyImportance(frequency: number): ImportanceLabel {
  if (frequency >= 3) return 'Frequently Repeated';
  if (frequency === 2) return 'Appeared Multiple Times';
  return 'Found Once';
}

/**
 * Groups exact and semantically similar PYQ questions strictly from extracted data.
 * Distinguishes exact repeats from similar phrasings and preserves original wording.
 */
export function detectRepeatedQuestions(
  questions: ExtractedPyqQuestion[],
  similarityThreshold = 0.6,
): RepeatedQuestionGroup[] {
  interface WorkingGroup {
    primary: ExtractedPyqQuestion;
    normPrimary: string;
    variants: RepeatedQuestionVariant[];
    years: Set<string>;
    hasMissingYears: boolean;
    hasExactMatch: boolean;
    hasSimilarMatch: boolean;
  }

  const groups: WorkingGroup[] = [];

  for (const q of questions) {
    const normQ = normalizeQuestionForExactMatch(q.question);
    let matchedGroup: WorkingGroup | null = null;
    let bestSim = 0;
    let matchType: 'exact' | 'similar' = 'similar';

    for (const g of groups) {
      if (g.normPrimary === normQ && normQ.length > 0) {
        matchedGroup = g;
        bestSim = 1;
        matchType = 'exact';
        break;
      }
      const sim = computeQuestionSimilarity(g.primary.question, q.question);
      if (sim >= similarityThreshold && sim > bestSim) {
        matchedGroup = g;
        bestSim = sim;
        matchType = 'similar';
      }
    }

    if (matchedGroup) {
      if (matchType === 'exact') matchedGroup.hasExactMatch = true;
      else matchedGroup.hasSimilarMatch = true;

      if (q.year) matchedGroup.years.add(q.year);
      else matchedGroup.hasMissingYears = true;

      matchedGroup.variants.push({
        id: q.id,
        question: q.question,
        year: q.year,
        marks: q.marks,
        questionNumber: q.questionNumber,
        matchType,
        similarity: Math.round(bestSim * 100) / 100,
        citation: q.citation,
      });
    } else {
      const years = new Set<string>();
      if (q.year) years.add(q.year);
      groups.push({
        primary: q,
        normPrimary: normQ,
        years,
        hasMissingYears: !q.year,
        hasExactMatch: false,
        hasSimilarMatch: false,
        variants: [
          {
            id: q.id,
            question: q.question,
            year: q.year,
            marks: q.marks,
            questionNumber: q.questionNumber,
            matchType: 'exact',
            similarity: 1,
            citation: q.citation,
          },
        ],
      });
    }
  }

  return groups
    .map((g, idx) => {
      const frequency = g.variants.length;
      const repetitionType: RepeatedQuestionGroup['repetitionType'] =
        frequency === 1
          ? 'unique'
          : g.hasExactMatch && g.hasSimilarMatch
            ? 'mixed'
            : g.hasExactMatch
              ? 'exact'
              : 'similar';

      return {
        groupId: `grp-${idx + 1}`,
        primaryQuestion: g.primary.question,
        subject: g.primary.subject,
        topic: g.primary.topic,
        repetitionType,
        frequency,
        years: sortYearsDesc(g.years),
        hasMissingYears: g.hasMissingYears,
        importanceLabel: classifyImportance(frequency),
        variants: g.variants,
        citations: dedupeCitations(g.variants.map((v) => v.citation)),
      };
    })
    .sort((a, b) => {
      if (b.frequency !== a.frequency) return b.frequency - a.frequency;
      return b.years.length - a.years.length;
    });
}

export function computeTopicFrequency(questions: ExtractedPyqQuestion[]): TopicFrequencyItem[] {
  const byTopic = new Map<
    string,
    { topic: string; appearances: number; years: Set<string>; questions: Set<string>; citations: VerifiedCitation[] }
  >();

  for (const q of questions) {
    const key = q.topic.toLowerCase();
    let entry = byTopic.get(key);
    if (!entry) {
      entry = {
        topic: q.topic,
        appearances: 0,
        years: new Set<string>(),
        questions: new Set<string>(),
        citations: [],
      };
      byTopic.set(key, entry);
    }
    entry.appearances += 1;
    if (q.year) entry.years.add(q.year);
    entry.questions.add(q.question);
    entry.citations.push(q.citation);
  }

  return Array.from(byTopic.values())
    .map((e) => ({
      topic: e.topic,
      appearances: e.appearances,
      years: sortYearsDesc(e.years),
      questions: Array.from(e.questions),
      citations: dedupeCitations(e.citations),
    }))
    .sort((a, b) => b.appearances - a.appearances || a.topic.localeCompare(b.topic));
}

export function computeYearWiseAnalysis(
  questions: ExtractedPyqQuestion[],
  groups: RepeatedQuestionGroup[],
): { yearWise: YearWiseGroup[]; availableYears: string[]; unyearQuestionCount: number } {
  const groupByVariantId = new Map<string, RepeatedQuestionGroup>();
  for (const g of groups) {
    for (const v of g.variants) {
      groupByVariantId.set(v.id, g);
    }
  }

  const byYear = new Map<string, YearWiseQuestionItem[]>();
  const topicsByYear = new Map<string, Set<string>>();
  let unyearQuestionCount = 0;

  for (const q of questions) {
    if (!q.year) {
      unyearQuestionCount++;
      continue;
    }
    const g = groupByVariantId.get(q.id);
    const appearedInYears = g ? g.years : [q.year];
    const isRepeatedAcrossYears = Boolean(g && g.years.length > 1);

    const list = byYear.get(q.year) ?? [];
    list.push({
      id: q.id,
      question: q.question,
      topic: q.topic,
      marks: q.marks,
      questionNumber: q.questionNumber,
      isRepeatedAcrossYears,
      appearedInYears,
      citation: q.citation,
    });
    byYear.set(q.year, list);

    const tSet = topicsByYear.get(q.year) ?? new Set<string>();
    tSet.add(q.topic);
    topicsByYear.set(q.year, tSet);
  }

  const availableYears = sortYearsDesc(byYear.keys());
  const yearWise: YearWiseGroup[] = availableYears.map((year) => {
    const qs = byYear.get(year) ?? [];
    return {
      year,
      questionCount: qs.length,
      topics: Array.from(topicsByYear.get(year) ?? []).sort(),
      questions: qs,
    };
  });

  return { yearWise, availableYears, unyearQuestionCount };
}

export function buildPyqAnalysisReport(questions: ExtractedPyqQuestion[]): PyqAnalysisReport {
  const groups = detectRepeatedQuestions(questions);
  const repeatedGroups = groups.filter((g) => g.frequency > 1);
  const exactRepeatGroups = repeatedGroups.filter(
    (g) => g.repetitionType === 'exact' || g.repetitionType === 'mixed',
  );
  const similarRepeatGroups = repeatedGroups.filter(
    (g) => g.repetitionType === 'similar' || g.repetitionType === 'mixed',
  );
  const topicFrequencies = computeTopicFrequency(questions);
  const { yearWise, availableYears, unyearQuestionCount } = computeYearWiseAnalysis(
    questions,
    groups,
  );
  const hasYearInfo = availableYears.length > 0;

  return {
    totalQuestions: questions.length,
    availableYears,
    hasYearInfo,
    yearMessage: hasYearInfo ? null : EXACT_YEAR_NOT_AVAILABLE_MESSAGE,
    unyearQuestionCount,
    repeatedGroups,
    exactRepeatGroups,
    similarRepeatGroups,
    topicFrequencies,
    yearWise,
    importantQuestions: groups,
    allQuestions: questions,
    disclaimer: PYQ_DISCLAIMER,
  };
}
