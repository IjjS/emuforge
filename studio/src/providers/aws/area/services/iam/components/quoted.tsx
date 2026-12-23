import { ValueText } from '../../../components/value-text';

// A sentence of the IAM screens that quotes a name (issue 467, requirement R6): a flash, the "Role not found" sentence.

/**
 * The name as a name, the words around it as free text. Its text is `before`, the name and `after`, character for
 * character.
 */
export function Quoted({
  before,
  name,
  after,
  quote = false,
}: {
  before: string;
  name: string;
  after: string;
  quote?: boolean;
}) {
  return (
    <>
      <ValueText kind="text" value={before} />
      <ValueText kind="name" value={quote ? `“${name}”` : name} />
      <ValueText kind="text" value={after} />
    </>
  );
}
