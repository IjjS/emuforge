import { errorsOf, type FieldErrors } from '../common/contract';

// The rows of a list or a map a developer types: timestamp formats, column names, column and key pairs.

/** One row: a text per member, with the identity it keeps on the page. */
export interface Row<Member extends string> {
  id: string;
  texts: Readonly<Record<Member, string>>;
  /** The texts the stream returned; absent for an added row. */
  start?: Readonly<Record<Member, string>>;
}

export function heldRow<Member extends string>(index: number, texts: Record<Member, string>): Row<Member> {
  return { id: `held-${String(index)}`, texts, start: texts };
}

let added = 0;

export function newRow<Member extends string>(members: readonly Member[]): Row<Member> {
  const texts = Object.fromEntries(members.map((member) => [member, ''])) as Record<Member, string>;
  return { id: `added-${String((added += 1))}`, texts };
}

const MAX_TEXT = 1024;

export interface TextRule {
  /** What an empty text is told: "Enter a column name." */
  missing: string;
  /** The API refuses a space anywhere in the text; elsewhere only a text of spaces alone. */
  spaces: boolean;
}

function textError(text: string, start: string | undefined, { missing, spaces }: TextRule): string | undefined {
  if (text === start) return undefined;
  if (text.trim() === '') return missing;
  if (!spaces && /\s/.test(text)) return 'Remove the spaces.';
  return text.length > MAX_TEXT ? `Use up to ${String(MAX_TEXT)} characters.` : undefined;
}

/** The errors by row and member. With `unique`, no two rows hold the same text of that member. */
export function rowErrors<Member extends string>(
  rows: readonly Row<Member>[],
  rules: Readonly<Record<Member, TextRule>>,
  unique?: { member: NoInfer<Member>; message: string },
): FieldErrors {
  const members = Object.keys(rules) as Member[];
  return errorsOf(
    Object.fromEntries(
      rows.flatMap(({ texts, start }, index) =>
        members.map((member) => {
          const repeated =
            unique?.member === member && rows.slice(0, index).some((row) => row.texts[member] === texts[member]);
          const error = textError(texts[member], start?.[member], rules[member]);
          return [`${String(index)}.${member}`, error ?? (repeated ? unique.message : undefined)];
        }),
      ),
    ),
  );
}

/** The rows as they are sent: left out while there is none and the stream returned no list either. */
export function rowsInput<Member extends string, Sent>(
  rows: readonly Row<Member>[],
  held: Sent | undefined,
  send: (rows: readonly Readonly<Record<Member, string>>[]) => Sent,
): Sent | undefined {
  return rows.length === 0 && held === undefined ? undefined : send(rows.map(({ texts }) => texts));
}
