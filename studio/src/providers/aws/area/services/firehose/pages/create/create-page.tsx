import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { MAX_TAGS, TAG_LIMIT_MESSAGE } from '../../../../components/tags';
import { TagsField, type TagsFieldRef } from '../../../../components/tags-field';
import type { TagRow } from '../../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../../screens';
import type { EncryptionDraft } from '../../actions/encryption-draft';
import { EncryptionFields } from '../../actions/encryption-fields';
import { STREAMS_PATH } from '../../entries';
import { partOf, type Change } from '../../forms/common/contract';
import { FixedField, TextField } from '../../forms/common/controls';
import { useFields } from '../../forms/common/fields-context';
import {
  DESTINATION_FORMS,
  DESTINATION_KINDS,
  takesKind,
  type DestinationDrafts,
} from '../../forms/destination/families';
import { WriteForm } from '../../forms/destination/write-form';
import { SourceFields } from '../../forms/sources/source-fields';
import { DATABASE_DESTINATION } from '../../forms/sources/sources';
import { CREATE_STREAM_TITLE } from '../../paths';
import { useCreateStream } from '../../queries';
import type { DestinationKind } from '../../requests/readings';
import { TargetVisit } from '../edit/target-visit';
import { destinationLabel } from '../list/labels';
import { creationRequested } from '../list/outcomes';
import {
  checkTags,
  createChanged,
  createDraft,
  createErrors,
  createInput,
  destinationKind,
  NAME_GUIDANCE,
} from './draft';

const DESTINATION_DESCRIPTIONS: Readonly<Record<DestinationKind, string>> = {
  S3: 'Names an S3 bucket for the records.',
  Redshift: 'Names a Redshift cluster and a table, with an S3 bucket the records are copied from.',
  Elasticsearch: 'Names an Elasticsearch domain and an index.',
  OpenSearch: 'Names an OpenSearch Service domain and an index.',
  OpenSearchServerless: 'Names an OpenSearch Serverless collection and an index.',
  Splunk: 'Names the HTTP Event Collector of a Splunk server.',
  HttpEndpoint: 'Names an HTTPS URL that takes the records.',
  Snowflake: 'Names a Snowflake account and a table.',
  Iceberg: 'Names Apache Iceberg tables of a Glue catalog.',
};

function KindFields<Kind extends DestinationKind>({
  kind,
  start,
  drafts,
  onChange,
}: {
  kind: Kind;
  start: DestinationDrafts;
  drafts: DestinationDrafts;
  onChange: Change<DestinationDrafts>;
}) {
  const { Fields } = DESTINATION_FORMS[kind];
  return (
    <Fields path="Destination" start={start[kind]} draft={drafts[kind]} onChange={partOf(onChange, kind)} creating />
  );
}

function EncryptionSection({ draft, onChange }: { draft: EncryptionDraft; onChange: Change<EncryptionDraft> }) {
  const { connection, errors, pending, bind } = useFields();
  const keyRef = useMemo(() => {
    const register = bind('EncryptionKey');
    return (select: SelectProps.Ref | null) => register(select);
  }, [bind]);
  return (
    <EncryptionFields
      connection={connection}
      draft={draft}
      onChange={(next) => onChange(() => next)}
      optional
      keyError={errors.EncryptionKey}
      disabled={pending}
      keyRef={keyRef}
    />
  );
}

function TagsSection({ rows, onChange }: { rows: readonly TagRow[]; onChange: Change<readonly TagRow[]> }) {
  const { errors, pending, bind } = useFields();
  const field = useRef<TagsFieldRef>(null);
  const check = checkTags(rows);
  const shown = errors.Tags !== undefined;
  const { firstInvalid } = check;
  const inKey = firstInvalid !== undefined && check.errors[firstInvalid] !== undefined;
  useEffect(() => {
    if (firstInvalid === undefined) return;
    const register = bind('Tags');
    register({
      focus: () => {
        if (inKey) field.current?.focusKey(firstInvalid);
        else field.current?.focusValue(firstInvalid);
      },
    });
    return () => register(null);
  }, [bind, firstInvalid, inKey]);
  return (
    <SpaceBetween size="xs">
      <TagsField
        ref={field}
        numberRemoveButtons
        rows={rows}
        onChange={(next) => onChange(() => next)}
        errors={shown ? check.errors : undefined}
        valueErrors={shown ? check.valueErrors : undefined}
        readOnly={pending}
        maxRows={MAX_TAGS}
        maxRowsReason={TAG_LIMIT_MESSAGE}
      />
      <Box color="text-body-secondary" fontSize="body-s">
        Use up to 50 tags. Keys cannot start with aws:.
      </Box>
    </SpaceBetween>
  );
}

function NewStream({ connection }: { connection: AreaConnection }) {
  const flash = usePageFlash();
  const write = useCreateStream(connection);
  const [start] = useState(createDraft);
  const [draft, setDraft] = useState(start);
  const kind = destinationKind(draft);
  const source = draft.source.DeliveryStreamType;
  const onlyIceberg = source === 'DatabaseAsSource';

  return (
    <WriteForm
      connection={connection}
      action={CREATE_STREAM_TITLE}
      pendingText="Requesting the delivery stream"
      errors={createErrors(draft, start)}
      changed={createChanged(draft, start)}
      write={write}
      lost="The request may have been accepted. Check the list of delivery streams before you retry."
      leaveTo={STREAMS_PATH}
      onSubmit={() =>
        write.submit(createInput(draft), ({ name }, here) => {
          if (here) flash.handOver(...creationRequested(name));
        })
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Delivery stream</Header>}>
          <TextField
            path="DeliveryStreamName"
            label="Delivery stream name"
            constraint={NAME_GUIDANCE}
            value={draft.name}
            onChange={(name) => setDraft((latest) => ({ ...latest, name }))}
          />
        </Container>
        <Container header={<Header variant="h2">Source</Header>}>
          <SourceFields path="Source" start={start.source} draft={draft.source} onChange={partOf(setDraft, 'source')} />
        </Container>
        <Container header={<Header variant="h2">Destination</Header>}>
          <SpaceBetween size="l">
            <FixedField
              path="DestinationKind"
              label="Destination"
              constraint={onlyIceberg ? DATABASE_DESTINATION : undefined}
              options={DESTINATION_KINDS.filter((each) => takesKind(source, each)).map((value) => ({
                value,
                label: destinationLabel(value),
                description: DESTINATION_DESCRIPTIONS[value],
              }))}
              start={undefined}
              value={kind}
              required
              onChange={(next) => setDraft((latest) => ({ ...latest, kind: next }))}
            />
            {kind !== undefined && (
              <KindFields
                key={kind}
                kind={kind}
                start={start.destinations}
                drafts={draft.destinations}
                onChange={partOf(setDraft, 'destinations')}
              />
            )}
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Encryption</Header>}>
          <EncryptionSection draft={draft.encryption} onChange={partOf(setDraft, 'encryption')} />
        </Container>
        <TagsSection rows={draft.tags} onChange={partOf(setDraft, 'tags')} />
      </SpaceBetween>
    </WriteForm>
  );
}

export function CreateStreamPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('delivery streams');
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{CREATE_STREAM_TITLE}</Header>
      <TargetVisit connection={connection} subject="">
        <NewStream connection={connection} />
      </TargetVisit>
    </SpaceBetween>
  );
}
