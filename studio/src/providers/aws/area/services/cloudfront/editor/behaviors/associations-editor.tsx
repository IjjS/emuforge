import type { DefaultCacheBehavior, FunctionAssociation } from '@aws-sdk/client-cloudfront';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../../components/emulator-line';
import { lambdaFunctionChoices, liveFunctionChoices, publishedVersionChoices } from '../../choices/sources';
import { FixedField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import { changeLambdaParent, counted, lambdaStartingVersion, type BehaviorDraft } from './behavior-draft';
import { BooleanField, HeldBehaviorField, ListRows } from './behavior-fields';
import { settings } from './fixed-options';
import { versionError, type BehaviorErrors } from './validation';

const VIEWER_EVENTS = ['viewer-request', 'viewer-response'] as const;
const FUNCTION_EVENTS = settings(VIEWER_EVENTS, 'as the CloudFront function event');
const LAMBDA_EVENTS = settings(
  [...VIEWER_EVENTS, 'origin-request', 'origin-response'] as const,
  'as the Lambda function event',
);

export function AssociationsEditor<T extends DefaultCacheBehavior>({
  draft,
  connection,
  errors,
  onChange,
}: {
  draft: BehaviorDraft<T>;
  connection: AreaConnection;
  errors: BehaviorErrors;
  onChange: (draft: BehaviorDraft<T>) => void;
}) {
  const { behavior, functions, lambda } = draft;
  const endpoint = connection.engineOrigin;

  return (
    <SpaceBetween size="l">
      <ListRows
        label="CloudFront function associations"
        item="CloudFront function"
        rows={functions}
        error={undefined}
        empty={(): FunctionAssociation => ({ FunctionARN: undefined, EventType: undefined })}
        onChange={(rows) =>
          onChange({
            ...draft,
            functions: rows,
            behavior: withField(
              behavior,
              'FunctionAssociations',
              rows.length
                ? { ...behavior.FunctionAssociations, ...counted(rows.map(({ value }) => value)) }
                : undefined,
            ),
          })
        }
        render={({ key, value }, index, change) => (
          <ColumnLayout columns={2}>
            <HeldBehaviorField
              label={`LIVE function ${index + 1}`}
              connection={connection}
              source={liveFunctionChoices(endpoint)}
              value={value.FunctionARN}
              error={errors[`function:${key}`]}
              onChange={(FunctionARN) => change({ ...value, FunctionARN })}
            />
            <FixedField
              label={`CloudFront function event ${index + 1}`}
              options={FUNCTION_EVENTS}
              value={value.EventType}
              error={errors[`functionEvent:${key}`]}
              onChange={(EventType) => change({ ...value, EventType })}
            />
          </ColumnLayout>
        )}
      />
      <ListRows
        label="Lambda function associations"
        item="Lambda function"
        rows={lambda}
        error={undefined}
        empty={() => ({ parent: undefined, association: { LambdaFunctionARN: undefined, EventType: undefined } })}
        onChange={(rows) =>
          onChange({
            ...draft,
            lambda: rows,
            behavior: withField(
              behavior,
              'LambdaFunctionAssociations',
              rows.length
                ? { ...behavior.LambdaFunctionAssociations, ...counted(rows.map(({ value }) => value.association)) }
                : undefined,
            ),
          })
        }
        render={({ key, value }, index, change) => {
          const { parent, association } = value;
          const starting = lambdaStartingVersion(draft, key);
          const replacement =
            starting !== undefined && parent !== undefined && association.LambdaFunctionARN === undefined
              ? versionError(parent, draft, key)
              : undefined;
          return (
            <ColumnLayout columns={2}>
              <HeldBehaviorField
                label={`Lambda function ${index + 1}`}
                connection={connection}
                source={lambdaFunctionChoices(endpoint)}
                value={parent}
                error={errors[`lambda:${key}`]}
                onChange={(next) => change(changeLambdaParent(value, next, starting))}
              />
              <HeldBehaviorField
                key={parent}
                label={`Published version ${index + 1}`}
                connection={connection}
                source={publishedVersionChoices(endpoint, parent)}
                value={association.LambdaFunctionARN}
                error={errors[`version:${key}`] ?? replacement}
                lockedBy={parent === undefined ? 'a Lambda function' : undefined}
                onChange={(LambdaFunctionARN) =>
                  change({ ...value, association: { ...association, LambdaFunctionARN } })
                }
              />
              <FixedField
                label={`Lambda function event ${index + 1}`}
                options={LAMBDA_EVENTS}
                value={association.EventType}
                error={errors[`lambdaEvent:${key}`]}
                onChange={(EventType) => change({ ...value, association: { ...association, EventType } })}
              />
              <BooleanField
                label={`Include body ${index + 1}`}
                setting="for including the request body"
                value={association.IncludeBody}
                error={undefined}
                onChange={(next) => change({ ...value, association: withField(association, 'IncludeBody', next) })}
              />
            </ColumnLayout>
          );
        }}
      />
    </SpaceBetween>
  );
}
