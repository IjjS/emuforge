import { nameFromSegment, nameSegment } from '../../components/name-segment';
import type { ScreenParams } from '../../screens';
import { STREAMS_PATH } from './entries';

export const CREATE_STREAM_PATH = `${STREAMS_PATH}/create`;
export const CREATE_STREAM_TITLE = 'Create delivery stream';
/** The segment `name` keeps a stream named `create` off the create page. */
export const STREAM_PATH = `${STREAMS_PATH}/name/{name}`;
export const EDIT_DESTINATION_PATH = `${STREAM_PATH}/edit/{destination_id}`;
export const EDIT_DESTINATION_TITLE = 'Edit destination';

// `fillPattern` would encode a segment that `nameSegment` has already encoded.

export function streamPath(name: string): string {
  return `${STREAMS_PATH}/name/${nameSegment(name)}`;
}

export function editDestinationPath(name: string, destinationId: string): string {
  return `${streamPath(name)}/edit/${nameSegment(destinationId)}`;
}

/** The exact stream name of an address of `STREAM_PATH` or `EDIT_DESTINATION_PATH`. */
export function streamNameFrom({ name = '' }: ScreenParams): string {
  return nameFromSegment(name);
}

export function destinationIdFrom({ destination_id: id = '' }: ScreenParams): string {
  return nameFromSegment(id);
}
