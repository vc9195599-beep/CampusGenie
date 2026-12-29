import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  BookOpenText,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  FileText,
  History,
  Info,
  Lightbulb,
  ListChecks,
  Loader2,
  LogIn,
  Menu,
  PanelLeftOpen,
  Repeat,
  Send,
  Star,
  Target,
} from 'lucide-react';
import { useAuth } from '../../hooks/authContext';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type { Citation } from '../../types/chat';

interface SmartPyqViewProps {
  onSelectCitation: (citation: Citation) => void;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

type PyqTab =
  | 'overview'
  | 'repeated'
  | 'topics'
  | 'years'
  | 'important'
  | 'practice';

type ImportanceLabel =
  | 'Frequently Repeated'
  | 'Appeared Multiple Times'
  | 'Found Once';

type EvaluationLabel =
  | 'Good Answer'
  | 'Partially Complete'
  | 'Needs Improvement'
  | 'Unable to Evaluate';

interface PyqSubjectSummary {
  id: string;
  name: string;
  code: string | null;
  displayLabel: string;
  source: 'bca_seed' | 'uploaded_pyq';
  pyqFound: boolean;
  questionCount: number;
  availableYears: string[];
  documentIds: string[];
  documentTitles: string[];
}

interface ExtractedPyqQuestion {
  id: string;
  question: string;
  subject: string;
  topic: string;
  year: string | null;
  marks: string | null;
  questionNumber: string | null;
  section: string | null;
  citation: Citation;
}

interface RepeatedQuestionVariant {
  id: string;
  question: string;
  year: string | null;
  marks: string | null;
  questionNumber: string | null;
  matchType: 'exact' | 'similar';
  similarity: number;
  citation: Citation;
}

interface RepeatedQuestionGroup {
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
  citations: Citation[];
}

interface TopicFrequencyItem {
  topic: string;
  appearances: number;
  years: string[];
  questions: string[];
  citations: Citation[];
}

interface YearWiseQuestionItem {
  id: string;
  question: string;
  topic: string;
  marks: string | null;
  questionNumber: string | null;
  isRepeatedAcrossYears: boolean;
  appearedInYears: string[];
  citation: Citation;
}

interface YearWiseGroup {
  year: string;
  questionCount: number;
  topics: string[];
  questions: YearWiseQuestionItem[];
}

interface PyqAnalysisReport {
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

interface EvaluationResult {
  label: EvaluationLabel;
  coveredPoints: string[];
  missingPoints: string[];
  suggestions: string;
  explanation: string;
  isAiGeneratedFeedback: boolean;
  citations: Citation[];
}

interface PyqAttemptRow {
  id: string;
  subject: string;
  topic: string;
  question_text: string;
  exam_year: string | null;
  evaluation_label: EvaluationLabel;
  created_at: string;
}

const DEFAULT_DISCLAIMER =
  'These questions are based on previous-year papers. They are useful for revision but do not guarantee future examination questions.';

const DEFAULT_YEAR_UNAVAILABLE =
  'Year information is not available in the uploaded documents.';

const DEFAULT_BCA_SUBJECTS: PyqSubjectSummary[] = [
  {
    id: 'python-3-3',
    name: 'Python',
    code: 'SEPBCADSCT 3.3',
    displayLabel: 'Python – SEPBCADSCT 3.3',
    source: 'bca_seed',
    pyqFound: false,
    questionCount: 0,
    availableYears: [],
    documentIds: [],
    documentTitles: [],
  },
  {
    id: 'adv-java-3-4',
    name: 'Advanced Java',
    code: 'SEPBCADSCT 3.4',
    displayLabel: 'Advanced Java – SEPBCADSCT 3.4',
    source: 'bca_seed',
    pyqFound: false,
    questionCount: 0,
    availableYears: [],
    documentIds: [],
    documentTitles: [],
  },
  {
    id: 'os-3-5',
    name: 'Operating System',
    code: 'SEPBCADSCT 3.5',
    displayLabel: 'Operating System – SEPBCADSCT 3.5',
    source: 'bca_seed',
    pyqFound: false,
    questionCount: 0,
    availableYears: [],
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

function importanceBadgeClass(label: ImportanceLabel): string {
  if (label === 'Frequently Repeated') {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300';
  }
  if (label === 'Appeared Multiple Times') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  return 'border-border bg-surface text-ink-muted';
}

function evaluationBadgeClass(label: EvaluationLabel): string {
  if (label === 'Good Answer') {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (label === 'Partially Complete') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  if (label === 'Needs Improvement') {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300';
  }
  return 'border-border bg-surface text-ink-muted';
}

function SourceCitations({
  citations,
  onSelectCitation,
}: {
  citations: Citation[];
  onSelectCitation: (citation: Citation) => void;
}) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {citations.map((c, idx) => (
        <button
          key={`${c.chunkId}-${idx}`}
          type="button"
          onClick={() => onSelectCitation(c)}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-0.5 text-[11px] text-ink-muted transition hover:border-accent/40 hover:text-accent"
        >
          <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="max-w-[180px] truncate">{c.title}</span>
          {c.pageNumber !== null && c.pageNumber !== undefined && (
            <span className="text-ink-subtle">p.{c.pageNumber}</span>
          )}
          {!c.pageNumber && c.sectionTitle && (
            <span className="max-w-[120px] truncate text-ink-subtle">{c.sectionTitle}</span>
          )}
        </button>
      ))}
    </div>
  );
}

const TABS: Array<{ id: PyqTab; label: string; icon: typeof FileSearch }> = [
  { id: 'overview', label: 'PYQ Overview', icon: BarChart3 },
  { id: 'repeated', label: 'Repeated Questions', icon: Repeat },
  { id: 'topics', label: 'Topic Frequency', icon: Target },
  { id: 'years', label: 'Year-wise Analysis', icon: Calendar },
  { id: 'important', label: 'Important Questions', icon: Star },
  { id: 'practice', label: 'Practice PYQs', icon: ClipboardCheck },
];

export function SmartPyqView({
  onSelectCitation,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: SmartPyqViewProps) {
  const supabase = getSupabaseClient();
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();

  const [activeTab, setActiveTab] = useState<PyqTab>('overview');
  const [subjects, setSubjects] = useState<PyqSubjectSummary[]>(DEFAULT_BCA_SUBJECTS);
  const [selectedSubjectId, setSelectedSubjectId] = useState(DEFAULT_BCA_SUBJECTS[0].id);
  const [report, setReport] = useState<PyqAnalysisReport | null>(null);
  const [pyqFound, setPyqFound] = useState(false);
  const [totalPyqDocuments, setTotalPyqDocuments] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Repeated filter
  const [repeatFilter, setRepeatFilter] = useState<'all' | 'exact' | 'similar'>('all');

  // Practice PYQs state
  const [practiceTopicFilter, setPracticeTopicFilter] = useState<string>('ALL');
  const [selectedPracticeQuestion, setSelectedPracticeQuestion] = useState<ExtractedPyqQuestion | null>(null);
  const [studentAnswer, setStudentAnswer] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [practiceHistory, setPracticeHistory] = useState<PyqAttemptRow[]>([]);

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0],
    [subjects, selectedSubjectId],
  );

  const loadPracticeHistory = useCallback(async () => {
    if (!supabase || !user) {
      setPracticeHistory([]);
      return;
    }
    const { data, error: histErr } = await supabase
      .from('pyq_practice_attempts')
      .select('id, subject, topic, question_text, exam_year, evaluation_label, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(30);
    if (!histErr && data) {
      setPracticeHistory(data as PyqAttemptRow[]);
    }
  }, [supabase, user]);

  const loadAnalysis = useCallback(
    async (subjectId: string) => {
      if (!supabase || !user) {
        setReport(null);
        setPyqFound(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const { data, error: fnErr } = await supabase.functions.invoke<{
          status?: string;
          subjects?: PyqSubjectSummary[];
          selectedSubject?: PyqSubjectSummary | null;
          pyqFound?: boolean;
          totalPyqDocuments?: number;
          report?: PyqAnalysisReport;
          error?: string;
        }>('smart-pyq', {
          body: { action: 'analyze_pyq', subjectId },
        });
        if (fnErr || data?.error) {
          setError(data?.error ?? (await extractEdgeError(fnErr, 'Could not analyze PYQ documents.')));
          setReport(null);
          return;
        }
        if (Array.isArray(data?.subjects) && data.subjects.length > 0) {
          setSubjects(data.subjects);
        }
        setPyqFound(Boolean(data?.pyqFound));
        setTotalPyqDocuments(Number(data?.totalPyqDocuments ?? 0));
        setReport(data?.report ?? null);
        setSelectedPracticeQuestion(data?.report?.allQuestions?.[0] ?? null);
        setPracticeTopicFilter('ALL');
        setEvaluation(null);
      } finally {
        setLoading(false);
      }
    },
    [supabase, user],
  );

  useEffect(() => {
    if (user) {
      void loadAnalysis(selectedSubjectId);
      void loadPracticeHistory();
    }
  }, [user, selectedSubjectId, loadAnalysis, loadPracticeHistory]);

  const sendToSmartStudy = (opts: {
    topic: string;
    tab: 'explain' | 'mcqs' | 'test' | 'notes' | 'weak';
  }) => {
    navigate('/study', {
      state: {
        subjectId: selectedSubject.id,
        subjectLabel: selectedSubject.displayLabel,
        topic: opts.topic,
        tab: opts.tab,
      },
    });
  };

  const handleEvaluateAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    if (!selectedPracticeQuestion) {
      setEvalError('Select a question to practise first.');
      return;
    }
    if (!studentAnswer.trim()) {
      setEvalError('Write your answer before submitting for feedback.');
      return;
    }
    setEvalError(null);
    setEvaluating(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke<{
        status?: string;
        evaluation?: EvaluationResult;
        error?: string;
      }>('smart-pyq', {
        body: {
          action: 'evaluate_answer',
          subject: selectedSubject.displayLabel,
          topic: selectedPracticeQuestion.topic,
          question: selectedPracticeQuestion.question,
          examYear: selectedPracticeQuestion.year,
          studentAnswer: studentAnswer.trim(),
        },
      });
      if (fnErr || data?.error || !data?.evaluation) {
        setEvalError(data?.error ?? (await extractEdgeError(fnErr, 'Could not evaluate answer right now.')));
        return;
      }
      setEvaluation(data.evaluation);
      await loadPracticeHistory();
    } finally {
      setEvaluating(false);
    }
  };

  const filteredRepeatedGroups = useMemo(() => {
    if (!report) return [];
    if (repeatFilter === 'exact') return report.exactRepeatGroups;
    if (repeatFilter === 'similar') return report.similarRepeatGroups;
    return report.repeatedGroups;
  }, [report, repeatFilter]);

  const availableTopics = useMemo(
    () => (report ? report.topicFrequencies.map((t) => t.topic) : []),
    [report],
  );

  const filteredPracticeQuestions = useMemo(() => {
    if (!report) return [];
    if (practiceTopicFilter === 'ALL') return report.allQuestions;
    return report.allQuestions.filter((q) => q.topic === practiceTopicFilter);
  }, [report, practiceTopicFilter]);

  const maxTopicAppearances = useMemo(() => {
    if (!report || report.topicFrequencies.length === 0) return 1;
    return Math.max(...report.topicFrequencies.map((t) => t.appearances), 1);
  }, [report]);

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
          <FileSearch className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-ink sm:text-[15px]">
              Smart PYQ Analyzer
            </h1>
            <p className="hidden truncate text-[11px] text-ink-subtle sm:block">
              Rani Channamma University, Belagavi · BCA Previous-Year Paper Insights
            </p>
          </div>
        </div>
        {selectedSubject && (
          <span className="hidden max-w-[260px] truncate rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs font-medium text-ink-muted md:inline-flex">
            {selectedSubject.displayLabel}
          </span>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl space-y-5">
          {!user ? (
            <section className="rounded-2xl border border-border bg-surface-elevated p-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <FileSearch className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-semibold text-ink">Sign in to use Smart PYQ Analyzer</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-muted">
                Analyze authorized previous-year question papers, detect exact and similar repeated
                questions, inspect topic frequency and year-wise patterns, and practise with grounded
                AI feedback.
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
              {/* Subject Selection Bar */}
              <section className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-ink">Subject Selection</h2>
                    <p className="text-xs text-ink-subtle">
                      Select a BCA subject to analyze its authorized PYQ documents.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      aria-label="Select PYQ subject"
                      className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-ink focus:border-accent focus:outline-none"
                    >
                      {subjects.map((subj) => (
                        <option key={subj.id} value={subj.id}>
                          {subj.displayLabel}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void loadAnalysis(selectedSubjectId)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                    >
                      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      <span>Analyze</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {loading ? (
                    <span className="inline-flex items-center gap-1.5 text-ink-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Scanning authorized PYQ documents...
                    </span>
                  ) : pyqFound ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        {selectedSubject.documentTitles.join(', ')}
                      </span>
                      <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink-muted">
                        {report?.totalQuestions ?? 0} questions found
                      </span>
                      <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink-muted">
                        {report?.hasYearInfo
                          ? `Years: ${report.availableYears.join(', ')}`
                          : 'Years: Not specified in document'}
                      </span>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      {totalPyqDocuments === 0
                        ? 'No PYQ documents uploaded yet. Upload pyq.md or Question Papers in Document Library.'
                        : 'No PYQ questions matched this subject in the uploaded Question Papers.'}
                    </span>
                  )}
                </div>

                {error && (
                  <p className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {error}
                  </p>
                )}
              </section>

              {/* Disclaimer Banner */}
              <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5 text-xs text-ink-muted">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{report?.disclaimer ?? DEFAULT_DISCLAIMER}</span>
              </div>

              {/* Navigation Tabs */}
              <nav
                aria-label="Smart PYQ Analyzer sections"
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

              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <section className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Total Questions</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        {report?.totalQuestions ?? 0}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Exam Years Found</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        {report?.availableYears.length ?? 0}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Repeated Groups</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        {report?.repeatedGroups.length ?? 0}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
                      <p className="text-xs text-ink-subtle">Practice Attempts</p>
                      <p className="mt-1 text-2xl font-semibold text-ink">
                        {practiceHistory.length}
                      </p>
                    </div>
                  </div>

                  {!report || report.totalQuestions === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-surface-elevated p-8 text-center">
                      <p className="text-sm font-medium text-ink">
                        No PYQ data available for {selectedSubject.displayLabel}
                      </p>
                      <p className="mx-auto mt-1 max-w-md text-xs text-ink-subtle">
                        Upload your <code>pyq.md</code> or previous-year question papers under
                        category <strong>Question Papers</strong> in the Document Library and wait
                        until processing status is <strong>Ready</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate('/library')}
                        className="mt-4 rounded-xl border border-border bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-accent/40 hover:text-accent"
                      >
                        Go to Document Library
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Simple Bar Chart: Top Topics */}
                      <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                        <h3 className="text-sm font-semibold text-ink">
                          Frequently Appearing Topics
                        </h3>
                        <p className="mt-0.5 text-xs text-ink-subtle">
                          Counted strictly from extracted questions in authorized PYQ papers.
                        </p>
                        <div className="mt-4 space-y-2.5">
                          {report.topicFrequencies.slice(0, 6).map((item) => {
                            const widthPct = Math.max(
                              Math.round((item.appearances / maxTopicAppearances) * 100),
                              6,
                            );
                            return (
                              <div key={item.topic} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-medium text-ink">{item.topic}</span>
                                  <span className="text-ink-muted">
                                    {item.appearances}{' '}
                                    {item.appearances === 1 ? 'appearance' : 'appearances'}
                                  </span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                                  <div
                                    className="h-full rounded-full bg-accent"
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Smart Study Mode Integration Shortcuts */}
                      <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                        <h3 className="text-sm font-semibold text-ink">
                          Continue in Smart Study Mode
                        </h3>
                        <p className="mt-0.5 text-xs text-ink-subtle">
                          Jump straight to explanations, MCQs, revision notes, or weak topics using
                          the top topic from this subject ({report.topicFrequencies[0]?.topic ?? 'General'}).
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              sendToSmartStudy({
                                topic: report.topicFrequencies[0]?.topic ?? '',
                                tab: 'explain',
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent/40 hover:text-accent"
                          >
                            <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                            Explain This Topic
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendToSmartStudy({
                                topic: report.topicFrequencies[0]?.topic ?? '',
                                tab: 'mcqs',
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent/40 hover:text-accent"
                          >
                            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                            Generate MCQs from This Topic
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendToSmartStudy({
                                topic: report.topicFrequencies[0]?.topic ?? '',
                                tab: 'notes',
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent/40 hover:text-accent"
                          >
                            <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
                            Generate Revision Notes
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendToSmartStudy({
                                topic: '',
                                tab: 'weak',
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent/40 hover:text-accent"
                          >
                            <Target className="h-3.5 w-3.5" aria-hidden="true" />
                            Review My Mistakes
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}

              {/* TAB 2: REPEATED QUESTIONS */}
              {activeTab === 'repeated' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface-elevated p-4">
                    <div>
                      <h2 className="text-sm font-semibold text-ink">Repeated Question Detection</h2>
                      <p className="text-xs text-ink-subtle">
                        Exact word matches and semantically similar phrasings are clearly labeled and separated.
                      </p>
                    </div>
                    <div className="flex gap-1 rounded-lg border border-border bg-surface p-0.5 text-xs">
                      {(['all', 'exact', 'similar'] as const).map((filter) => (
                        <button
                          key={filter}
                          type="button"
                          onClick={() => setRepeatFilter(filter)}
                          className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                            repeatFilter === filter
                              ? 'bg-accent text-white'
                              : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          {filter}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredRepeatedGroups.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-surface-elevated p-6 text-center text-xs text-ink-subtle">
                      No {repeatFilter === 'all' ? '' : `${repeatFilter} `}repeated questions found
                      in the currently available PYQ documents for this subject.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredRepeatedGroups.map((grp) => (
                        <article
                          key={grp.groupId}
                          className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-ink">{grp.primaryQuestion}</p>
                            <div className="flex shrink-0 flex-wrap gap-1.5">
                              <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                                Frequency: {grp.frequency} times
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                                  grp.repetitionType === 'exact'
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : grp.repetitionType === 'mixed'
                                      ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {grp.repetitionType === 'exact'
                                  ? 'Exact Repeat'
                                  : grp.repetitionType === 'mixed'
                                    ? 'Exact + Similar'
                                    : 'Similar Question'}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-muted">
                            <span>
                              <strong className="text-ink">Topic:</strong> {grp.topic}
                            </span>
                            <span>
                              <strong className="text-ink">Appeared:</strong>{' '}
                              {grp.years.length > 0
                                ? grp.years.join(', ')
                                : 'Year not specified in document'}
                              {grp.hasMissingYears && grp.years.length > 0 && ' (+ undated entry)'}
                            </span>
                          </div>

                          {grp.variants.length > 1 && (
                            <ul className="mt-3 space-y-1.5 rounded-xl border border-border bg-surface p-3 text-xs">
                              {grp.variants.map((v, i) => (
                                <li key={`${v.id}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2">
                                  <span className="text-ink-muted">
                                    • {v.question}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-ink-subtle">
                                    {v.year ?? 'Year N/A'} · {v.matchType}
                                    {v.matchType === 'similar' ? ` (${Math.round(v.similarity * 100)}%)` : ''}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}

                          <SourceCitations citations={grp.citations} onSelectCitation={onSelectCitation} />
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 3: TOPIC FREQUENCY */}
              {activeTab === 'topics' && (
                <section className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                  <h2 className="text-sm font-semibold text-ink">Topic Frequency Analysis</h2>
                  <p className="mt-0.5 text-xs text-ink-subtle">
                    Actual appearance counts derived from extracted PYQ questions.
                  </p>
                  {!report || report.topicFrequencies.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-xs text-ink-subtle">
                      No topic data available yet.
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {report.topicFrequencies.map((tf) => {
                        const widthPct = Math.max(
                          Math.round((tf.appearances / maxTopicAppearances) * 100),
                          5,
                        );
                        return (
                          <div key={tf.topic} className="rounded-xl border border-border bg-surface p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-ink">{tf.topic}</p>
                              <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                                {tf.appearances} {tf.appearances === 1 ? 'appearance' : 'appearances'}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                            <p className="mt-2 text-xs text-ink-muted">
                              <strong className="text-ink">Years:</strong>{' '}
                              {tf.years.length > 0 ? tf.years.join(', ') : 'Not specified'}
                            </p>
                            <ul className="mt-2 space-y-1 text-xs text-ink-muted">
                              {tf.questions.slice(0, 4).map((qText, i) => (
                                <li key={i} className="truncate">
                                  • {qText}
                                </li>
                              ))}
                              {tf.questions.length > 4 && (
                                <li className="text-[11px] text-ink-subtle">
                                  + {tf.questions.length - 4} more question(s)
                                </li>
                              )}
                            </ul>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => sendToSmartStudy({ topic: tf.topic, tab: 'explain' })}
                                className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                              >
                                Explain This Topic
                              </button>
                              <button
                                type="button"
                                onClick={() => sendToSmartStudy({ topic: tf.topic, tab: 'mcqs' })}
                                className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                              >
                                Generate MCQs
                              </button>
                              <button
                                type="button"
                                onClick={() => sendToSmartStudy({ topic: tf.topic, tab: 'notes' })}
                                className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                              >
                                Revision Notes
                              </button>
                            </div>
                            <SourceCitations citations={tf.citations} onSelectCitation={onSelectCitation} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 4: YEAR-WISE ANALYSIS */}
              {activeTab === 'years' && (
                <section className="space-y-4">
                  {!report || !report.hasYearInfo ? (
                    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center text-sm text-amber-800 dark:text-amber-200">
                      {report?.yearMessage ?? DEFAULT_YEAR_UNAVAILABLE}
                    </div>
                  ) : (
                    <>
                      {report.unyearQuestionCount > 0 && (
                        <div className="rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-xs text-ink-muted">
                          Note: {report.unyearQuestionCount} extracted question(s) did not list an
                          examination year in the uploaded document and are excluded from year cards.
                        </div>
                      )}
                      {report.yearWise.map((yg) => (
                        <article
                          key={yg.year}
                          className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-semibold text-ink">{yg.year}</h3>
                            <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs text-ink-muted">
                              {yg.questionCount} questions
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {yg.topics.map((t) => (
                              <span
                                key={t}
                                className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-ink-muted"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                          <ul className="mt-3 divide-y divide-border/60">
                            {yg.questions.map((q) => (
                              <li key={q.id} className="py-2.5 text-xs">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <p className="font-medium text-ink">
                                    {q.questionNumber ? `Q${q.questionNumber}. ` : ''}
                                    {q.question}
                                  </p>
                                  <div className="flex shrink-0 gap-1.5">
                                    {q.marks && (
                                      <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-ink-subtle">
                                        {q.marks}
                                      </span>
                                    )}
                                    {q.isRepeatedAcrossYears && (
                                      <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                        Repeated: {q.appearedInYears.join(', ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <SourceCitations
                                  citations={[q.citation]}
                                  onSelectCitation={onSelectCitation}
                                />
                              </li>
                            ))}
                          </ul>
                        </article>
                      ))}
                    </>
                  )}
                </section>
              )}

              {/* TAB 5: IMPORTANT QUESTIONS */}
              {activeTab === 'important' && (
                <section className="space-y-4">
                  <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-ink">Important Questions for Revision</h2>
                    <p className="mt-1 text-xs text-ink-muted">
                      {report?.disclaimer ?? DEFAULT_DISCLAIMER}
                    </p>
                  </div>

                  {!report || report.importantQuestions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-surface-elevated p-6 text-center text-xs text-ink-subtle">
                      No PYQ questions available yet for this subject.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {report.importantQuestions.map((grp) => (
                        <article
                          key={grp.groupId}
                          className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-ink">{grp.primaryQuestion}</p>
                            <span
                              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${importanceBadgeClass(grp.importanceLabel)}`}
                            >
                              {grp.importanceLabel}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-muted">
                            <span>
                              <strong className="text-ink">Subject:</strong> {grp.subject}
                            </span>
                            <span>
                              <strong className="text-ink">Topic:</strong> {grp.topic}
                            </span>
                            <span>
                              <strong className="text-ink">Frequency:</strong> {grp.frequency}
                            </span>
                            <span>
                              <strong className="text-ink">Years:</strong>{' '}
                              {grp.years.length > 0 ? grp.years.join(', ') : 'Not specified'}
                            </span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const found = report.allQuestions.find((q) => q.question === grp.primaryQuestion);
                                if (found) {
                                  setSelectedPracticeQuestion(found);
                                  setEvaluation(null);
                                  setActiveTab('practice');
                                }
                              }}
                              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/40 hover:text-accent"
                            >
                              Practise This Question
                            </button>
                            <button
                              type="button"
                              onClick={() => sendToSmartStudy({ topic: grp.topic, tab: 'mcqs' })}
                              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                            >
                              Generate MCQs from This Topic
                            </button>
                            <button
                              type="button"
                              onClick={() => sendToSmartStudy({ topic: grp.topic, tab: 'notes' })}
                              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                            >
                              Generate Revision Notes
                            </button>
                          </div>
                          <SourceCitations citations={grp.citations} onSelectCitation={onSelectCitation} />
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 6: PRACTICE PYQS + AI ANSWER EVALUATION */}
              {activeTab === 'practice' && (
                <section className="space-y-4">
                  <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-ink">PYQ Practice Mode</h2>
                        <p className="text-xs text-ink-subtle">
                          Write a descriptive answer to get grounded AI feedback — never an official university mark or answer key.
                        </p>
                      </div>
                      <select
                        value={practiceTopicFilter}
                        onChange={(e) => {
                          const next = e.target.value;
                          setPracticeTopicFilter(next);
                          const list =
                            next === 'ALL'
                              ? (report?.allQuestions ?? [])
                              : (report?.allQuestions ?? []).filter((q) => q.topic === next);
                          setSelectedPracticeQuestion(list[0] ?? null);
                          setEvaluation(null);
                        }}
                        aria-label="Filter practice questions by topic"
                        className="rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      >
                        <option value="ALL">All Topics</option>
                        {availableTopics.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    {filteredPracticeQuestions.length === 0 ? (
                      <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-xs text-ink-subtle">
                        No extracted PYQ questions available to practise for this subject yet.
                      </div>
                    ) : (
                      <form onSubmit={(e) => void handleEvaluateAnswer(e)} className="mt-4 space-y-4">
                        <div>
                          <label htmlFor="pyq-question-select" className="mb-1 block text-xs font-medium text-ink-muted">
                            Select question
                          </label>
                          <select
                            id="pyq-question-select"
                            value={selectedPracticeQuestion?.id ?? ''}
                            onChange={(e) => {
                              const found = filteredPracticeQuestions.find((q) => q.id === e.target.value);
                              setSelectedPracticeQuestion(found ?? null);
                              setEvaluation(null);
                              setEvalError(null);
                            }}
                            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                          >
                            {filteredPracticeQuestions.map((q) => (
                              <option key={q.id} value={q.id}>
                                {q.year ? `[${q.year}] ` : ''}
                                {q.question.slice(0, 120)}
                              </option>
                            ))}
                          </select>
                        </div>

                        {selectedPracticeQuestion && (
                          <div className="rounded-xl border border-border bg-surface p-3.5 text-xs">
                            <p className="font-semibold text-ink">{selectedPracticeQuestion.question}</p>
                            <p className="mt-1 text-ink-subtle">
                              Topic: {selectedPracticeQuestion.topic}
                              {selectedPracticeQuestion.year ? ` · Year: ${selectedPracticeQuestion.year}` : ''}
                              {selectedPracticeQuestion.marks ? ` · Marks: ${selectedPracticeQuestion.marks}` : ''}
                            </p>
                            <SourceCitations
                              citations={[selectedPracticeQuestion.citation]}
                              onSelectCitation={onSelectCitation}
                            />
                          </div>
                        )}

                        <div>
                          <label htmlFor="pyq-answer-textarea" className="mb-1 block text-xs font-medium text-ink-muted">
                            Your answer
                          </label>
                          <textarea
                            id="pyq-answer-textarea"
                            rows={6}
                            value={studentAnswer}
                            onChange={(e) => setStudentAnswer(e.target.value)}
                            placeholder="Write your explanation, key points, or structured exam answer here..."
                            className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                          />
                        </div>

                        {evalError && (
                          <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {evalError}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={evaluating}
                            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                          >
                            {evaluating ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Send className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>{evaluating ? 'Evaluating...' : 'Submit for AI Feedback'}</span>
                          </button>
                          {selectedPracticeQuestion && (
                            <button
                              type="button"
                              onClick={() =>
                                sendToSmartStudy({
                                  topic: selectedPracticeQuestion.topic,
                                  tab: 'mcqs',
                                })
                              }
                              className="rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-medium text-ink-muted hover:border-accent/40 hover:text-accent"
                            >
                              Practise Topic MCQs in Smart Study
                            </button>
                          )}
                        </div>
                      </form>
                    )}
                  </div>

                  {/* AI Evaluation Result */}
                  {evaluation && (
                    <div className="rounded-2xl border border-border bg-surface-elevated p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-ink">Evaluation Result</h3>
                          <p className="text-[11px] text-amber-700 dark:text-amber-300">
                            AI-generated feedback based on your authorized documents — not an official university answer or mark.
                          </p>
                        </div>
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold ${evaluationBadgeClass(evaluation.label)}`}
                        >
                          {evaluation.label}
                        </span>
                      </div>

                      {evaluation.coveredPoints.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            Correctly covered points
                          </p>
                          <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                            {evaluation.coveredPoints.map((pt, i) => (
                              <li key={i}>• {pt}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {evaluation.missingPoints.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                            Missing important points
                          </p>
                          <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                            {evaluation.missingPoints.map((pt, i) => (
                              <li key={i}>• {pt}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {evaluation.suggestions && (
                        <p className="text-xs leading-relaxed text-ink-muted">
                          <strong className="text-ink">Suggestions:</strong> {evaluation.suggestions}
                        </p>
                      )}

                      {evaluation.explanation && (
                        <p className="text-xs leading-relaxed text-ink-muted">
                          <strong className="text-ink">Explanation:</strong> {evaluation.explanation}
                        </p>
                      )}

                      <SourceCitations
                        citations={evaluation.citations}
                        onSelectCitation={onSelectCitation}
                      />
                    </div>
                  )}

                  {/* Practice History */}
                  <div className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-5">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4 text-accent" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-ink">Practice History</h3>
                    </div>
                    {practiceHistory.length === 0 ? (
                      <p className="mt-2 text-xs text-ink-subtle">
                        No descriptive PYQ answers submitted yet.
                      </p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border text-ink-subtle">
                            <tr>
                              <th className="py-2 pr-3 font-medium">Question</th>
                              <th className="py-2 pr-3 font-medium">Topic</th>
                              <th className="py-2 pr-3 font-medium">Year</th>
                              <th className="py-2 pr-3 font-medium">Feedback</th>
                              <th className="py-2 font-medium">Date</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {practiceHistory.map((row) => (
                              <tr key={row.id}>
                                <td className="max-w-[260px] truncate py-2.5 pr-3 font-medium text-ink">
                                  {row.question_text}
                                </td>
                                <td className="py-2.5 pr-3 text-ink-muted">{row.topic}</td>
                                <td className="py-2.5 pr-3 text-ink-subtle">{row.exam_year ?? '—'}</td>
                                <td className="py-2.5 pr-3">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${evaluationBadgeClass(row.evaluation_label)}`}
                                  >
                                    {row.evaluation_label}
                                  </span>
                                </td>
                                <td className="py-2.5 text-ink-subtle">
                                  {new Date(row.created_at).toLocaleDateString()}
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
            </>
          )}
        </div>
      </main>
    </div>
  );
}
