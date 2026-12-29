import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  GraduationCap,
  Loader2,
  LogIn,
  Menu,
  PanelLeftOpen,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../hooks/authContext';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type { StudyPlanRecord } from '../../types/database';

interface StudyPlannerViewProps {
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

interface DayPlan {
  day: number;
  focus: string;
  topics: string[];
  hours: number;
  tasks: string[];
}

export function StudyPlannerView({
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: StudyPlannerViewProps) {
  const supabase = getSupabaseClient();
  const { user, openAuthModal } = useAuth();

  const [subject, setSubject] = useState('');
  const [topicsInput, setTopicsInput] = useState('');
  const [examDate, setExamDate] = useState('');
  const [prepLevel, setPrepLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [dailyHours, setDailyHours] = useState('2');
  const [plans, setPlans] = useState<StudyPlanRecord[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    if (!supabase || !user) {
      setPlans([]);
      return;
    }
    const { data } = await supabase
      .from('study_plans')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (data) setPlans(data as StudyPlanRecord[]);
  }, [supabase, user]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) {
      openAuthModal('signin');
      return;
    }
    setError(null);

    const topics = topicsInput
      .split(/[\n,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (topics.length === 0) {
      setError('Enter at least one topic separated by commas or new lines.');
      return;
    }

    setGenerating(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke<{
        plan?: StudyPlanRecord;
        error?: string;
      }>('planner', {
        body: {
          subject,
          topics,
          examDate,
          prepLevel,
          dailyHours: Number(dailyHours),
        },
      });

      if (fnErr || data?.error) {
        setError(data?.error ?? fnErr?.message ?? 'Could not generate study plan.');
        return;
      }

      setSubject('');
      setTopicsInput('');
      setExamDate('');
      await loadPlans();
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (planId: string) => {
    if (!supabase || !user) return;
    await supabase.from('study_plans').delete().eq('id', planId).eq('user_id', user.id);
    setPlans((prev) => prev.filter((p) => p.id !== planId));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        {isSidebarCollapsed && (
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated lg:flex"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <h1 className="text-sm font-semibold text-ink sm:text-[15px]">Study Planner</h1>
      </header>

      {!user ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-6 text-center">
            <GraduationCap className="mx-auto h-8 w-8 text-accent" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">Sign in to save study plans</h2>
            <p className="mt-2 text-xs text-ink-muted">
              Generates a structured day-wise revision plan using only the topics and hours you provide.
            </p>
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign in
            </button>
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-4 sm:p-6 lg:grid-cols-5">
          <form
            onSubmit={handleGenerate}
            className="h-fit space-y-3 rounded-2xl border border-border bg-surface p-5 lg:col-span-2"
          >
            <div>
              <h2 className="text-sm font-semibold text-ink">Create a revision plan</h2>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Uses strictly your supplied topics — never invents syllabus items or official academic advice.
              </p>
            </div>

            <div>
              <label htmlFor="planner-subject" className="mb-1 block text-xs font-medium text-ink-muted">
                Subject
              </label>
              <input
                id="planner-subject"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Data Structures"
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
            </div>

            <div>
              <label htmlFor="planner-topics" className="mb-1 block text-xs font-medium text-ink-muted">
                Topics (comma or newline separated)
              </label>
              <textarea
                id="planner-topics"
                required
                rows={4}
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                placeholder={'Arrays & Linked Lists\nTrees & Graphs\nSorting Algorithms'}
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="planner-date" className="mb-1 block text-xs font-medium text-ink-muted">
                  Exam date
                </label>
                <input
                  id="planner-date"
                  type="date"
                  required
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
                />
              </div>
              <div>
                <label htmlFor="planner-hours" className="mb-1 block text-xs font-medium text-ink-muted">
                  Daily hours
                </label>
                <input
                  id="planner-hours"
                  type="number"
                  min={0.5}
                  max={16}
                  step={0.5}
                  required
                  value={dailyHours}
                  onChange={(e) => setDailyHours(e.target.value)}
                  className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
                />
              </div>
            </div>

            <div>
              <label htmlFor="planner-level" className="mb-1 block text-xs font-medium text-ink-muted">
                Preparation level
              </label>
              <select
                id="planner-level"
                value={prepLevel}
                onChange={(e) =>
                  setPrepLevel(e.target.value as 'beginner' | 'intermediate' | 'advanced')
                }
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={generating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {generating && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {generating ? 'Generating plan...' : 'Generate study plan'}
            </button>
          </form>

          <div className="space-y-4 lg:col-span-3">
            <h2 className="text-sm font-semibold text-ink">Saved study plans</h2>
            {plans.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-ink-muted">
                No study plans yet. Fill in your subject and topics to generate one.
              </div>
            ) : (
              plans.map((plan) => {
                const days = Array.isArray(plan.plan_data?.days)
                  ? (plan.plan_data.days as DayPlan[])
                  : [];
                const summary =
                  typeof plan.plan_data?.summary === 'string' ? plan.plan_data.summary : null;
                return (
                  <article
                    key={plan.id}
                    className="space-y-3 rounded-2xl border border-border bg-surface p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-ink">{plan.subject}</h3>
                        <p className="text-[11px] text-ink-subtle">
                          Exam: {plan.exam_date} · {plan.daily_hours} hrs/day · {plan.prep_level}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(plan.id)}
                        className="rounded-lg p-1.5 text-ink-subtle hover:bg-red-500/10 hover:text-red-600"
                        aria-label={`Delete plan for ${plan.subject}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {summary && <p className="text-xs text-ink-muted">{summary}</p>}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {days.map((d) => (
                        <div
                          key={d.day}
                          className="rounded-xl border border-border bg-surface-elevated p-3 text-xs"
                        >
                          <div className="flex items-center justify-between font-semibold text-ink">
                            <span>Day {d.day}: {d.focus}</span>
                            <span className="text-[10px] text-accent">{d.hours}h</span>
                          </div>
                          {Array.isArray(d.tasks) && d.tasks.length > 0 && (
                            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-ink-muted">
                              {d.tasks.map((task, idx) => (
                                <li key={idx}>{task}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>

                    <p className="text-[10px] text-ink-subtle">
                      Personal study schedule generated strictly from your supplied topics. Not official academic advice.
                    </p>
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
