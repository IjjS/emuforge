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

export const CONSUMER_PATH = `${STREAM_PATH}/consumer`;
export const REGISTER_CONSUMER_PATH = `${STREAM_PATH}/register-consumer`;

export function consumerPath(stream: string, name: string): string {
  return `${CONSUMER_PATH}?${new URLSearchParams({ stream, name }).toString()}`;
}

export function registerConsumerPath(stream: string): string {
  return `${REGISTER_CONSUMER_PATH}?${new URLSearchParams({ stream }).toString()}`;
}

export function consumerAddress(query: URLSearchParams): { stream: string; name: string } {
  return { stream: query.get('stream') ?? '', name: query.get('name') ?? '' };
}

export const isConsumerName = isStreamName;
