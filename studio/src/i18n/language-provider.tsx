import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import { BUNDLED_CATALOGUES } from './bundled';
import { createLanguageStore, type LanguageState, type LanguageStore } from './language';
import { LanguageContext, type Language, type LanguageName } from './language-context';
import { messagesFor } from './messages';

interface LanguageProviderProps {
  /** The page's current language; by default one resolved now from the browser and the bundled catalogues. */
  store?: LanguageStore | undefined;
  children: ReactNode;
}

/** What the hook gives for `state`: the messages of its current language, and the choice that made it current. */
function languageOf(store: LanguageStore, state: LanguageState, languages: readonly LanguageName[]): Language<string> {
  return {
    ...messagesFor<string>(store.catalogues, state.current),
    choice: state.choice,
    browser: state.browser,
    languages,
    choose: store.choose,
  };
}

/**
 * Gives Studio's own layer its current language. A change of it re-renders what reads it, in one step and on the same
 * page (R2.6, R2.7), and keeps `<html lang>` in step with it after each change (R5.1). It sets `<html lang>` only
 * after a commit, so it does not set it before the first render: the start does that, before it renders (R2.7).
 */
export function LanguageProvider({ store: given, children }: LanguageProviderProps) {
  const [store] = useState(() => given ?? createLanguageStore(BUNDLED_CATALOGUES));
  const state = useSyncExternalStore(store.subscribe, store.getState);
  // Use 'en' for a fixed order because 'und' or no locale falls back to the runtime's default locale (issue 750, E1).
  const languages = useMemo(() => {
    const collator = new Intl.Collator('en');
    return Array.from(store.catalogues.byTag.values(), ({ tag, name }) => ({ tag, name })).sort((a, b) =>
      collator.compare(a.name, b.name),
    );
  }, [store]);
  const language = useMemo(() => languageOf(store, state, languages), [store, state, languages]);
  useLayoutEffect(() => {
    document.documentElement.lang = language.tag;
  }, [language.tag]);
  return <LanguageContext value={language}>{children}</LanguageContext>;
}
