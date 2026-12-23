import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../../components/emulator-line';
import { bucketChoices } from '../../choices/sources';
import { BooleanField, HeldBehaviorField, ListRows, OptionSection } from '../behaviors/behavior-fields';
import { settings } from '../behaviors/fixed-options';
import { FixedField, TextField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import {
  MAX_COMMENT,
  MAX_ROOT_OBJECT,
  preserveStartingEmpty,
  withSettingsField,
  type ErrorResponseDraft,
  type SettingsDraft,
} from './settings-draft';
import type { SettingsErrors } from './validation';

const ENABLED_OPTIONS = settings(['true', 'false'] as const, "for the distribution's enabled state");
const PRICE_CLASSES = settings(
  ['PriceClass_100', 'PriceClass_200', 'PriceClass_All', 'None'] as const,
  'as the price class',
);
const HTTP_VERSIONS = settings(['http1.1', 'http2', 'http3', 'http2and3'] as const, 'as the HTTP version');
const GEO_TYPES = [
  { value: 'none', label: 'None', description: 'Sends none as the restriction type with no locations.' },
  { value: 'whitelist', label: 'Whitelist', description: 'Sends whitelist with the locations to allow.' },
  { value: 'blacklist', label: 'Blacklist', description: 'Sends blacklist with the locations to block.' },
] as const;
const BUCKET_SUFFIX = '.s3.amazonaws.com';

export interface SettingsSectionProps {
  draft: SettingsDraft;
  errors: SettingsErrors;
  onChange: (draft: SettingsDraft) => void;
}

export function GeneralSettingsEditor({ draft, errors, onChange }: SettingsSectionProps) {
  const { fields, starting } = draft;
  return (
    <Container header={<Header variant="h2">General settings</Header>}>
      <SpaceBetween size="m">
        <ColumnLayout columns={2}>
          <FormField
            label="Enabled"
            description="Choose true or false. A selection is required."
            errorText={errors.Enabled}
          >
            <Select
              options={ENABLED_OPTIONS}
              selectedOption={ENABLED_OPTIONS.find(({ value }) => value === String(fields.Enabled)) ?? null}
              placeholder="Choose enabled"
              invalid={Boolean(errors.Enabled)}
              onChange={({ detail }) =>
                onChange(withSettingsField(draft, 'Enabled', detail.selectedOption.value === 'true'))
              }
            />
          </FormField>
          <TextField
            label="Comment"
            value={fields.Comment}
            constraint={`Up to ${MAX_COMMENT} characters.`}
            error={errors.Comment}
            onChange={(value) => onChange(withSettingsField(draft, 'Comment', value))}
          />
          <TextField
            label="Default root object"
            value={fields.DefaultRootObject}
            constraint={`Up to ${MAX_ROOT_OBJECT} characters.`}
            error={errors.DefaultRootObject}
            onChange={(value) => {
              const rootObject = preserveStartingEmpty(value, starting?.DefaultRootObject);
              onChange(withSettingsField(draft, 'DefaultRootObject', rootObject));
            }}
          />
          <FixedField
            label="Price class"
            options={PRICE_CLASSES}
            value={fields.PriceClass}
            error={errors.PriceClass}
            optional={draft.starting === undefined}
            onChange={(value) => onChange(withSettingsField(draft, 'PriceClass', value))}
          />
          <FixedField
            label="HTTP version"
            options={HTTP_VERSIONS}
            value={fields.HttpVersion}
            optional
            onChange={(value) => onChange(withSettingsField(draft, 'HttpVersion', value))}
          />
          <BooleanField
            label="IPv6"
            setting="for IPv6"
            value={fields.IsIPV6Enabled}
            error={undefined}
            onChange={(value) => onChange(withSettingsField(draft, 'IsIPV6Enabled', value))}
          />
        </ColumnLayout>
        <OptionSection
          label="cache tag header"
          enabled={fields.CacheTagConfig !== undefined}
          onChange={(set) =>
            onChange(withSettingsField(draft, 'CacheTagConfig', set ? { HeaderName: undefined } : undefined))
          }
        >
          <TextField
            label="Cache tag header"
            value={fields.CacheTagConfig?.HeaderName}
            error={errors.HeaderName}
            onChange={(HeaderName) =>
              onChange(withSettingsField(draft, 'CacheTagConfig', { ...fields.CacheTagConfig, HeaderName }))
            }
          />
        </OptionSection>
      </SpaceBetween>
    </Container>
  );
}

export function GeoRestrictionsEditor({ draft, errors, onChange }: SettingsSectionProps) {
  const hasLocations = draft.geoType === 'whitelist' || draft.geoType === 'blacklist';
  return (
    <Container header={<Header variant="h2">Geo restrictions</Header>}>
      <SpaceBetween size="m">
        <FixedField
          label="Restriction type"
          options={GEO_TYPES}
          value={draft.geoType}
          optional
          onChange={(geoType) =>
            onChange({
              ...draft,
              geoType,
              locations: geoType === 'whitelist' || geoType === 'blacklist' ? draft.locations : [],
            })
          }
        />
        {hasLocations && (
          <ListRows
            label="Locations"
            item="location"
            rows={draft.locations}
            empty={() => ''}
            error={errors.Locations}
            onChange={(locations) => onChange({ ...draft, locations })}
            render={({ key, value }, index, change) => (
              <TextField
                label={`Location ${index + 1}`}
                value={value}
                error={errors.locations?.[key]}
                onChange={(location) => change(location.toUpperCase())}
              />
            )}
          />
        )}
      </SpaceBetween>
    </Container>
  );
}

export function LoggingEditor({ draft, connection, onChange }: SettingsSectionProps & { connection: AreaConnection }) {
  const logging = draft.fields.Logging;
  const starting = draft.starting?.Logging;
  const domain = logging?.Bucket;
  const bucket = domain?.endsWith(BUCKET_SUFFIX) ? domain.slice(0, -BUCKET_SUFFIX.length) : domain || undefined;
  return (
    <Container header={<Header variant="h2">Logging</Header>}>
      <OptionSection
        label="logging"
        enabled={logging !== undefined}
        onChange={(set) => onChange(withSettingsField(draft, 'Logging', set ? {} : undefined))}
      >
        {logging !== undefined && (
          <ColumnLayout columns={2}>
            <BooleanField
              label="Logging enabled"
              setting="for logging"
              value={logging.Enabled}
              error={undefined}
              onChange={(value) => onChange(withSettingsField(draft, 'Logging', withField(logging, 'Enabled', value)))}
            />
            <BooleanField
              label="Include cookies"
              setting="for including cookies in logs"
              value={logging.IncludeCookies}
              error={undefined}
              onChange={(value) =>
                onChange(withSettingsField(draft, 'Logging', withField(logging, 'IncludeCookies', value)))
              }
            />
            <HeldBehaviorField
              label="Logging bucket"
              connection={connection}
              source={bucketChoices(connection.engineOrigin)}
              value={bucket}
              error={undefined}
              optional
              onChange={(name) => {
                const bucketDomain = preserveStartingEmpty(
                  name ? `${name}${BUCKET_SUFFIX}` : undefined,
                  starting?.Bucket,
                );
                onChange(withSettingsField(draft, 'Logging', withField(logging, 'Bucket', bucketDomain)));
              }}
            />
            <TextField
              label="Logging prefix"
              value={logging.Prefix}
              onChange={(value) => {
                const prefix = preserveStartingEmpty(value, starting?.Prefix);
                onChange(withSettingsField(draft, 'Logging', withField(logging, 'Prefix', prefix)));
              }}
            />
          </ColumnLayout>
        )}
      </OptionSection>
    </Container>
  );
}

const EMPTY_ERROR: ErrorResponseDraft = { errorCode: '', path: undefined, responseCode: undefined, ttl: '' };

export function CustomErrorsEditor({ draft, errors, onChange }: SettingsSectionProps) {
  return (
    <Container header={<Header variant="h2">Custom errors</Header>}>
      <ListRows
        label="Custom error responses"
        item="custom error"
        rows={draft.customErrors}
        empty={() => EMPTY_ERROR}
        error={undefined}
        onChange={(customErrors) => onChange({ ...draft, customErrors })}
        render={({ key, value }, index, change) => {
          const rowErrors = errors.customErrors?.[key];
          return (
            <ColumnLayout columns={2}>
              <TextField
                label={`Error code ${index + 1}`}
                value={value.errorCode}
                error={rowErrors?.errorCode}
                onChange={(errorCode) => change({ ...value, errorCode })}
              />
              <TextField
                label={`Response page path ${index + 1}`}
                value={value.path}
                error={rowErrors?.path}
                onChange={(path) => change({ ...value, path: path || undefined })}
              />
              <TextField
                label={`Response code ${index + 1}`}
                value={value.responseCode}
                error={rowErrors?.responseCode}
                onChange={(responseCode) => change({ ...value, responseCode: responseCode || undefined })}
              />
              <TextField
                label={`Error caching minimum TTL ${index + 1}`}
                value={value.ttl}
                error={rowErrors?.ttl}
                onChange={(ttl) => change({ ...value, ttl })}
              />
            </ColumnLayout>
          );
        }}
      />
    </Container>
  );
}
