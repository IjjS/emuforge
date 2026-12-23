import type { DefaultCacheBehavior, ForwardedValues } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedField, FixedMultiField, NumberField, TextField } from '../origins/fields';
import { withField } from '../origins/origins-draft';
import { counted, MAX_FORWARD_NAMES, type BehaviorDraft, type Row } from './behavior-draft';
import { BooleanField, ListRows, OptionSection } from './behavior-fields';
import { settings } from './fixed-options';
import { TTL_FIELDS, type BehaviorErrors } from './validation';

const METHODS = settings(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'OPTIONS', 'DELETE'] as const, 'as an HTTP method');
const COOKIES = settings(['none', 'all', 'whitelist'] as const, 'as the cookie forwarding mode');
const MINIMUM_TTL = { min: 0 };

export function MethodsEditor({
  methods,
  onChange,
}: {
  methods: DefaultCacheBehavior['AllowedMethods'];
  onChange: (methods: DefaultCacheBehavior['AllowedMethods']) => void;
}) {
  return (
    <SpaceBetween size="m">
      <OptionSection
        label="allowed methods"
        enabled={methods !== undefined}
        onChange={(enabled) => onChange(enabled ? counted([]) : undefined)}
      >
        {methods !== undefined && (
          <FixedMultiField
            label="Allowed methods"
            options={METHODS}
            values={methods.Items ?? []}
            onChange={(items) => onChange({ ...methods, ...counted(items) })}
          />
        )}
      </OptionSection>
      {methods !== undefined && (
        <OptionSection
          label="cached methods"
          enabled={methods.CachedMethods !== undefined}
          onChange={(enabled) => onChange(withField(methods, 'CachedMethods', enabled ? counted([]) : undefined))}
        >
          <FixedMultiField
            label="Cached methods"
            options={METHODS}
            values={methods.CachedMethods?.Items ?? []}
            onChange={(items) =>
              onChange({ ...methods, CachedMethods: { ...methods.CachedMethods, ...counted(items) } })
            }
          />
        </OptionSection>
      )}
    </SpaceBetween>
  );
}

export function ForwardingEditor<T extends DefaultCacheBehavior>({
  draft,
  errors,
  onChange,
}: {
  draft: BehaviorDraft<T>;
  errors: BehaviorErrors;
  onChange: (draft: BehaviorDraft<T>) => void;
}) {
  const { behavior, lists } = draft;
  const forwarded = behavior.ForwardedValues;

  function changeForwarding(next: ForwardedValues | undefined, nextLists = lists) {
    onChange({ ...draft, behavior: withField(behavior, 'ForwardedValues', next), lists: nextLists });
  }

  function names(field: 'cookies' | 'headers' | 'queryKeys', label: string, item: string) {
    return (
      <ListRows
        label={label}
        item={item}
        limit={MAX_FORWARD_NAMES}
        error={errors[field]}
        rows={lists[field]}
        empty={() => ''}
        onChange={(rows: Row<string>[]) => {
          if (forwarded === undefined) return;
          const next = rows.length ? counted(rows.map(({ value }) => value)) : undefined;
          const changed =
            field === 'cookies'
              ? {
                  ...forwarded,
                  Cookies: withField(forwarded.Cookies ?? { Forward: undefined }, 'WhitelistedNames', next),
                }
              : withField(forwarded, field === 'headers' ? 'Headers' : 'QueryStringCacheKeys', next);
          changeForwarding(changed, { ...lists, [field]: rows });
        }}
        render={(row, index, change) => (
          <TextField
            label={`${item[0]?.toUpperCase()}${item.slice(1)} ${index + 1}`}
            value={row.value}
            onChange={change}
            error={errors[`${field}:${row.key}`]}
          />
        )}
      />
    );
  }

  return (
    <SpaceBetween size="m">
      {!behavior.CachePolicyId && (
        <Box color="text-body-secondary">
          Without a cache policy, enter a Minimum TTL and configure Forwarded values. Choose a value for Forward query
          strings and a Cookie forwarding mode.
        </Box>
      )}
      <OptionSection
        label="forwarded values"
        enabled={forwarded !== undefined}
        onChange={(enabled) =>
          changeForwarding(enabled ? { Cookies: undefined, QueryString: undefined } : undefined, {
            ...lists,
            cookies: [],
            headers: [],
            queryKeys: [],
          })
        }
      >
        {forwarded !== undefined && (
          <SpaceBetween size="m">
            <BooleanField
              label="Forward query strings"
              setting="for query string forwarding"
              optional={false}
              value={forwarded.QueryString}
              error={errors.QueryString}
              onChange={(value) =>
                changeForwarding(
                  withField(
                    { ...forwarded, QueryString: value },
                    'QueryStringCacheKeys',
                    value === true ? forwarded.QueryStringCacheKeys : undefined,
                  ),
                  value === true ? lists : { ...lists, queryKeys: [] },
                )
              }
            />
            {forwarded.QueryString === true && names('queryKeys', 'Query string keys', 'query string key')}
            <FixedField
              label="Cookie forwarding"
              options={COOKIES}
              value={forwarded.Cookies?.Forward}
              error={errors.Cookies}
              onChange={(value) =>
                changeForwarding(
                  {
                    ...forwarded,
                    Cookies: withField(
                      { ...forwarded.Cookies, Forward: value },
                      'WhitelistedNames',
                      value === 'whitelist' ? forwarded.Cookies?.WhitelistedNames : undefined,
                    ),
                  },
                  value === 'whitelist' ? lists : { ...lists, cookies: [] },
                )
              }
            />
            {forwarded.Cookies?.Forward === 'whitelist' && names('cookies', 'Cookie names', 'cookie name')}
            {names('headers', 'Header names', 'header name')}
          </SpaceBetween>
        )}
      </OptionSection>
      <ColumnLayout columns={3}>
        {TTL_FIELDS.map(({ field, label }) => (
          <NumberField
            key={field}
            label={label}
            value={behavior[field]}
            limits={MINIMUM_TTL}
            error={errors[field]}
            onChange={(value) => onChange({ ...draft, behavior: withField(behavior, field, value) })}
          />
        ))}
      </ColumnLayout>
    </SpaceBetween>
  );
}
