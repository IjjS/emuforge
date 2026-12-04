export const KINESIS_PATH = '/aws/kinesis';
export const STREAMS_PATH = `${KINESIS_PATH}/streams`;
export const CREATE_STREAM_PATH = `${STREAMS_PATH}/create`;
export const STREAM_PATH = `${STREAMS_PATH}/stream`;

export function streamPath(name: string): string {
  return `${STREAM_PATH}?${new URLSearchParams({ name }).toString()}`;
}

export function streamName(query: URLSearchParams): string {
  return query.get('name') ?? '';
}

export function isStreamName(name: string): boolean {
  return name.length >= 1 && name.length <= 128 && !/[^a-zA-Z0-9_.-]/.test(name);
}
