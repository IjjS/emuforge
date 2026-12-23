import ColumnLayout from '@cloudscape-design/components/column-layout';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../components/emulator-line';
import { appSyncLambdaChoices, appSyncPoolChoices } from './choices';
import { FixedField, TextField, type FieldState } from './controls';
import { changeProviderMode, optionalText, type ProviderDraft } from './draft';
import { poolRegion } from './fields-api';
import { HeldChoice } from './held-choice';
import { MODES, POOL_ACTIONS } from './options';
import { LAMBDA_TTL, OPENID_TTL } from './validation';

interface ProviderEditorProps {
  path: string;
  primary: boolean;
  value: ProviderDraft;
  starting: ProviderDraft | undefined;
  onChange: (value: ProviderDraft) => void;
  state: FieldState;
  connection: AreaConnection;
}

export function ProviderEditor({ path, primary, value, starting, onChange, state, connection }: ProviderEditorProps) {
  const { authenticationType } = value;
  const field = (member: keyof ProviderDraft) => `${path}.${member}`;
  const patch = (changes: Partial<ProviderDraft>) => onChange({ ...value, ...changes });
  const start = starting?.authenticationType === authenticationType ? starting : undefined;

  return (
    <SpaceBetween size="m">
      <FixedField
        path={field('authenticationType')}
        label={primary ? 'Primary authentication mode' : 'Authentication mode'}
        options={MODES}
        state={state}
        value={authenticationType}
        onChange={(mode) => {
          if (mode !== undefined && mode !== authenticationType) onChange(changeProviderMode(mode, starting));
        }}
      />
      {authenticationType === 'AMAZON_COGNITO_USER_POOLS' && (
        <SpaceBetween size="m">
          <HeldChoice
            label="User pool"
            things="user pools"
            connection={connection}
            source={appSyncPoolChoices(connection.engineOrigin)}
            selectRef={state.bind(field('userPoolId'))}
            disabled={state.disabled}
            pending={state.pending}
            error={state.errors[field('userPoolId')]}
            value={value.userPoolId}
            starting={start?.userPoolId}
            onChange={(id) =>
              patch({
                userPoolId: id,
                awsRegion: id === start?.userPoolId ? start?.awsRegion : id === undefined ? undefined : poolRegion(id),
              })
            }
          />
          {primary && (
            <FixedField
              path={field('defaultAction')}
              label="Default action"
              options={POOL_ACTIONS}
              state={state}
              value={value.defaultAction}
              onChange={(defaultAction) => patch({ defaultAction })}
            />
          )}
          <TextField
            path={field('appIdClientRegex')}
            label="App client ID regex"
            state={state}
            value={value.appIdClientRegex}
            onChange={(text) => patch({ appIdClientRegex: optionalText(text, start?.appIdClientRegex) })}
          />
        </SpaceBetween>
      )}
      {authenticationType === 'OPENID_CONNECT' && (
        <SpaceBetween size="m">
          <TextField
            path={field('issuer')}
            label="Issuer"
            state={state}
            value={value.issuer}
            onChange={(issuer) => patch({ issuer })}
          />
          <TextField
            path={field('clientId')}
            label="Client ID"
            state={state}
            value={value.clientId}
            onChange={(text) => patch({ clientId: optionalText(text, start?.clientId) })}
          />
          <ColumnLayout columns={2}>
            <TextField
              path={field('iatTTL')}
              label="Issued-at TTL"
              state={state}
              value={value.iatTTL}
              onChange={(text) => patch({ iatTTL: optionalText(text, undefined) })}
              constraint={OPENID_TTL}
              numeric
            />
            <TextField
              path={field('authTTL')}
              label="Authentication TTL"
              state={state}
              value={value.authTTL}
              onChange={(text) => patch({ authTTL: optionalText(text, undefined) })}
              constraint={OPENID_TTL}
              numeric
            />
          </ColumnLayout>
        </SpaceBetween>
      )}
      {authenticationType === 'AWS_LAMBDA' && (
        <SpaceBetween size="m">
          <HeldChoice
            label="Lambda authorizer"
            things="functions"
            connection={connection}
            source={appSyncLambdaChoices(connection.engineOrigin)}
            selectRef={state.bind(field('authorizerUri'))}
            disabled={state.disabled}
            pending={state.pending}
            error={state.errors[field('authorizerUri')]}
            value={value.authorizerUri}
            starting={start?.authorizerUri}
            onChange={(authorizerUri) => patch({ authorizerUri })}
          />
          <TextField
            path={field('identityValidationExpression')}
            label="Identity validation expression"
            state={state}
            value={value.identityValidationExpression}
            onChange={(text) =>
              patch({ identityValidationExpression: optionalText(text, start?.identityValidationExpression) })
            }
          />
          <TextField
            path={field('authorizerResultTtlInSeconds')}
            label="Authorizer result TTL"
            state={state}
            value={value.authorizerResultTtlInSeconds}
            onChange={(text) => patch({ authorizerResultTtlInSeconds: optionalText(text, undefined) })}
            constraint={LAMBDA_TTL}
            numeric
          />
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}
