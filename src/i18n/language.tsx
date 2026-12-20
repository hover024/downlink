import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { briefLanguage } from '../core/brief-language';
import { textFor } from './text';

const LanguageContext = createContext('en');

export function UiLanguage({ language, children }: { language?: string; children: ReactNode }) {
  const value = briefLanguage(language);
  useEffect(() => { document.documentElement.lang = value; }, [value]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useText() {
  return textFor(useContext(LanguageContext));
}

export function useUiLanguage() {
  return useContext(LanguageContext);
}
