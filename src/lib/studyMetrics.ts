export interface StudyAttemptRecord {
  id: string;
  user_id: string;
  test_id: string | null;
  subject: string;
  topic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  total_questions: number;
  correct_answers: number;
  incorrect_answers: number;
  unanswered: number;
  score_percentage: number;
  created_at: string;
}

export type TopicPerformanceLabel =
  | 'Strong'
  | 'Needs Improvement'
  | 'Weak'
  | 'Insufficient attempts';

export interface TopicPerformanceStat {
  subject: string;
  topic: string;
  attemptsCount: number;
  questionsAttempted: number;
  correctAnswers: number;
  incorrectAnswers: number;
  accuracyPercentage: number;
  label: TopicPerformanceLabel;
  suggestedAction: string;
}

export interface StudyDashboardMetrics {
  testsCompleted: number;
  totalQuestionsAttempted: number;
  averageScore: number;
  topicStats: TopicPerformanceStat[];
  strongTopics: TopicPerformanceStat[];
  weakTopics: TopicPerformanceStat[];
  needsImprovementTopics: TopicPerformanceStat[];
}

export const MIN_QUESTIONS_FOR_PERFORMANCE_LABEL = 3;

export function classifyTopicAccuracy(
  questionsAttempted: number,
  accuracyPercentage: number,
): TopicPerformanceLabel {
  if (questionsAttempted < MIN_QUESTIONS_FOR_PERFORMANCE_LABEL) {
    return 'Insufficient attempts';
  }
  if (accuracyPercentage >= 80) return 'Strong';
  if (accuracyPercentage >= 50) return 'Needs Improvement';
  return 'Weak';
}

/**
 * Computes real student performance stats strictly from submitted test attempts.
 * Never assigns random weak topics or labels topics with insufficient attempts.
 */
export function computeStudyDashboardMetrics(
  attempts: StudyAttemptRecord[],
): StudyDashboardMetrics {
  const testsCompleted = attempts.length;
  let totalQuestionsAttempted = 0;
  let scoreSum = 0;

  const grouped = new Map<
    string,
    {
      subject: string;
      topic: string;
      attemptsCount: number;
      questionsAttempted: number;
      correctAnswers: number;
      incorrectAnswers: number;
    }
  >();

  for (const att of attempts) {
    const attemptedInTest = Number(att.correct_answers) + Number(att.incorrect_answers);
    totalQuestionsAttempted += attemptedInTest;
    scoreSum += Number(att.score_percentage);

    const key = `${att.subject.trim().toLowerCase()}::${att.topic.trim().toLowerCase()}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.attemptsCount += 1;
      existing.questionsAttempted += attemptedInTest;
      existing.correctAnswers += Number(att.correct_answers);
      existing.incorrectAnswers += Number(att.incorrect_answers);
    } else {
      grouped.set(key, {
        subject: att.subject,
        topic: att.topic,
        attemptsCount: 1,
        questionsAttempted: attemptedInTest,
        correctAnswers: Number(att.correct_answers),
        incorrectAnswers: Number(att.incorrect_answers),
      });
    }
  }

  const topicStats: TopicPerformanceStat[] = Array.from(grouped.values()).map((entry) => {
    const accuracyPercentage =
      entry.questionsAttempted > 0
        ? Math.round((entry.correctAnswers / entry.questionsAttempted) * 1000) / 10
        : 0;
    const label = classifyTopicAccuracy(entry.questionsAttempted, accuracyPercentage);
    const suggestedAction =
      label === 'Weak'
        ? 'Generate Revision Notes, review the Explain Topic summary, and retry a practice test.'
        : label === 'Needs Improvement'
          ? 'Review incorrect feedback and attempt a Medium difficulty test.'
          : label === 'Strong'
            ? 'Great mastery — try Hard difficulty questions to stay sharp.'
            : `Attempt at least ${MIN_QUESTIONS_FOR_PERFORMANCE_LABEL} questions on this topic to classify mastery.`;

    return {
      ...entry,
      accuracyPercentage,
      label,
      suggestedAction,
    };
  });

  // Sort weakest accuracy first (topics with enough attempts prioritized)
  topicStats.sort((a, b) => {
    const aReady = a.label !== 'Insufficient attempts' ? 0 : 1;
    const bReady = b.label !== 'Insufficient attempts' ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;
    return a.accuracyPercentage - b.accuracyPercentage;
  });

  return {
    testsCompleted,
    totalQuestionsAttempted,
    averageScore:
      testsCompleted > 0 ? Math.round((scoreSum / testsCompleted) * 10) / 10 : 0,
    topicStats,
    strongTopics: topicStats.filter((t) => t.label === 'Strong'),
    weakTopics: topicStats.filter((t) => t.label === 'Weak'),
    needsImprovementTopics: topicStats.filter((t) => t.label === 'Needs Improvement'),
  };
}
