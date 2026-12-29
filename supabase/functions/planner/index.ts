import { checkRateLimit, HttpError, logUsage, readBoundedJson, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import { generateText } from '../_shared/gemini.ts';
import { sanitizeModelAnswer } from '../_shared/rag.ts';

const PLANNER_DISCLAIMER =
  'Personal study schedule built strictly from your supplied topics. Not official academic advice.';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    await checkRateLimit(auth.adminClient, auth.user.id, 'planner', 15, 10);

    const body = await readBoundedJson<{
      subject?: string;
      topics?: string[];
      examDate?: string;
      prepLevel?: 'beginner' | 'intermediate' | 'advanced';
      dailyHours?: number;
    }>(req, 32768);

    const subject = (body.subject ?? '').trim().slice(0, 160);
    const topics = Array.isArray(body.topics)
      ? body.topics
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 40)
      : [];
    const examDate = (body.examDate ?? '').trim();
    const prepLevel =
      body.prepLevel === 'beginner' || body.prepLevel === 'advanced'
        ? body.prepLevel
        : 'intermediate';
    const dailyHours = Number(body.dailyHours ?? 2);

    if (!subject) throw new HttpError(400, 'Subject is required.');
    if (topics.length === 0) throw new HttpError(400, 'Provide at least one topic to plan.');
    if (!examDate || Number.isNaN(Date.parse(examDate))) {
      throw new HttpError(400, 'A valid examDate is required.');
    }
    if (!Number.isFinite(dailyHours) || dailyHours < 0.5 || dailyHours > 16) {
      throw new HttpError(400, 'dailyHours must be between 0.5 and 16.');
    }

    const today = new Date();
    const target = new Date(examDate);
    const daysUntil = Math.max(
      1,
      Math.min(60, Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))),
    );

    const systemInstruction = `You are the CampusGenie Study Planner.
STRICT RULES:
1. Build a realistic day-wise study schedule for EXACTLY ${Math.min(daysUntil, 14)} days (or summarize remaining days into weekly blocks if longer).
2. Use ONLY the user-supplied topics listed below. DO NOT invent extra syllabus topics, textbook chapters, or official university exam claims.
3. Allocate at most ${dailyHours} hours per day.
4. Keep the tone practical and note that this is a personal study schedule, not official academic advice.
5. Output ONLY valid JSON matching:
{
  "summary": "short overview string",
  "disclaimer": "Personal study schedule built strictly from your supplied topics. Not official academic advice.",
  "days": [
    {
      "day": 1,
      "focus": "string",
      "topics": ["exact user-supplied topic"],
      "hours": 2,
      "tasks": ["short actionable task"]
    }
  ]
}`;

    const userPrompt = `Subject: ${subject}
Preparation level: ${prepLevel}
Exam date: ${examDate} (${daysUntil} days away)
Daily available hours: ${dailyHours}
User-supplied topics (ONLY use these):
${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;

    const { text, usage } = await generateText({
      systemInstruction,
      userPrompt,
      temperature: 0.2,
      maxOutputTokens: 1500,
      responseMimeType: 'application/json',
    });

    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsedPlan: { summary?: unknown; days?: unknown };
    try {
      parsedPlan = JSON.parse(cleaned) as { summary?: unknown; days?: unknown };
    } catch {
      throw new HttpError(502, 'Planner returned malformed JSON. Please retry.');
    }

    // Validate schema and sanitize every model-authored string before persisting.
    const rawDays = Array.isArray(parsedPlan.days) ? parsedPlan.days.slice(0, 14) : [];
    const safeDays = rawDays
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
      .map((d, idx) => ({
        day:
          typeof d.day === 'number' && Number.isFinite(d.day) && d.day >= 1
            ? Math.min(Math.round(d.day), 60)
            : idx + 1,
        focus: sanitizeModelAnswer(typeof d.focus === 'string' ? d.focus : '').slice(0, 120),
        topics: Array.isArray(d.topics)
          ? d.topics
              .filter((t): t is string => typeof t === 'string')
              .map((t) => sanitizeModelAnswer(t).slice(0, 120))
              .filter(Boolean)
              .slice(0, 20)
          : [],
        hours:
          typeof d.hours === 'number' && Number.isFinite(d.hours) && d.hours > 0
            ? Math.min(d.hours, dailyHours)
            : dailyHours,
        tasks: Array.isArray(d.tasks)
          ? d.tasks
              .filter((t): t is string => typeof t === 'string')
              .map((t) => sanitizeModelAnswer(t).slice(0, 220))
              .filter(Boolean)
              .slice(0, 12)
          : [],
      }));

    const planData = {
      summary: sanitizeModelAnswer(
        typeof parsedPlan.summary === 'string' ? parsedPlan.summary : '',
      ).slice(0, 600),
      disclaimer: PLANNER_DISCLAIMER,
      days: safeDays,
    };

    const { data: saved, error: saveErr } = await auth.userClient
      .from('study_plans')
      .insert({
        user_id: auth.user.id,
        subject,
        topics,
        exam_date: examDate.slice(0, 10),
        prep_level: prepLevel,
        daily_hours: dailyHours,
        plan_data: planData,
      })
      .select('*')
      .single();

    if (saveErr || !saved) {
      throw new HttpError(500, saveErr?.message ?? 'Failed to save study plan.');
    }

    await logUsage(auth.adminClient, {
      userId: auth.user.id,
      requestType: 'planner',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    });

    return jsonResponse({ plan: saved, usage }, 201, origin);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('planner error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Study plan generation failed.', 500, origin);
  }
});
