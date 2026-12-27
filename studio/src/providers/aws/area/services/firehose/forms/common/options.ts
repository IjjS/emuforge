import { CompressionFormat, ProcessorParameterName, ProcessorType } from '@aws-sdk/client-firehose';

/** One choice of a fixed set, described by what choosing it sends. */
export interface FixedOption<T extends string> {
  value: T;
  label: string;
  description: string;
}

/** The value of the choice that sends nothing. No resource, enumeration or held value is written like it. */
export const NOT_SET: FixedOption<string> = {
  value: 'firehose:not-set',
  label: 'Not set',
  description: 'Leaves this setting out of the request.',
};

const PRODUCT_NAMES = new Set(['Elasticsearch', 'Glue', 'Kinesis', 'Lambda', 'Parquet', 'Snowflake']);

/** What an empty field says: its label inside a sentence, with acronyms and product names as they are written. */
export function choosePlaceholder(label: string): string {
  const noun = label.replace(/ - optional$/, '');
  const [first = ''] = noun.split(' ');
  const ordinary = /^[A-Z][a-z]*$/.test(first) && !PRODUCT_NAMES.has(first);
  return `Choose ${ordinary ? first.toLowerCase() + noun.slice(first.length) : noun}`;
}

/** The options of an enumeration, each value under its own name. */
export function fixedOptions<T extends string>(descriptions: Readonly<Record<T, string>>): FixedOption<T>[] {
  return (Object.keys(descriptions) as T[]).map((value) => ({ value, label: value, description: descriptions[value] }));
}

export const COMPRESSION_FORMATS = fixedOptions<CompressionFormat>({
  [CompressionFormat.UNCOMPRESSED]: 'Asks for objects without compression.',
  [CompressionFormat.GZIP]: 'Asks for objects compressed with GZIP.',
  [CompressionFormat.ZIP]: 'Asks for objects compressed with ZIP.',
  [CompressionFormat.SNAPPY]: 'Asks for objects compressed with Snappy.',
  [CompressionFormat.HADOOP_SNAPPY]: 'Asks for objects compressed with Snappy in the format Hadoop reads.',
});

export const PROCESSOR_TYPES = fixedOptions<ProcessorType>({
  [ProcessorType.Lambda]: 'Asks for a Lambda function to transform the records. Takes a LambdaArn.',
  [ProcessorType.AppendDelimiterToRecord]: 'Asks for a delimiter after each record. Takes a Delimiter.',
  [ProcessorType.MetadataExtraction]:
    'Asks for values to be read from each record. Takes a MetadataExtractionQuery and a JsonParsingEngine.',
  [ProcessorType.RecordDeAggregation]: 'Asks for aggregated records to be split. Takes a SubRecordType.',
  [ProcessorType.Decompression]: 'Asks for compressed records to be decompressed. Takes a CompressionFormat.',
  [ProcessorType.CloudWatchLogProcessing]:
    'Asks for the messages of CloudWatch Logs records alone. Takes a DataMessageExtraction.',
});

export const PARAMETER_NAMES = fixedOptions<ProcessorParameterName>({
  [ProcessorParameterName.LAMBDA_ARN]: 'The function a Lambda processor calls.',
  [ProcessorParameterName.LAMBDA_NUMBER_OF_RETRIES]: 'How often a Lambda processor tries again, as in 3.',
  [ProcessorParameterName.ROLE_ARN]: 'The role a Lambda processor calls the function with.',
  [ProcessorParameterName.BUFFER_SIZE_IN_MB]: 'How many MB a Lambda processor collects for a call, as in 2.',
  [ProcessorParameterName.BUFFER_INTERVAL_IN_SECONDS]:
    'How many seconds a Lambda processor collects records for a call, as in 70.',
  [ProcessorParameterName.METADATA_EXTRACTION_QUERY]: 'The query that names each value, as in {customer:.customer}.',
  [ProcessorParameterName.JSON_PARSING_ENGINE]: 'The engine that runs the query, as in JQ-1.6.',
  [ProcessorParameterName.SUB_RECORD_TYPE]: 'What an aggregated record holds, as in JSON.',
  [ProcessorParameterName.Delimiter]: 'The text after each record. Write a line break as the two characters \\n.',
  [ProcessorParameterName.COMPRESSION_FORMAT]: 'How the records arrive compressed, as in GZIP.',
  [ProcessorParameterName.DATA_MESSAGE_EXTRACTION]: 'Whether only the log messages are kept, as in true.',
});

export type EncryptionChoice = 'none' | 'kms';

export const ENCRYPTION_CHOICES: readonly FixedOption<EncryptionChoice>[] = [
  { value: 'none', label: 'No encryption', description: 'Sends NoEncryption for the objects.' },
  { value: 'kms', label: 'KMS key', description: 'Sends the ARN of a KMS key or of one of its aliases.' },
];
