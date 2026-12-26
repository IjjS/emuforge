import { ValueText } from '../../../components/value-text';

/** What a tag change that succeeded says, the key drawn with every space it has and the ID whole on one line. */
export function ResourceTagResult({ kind, tagKey, id }: { kind: 'put' | 'delete'; tagKey: string; id: string }) {
  const key = <ValueText kind="name" value={tagKey} />;
  const resource = <ValueText kind="name" value={id} />;
  return kind === 'put' ? (
    <>
      Tag {key} saved for {resource}.
    </>
  ) : (
    <>
      Delete request for tag {key} on {resource} succeeded.
    </>
  );
}
