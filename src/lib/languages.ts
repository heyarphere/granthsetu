export interface SupportedLanguage {
  code: string;
  name: string;
  nativeName: string;
  label: string;
}

function lang(code: string, name: string, nativeName: string): SupportedLanguage {
  return {
    code,
    name,
    nativeName,
    label: nativeName && nativeName !== name ? `${name} (${nativeName})` : name,
  };
}

/**
 * Single shared allowlist of 70 supported languages (Hindi & English first,
 * followed by major Indian/South Asian languages and world languages).
 */
export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  // Primary GranthSetu defaults
  lang('hi', 'Hindi', 'हिन्दी'),
  lang('en', 'English', 'English'),

  // Indian & South Asian languages (18)
  lang('bn', 'Bengali', 'বাংলা'),
  lang('mr', 'Marathi', 'मराठी'),
  lang('te', 'Telugu', 'తెలుగు'),
  lang('ta', 'Tamil', 'தமிழ்'),
  lang('gu', 'Gujarati', 'ગુજરાતી'),
  lang('ur', 'Urdu', 'اردو'),
  lang('kn', 'Kannada', 'ಕನ್ನಡ'),
  lang('ml', 'Malayalam', 'മലയാളം'),
  lang('or', 'Odia', 'ଓଡ଼ିଆ'),
  lang('pa', 'Punjabi', 'ਪੰਜਾਬੀ'),
  lang('as', 'Assamese', 'অসমীয়া'),
  lang('mai', 'Maithili', 'मैथिली'),
  lang('sa', 'Sanskrit', 'संस्कृतम्'),
  lang('ne', 'Nepali', 'नेपाली'),
  lang('sd', 'Sindhi', 'سنڌي'),
  lang('kok', 'Konkani', 'कोंकणी'),
  lang('doi', 'Dogri', 'डोगरी'),
  lang('ks', 'Kashmiri', 'कॉशुर'),

  // World languages (50)
  lang('es', 'Spanish', 'Español'),
  lang('fr', 'French', 'Français'),
  lang('de', 'German', 'Deutsch'),
  lang('pt', 'Portuguese', 'Português'),
  lang('it', 'Italian', 'Italiano'),
  lang('ru', 'Russian', 'Русский'),
  lang('ar', 'Arabic', 'العربية'),
  lang('zh', 'Chinese (Simplified)', '简体中文'),
  lang('zh-tw', 'Chinese (Traditional)', '繁體中文'),
  lang('ja', 'Japanese', '日本語'),
  lang('ko', 'Korean', '한국어'),
  lang('tr', 'Turkish', 'Türkçe'),
  lang('vi', 'Vietnamese', 'Tiếng Việt'),
  lang('th', 'Thai', 'ไทย'),
  lang('id', 'Indonesian', 'Bahasa Indonesia'),
  lang('ms', 'Malay', 'Bahasa Melayu'),
  lang('tl', 'Filipino', 'Tagalog'),
  lang('fa', 'Persian', 'فارسی'),
  lang('he', 'Hebrew', 'עברית'),
  lang('nl', 'Dutch', 'Nederlands'),
  lang('pl', 'Polish', 'Polski'),
  lang('uk', 'Ukrainian', 'Українська'),
  lang('cs', 'Czech', 'Čeština'),
  lang('sk', 'Slovak', 'Slovenčina'),
  lang('ro', 'Romanian', 'Română'),
  lang('hu', 'Hungarian', 'Magyar'),
  lang('el', 'Greek', 'Ελληνικά'),
  lang('sv', 'Swedish', 'Svenska'),
  lang('da', 'Danish', 'Dansk'),
  lang('no', 'Norwegian', 'Norsk'),
  lang('fi', 'Finnish', 'Suomi'),
  lang('bg', 'Bulgarian', 'Български'),
  lang('hr', 'Croatian', 'Hrvatski'),
  lang('sr', 'Serbian', 'Српски'),
  lang('sl', 'Slovenian', 'Slovenščina'),
  lang('lt', 'Lithuanian', 'Lietuvių'),
  lang('lv', 'Latvian', 'Latviešu'),
  lang('et', 'Estonian', 'Eesti'),
  lang('ca', 'Catalan', 'Català'),
  lang('eu', 'Basque', 'Euskara'),
  lang('gl', 'Galician', 'Galego'),
  lang('cy', 'Welsh', 'Cymraeg'),
  lang('ga', 'Irish', 'Gaeilge'),
  lang('is', 'Icelandic', 'Íslenska'),
  lang('sq', 'Albanian', 'Shqip'),
  lang('mk', 'Macedonian', 'Македонски'),
  lang('ka', 'Georgian', 'ქართული'),
  lang('hy', 'Armenian', 'Հայերեն'),
  lang('sw', 'Swahili', 'Kiswahili'),
  lang('af', 'Afrikaans', 'Afrikaans'),
] as const;

const LANGUAGE_MAP = new Map<string, SupportedLanguage>(
  SUPPORTED_LANGUAGES.map((item) => [item.code.toLowerCase(), item]),
);

export function findLanguageByCode(code: string | null | undefined): SupportedLanguage | undefined {
  if (!code) return undefined;
  return LANGUAGE_MAP.get(code.trim().toLowerCase());
}

export function isSupportedLanguageCode(code: string | null | undefined): boolean {
  return Boolean(findLanguageByCode(code));
}

export function normalizeLanguageCode(
  raw: string | null | undefined,
  fallback = 'hi',
): string | null {
  if (!raw || raw.trim() === '') return fallback;
  const matched = findLanguageByCode(raw);
  return matched ? matched.code : null;
}

export function filterLanguages(query: string): readonly SupportedLanguage[] {
  const q = query.trim().toLowerCase();
  if (!q) return SUPPORTED_LANGUAGES;
  return SUPPORTED_LANGUAGES.filter(
    (item) =>
      item.name.toLowerCase().includes(q) ||
      item.nativeName.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q),
  );
}
