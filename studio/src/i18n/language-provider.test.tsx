// The context of the current language and its hook (requirement R2.6, R5.1), on test catalogues.

import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withDefaultLocale } from '../test/default-locale';
import { BUNDLED_CATALOGUES } from './bundled';
import { catalogueSet, parseCatalogue, type Catalogue } from './catalogue';
import { createLanguageStore, STORAGE_KEY, type LanguageEnvironment } from './language';
import { useLanguage } from './language-context';
import { LanguageProvider } from './language-provider';

const CATALOGUES = catalogueSet([
  parseCatalogue('en', { '@name': 'English', greeting: 'Hello' }),
  parseCatalogue('de', { '@name': 'Deutsch', greeting: 'Hallo' }),
]);

const BUNDLED = [...BUNDLED_CATALOGUES.byTag.values()];
const OWN_NAMES_IN_ORDER = [
  'Deutsch',
  'English',
  'Español',
  'Français',
  'Italiano',
  'Polski',
  'Português',
  'Tiếng Việt',
  'Русский',
  'ไทย',
  '한국어',
  '日本語',
];

function environment(languages: string[]): LanguageEnvironment {
  return { languages, language: languages[0] ?? '', storage: () => window.localStorage };
}

function expectLanguageNames(catalogues: readonly Catalogue[], expected: string[]) {
  const set = {
    ...catalogueSet(catalogues),
    // Keep the fixture's input order after catalogueSet has found the source catalogue.
    byTag: new Map(catalogues.map((catalogue) => [catalogue.tag, catalogue])),
  };
  const store = createLanguageStore(set, environment(['en-US']));
  function Names() {
    return (
      <ul>
        {useLanguage().languages.map(({ tag, name }) => (
          <li key={tag}>{name}</li>
        ))}
      </ul>
    );
  }
  render(
    <LanguageProvider store={store}>
      <Names />
    </LanguageProvider>,
  );
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(expected);
}

function Greeting() {
  const { t, tag, languages } = useLanguage<'greeting'>();
  return (
    <p data-tag={tag} data-languages={languages.map((language) => `${language.tag}:${language.name}`).join(' ')}>
      {t('greeting')}
    </p>
  );
}

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.lang = 'en';
});

describe('LanguageProvider', () => {
  describe.each([
    { order: 'bundled', catalogues: BUNDLED },
    { order: 'reverse bundled', catalogues: [...BUNDLED].reverse() },
  ])('language names from catalogues in $order order', ({ catalogues }) => {
    it('gives the names in menu order', () => {
      expectLanguageNames(catalogues, OWN_NAMES_IN_ORDER);
    });

    it.each(['ko-KR', 'ja-JP', 'th-TH'])('gives the same order with default locale %s', (locale) =>
      withDefaultLocale(locale, () => expectLanguageNames(catalogues, OWN_NAMES_IN_ORDER)),
    );
  });

  it('places added languages in menu order by their own names', () => {
    const catalogues = [
      parseCatalogue('ru', { '@name': 'Русский' }),
      parseCatalogue('el', { '@name': 'Ελληνικά' }),
      parseCatalogue('en', { '@name': 'English' }),
      parseCatalogue('de', { '@name': 'Deutsch' }),
      parseCatalogue('cs', { '@name': 'Čeština' }),
    ];
    expectLanguageNames(catalogues, ['Čeština', 'Deutsch', 'English', 'Ελληνικά', 'Русский']);
  });

  it("gives the current language's text and tag, and every language with its own name", () => {
    const store = createLanguageStore(CATALOGUES, environment(['de-CH']));
    render(
      <LanguageProvider store={store}>
        <Greeting />
      </LanguageProvider>,
    );
    const greeting = screen.getByText('Hallo');
    expect(greeting.dataset['tag']).toBe('de');
    expect(greeting.dataset['languages']).toBe('de:Deutsch en:English');
    expect(document.documentElement.lang).toBe('de');
  });

  it('a choice → the text and <html lang> change at once, on the same element, and the choice is stored', () => {
    const store = createLanguageStore(CATALOGUES, environment(['en-US']));
    render(
      <LanguageProvider store={store}>
        <Greeting />
      </LanguageProvider>,
    );
    const greeting = screen.getByText('Hello');
    act(() => {
      store.choose('de');
    });
    expect(greeting).toHaveTextContent('Hallo');
    expect(greeting.isConnected).toBe(true);
    expect(document.documentElement.lang).toBe('de');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('de');
  });

  it("with no store given → one resolved from the browser over Studio's bundled catalogues", () => {
    function Tag() {
      return <p>{useLanguage().tag}</p>;
    }
    document.documentElement.lang = '';
    render(
      <LanguageProvider>
        <Tag />
      </LanguageProvider>,
    );
    expect(screen.getByText('en')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('useLanguage outside a LanguageProvider → an error that says so', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Greeting />)).toThrow(/LanguageProvider/);
  });
});
