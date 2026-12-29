export interface IndianLanguageOption {
  code: string; // BCP 47 (used by Chrome Translator API)
  nllbCode: string; // Flores-200 / NLLB-200 code (used by local Transformers.js worker)
  englishName: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  /** Whether Chrome's built-in Translator API is documented to support this language natively. */
  chromeNativeExpected: boolean;
}

/**
 * Supported languages for 100% local/on-device translation.
 * Extensible: append additional Indian languages with their BCP-47 and Flores-200 codes.
 */
export const ON_DEVICE_LANGUAGES: readonly IndianLanguageOption[] = [
  { code: 'en', nllbCode: 'eng_Latn', englishName: 'English', nativeName: 'English', dir: 'ltr', chromeNativeExpected: true },
  { code: 'hi', nllbCode: 'hin_Deva', englishName: 'Hindi', nativeName: 'हिंदी', dir: 'ltr', chromeNativeExpected: true },
  { code: 'kn', nllbCode: 'kan_Knda', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ', dir: 'ltr', chromeNativeExpected: true },
  { code: 'te', nllbCode: 'tel_Telu', englishName: 'Telugu', nativeName: 'తెలుగు', dir: 'ltr', chromeNativeExpected: true },
  { code: 'ta', nllbCode: 'tam_Taml', englishName: 'Tamil', nativeName: 'தமிழ்', dir: 'ltr', chromeNativeExpected: true },
  { code: 'ml', nllbCode: 'mal_Mlym', englishName: 'Malayalam', nativeName: 'മലയാളം', dir: 'ltr', chromeNativeExpected: false },
  { code: 'mr', nllbCode: 'mar_Deva', englishName: 'Marathi', nativeName: 'मराठी', dir: 'ltr', chromeNativeExpected: true },
  { code: 'bn', nllbCode: 'ben_Beng', englishName: 'Bengali', nativeName: 'বাংলা', dir: 'ltr', chromeNativeExpected: true },
  { code: 'gu', nllbCode: 'guj_Gujr', englishName: 'Gujarati', nativeName: 'ગુજરાતી', dir: 'ltr', chromeNativeExpected: false },
  { code: 'pa', nllbCode: 'pan_Guru', englishName: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', dir: 'ltr', chromeNativeExpected: false },
  { code: 'ur', nllbCode: 'urd_Arab', englishName: 'Urdu', nativeName: 'اردو', dir: 'rtl', chromeNativeExpected: false },
] as const;

export function getLanguageByCode(code: string): IndianLanguageOption {
  return ON_DEVICE_LANGUAGES.find((l) => l.code === code) ?? ON_DEVICE_LANGUAGES[0];
}
