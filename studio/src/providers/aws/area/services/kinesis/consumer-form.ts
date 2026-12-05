import { MAX_TAGS, TAG_LIMIT_MESSAGE } from '../../components/tags';
import { checkTagRows, type TagRow } from '../../lib/tag-rows';
import { isConsumerName } from './paths';
import { STREAM_NAME_RULE } from './stream-form';

export const CONSUMER_NAME_RULE = STREAM_NAME_RULE;

export interface ConsumerForm {
  name: string;
  tags: readonly TagRow[];
}

export const INITIAL_CONSUMER_FORM: ConsumerForm = { name: '', tags: [] };

export function checkConsumerForm(form: ConsumerForm) {
  const nameError =
    form.name === '' ? 'Enter a consumer name.' : isConsumerName(form.name) ? undefined : CONSUMER_NAME_RULE;
  const tags = checkTagRows(form.tags, undefined, { awsPrefix: true, blankRows: true, lengths: true });
  return {
    nameError,
    tags,
    tagLimit: form.tags.length > MAX_TAGS ? TAG_LIMIT_MESSAGE : undefined,
  };
}

export function consumerFormChanged(form: ConsumerForm): boolean {
  return form.name !== INITIAL_CONSUMER_FORM.name || form.tags.length !== 0;
}

export function registerConsumerInput(streamArn: string, form: ConsumerForm) {
  return { streamArn, name: form.name, tags: form.tags };
}
