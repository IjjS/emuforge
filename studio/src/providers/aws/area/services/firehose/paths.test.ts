import { expect, it } from 'vitest';

import { matchesPattern, patternFault, patternParams } from '../../screen-paths';
import {
  CREATE_STREAM_PATH,
  destinationIdFrom,
  EDIT_DESTINATION_PATH,
  editDestinationPath,
  STREAM_PATH,
  streamNameFrom,
  streamPath,
} from './paths';

const ID = 'destinationId-000000000001';

/** The path a browser keeps once it has resolved an address. */
const resolved = (path: string) => new URL(path, 'http://127.0.0.1').pathname;

it('writes well formed patterns', () => {
  for (const pattern of [CREATE_STREAM_PATH, STREAM_PATH, EDIT_DESTINATION_PATH]) {
    expect(patternFault(pattern)).toBeUndefined();
  }
});

it.each(['orders', 'create', 'edit', 'name', '.', '..', '...', 'a.b_c-D', 'x'.repeat(64)])(
  'leads to the stream named %j and back from its address',
  (name) => {
    const detail = resolved(streamPath(name));
    expect(matchesPattern(STREAM_PATH, detail)).toBe(true);
    expect(streamNameFrom(patternParams(STREAM_PATH, detail) ?? {})).toBe(name);

    const edit = resolved(editDestinationPath(name, ID));
    const params = patternParams(EDIT_DESTINATION_PATH, edit) ?? {};
    expect(matchesPattern(EDIT_DESTINATION_PATH, edit)).toBe(true);
    expect(streamNameFrom(params)).toBe(name);
    expect(destinationIdFrom(params)).toBe(ID);

    expect(matchesPattern(CREATE_STREAM_PATH, detail)).toBe(false);
  },
);

it('keeps the create page apart from a stream named create', () => {
  expect(streamPath('create')).toBe('/aws/firehose/delivery-streams/name/create');
  expect(CREATE_STREAM_PATH).toBe('/aws/firehose/delivery-streams/create');
});
