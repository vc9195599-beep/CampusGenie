import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  Loader2,
  LogIn,
  Menu,
  PanelLeftOpen,
  RotateCcw,
  Target,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../hooks/authContext';
import { getSupabaseClient } from '../../lib/supabaseClient';
import {
  computeStudyDashboardMetrics,
  type StudyAttemptRecord,
  type TopicPerformanceLabel,
} from '../../lib/studyMetrics';
import type { Citation } from '../../types/chat';
import { MarkdownRenderer } from '../ui/MarkdownRenderer';

interface SmartStudyViewProps {
  onSelectCitation: (citation: Citation) => void;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

type StudyTab =
  | 'dashboard'
  | 'explain'
  | 'mcqs'
  | 'test'
  | 'notes'
  | 'weak';

interface SubjectSummary {
  id: string;
  name: string;
  code: string | null;
  displayLabel: string;
  source: 'bca_seed' | 'uploaded_syllabus';
  syllabusFound: boolean;
  documentIds: string[];
  documentTitles: string[];
}

interface PreviewMcq {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  citation: Citation;
}

interface TestMcq {
  id: string;
  question: string;
  options: [string, string, string, string];
}

interface ScoredAnswerFeedback {
  questionId: string;
  question: string;
  options: [string, string, string, string];
  selectedIndex: number | null;
  selectedAnswer: string | null;
  correctIndex: number;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
  citation: Citation;
}

interface TestScoreSummary {
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unanswered: number;
  scorePercentage: number;
  feedback: ScoredAnswerFeedback[];
}

const EXPLANATION_STYLE_OPTIONS = [
  'Simple English',
  'Beginner-friendly',
  'Detailed explanation',
  'Step-by-step explanation',
  'Short exam answer',
] as const;

const DIFFICULTY_OPTIONS = ['Easy', 'Medium', 'Hard'] as const;
const COUNT_OPTIONS = [5, 10, 15] as const;
const NOTE_LENGTH_OPTIONS = ['Short', 'Medium', 'Detailed'] as const;

const DEFAULT_BCA_SUBJECTS: SubjectSummary[] = [
  {
    id: 'python-3-3',
    name: 'Python',
    code: 'SEPBCADSCT 3.3',
    displayLabel: 'Python – SEPBCADSCT 3.3',
    source: 'bca_seed',
    syllabusFound: false,
    documentIds: [],
    documentTitles: [],
  },
  {
    id: 'adv-java-3-4',
    name: 'Advanced Java',
    code: 'SEPBCADSCT 3.4',
    displayLabel: 'Advanced Java – SEPBCADSCT 3.4',
    source: 'bca_seed',
    syllabusFound: false,
    documentIds: [],
    documentTitles: [],
  },
  {
    id: 'os-3-5',
    name: 'Operating System',
    code: 'SEPBCADSCT 3.5',
    displayLabel: 'Operating System – SEPBCADSCT 3.5',
    source: 'bca_seed',
    syllabusFound: false,
    documentIds: [],
    documentTitles: [],
  },
];

async function extractEdgeError(error: unknown, fallback: string): Promise<string> {
  if (!error || typeof error !== 'object') return fallback;
  const errObj = error as { name?: string; message?: string; context?: Response };
  if (errObj.name === 'FunctionsHttpError' && errObj.context) {
    try {
      const parsed = (await errObj.context.clone().json()) as { error?: string };
      if (parsed?.error) return parsed.error;
    } catch {
      // Fallback below
    }
  }
  return errObj.message || fallback;
}

function labelBadgeClass(label: TopicPerformanceLabel): string {
  if (label === 'Strong') {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (label === 'Needs Improvement') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  if (label === 'Weak') {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300';
  }
  return 'border-border bg-surface text-ink-muted';
}

function sanitizeFileSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'notes';
}

function CitationChipList({
  citations,
  onSelectCitation,
}: {
  citations: Citation[];
  onSelectCitation: (citation: Citation) => void;
}) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-4 border-t border-border pt-3">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
        Verified sources
      </p>
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c, idx) => (
          <button
            key={`${c.chunkId}-${idx}`}
            type="button"
            onClick={() => onSelectCitation(c)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink-muted transition hover:border-accent/40 hover:text-accent"
          >
            <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="max-w-[200px] truncate">{c.title}</span>
            {c.pageNumber !== null && c.pageNumber !== undefined && (
              <span className="text-ink-subtle">p.{c.pageNumber}</span>
            )}
            {!c.pageNumber && c.sectionTitle && (
              <span className="max-w-[120px] truncate text-ink-subtle">
                {c.sectionTitle}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

const TABS: Array<{ id: StudyTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'explain', label: 'Explain Topic', icon: Lightbulb },
  { id: 'mcqs', label: 'Generate MCQs', icon: ListChecks },
  { id: 'test', label: 'Practice Test', icon: ClipboardCheck },
  { id: 'notes', label: 'Revision Notes', icon: FileText },
  { id: 'weak', label: 'Weak Topics', icon: Target },
];

export function SmartStudyView({
  onSelectCitation,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: SmartStudyViewProps) {
  const supabase = getSupabaseClient();
  const { user, openAuthModal } = useAuth();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<StudyTab>('dashboard');

  // Subject & Topics
  const [subjects, setSubjects] = useState<SubjectSummary[]>(DEFAULT_BCA_SUBJECTS);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(DEFAULT_BCA_SUBJECTS[0].id);
  const [topics, setTopics] = useState<string[]>([]);
  const [syllabusFound, setSyllabusFound] = useState(false);
  const [matchedTitles, setMatchedTitles] = useState<string[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [topicInput, setTopicInput] = useState('');

  // History / Attempts (RLS owner-only)
  const [attempts, setAttempts] = useState<StudyAttemptRecord[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  // Explain Topic state
  const [explainStyle, setExplainStyle] = useState<(typeof EXPLANATION_STYLE_OPTIONS)[number]>('Simple English');
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explainResult, setExplainResult] = useState<{
    status: 'answered' | 'not_found';
    answer: string;
    citations: Citation[];
  } | null>(null);

  // MCQ Preview state
  const [mcqDifficulty, setMcqDifficulty] = useState<(typeof DIFFICULTY_OPTIONS)[number]>('Medium');
  const [mcqCount, setMcqCount] = useState<(typeof COUNT_OPTIONS)[number]>(5);
  const [mcqLoading, setMcqLoading] = useState(false);
  const [mcqError, setMcqError] = useState<string | null>(null);
  const [mcqPartialNote, setMcqPartialNote] = useState<string | null>(null);
  const [previewMcqs, setPreviewMcqs] = useState<PreviewMcq[]>([]);

  // Practice Test state (NO answer keys stored before submission!)
  const [testDifficulty, setTestDifficulty] = useState<(typeof DIFFICULTY_OPTIONS)[number]>('Medium');
  const [testCount, setTestCount] = useState<(typeof COUNT_OPTIONS)[number]>(5);
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testPartialNote, setTestPartialNote] = useState<string | null>(null);
  const [activeTestId, setActiveTestId] = useState<string | null>(null);
  const [activeTestMeta, setActiveTestMeta] = useState<{ subject: string; topic: string; difficulty: string } | null>(null);
  const [testQuestions, setTestQuestions] = useState<TestMcq[]>([]);
  const [testAnswers, setTestAnswers] = useState<Record<string, number>>({});
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [submittingTest, setSubmittingTest] = useState(false);
  const submitLockRef = useRef(false);
  const [testResult, setTestResult] = useState<TestScoreSummary | null>(null);

  // Revision Notes state
  const [noteLength, setNoteLength] = useState<(typeof NOTE_LENGTH_OPTIONS)[number]>('Medium');
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [notesResult, setNotesResult] = useState<{
    status: 'answered' | 'not_found';
    notes: string;
    citations: Citation[];
    subject: string;
    topic: string;
  } | null>(null);
  const [copiedNotes, setCopiedNotes] = useState(false);

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0],
    [subjects, selectedSubjectId],
  );

  const metrics = useMemo(() => computeStudyDashboardMetrics(attempts), [attempts]);

  const loadAttempts = useCallback(async () => {
    if (!supabase || !user) {
      setAttempts([]);
      return;
    }
    setLoadingAttempts(true);
    try {
      const { data, error } = await supabase
        .from('study_attempts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (!error && data) {
        setAttempts(data as StudyAttemptRecord[]);
      }
    } finally {
      setLoadingAttempts(false);
    }
  }, [supabase, user]);

  const loadSubjectsAndTopics = useCallback(
    async (subjectId: string) => {
      if (!supabase || !user) {
        setSubjects(DEFAULT_BCA_SUBJECTS);
        setTopics([]);
        setSyllabusFound(false);
        setMatchedTitles([]);
        return;
      }
      setLoadingSubjects(true);
      setSubjectError(null);
      try {
        const { data, error } = await supabase.functions.invoke<{
          status?: string;
          subjects?: SubjectSummary[];
          selectedSubject?: SubjectSummary | null;
          syllabusFound?: boolean;
          matchedDocuments?: Array<{ id: string; title: string; category: string }>;
          topics?: string[];
          error?: string;
        }>('smart-study', {
          body: { action: 'list_subjects_and_topics', subjectId },
        });
        if (error || data?.error) {
          const msg = data?.error ?? (await extractEdgeError(error, 'Could not load subject syllabus.'));
          setSubjectError(msg);
          return;
        }
        if (Array.isArray(data?.subjects) && data.subjects.length > 0) {
          setSubjects(data.subjects);
        }
        setSyllabusFound(Boolean(data?.syllabusFound));
        setMatchedTitles((data?.matchedDocuments ?? []).map((d) => d.title));
        setTopics(Array.isArray(data?.topics) ? data.topics : []);
      } finally {
        setLoadingSubjects(false);
      }
    },
    [supabase, user],
  );

  useEffect(() => {
    void loadAttempts();
  }, [loadAttempts]);

  useEffect(() => {
    if (user) {
      void loadSubjectsAndTopics(selectedSubjectId);
    }
  }, [user, selectedSubjectId, loadSubjectsAndTopics]);

  // Accept context handoff from Smart PYQ Analyzer (no duplicated quiz/note logic)
  useEffect(() => {
    const state = location.state as {
      subjectId?: string;
      subjectLabel?: string;
      topic?: string;
      tab?: StudyTab;
    } | null;
    if (!state) return;

    if (state.subjectId) {
      const matched = subjects.find((s) => s.id === state.subjectId);
      if (matched) setSelectedSubjectId(matched.id);
    } else if (state.subjectLabel) {
      const matchedByLabel = subjects.find(
        (s) => s.displayLabel.toLowerCase() === state.subjectLabel?.toLowerCase(),
      );
      if (matchedByLabel) setSelectedSubjectId(matchedByLabel.id);
    }

    if (state.topic) setTopicInput(state.topic);
    if (state.tab && ['dashboard', 'explain', 'mcqs', 'test', 'notes', 'weak'].includes(state.tab)) {
      setActiveTab(state.tab);
    }
  }, [location.state, subjects]);

  const handleExplainTopic = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    const topic = topicInput.trim();
    if (!topic) {
      setExplainError('Please enter or select a topic first.');
      return;
    }
    setExplainError(null);
    setExplainLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke<{
        status?: 'answered' | 'not_found';
        answer?: string;
        citations?: Citation[];
        error?: string;
      }>('smart-study', {
        body: {
          action: 'explain_topic',
          subject: selectedSubject.displayLabel,
          topic,
          style: explainStyle,
        },
      });
      if (error || data?.error) {
        setExplainError(data?.error ?? (await extractEdgeError(error, 'Failed to explain topic.')));
        return;
      }
      setExplainResult({
        status: data?.status === 'answered' ? 'answered' : 'not_found',
        answer: data?.answer ?? "I couldn't find this in the college documents.",
        citations: Array.isArray(data?.citations) ? data.citations : [],
      });
    } finally {
      setExplainLoading(false);
    }
  };

  const handleGeneratePreviewMcqs = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    const topic = topicInput.trim();
    if (!topic) {
      setMcqError('Please enter or select a topic first.');
      return;
    }
    setMcqError(null);
    setMcqPartialNote(null);
    setMcqLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke<{
        status?: string;
        message?: string;
        partialNote?: string | null;
        questions?: PreviewMcq[];
        error?: string;
      }>('smart-study', {
        body: {
          action: 'generate_mcqs',
          subject: selectedSubject.displayLabel,
          topic,
          difficulty: mcqDifficulty,
          count: mcqCount,
          mode: 'preview',
        },
      });
      if (error || data?.error) {
        setMcqError(data?.error ?? (await extractEdgeError(error, 'Failed to generate MCQs.')));
        setPreviewMcqs([]);
        return;
      }
      if (data?.status === 'not_found' || !Array.isArray(data?.questions) || data.questions.length === 0) {
        setPreviewMcqs([]);
        setMcqError(
          data?.message ??
            'Insufficient source information in the college documents to generate a reliable quiz for this topic.',
        );
        return;
      }
      setMcqPartialNote(data.partialNote ?? null);
      setPreviewMcqs(data.questions);
    } finally {
      setMcqLoading(false);
    }
  };

  const startPracticeTest = async (opts?: { subject?: string; topic?: string; difficulty?: 'Easy' | 'Medium' | 'Hard' }) => {
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    const targetSubject = opts?.subject ?? selectedSubject.displayLabel;
    const targetTopic = (opts?.topic ?? topicInput).trim();
    const targetDifficulty = opts?.difficulty ?? testDifficulty;
    if (!targetTopic) {
      setTestError('Please enter or select a topic to start a practice test.');
      return;
    }
    setActiveTab('test');
    setTestError(null);
    setTestPartialNote(null);
    setTestResult(null);
    setTestLoading(true);
    submitLockRef.current = false;
    try {
      const { data, error } = await supabase.functions.invoke<{
        status?: string;
        testId?: string;
        message?: string;
        partialNote?: string | null;
        questions?: TestMcq[];
        error?: string;
      }>('smart-study', {
        body: {
          action: 'generate_mcqs',
          subject: targetSubject,
          topic: targetTopic,
          difficulty: targetDifficulty,
          count: testCount,
          mode: 'test',
        },
      });
      if (error || data?.error) {
        setTestError(data?.error ?? (await extractEdgeError(error, 'Failed to start practice test.')));
        return;
      }
      if (data?.status === 'not_found' || !data?.testId || !Array.isArray(data.questions) || data.questions.length === 0) {
        setTestError(
          data?.message ??
            'Insufficient source information in the college documents to generate a reliable quiz for this topic.',
        );
        return;
      }
      setActiveTestId(data.testId);
      setActiveTestMeta({ subject: targetSubject, topic: targetTopic, difficulty: targetDifficulty });
      setTestQuestions(data.questions);
      setTestAnswers({});
      setCurrentQuestionIdx(0);
      setTestPartialNote(data.partialNote ?? null);
    } finally {
      setTestLoading(false);
    }
  };

  const handleSubmitTest = async () => {
    if (!supabase || !user || !activeTestId || submitLockRef.current) return;
    const unansweredCount = testQuestions.filter((q) => testAnswers[q.id] === undefined).length;
    if (unansweredCount > 0) {
      const confirmed = window.confirm(
        `You have ${unansweredCount} unanswered question${unansweredCount === 1 ? '' : 's'}. Submit test anyway?`,
      );
      if (!confirmed) return;
    }

    submitLockRef.current = true;
    setSubmittingTest(true);
    setTestError(null);
    try {
      const { data, error } = await supabase.functions.invoke<{
        status?: string;
        summary?: TestScoreSummary;
        error?: string;
      }>('smart-study', {
        body: {
          action: 'submit_test',
          testId: activeTestId,
          answers: testAnswers,
        },
      });
      if (error || data?.error || !data?.summary) {
        const msg = data?.error ?? (await extractEdgeError(error, 'Could not submit test.'));
        setTestError(msg);
        // Keep lock engaged if already submitted (409)
        if (!msg.toLowerCase().includes('already been submitted')) {
          submitLockRef.current = false;
        }
        return;
      }
      setTestResult(data.summary);
      setActiveTestId(null);
      await loadAttempts();
    } finally {
      setSubmittingTest(false);
    }
  };

  const handleGenerateNotes = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    const topic = topicInput.trim();
    if (!topic) {
      setNotesError('Please enter or select a topic first.');
      return;
    }
    setNotesError(null);
    setNotesLoading(true);
    setCopiedNotes(false);
    try {
      const { data, error } = await supabase.functions.invoke<{
        status?: 'answered' | 'not_found';
        notes?: string;
        citations?: Citation[];
        error?: string;
      }>('smart-study', {
        body: {
          action: 'revision_notes',
          subject: selectedSubject.displayLabel,
          topic,
          length: noteLength,
        },
      });
      if (error || data?.error) {
        setNotesError(data?.error ?? (await extractEdgeError(error, 'Failed to generate revision notes.')));
        return;
      }
      setNotesResult({
        status: data?.status === 'answered' ? 'answered' : 'not_found',
        notes: data?.notes ?? "I couldn't find this in the college documents.",
        citations: Array.isArray(data?.citations) ? data.citations : [],
        subject: selectedSubject.displayLabel,
        topic,
      });
    } finally {
      setNotesLoading(false);
    }
  };

  const handleCopyNotes = async () => {
    if (!notesResult?.notes) return;
    try {
      await navigator.clipboard.writeText(notesResult.notes);
      setCopiedNotes(true);
      setTimeout(() => setCopiedNotes(false), 2000);
    } catch {
      setNotesError('Could not copy notes to clipboard in this browser.');
    }
  };

  const handleDownloadNotes = () => {
    if (!notesResult?.notes) return;
    const blob = new Blob([notesResult.notes], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFileSlug(notesResult.subject)}-${sanitizeFileSlug(notesResult.topic)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const currentQuestion = testQuestions[currentQuestionIdx] ?? null;
  const answeredCount = testQuestions.filter((q) => testAnswers[q.id] !== undefined).length;
  const unansweredCount = Math.max(0, testQuestions.length - answeredCount);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sidebar-hover hover:text-ink lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          {isSidebarCollapsed && (
            <button
              type="button"
              onClick={onToggleSidebarCollapse}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sidebar-hover hover:text-ink lg:flex"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <BookOpenText className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-ink sm:text-[15px]">
              Smart Study Mode
            </h1>
            <p className="hidden truncate text-[11px] text-ink-subtle sm:block">
              Strictly grounded in your authorized college documents
            </p>
          </div>
        </div>
        {selectedSubject && (
          <span className="hidden max-w-[260px] truncate rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs font-medium text-ink-muted md:inline-flex">
            {selectedSubject.displayLabel}
          </span>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl space-y-5">
          {!user ? (
            <section className="rounded-2xl border border-border bg-surface-elevated p-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <BookOpenText className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-semibold text-ink">Sign in to use Smart Study Mode</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-muted">
                Select BCA subjects, explain topics, generate verified MCQs, attempt practice tests,
                build revision notes, and track weak topics privately under your account.
              </p>
              <button
                type="button"
                onClick={() => openAuthModal('signin')}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:opacity-95"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            </section>
          ) : (
            <>
              {/* Subject Selection & Syllabus Topics Bar */}
              <section className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-ink">Subject Selection</h2>
                    <p className="text-xs text-ink-subtle">
                      Pick a BCA subject or any uploaded syllabus document to view verified topics.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      aria-label="Select subject"
                      className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-ink focus:border-accent focus:outline-none"
                    >
                      {subjects.map((subj) => (
                        <option key={subj.id} value={subj.id}>
                          {subj.displayLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {loadingSubjects ? (
                    <span className="inline-flex items-center gap-1.5 text-ink-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Checking authorized syllabus documents...
                    </span>
                  ) : syllabusFound ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Syllabus linked: {matchedTitles.join(', ')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      No matching syllabus uploaded yet — upload it in Document Library to list topics
                    </span>
                  )}
                </div>

                {subjectError && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {subjectError}
                  </p>
                )}

                {topics.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
                      Available syllabus topics ({topics.length}) — click to select
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {topics.map((t) => {
                        const active = topicInput.trim().toLowerCase() === t.toLowerCase();
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTopicInput(t)}
                            className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                              active
                                ? 'border-accent bg-accent-soft font-medium text-accent'
                                : 'border-border bg-surface text-ink-muted hover:border-accent/40 hover:text-ink'
                            }`}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Module Navigation Tabs */}
              <nav
                aria-label="Smart Study Mode sections"
                className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface-elevated p-1"
              >
                {TABS.map(({ id, label, icon: Icon }) => {
                  const isActive = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition sm:text-sm ${
                        isActive
                          ? 'bg-accent text-white shadow-xs'
                          : 'text-ink-muted hover:bg-sidebar-hover hover:text-ink'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* TAB 1: DASHBOARD */}
              {activeTab === 'dashboard' && (
                <section className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Tests Completed</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">{metrics.testsCompleted}</p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Average Score</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        {metrics.testsCompleted > 0 ? `${metrics.averageScore}%` : '—'}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Questions Attempted</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">{metrics.totalQuestionsAttempted}</p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Strong / Weak Topics</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {metrics.strongTopics.length}
                        </span>
                        <span className="mx-1 text-ink-subtle">/</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          {metrics.weakTopics.length}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <h3 className="text-sm font-semibold text-ink">Strong Topics</h3>
                      {metrics.strongTopics.length === 0 ? (
                        <p className="mt-2 text-xs text-ink-subtle">
                          Score 80% or above on a topic (at least 3 questions attempted) to see it here.
                        </p>
                      ) : (
                        <ul className="mt-2.5 space-y-2">
                          {metrics.strongTopics.map((t) => (
                            <li
                              key={`${t.subject}-${t.topic}`}
                              className="flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2 text-xs"
                            >
                              <div className="min-w-0 pr-2">
                                <p className="truncate font-medium text-ink">{t.topic}</p>
                                <p className="truncate text-ink-subtle">{t.subject}</p>
                              </div>
                              <span className="shrink-0 font-semibold text-emerald-600 dark:text-emerald-400">
                                {t.accuracyPercentage}%
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <h3 className="text-sm font-semibold text-ink">Weak Topics</h3>
                      {metrics.weakTopics.length === 0 ? (
                        <p className="mt-2 text-xs text-ink-subtle">
                          No weak topics identified yet based on completed tests.
                        </p>
                      ) : (
                        <ul className="mt-2.5 space-y-2">
                          {metrics.weakTopics.map((t) => (
                            <li
                              key={`${t.subject}-${t.topic}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-ink">{t.topic}</p>
                                <p className="truncate text-ink-subtle">{t.subject}</p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-semibold text-rose-600 dark:text-rose-400">
                                  {t.accuracyPercentage}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTopicInput(t.topic);
                                    void startPracticeTest({ subject: t.subject, topic: t.topic });
                                  }}
                                  className="rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-ink hover:border-accent/40 hover:text-accent"
                                >
                                  Retry
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink">Recent Practice Tests</h3>
                      {loadingAttempts && (
                        <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
                      )}
                    </div>
                    {attempts.length === 0 ? (
                      <div className="mt-3 rounded-xl border border-dashed border-border p-6 text-center text-xs text-ink-subtle">
                        No practice tests submitted yet. Start your first test under the Practice Test tab.
                      </div>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border text-ink-subtle">
                            <tr>
                              <th className="py-2 pr-3 font-medium">Subject</th>
                              <th className="py-2 pr-3 font-medium">Topic</th>
                              <th className="py-2 pr-3 font-medium">Difficulty</th>
                              <th className="py-2 pr-3 font-medium">Score</th>
                              <th className="py-2 pr-3 font-medium">Date</th>
                              <th className="py-2 text-right font-medium">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {attempts.slice(0, 10).map((att) => (
                              <tr key={att.id}>
                                <td className="py-2.5 pr-3 text-ink-muted">{att.subject}</td>
                                <td className="py-2.5 pr-3 font-medium text-ink">{att.topic}</td>
                                <td className="py-2.5 pr-3 text-ink-muted">{att.difficulty}</td>
                                <td className="py-2.5 pr-3 font-semibold text-ink">
                                  {att.correct_answers}/{att.total_questions} ({Number(att.score_percentage)}%)
                                </td>
                                <td className="py-2.5 pr-3 text-ink-subtle">
                                  {new Date(att.created_at).toLocaleDateString()}
                                </td>
                                <td className="py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTopicInput(att.topic);
                                      void startPracticeTest({
                                        subject: att.subject,
                                        topic: att.topic,
                                        difficulty: att.difficulty,
                                      });
                                    }}
                                    className="rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                                  >
                                    Retry
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* TAB 2: EXPLAIN TOPIC */}
              {activeTab === 'explain' && (
                <section className="space-y-4">
                  <form
                    onSubmit={(e) => void handleExplainTopic(e)}
                    className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                  >
                    <h2 className="text-sm font-semibold text-ink">Explain Topic</h2>
                    <p className="mt-0.5 text-xs text-ink-subtle">
                      Get a document-grounded explanation in your preferred style with source citations.
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="explain-topic-input" className="mb-1 block text-xs font-medium text-ink-muted">
                          Topic
                        </label>
                        <input
                          id="explain-topic-input"
                          type="text"
                          value={topicInput}
                          onChange={(e) => setTopicInput(e.target.value)}
                          placeholder="e.g., Loops and Functions, CPU Scheduling, JDBC"
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="explain-style-select" className="mb-1 block text-xs font-medium text-ink-muted">
                          Explanation style
                        </label>
                        <select
                          id="explain-style-select"
                          value={explainStyle}
                          onChange={(e) =>
                            setExplainStyle(e.target.value as (typeof EXPLANATION_STYLE_OPTIONS)[number])
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                        >
                          {EXPLANATION_STYLE_OPTIONS.map((style) => (
                            <option key={style} value={style}>
                              {style}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {explainError && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {explainError}
                      </p>
                    )}

                    <div className="mt-4">
                      <button
                        type="submit"
                        disabled={explainLoading}
                        className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                      >
                        {explainLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        <span>{explainLoading ? 'Searching documents...' : 'Explain Topic'}</span>
                      </button>
                    </div>
                  </form>

                  {explainResult && (
                    <div className="rounded-2xl border border-border bg-surface-elevated p-5">
                      {explainResult.status === 'not_found' ? (
                        <div className="flex items-start gap-2.5 text-sm text-amber-700 dark:text-amber-300">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <p>{explainResult.answer}</p>
                        </div>
                      ) : (
                        <>
                          <MarkdownRenderer content={explainResult.answer} />
                          <CitationChipList
                            citations={explainResult.citations}
                            onSelectCitation={onSelectCitation}
                          />
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 3: GENERATE MCQS (PREVIEW) */}
              {activeTab === 'mcqs' && (
                <section className="space-y-4">
                  <form
                    onSubmit={(e) => void handleGeneratePreviewMcqs(e)}
                    className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                  >
                    <h2 className="text-sm font-semibold text-ink">Smart MCQ Generator</h2>
                    <p className="mt-0.5 text-xs text-ink-subtle">
                      Generate study MCQs with verified answers, explanations, and citations from your college documents.
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-4">
                      <div className="sm:col-span-2">
                        <label htmlFor="mcq-topic-input" className="mb-1 block text-xs font-medium text-ink-muted">
                          Topic
                        </label>
                        <input
                          id="mcq-topic-input"
                          type="text"
                          value={topicInput}
                          onChange={(e) => setTopicInput(e.target.value)}
                          placeholder="e.g., Exception Handling, Deadlocks"
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="mcq-difficulty-select" className="mb-1 block text-xs font-medium text-ink-muted">
                          Difficulty
                        </label>
                        <select
                          id="mcq-difficulty-select"
                          value={mcqDifficulty}
                          onChange={(e) =>
                            setMcqDifficulty(e.target.value as (typeof DIFFICULTY_OPTIONS)[number])
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                        >
                          {DIFFICULTY_OPTIONS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="mcq-count-select" className="mb-1 block text-xs font-medium text-ink-muted">
                          Questions
                        </label>
                        <select
                          id="mcq-count-select"
                          value={mcqCount}
                          onChange={(e) =>
                            setMcqCount(Number(e.target.value) as (typeof COUNT_OPTIONS)[number])
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                        >
                          {COUNT_OPTIONS.map((c) => (
                            <option key={c} value={c}>
                              {c} questions
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {mcqError && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {mcqError}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={mcqLoading}
                        className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                      >
                        {mcqLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        <span>{mcqLoading ? 'Generating MCQs...' : 'Generate MCQs'}</span>
                      </button>
                    </div>
                  </form>

                  {mcqPartialNote && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                      {mcqPartialNote}
                    </div>
                  )}

                  {previewMcqs.length > 0 && (
                    <div className="space-y-3">
                      {previewMcqs.map((q, idx) => (
                        <article
                          key={q.id}
                          className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                        >
                          <p className="text-sm font-semibold text-ink">
                            Q{idx + 1}. {q.question}
                          </p>
                          <ul className="mt-3 space-y-1.5">
                            {q.options.map((opt, oi) => {
                              const isCorrect = oi === q.correctIndex;
                              return (
                                <li
                                  key={oi}
                                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                                    isCorrect
                                      ? 'border-emerald-500/40 bg-emerald-500/10 font-medium text-emerald-800 dark:text-emerald-200'
                                      : 'border-border bg-surface text-ink-muted'
                                  }`}
                                >
                                  {isCorrect && (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                  )}
                                  <span>
                                    {String.fromCharCode(65 + oi)}. {opt}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                          <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                            <span className="font-semibold text-ink">Explanation:</span> {q.explanation}
                          </p>
                          <CitationChipList
                            citations={[q.citation]}
                            onSelectCitation={onSelectCitation}
                          />
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 4: PRACTICE TEST */}
              {activeTab === 'test' && (
                <section className="space-y-4">
                  {/* Setup View */}
                  {!activeTestId && !testResult && (
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                      <h2 className="text-sm font-semibold text-ink">Interactive Practice Test</h2>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        Answer keys stay strictly hidden on the server until you submit your test.
                      </p>
                      <div className="mt-4 grid gap-3 sm:grid-cols-4">
                        <div className="sm:col-span-2">
                          <label htmlFor="test-topic-input" className="mb-1 block text-xs font-medium text-ink-muted">
                            Topic
                          </label>
                          <input
                            id="test-topic-input"
                            type="text"
                            value={topicInput}
                            onChange={(e) => setTopicInput(e.target.value)}
                            placeholder="e.g., Servlets, Process Synchronization"
                            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="test-difficulty-select" className="mb-1 block text-xs font-medium text-ink-muted">
                            Difficulty
                          </label>
                          <select
                            id="test-difficulty-select"
                            value={testDifficulty}
                            onChange={(e) =>
                              setTestDifficulty(e.target.value as (typeof DIFFICULTY_OPTIONS)[number])
                            }
                            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                          >
                            {DIFFICULTY_OPTIONS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="test-count-select" className="mb-1 block text-xs font-medium text-ink-muted">
                            Questions
                          </label>
                          <select
                            id="test-count-select"
                            value={testCount}
                            onChange={(e) =>
                              setTestCount(Number(e.target.value) as (typeof COUNT_OPTIONS)[number])
                            }
                            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                          >
                            {COUNT_OPTIONS.map((c) => (
                              <option key={c} value={c}>
                                {c} questions
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {testError && (
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {testError}
                        </p>
                      )}

                      <div className="mt-4">
                        <button
                          type="button"
                          disabled={testLoading}
                          onClick={() => void startPracticeTest()}
                          className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                        >
                          {testLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                          <span>{testLoading ? 'Preparing test...' : 'Start Practice Test'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Test View (One question at a time, NO answers revealed!) */}
                  {activeTestId && currentQuestion && (
                    <div className="space-y-4">
                      {testPartialNote && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                          {testPartialNote}
                        </div>
                      )}

                      <div className="rounded-2xl border border-border bg-surface-elevated p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs text-ink-subtle">
                            <span className="font-semibold text-ink">
                              Question {currentQuestionIdx + 1} of {testQuestions.length}
                            </span>
                            {activeTestMeta && (
                              <span className="ml-2">
                                · {activeTestMeta.topic} ({activeTestMeta.difficulty})
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-ink-muted">
                            {answeredCount} answered · {unansweredCount} unanswered
                          </span>
                        </div>

                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{
                              width: `${Math.round(((currentQuestionIdx + 1) / testQuestions.length) * 100)}%`,
                            }}
                          />
                        </div>

                        <h3 className="mt-5 text-base font-semibold text-ink">
                          {currentQuestion.question}
                        </h3>

                        <div className="mt-4 space-y-2" role="radiogroup" aria-label="Answer options">
                          {currentQuestion.options.map((opt, oi) => {
                            const selected = testAnswers[currentQuestion.id] === oi;
                            return (
                              <button
                                key={oi}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() =>
                                  setTestAnswers((prev) => ({
                                    ...prev,
                                    [currentQuestion.id]: oi,
                                  }))
                                }
                                className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${
                                  selected
                                    ? 'border-accent bg-accent-soft font-medium text-accent'
                                    : 'border-border bg-surface text-ink hover:border-accent/40'
                                }`}
                              >
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                                    selected
                                      ? 'border-accent bg-accent text-white'
                                      : 'border-border text-ink-muted'
                                  }`}
                                >
                                  {String.fromCharCode(65 + oi)}
                                </span>
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>

                        {testError && (
                          <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {testError}
                          </p>
                        )}

                        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={currentQuestionIdx === 0}
                              onClick={() => setCurrentQuestionIdx((i) => Math.max(0, i - 1))}
                              className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink disabled:opacity-40"
                            >
                              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                              Previous
                            </button>
                            <button
                              type="button"
                              disabled={currentQuestionIdx >= testQuestions.length - 1}
                              onClick={() =>
                                setCurrentQuestionIdx((i) => Math.min(testQuestions.length - 1, i + 1))
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink disabled:opacity-40"
                            >
                              Next
                              <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={submittingTest}
                            onClick={() => void handleSubmitTest()}
                            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                          >
                            {submittingTest && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                            <span>{submittingTest ? 'Submitting...' : 'Submit Test'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Question Navigator (Review unanswered) */}
                      <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                        <p className="mb-2 text-xs font-medium text-ink-muted">
                          Question Navigator (amber outline = unanswered)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {testQuestions.map((q, idx) => {
                            const isAnswered = testAnswers[q.id] !== undefined;
                            const isCurrent = idx === currentQuestionIdx;
                            return (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => setCurrentQuestionIdx(idx)}
                                className={`h-8 w-8 rounded-lg border text-xs font-semibold transition ${
                                  isCurrent
                                    ? 'border-accent bg-accent text-white'
                                    : isAnswered
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                      : 'border-amber-500/40 bg-surface text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {idx + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Post-Submit Results & Feedback */}
                  {testResult && (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-border bg-surface-elevated p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-lg font-semibold text-ink">Test Results</h3>
                            {activeTestMeta && (
                              <p className="text-xs text-ink-subtle">
                                {activeTestMeta.subject} · {activeTestMeta.topic} ({activeTestMeta.difficulty})
                              </p>
                            )}
                          </div>
                          <span
                            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                              testResult.scorePercentage >= 80
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : testResult.scorePercentage >= 50
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {testResult.scorePercentage >= 80
                              ? 'Strong performance'
                              : testResult.scorePercentage >= 50
                                ? 'Needs Improvement'
                                : 'Weak — needs revision'}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                          <div className="rounded-xl border border-border bg-surface p-3 text-center">
                            <p className="text-[11px] text-ink-subtle">Total</p>
                            <p className="text-lg font-semibold text-ink">{testResult.totalQuestions}</p>
                          </div>
                          <div className="rounded-xl border border-border bg-surface p-3 text-center">
                            <p className="text-[11px] text-ink-subtle">Correct</p>
                            <p className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                              {testResult.correctAnswers}
                            </p>
                          </div>
                          <div className="rounded-xl border border-border bg-surface p-3 text-center">
                            <p className="text-[11px] text-ink-subtle">Incorrect</p>
                            <p className="text-lg font-semibold text-rose-600 dark:text-rose-400">
                              {testResult.incorrectAnswers}
                            </p>
                          </div>
                          <div className="rounded-xl border border-border bg-surface p-3 text-center">
                            <p className="text-[11px] text-ink-subtle">Unanswered</p>
                            <p className="text-lg font-semibold text-amber-600 dark:text-amber-400">
                              {testResult.unanswered}
                            </p>
                          </div>
                          <div className="col-span-2 rounded-xl border border-accent/30 bg-accent-soft p-3 text-center sm:col-span-1">
                            <p className="text-[11px] text-accent">Score</p>
                            <p className="text-lg font-semibold text-accent">
                              {testResult.scorePercentage}%
                            </p>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void startPracticeTest(
                                activeTestMeta
                                  ? {
                                      subject: activeTestMeta.subject,
                                      topic: activeTestMeta.topic,
                                      difficulty: activeTestMeta.difficulty as 'Easy' | 'Medium' | 'Hard',
                                    }
                                  : undefined,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Retry Test
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTestResult(null);
                              setTestQuestions([]);
                              setTestAnswers({});
                              setActiveTestMeta(null);
                            }}
                            className="rounded-xl border border-border bg-surface px-4 py-2 text-xs font-medium text-ink"
                          >
                            New Test
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {testResult.feedback.map((f, idx) => (
                          <article
                            key={f.questionId}
                            className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-ink">
                                Q{idx + 1}. {f.question}
                              </p>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  f.isCorrect
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : f.selectedIndex === null
                                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                      : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {f.isCorrect ? (
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <XCircle className="h-3 w-3" aria-hidden="true" />
                                )}
                                {f.isCorrect
                                  ? 'Correct'
                                  : f.selectedIndex === null
                                    ? 'Unanswered'
                                    : 'Incorrect'}
                              </span>
                            </div>

                            <div className="mt-2 space-y-1 text-xs">
                              <p className="text-ink-muted">
                                <span className="font-medium text-ink">Your answer:</span>{' '}
                                {f.selectedAnswer ?? 'Not answered'}
                              </p>
                              <p className="text-emerald-700 dark:text-emerald-300">
                                <span className="font-medium">Correct answer:</span> {f.correctAnswer}
                              </p>
                              <p className="pt-1 leading-relaxed text-ink-muted">
                                <span className="font-medium text-ink">Explanation:</span> {f.explanation}
                              </p>
                            </div>
                            <CitationChipList
                              citations={[f.citation]}
                              onSelectCitation={onSelectCitation}
                            />
                          </article>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* TAB 5: REVISION NOTES */}
              {activeTab === 'notes' && (
                <section className="space-y-4">
                  <form
                    onSubmit={(e) => void handleGenerateNotes(e)}
                    className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                  >
                    <h2 className="text-sm font-semibold text-ink">Revision Notes Generator</h2>
                    <p className="mt-0.5 text-xs text-ink-subtle">
                      Create structured exam revision notes grounded strictly in your college documents.
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="notes-topic-input" className="mb-1 block text-xs font-medium text-ink-muted">
                          Topic
                        </label>
                        <input
                          id="notes-topic-input"
                          type="text"
                          value={topicInput}
                          onChange={(e) => setTopicInput(e.target.value)}
                          placeholder="e.g., Inheritance in Java, Memory Management"
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="notes-length-select" className="mb-1 block text-xs font-medium text-ink-muted">
                          Note length
                        </label>
                        <select
                          id="notes-length-select"
                          value={noteLength}
                          onChange={(e) =>
                            setNoteLength(e.target.value as (typeof NOTE_LENGTH_OPTIONS)[number])
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                        >
                          {NOTE_LENGTH_OPTIONS.map((len) => (
                            <option key={len} value={len}>
                              {len}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {notesError && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {notesError}
                      </p>
                    )}

                    <div className="mt-4">
                      <button
                        type="submit"
                        disabled={notesLoading}
                        className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                      >
                        {notesLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        <span>{notesLoading ? 'Generating notes...' : 'Generate Revision Notes'}</span>
                      </button>
                    </div>
                  </form>

                  {notesResult && (
                    <div className="rounded-2xl border border-border bg-surface-elevated p-5">
                      {notesResult.status === 'not_found' ? (
                        <div className="flex items-start gap-2.5 text-sm text-amber-700 dark:text-amber-300">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <p>{notesResult.notes}</p>
                        </div>
                      ) : (
                        <>
                          <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCopyNotes()}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                            >
                              {copiedNotes ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {copiedNotes ? 'Copied' : 'Copy notes'}
                            </button>
                            <button
                              type="button"
                              onClick={handleDownloadNotes}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Download .md
                            </button>
                          </div>
                          <MarkdownRenderer content={notesResult.notes} />
                          <CitationChipList
                            citations={notesResult.citations}
                            onSelectCitation={onSelectCitation}
                          />
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 6: WEAK TOPICS */}
              {activeTab === 'weak' && (
                <section className="space-y-4">
                  <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-ink">Topic Mastery & Weak Topics</h2>
                    <p className="mt-0.5 text-xs text-ink-subtle">
                      Calculated strictly from your completed practice tests. Topics with fewer than 3 attempted questions show &ldquo;Insufficient attempts&rdquo;.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                        Strong: 80%+
                      </span>
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-amber-700 dark:text-amber-300">
                        Needs Improvement: 50%–79%
                      </span>
                      <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-rose-700 dark:text-rose-300">
                        Weak: Below 50%
                      </span>
                    </div>

                    {metrics.topicStats.length === 0 ? (
                      <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-xs text-ink-subtle">
                        Complete at least one practice test to view topic accuracy and weak-topic recommendations.
                      </div>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {metrics.topicStats.map((stat) => (
                          <div
                            key={`${stat.subject}-${stat.topic}`}
                            className="rounded-xl border border-border bg-surface p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-ink">{stat.topic}</p>
                                <p className="text-xs text-ink-subtle">{stat.subject}</p>
                              </div>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${labelBadgeClass(stat.label)}`}
                              >
                                {stat.label}
                              </span>
                            </div>

                            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                              <div>
                                <span className="text-ink-subtle">Attempted:</span>{' '}
                                <span className="font-medium text-ink">{stat.questionsAttempted}</span>
                              </div>
                              <div>
                                <span className="text-ink-subtle">Correct:</span>{' '}
                                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                  {stat.correctAnswers}
                                </span>
                              </div>
                              <div>
                                <span className="text-ink-subtle">Incorrect:</span>{' '}
                                <span className="font-medium text-rose-600 dark:text-rose-400">
                                  {stat.incorrectAnswers}
                                </span>
                              </div>
                              <div>
                                <span className="text-ink-subtle">Accuracy:</span>{' '}
                                <span className="font-semibold text-ink">{stat.accuracyPercentage}%</span>
                              </div>
                            </div>

                            <p className="mt-2.5 text-xs text-ink-muted">{stat.suggestedAction}</p>

                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setTopicInput(stat.topic);
                                  setActiveTab('notes');
                                }}
                                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                              >
                                Revision Notes
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTopicInput(stat.topic);
                                  void startPracticeTest({ subject: stat.subject, topic: stat.topic });
                                }}
                                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                              >
                                Retry Test
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
