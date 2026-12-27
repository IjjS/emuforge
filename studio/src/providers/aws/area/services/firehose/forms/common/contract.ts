// How a group of a Firehose form is built, here and in the source and destination forms beside this folder.
//
// Held    What the stream returned for the group, in the SDK's own shape; `undefined` on create, and on an edit
//         where the stream returned no such group.
// Draft   What the group's fields hold. `<group>Draft(held)` makes the first one. A text and a number are the text
//         typed. A choice is the value sent, or `undefined` while nothing is chosen. A choice that follows another
//         one is a `Dependent` (dependent.ts).
// Start   The draft the form opened with, kept unchanged beside the current one. A field reads its own start from it,
//         so a value the choices lack stays selected and can be told from one the developer picked.
// Fields  `<Group>Fields` takes `GroupProps`: its `path`, `start`, `draft` and `onChange`. Everything else of the form
//         (the connection, the errors, whether a save is pending) comes from the `FormFields` around it.
// Change  `onChange` takes an update of the latest draft, never a finished draft: a check of a dependent choice may
//         answer while another field changes. Hand a nested group `partOf(onChange, 'Member')`.
// Errors  `<group>Errors(draft, start)` gives the messages by path, in the order of the fields. A member still at its
//         start is not judged, so a stored value never blocks an unrelated change. Nest them with `under(path, …)` and
//         give the whole set to `FormFields`; an empty set may be submitted.
// Send    `<group>Input(draft, held)` is the whole group as the API takes it, `undefined` when nothing is set. Members
//         that did not change are the held ones as they came, blank, false and zero included. On create send it. On an
//         edit send `changed(input, held)`: `undefined` when nothing differs, else the group with its siblings, since
//         the emulator replaces a group as a whole. An S3 destination is the exception (s3.ts): the emulator merges
//         it, so `s3Update` holds only the members that differ.
//
// const [start] = useState(() => retryDraft(held));
// const [draft, setDraft] = useState(start);
// <FormFields connection={connection} errors={errors} attempt={attempt} pending={pending}>
//   <RetryFields path="RetryOptions" start={start} draft={draft} onChange={setDraft} />
// </FormFields>

/** Applies an update to the latest draft. A `useState` setter of the draft is one. */
export type Change<Draft> = (update: (draft: Draft) => Draft) => void;

export interface GroupProps<Draft> {
  /** Where the group stands in the form, as its errors name it. */
  path: string;
  start: Draft;
  draft: Draft;
  onChange: Change<Draft>;
}

/** The change of one member of a draft. */
export function partOf<Draft, Key extends keyof Draft>(onChange: Change<Draft>, key: Key): Change<Draft[Key]> {
  return (update) => onChange((draft) => ({ ...draft, [key]: update(draft[key]) }));
}

/** The message of each failing field by its path, in the order of the fields. */
export type FieldErrors = Readonly<Record<string, string>>;

/** The errors that are there: `undefined` stands for a member that passes. */
export function errorsOf(messages: Readonly<Record<string, string | undefined>>): FieldErrors {
  return Object.fromEntries(
    Object.entries(messages).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

/** A nested group's errors as its parent names them. */
export function under(path: string, errors: FieldErrors): FieldErrors {
  return Object.fromEntries(Object.entries(errors).map(([key, message]) => [`${path}.${key}`, message]));
}

/** A held group with the members of its draft in place of its own; one that is `undefined` is left out. */
export function groupInput<Held extends object>(held: Held | undefined, members: Partial<Held>): Held | undefined {
  const entries = Object.entries({ ...held, ...members }).filter(([, value]) => value !== undefined);
  return held === undefined && entries.length === 0 ? undefined : (Object.fromEntries(entries) as Held);
}

/** Whether two values are sent alike. An absent member and an `undefined` one are the same. */
export function same(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== 'object' || typeof other !== 'object' || one === null || other === null) return false;
  if (one instanceof Date || other instanceof Date) {
    return one instanceof Date && other instanceof Date && one.getTime() === other.getTime();
  }
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  if (Array.isArray(one) && Array.isArray(other) && one.length !== other.length) return false;
  const [left, right] = [one as Record<string, unknown>, other as Record<string, unknown>];
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => same(left[key], right[key]));
}

/** What an edit sends for a member: nothing when it is as the stream holds it. */
export function changed<T>(next: T | undefined, held: T | undefined): T | undefined {
  return same(next, held) ? undefined : next;
}

/** A text as it is sent: left out while the stream holds none, an explicit empty text once a held one is cleared. */
export function textInput(text: string, held: string | undefined): string | undefined {
  return text === '' && held === undefined ? undefined : text;
}

/** The number a field holds. A fraction or a word stays one, so it is a change until it is corrected. */
export function numberInput(text: string): number | undefined {
  return text.trim() === '' ? undefined : Number(text);
}

export function numberText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

export interface NumberLimits {
  min: number;
  max: number;
  /** "MB", "seconds": what the number counts. */
  unit: string;
  /** The field cannot be left empty even where the stream holds no value. */
  required?: boolean;
}

export function numberGuidance({ min, max, unit }: NumberLimits): string {
  return `${String(min)}–${String(max)} ${unit}.`;
}

/** Why the number cannot be sent. A held number cannot be emptied: leaving it out would not remove it. */
export function numberError(text: string, start: string, limits: NumberLimits): string | undefined {
  const value = numberInput(text);
  if (value === undefined) {
    return start !== '' || limits.required === true
      ? `Enter a whole number from ${String(limits.min)} to ${String(limits.max)}.`
      : undefined;
  }
  if (value === numberInput(start)) return undefined;
  if (!/^\d+$/.test(text.trim())) return 'Enter a whole number.';
  return value < limits.min || value > limits.max
    ? `Enter a whole number from ${String(limits.min)} to ${String(limits.max)}.`
    : undefined;
}
