import type { DomainDraft } from '../search/search';
import { DomainFields } from '../search/search-fields';
import type { DestinationFieldsProps } from './families';

export function ElasticsearchFields(props: DestinationFieldsProps<DomainDraft>) {
  return <DomainFields {...props} family="Elasticsearch" />;
}

export function OpenSearchFields(props: DestinationFieldsProps<DomainDraft>) {
  return <DomainFields {...props} family="Amazonopensearchservice" />;
}
