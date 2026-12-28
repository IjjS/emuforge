import type { Bucket } from '../../../components/bucket-list';

// An S3 location, for query results and for the S3 logs of a work group: a bucket from the list and a typed prefix.

export interface LocationDraft {
  bucket?: string | undefined;
  /** Everything after the slash that ends the bucket's name, exactly as typed. It counts only with a bucket. */
  prefix: string;
  /** A saved location that is no S3 URI with a bucket. It stays whole until a bucket is chosen or it is removed. */
  other?: string | undefined;
}

export function locationDraft(saved: string | undefined): LocationDraft {
  if (saved === undefined) return { prefix: '' };
  const [, bucket, prefix = ''] = /^s3:\/\/([^/]+)(?:\/([^]*))?$/.exec(saved) ?? [];
  return bucket === undefined ? { prefix: '', other: saved } : { bucket, prefix };
}

/**
 * The location to send, `undefined` for none. While the parts are the saved ones it is the saved text itself, since
 * "s3://bucket" and "s3://bucket/" have the same parts.
 */
export function locationInput(draft: LocationDraft, saved?: string): string | undefined {
  const { bucket, prefix, other } = draft;
  if (bucket === undefined) return other;
  const start = locationDraft(saved);
  return bucket === start.bucket && prefix === start.prefix ? saved : `s3://${bucket}/${prefix}`;
}

/** Whether a listed bucket is the one a location names. */
export function isLocationBucket({ name }: Pick<Bucket, 'name'>, { bucket }: LocationDraft): boolean {
  return name === bucket;
}
