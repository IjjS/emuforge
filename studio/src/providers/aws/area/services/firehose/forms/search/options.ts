import {
  DefaultDocumentIdFormat,
  ElasticsearchIndexRotationPeriod,
  ElasticsearchS3BackupMode,
  RedshiftS3BackupMode,
} from '@aws-sdk/client-firehose';

import { fixedOptions } from '../common/options';

export const INDEX_ROTATION_PERIODS = fixedOptions<ElasticsearchIndexRotationPeriod>({
  [ElasticsearchIndexRotationPeriod.NoRotation]: 'Asks for one index, under the index name alone.',
  [ElasticsearchIndexRotationPeriod.OneHour]: 'Asks for a new index every hour.',
  [ElasticsearchIndexRotationPeriod.OneDay]: 'Asks for a new index every day.',
  [ElasticsearchIndexRotationPeriod.OneWeek]: 'Asks for a new index every week.',
  [ElasticsearchIndexRotationPeriod.OneMonth]: 'Asks for a new index every month.',
});

export const DOCUMENT_ID_FORMATS = fixedOptions<DefaultDocumentIdFormat>({
  [DefaultDocumentIdFormat.FIREHOSE_DEFAULT]: 'Asks Firehose to give each document an ID.',
  [DefaultDocumentIdFormat.NO_DOCUMENT_ID]: 'Asks for documents without an ID, which leaves it to the search engine.',
});

export const SEARCH_BACKUP_MODES = fixedOptions<ElasticsearchS3BackupMode>({
  [ElasticsearchS3BackupMode.FailedDocumentsOnly]: 'Asks for the documents that could not be indexed.',
  [ElasticsearchS3BackupMode.AllDocuments]: 'Asks for every document, indexed or not.',
});

export const REDSHIFT_BACKUP_MODES = fixedOptions<RedshiftS3BackupMode>({
  [RedshiftS3BackupMode.Disabled]: 'Sends S3 backup as off.',
  [RedshiftS3BackupMode.Enabled]: 'Sends S3 backup as on, with the location chosen here.',
});
