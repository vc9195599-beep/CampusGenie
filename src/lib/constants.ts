export const APP_NAME = 'CampusGenie';
export const APP_FULL_NAME = 'CampusGenie Assistance';

// Exact fallback strings required by docs/01, docs/04, and docs/07.
export const EXACT_NOT_FOUND_MESSAGE =
  "I couldn't find this information in the available documents.";

export const EXACT_OUT_OF_SCOPE_MESSAGE =
  "This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents.";

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB working limit
export const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md'] as const;

export const SUPPORTED_LANGUAGES = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'kn', label: 'Kannada' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'mr', label: 'Marathi' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
] as const;

export const STARTER_PROMPTS = [
  {
    title: 'Summarize a syllabus or note',
    prompt: 'Summarize the key topics and grading criteria from my uploaded syllabus.',
  },
  {
    title: 'Find an exam or policy rule',
    prompt: 'What is the attendance requirement mentioned in the available documents?',
  },
  {
    title: 'Compare uploaded handouts',
    prompt: 'List the important deadlines mentioned across my documents.',
  },
  {
    title: 'Plan upcoming exam revision',
    prompt: 'Help me organize a day-wise revision plan based on the topics I share.',
  },
] as const;
