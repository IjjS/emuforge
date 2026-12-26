import type {
  CertificateExport,
  CertificateManagedBy,
  CertificateTransparencyLoggingPreference,
  KeyAlgorithm,
  ValidationMethod,
} from '@aws-sdk/client-acm';

import { checkTagRows, type TagRow, type TagRowsCheck } from '../../../../lib/tag-rows';
import type { Authority } from './authorities';
import type { CertificateRequest } from './request-api';

/** One requested name. Its ID ties the validation rows made for it to the field, whatever is typed there. */
export interface NameRow {
  id: string;
  text: string;
}

/** A validation row as chosen. What it stands for follows the current names: see `validationState`. */
export interface ValidationRowDraft {
  nameId: string | undefined;
  destination: string;
}

export interface RequestDraft {
  issuer: 'public' | 'private';
  authority: Authority | undefined;
  primary: string;
  alternatives: readonly NameRow[];
  validationMethod: ValidationMethod | undefined;
  validations: readonly ValidationRowDraft[];
  keyAlgorithm: KeyAlgorithm | undefined;
  managedBy: CertificateManagedBy | undefined;
  transparency: CertificateTransparencyLoggingPreference | undefined;
  exportOption: CertificateExport | undefined;
  tags: readonly TagRow[];
}

export const EMPTY_REQUEST: RequestDraft = {
  issuer: 'public',
  authority: undefined,
  primary: '',
  alternatives: [],
  validationMethod: undefined,
  validations: [],
  keyAlgorithm: undefined,
  managedBy: undefined,
  transparency: undefined,
  exportOption: undefined,
  tags: [],
};

const PRIMARY_ID = 'primary';

export interface RequestedName {
  id: string;
  name: string;
  primary: boolean;
}

/** The names to choose a validation row's from, each name once. */
export function requestedNames({ primary, alternatives }: RequestDraft): RequestedName[] {
  const names = new Map<string, RequestedName>();
  for (const { id, text } of [{ id: PRIMARY_ID, text: primary }, ...alternatives]) {
    const name = text.trim();
    if (name !== '' && !names.has(name)) names.set(name, { id, name, primary: id === PRIMARY_ID });
  }
  return [...names.values()];
}

/** Where a name can be validated: the name without its wildcard, then its parents, never a single label. */
export function validationDestinations(name: string): string[] {
  const labels = name.replace(/^\*\./, '').split('.');
  return labels
    .map((_, index) => labels.slice(index))
    .filter((suffix) => suffix.length > 1 && !suffix.includes(''))
    .map((suffix) => suffix.join('.'));
}

export interface ValidationState {
  /** The current text of the chosen name, or `''` when none is chosen or its field is blank or gone. */
  name: string;
  destinations: readonly string[];
  /** The chosen destination while the name allows it, so it comes back when the name does. */
  destination: string;
  nameError: string | undefined;
  destinationError: string | undefined;
}

export function validationState(draft: RequestDraft, row: ValidationRowDraft, tried: boolean): ValidationState {
  const text = row.nameId === PRIMARY_ID ? draft.primary : draft.alternatives.find(({ id }) => id === row.nameId)?.text;
  const name = text?.trim() ?? '';
  const destinations = validationDestinations(name);
  const destination = destinations.includes(row.destination) ? row.destination : '';
  const started = row.nameId !== undefined || row.destination !== '';

  let nameError: string | undefined;
  let destinationError: string | undefined;
  if (name === '') {
    if (row.nameId !== undefined) nameError = 'Choose a domain name. The one chosen before is no longer entered.';
    else if (tried && started) nameError = 'Choose a domain name.';
  } else if (destination === '' && (tried || row.destination !== '')) {
    destinationError =
      destinations.length === 0
        ? `${name} has no validation domain to choose. Remove this row or change the name.`
        : `Choose a validation domain for ${name}.`;
  }
  return { name, destinations, destination, nameError, destinationError };
}

export interface RequestCheck {
  primaryError: string | undefined;
  authorityError: string | undefined;
  tags: TagRowsCheck;
  /** What to send, once nothing is missing. */
  request: CertificateRequest | undefined;
}

export function checkRequest(draft: RequestDraft): RequestCheck {
  const { issuer, authority, transparency, exportOption, validationMethod, keyAlgorithm, managedBy } = draft;
  const domainName = draft.primary.trim();
  const tags = checkTagRows(draft.tags);
  const validations = draft.validations.map((row) => validationState(draft, row, true));
  const primaryError = domainName === '' ? 'Enter the primary domain name.' : undefined;
  const authorityError =
    issuer === 'private' && authority === undefined ? 'Choose a private certificate authority.' : undefined;
  const invalid =
    primaryError !== undefined ||
    authorityError !== undefined ||
    tags.firstInvalid !== undefined ||
    validations.some(({ nameError, destinationError }) => nameError !== undefined || destinationError !== undefined);

  return {
    primaryError,
    authorityError,
    tags,
    request: invalid
      ? undefined
      : {
          domainName,
          alternativeNames: draft.alternatives.map(({ text }) => text.trim()).filter((name) => name !== ''),
          validationMethod,
          validationDomains: validations
            .filter(({ name }) => name !== '')
            .map(({ name, destination }) => ({ name, destination })),
          keyAlgorithm,
          managedBy,
          issuer:
            issuer === 'private' && authority !== undefined
              ? { kind: 'private', authorityArn: authority.arn }
              : { kind: 'public', transparency, exportOption },
          tags: tags.tags,
        },
  };
}

/** What a draft holds as the form shows it, equal for two drafts that differ in nothing a developer sees. */
export function draftContent(draft: RequestDraft): string {
  return JSON.stringify({ ...draft, alternatives: draft.alternatives.map(({ text }) => text) });
}
