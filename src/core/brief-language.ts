export type BriefLanguage = 'en' | 'ru' | 'pl' | 'uk' | 'de' | 'es' | 'fr';

export function briefLanguage(language?: string): BriefLanguage {
  const base = language?.toLowerCase().split('-')[0];
  switch (base) {
    case 'ru': case 'pl': case 'uk': case 'de': case 'es': case 'fr': return base;
    default: return 'en';
  }
}
