import { expect } from '../../support/check';
import { type Check, refusal } from './check';
import { absent, type Data } from './direct';
import { role, key } from './choices';

export const Tags = [
  { Key: 'team', Value: 'blue' },
  { Key: 'keep', Value: 'original' },
];
const acl = { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' };
const mode = { EncryptionOption: 'SSE_S3' };
const remove = {
  'remove-cutoff': 'BytesScannedCutoffPerQuery',
  'remove-customer': 'CustomerContentEncryptionConfiguration',
  'remove-managed': 'EncryptionConfiguration',
  'remove-location': 'OutputLocation',
  'remove-owner': 'ExpectedBucketOwner',
  'remove-acl': 'AclConfiguration',
  'remove-encryption': 'EncryptionConfiguration',
};
const engineKeys: Record<string, string> = {
  coordinator: 'CoordinatorDpuSize',
  executor: 'DefaultExecutorDpuSize',
  maximum: 'MaxConcurrentDpus',
  configs: 'AdditionalConfigs',
  properties: 'SparkProperties',
  classes: 'Classifications',
};
const switches: Record<string, string> = {
  enforcement: 'EnforceWorkGroupConfiguration',
  metrics: 'PublishCloudWatchMetricsEnabled',
  payer: 'RequesterPaysEnabled',
  minimum: 'EnableMinimumEncryptionConfiguration',
};
const destinations: Record<string, string> = {
  watch: 'CloudWatchLoggingConfiguration',
  'managed-logs': 'ManagedLoggingConfiguration',
  's3-logs': 'S3LoggingConfiguration',
};

function engine(value: string) {
  return {
    CoordinatorDpuSize: 1,
    DefaultExecutorDpuSize: 1,
    MaxConcurrentDpus: value === 'old' ? 4 : 8,
    AdditionalConfigs: { setting: value },
    SparkProperties: { 'spark.setting': value },
    Classifications: [
      { Name: 'first', Properties: { one: value } },
      { Name: 'second', Properties: { two: value } },
    ],
  };
}
function grants(prefix: boolean | undefined) {
  return {
    EnableS3AccessGrants: true,
    AuthenticationType: 'DIRECTORY_IDENTITY',
    ...(prefix !== undefined && { CreateUserLevelPrefix: prefix }),
  };
}
function monitoring(w: Check, KmsKey: string, value: string) {
  return {
    CloudWatchLoggingConfiguration: {
      Enabled: true,
      LogGroup: w.name,
      LogStreamNamePrefix: value,
      LogTypes: { SPARK_DRIVER: ['STDOUT', 'STDERR'] },
    },
    ManagedLoggingConfiguration: { Enabled: true, KmsKey },
    S3LoggingConfiguration: { Enabled: true, KmsKey, LogLocation: w.location + value + '/' },
  };
}
async function versions(w: Check) {
  const list = (await w.a.listEngineVersions({}))
    .EngineVersions!.map((x) => x.SelectedEngineVersion!)
    .filter((x) => x !== 'AUTO');
  expect(list.length).toBeGreaterThan(1);
  return list;
}
async function instance(w: Check) {
  return (await w.sso.listInstances({})).Instances![0]!.InstanceArn!;
}
async function log(w: Check) {
  await w.logs.createLogGroup({ logGroupName: w.name });
  w.own(() => w.logs.deleteLogGroup({ logGroupName: w.name }));
}
async function settings(w: Check, old: boolean, KmsKey: string) {
  return {
    EnforceWorkGroupConfiguration: old,
    PublishCloudWatchMetricsEnabled: old,
    RequesterPaysEnabled: old,
    EnableMinimumEncryptionConfiguration: old,
    BytesScannedCutoffPerQuery: old ? 20000000 : 30000000,
    AdditionalConfiguration: old ? 'old' : 'new',
    ExecutionRole: await role(w, w.name + (old ? 'old' : 'new')),
    CustomerContentEncryptionConfiguration: { KmsKey },
    EngineVersion: { SelectedEngineVersion: (await versions(w))[old ? 0 : 1] },
  };
}
function blocks(w: Check, KmsKey: string, old: boolean) {
  const text = old ? 'old' : 'new';
  return {
    EngineConfiguration: engine(text),
    MonitoringConfiguration: monitoring(w, KmsKey, text),
    QueryResultsS3AccessGrantsConfiguration: grants(old),
  };
}
async function result(w: Check, KmsKey: string) {
  return {
    OutputLocation: w.location + 'new/',
    ExpectedBucketOwner: await w.account(),
    AclConfiguration: acl,
    EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey },
  };
}
export async function complete(w: Check, old: boolean) {
  await w.bucket();
  await log(w);
  const KmsKey = (await key(w)).Arn!;
  return {
    Description: 'Original',
    Tags,
    Configuration: {
      ...(await settings(w, old, KmsKey)),
      ...blocks(w, KmsKey, old),
      IdentityCenterConfiguration: { EnableIdentityCenter: true, IdentityCenterInstanceArn: await instance(w) },
      ManagedQueryResultsConfiguration: { Enabled: !old, EncryptionConfiguration: { KmsKey } },
      ResultConfiguration: await result(w, KmsKey),
    },
  };
}
// Produce one sparse create member. The same field values are used inside an update with its own enclosing names.
async function field(w: Check, part: string): Promise<Data> {
  if (part in switches) return { [switches[part]!]: true };
  if (part in destinations) return { MonitoringConfiguration: { [destinations[part]!]: { Enabled: true } } };
  if (part in engineKeys) {
    const member = engineKeys[part]!;
    return { EngineConfiguration: { [member]: (engine('new') as Data)[member] } };
  }
  if (part.startsWith('result-') || part === 'location') {
    const item: Data = {};
    if (part === 'location') item.OutputLocation = w.location + 'changed/';
    if (part === 'result-owner') item.ExpectedBucketOwner = await w.account();
    if (part === 'result-acl') item.AclConfiguration = acl;
    if (part === 'result-mode') item.EncryptionConfiguration = mode;
    if (part === 'result-key')
      item.EncryptionConfiguration = { EncryptionOption: 'SSE_KMS', KmsKey: (await key(w)).Arn };
    return { ResultConfiguration: item };
  }
  switch (part) {
    case 'cutoff':
      return { BytesScannedCutoffPerQuery: 30000000 };
    case 'engine':
      return { EngineVersion: { SelectedEngineVersion: (await versions(w))[1] } };
    case 'additional':
      return { AdditionalConfiguration: 'new' };
    case 'role':
      return { ExecutionRole: await role(w) };
    case 'customer':
      return { CustomerContentEncryptionConfiguration: { KmsKey: (await key(w)).Arn } };
    case 'managed-enabled':
      return { ManagedQueryResultsConfiguration: { Enabled: true } };
    case 'managed-keyed':
    case 'managed-key':
      return {
        ManagedQueryResultsConfiguration: {
          ...(part === 'managed-keyed' && { Enabled: true }),
          EncryptionConfiguration: { KmsKey: (await key(w)).Arn },
        },
      };
    case 'grants':
    case 'grants-prefix':
      return { QueryResultsS3AccessGrantsConfiguration: grants(part === 'grants' ? undefined : true) };
    case 'monitoring':
      return { MonitoringConfiguration: monitoring(w, (await key(w)).Arn!, 'new') };
    case 'engine-block':
      return { EngineConfiguration: engine('new') };
    case 'identity':
    case 'identity-enable':
    case 'identity-arn':
      return {
        IdentityCenterConfiguration: {
          ...(part !== 'identity-arn' && { EnableIdentityCenter: true }),
          ...(part !== 'identity-enable' && { IdentityCenterInstanceArn: await instance(w) }),
        },
      };
    default:
      throw new Error('Unknown setting ' + part);
  }
}
export async function create(w: Check, id: string) {
  const { name, e, s } = w,
    q = await w.api('group-form/requests');
  const existing = await w.group(name + 'existing', { Description: 'Existing', Tags });
  if (id === 'create-group-duplicate') {
    const before = await w.detail(existing),
      tags = await w.tags(existing),
      input = { Name: existing };
    await refusal(w.a.createWorkGroup(input), () => q.createWorkGroup(e, input, s));
    expect(await w.detail(existing)).toEqual(before);
    expect(await w.tags(existing)).toEqual(tags);
    return;
  }
  const part = id.slice(4);
  let fields: Data = {};
  if (id === 'create-group-full') fields = await complete(w, false);
  else if (id === 'create-group-output') {
    await w.bucket();
    fields = { Configuration: w.output };
  } else if (id === 'create-group-tags') fields = { Description: name, Tags };
  else if (id === 'new-tags') fields = { Tags };
  else if (id === 'new-description') fields = { Description: name };
  else if (id !== 'create-group') {
    if (part === 'monitoring') {
      await w.bucket();
      await log(w);
    }
    fields = { Configuration: await field(w, part) };
  }
  const other = await w.group(name + 'direct', fields);
  const input = { Name: name, ...fields };
  await q.createWorkGroup(e, input, s);
  w.track(name);
  w.wire('CreateWorkGroup', input);
  const raw = await w.detail(other),
    got = await w.detail();
  expect(got.Name).toBe(name);
  expect({ ...got, Name: other, CreationTime: raw.CreationTime }).toEqual(raw);
  if (fields.Configuration) expect(got.Configuration).toMatchObject(fields.Configuration);
  if (fields.Description !== undefined) expect(got.Description).toBe(fields.Description);
  const storedTags = await w.tags();
  expect(storedTags).toEqual(await w.tags(other));
  if (fields.Tags) {
    expect(storedTags).toHaveLength(fields.Tags.length);
    expect(storedTags).toEqual(expect.arrayContaining(fields.Tags));
  }
}
async function starting(w: Check, part: string): Promise<Data> {
  const c: Data = { PublishCloudWatchMetricsEnabled: false, AdditionalConfiguration: 'old' };
  if (part in switches) c[switches[part]!] = false;
  if (part === 'cutoff' || part === 'remove-cutoff') c.BytesScannedCutoffPerQuery = 20000000;
  if (part === 'engine') c.EngineVersion = { SelectedEngineVersion: (await versions(w))[0] };
  if (part === 'role') c.ExecutionRole = await role(w, w.name + 'old');
  if (part === 'customer' || part === 'remove-customer')
    c.CustomerContentEncryptionConfiguration = { KmsKey: (await key(w)).Arn };
  if ((part.startsWith('managed-') && part !== 'managed-logs') || part === 'remove-managed')
    c.ManagedQueryResultsConfiguration = { Enabled: false, EncryptionConfiguration: { KmsKey: (await key(w)).Arn } };
  if (part.startsWith('grants'))
    c.QueryResultsS3AccessGrantsConfiguration = {
      ...grants(part === 'grants' ? undefined : false),
      EnableS3AccessGrants: false,
    };
  if (part in destinations) c.MonitoringConfiguration = { [destinations[part]!]: { Enabled: false } };
  if (part === 'monitoring') {
    await w.bucket();
    await log(w);
    c.MonitoringConfiguration = monitoring(w, (await key(w)).Arn!, 'old');
  }
  if (part.startsWith('empty-') || part === 'engine-block') c.EngineConfiguration = engine('old');
  if (part in engineKeys && !['coordinator', 'executor'].includes(part)) {
    const k = engineKeys[part]!;
    c.EngineConfiguration = { [k]: (engine('old') as Data)[k] };
  }
  if (
    part.startsWith('result-') ||
    part === 'location' ||
    ['remove-owner', 'remove-location', 'remove-encryption', 'remove-acl'].includes(part)
  ) {
    await w.bucket();
    c.ResultConfiguration = {
      OutputLocation: w.location + 'old/',
      ExpectedBucketOwner: '123456789012',
      EncryptionConfiguration:
        part === 'result-mode' ? { EncryptionOption: 'SSE_KMS', KmsKey: (await key(w)).Arn } : mode,
      ...(part !== 'result-acl' && { AclConfiguration: acl }),
    };
  }
  return { Configuration: c, Tags, Description: 'Old' };
}
function removal(part: string) {
  const updates: Data = {};
  for (const [name, key] of Object.entries(remove)) {
    if (part !== name && part !== 'all') continue;
    const parent =
      name === 'remove-managed'
        ? 'ManagedQueryResultsConfigurationUpdates'
        : ['remove-cutoff', 'remove-customer'].includes(name)
          ? undefined
          : 'ResultConfigurationUpdates';
    const block = parent ? (updates[parent] ??= {}) : updates;
    block['Remove' + key] = true;
  }
  return updates;
}
async function changes(w: Check, id: string, part: string, before: Data): Promise<Data> {
  if (id === 'edit-group') return { State: 'DISABLED' };
  if (id === 'edit-missing' || part === 'description' || part === 'clear-description')
    return { Description: part === 'clear-description' ? '' : 'Updated' };
  let patch: Data;
  if (id === 'edit-remove' || part.startsWith('remove-')) patch = removal(id === 'edit-remove' ? 'all' : part);
  else if (id === 'edit-settings') patch = await settings(w, false, (await key(w)).Arn!);
  else if (id === 'edit-blocks') patch = blocks(w, (await key(w)).Arn!, false);
  else if (id === 'edit-output') patch = { ResultConfigurationUpdates: await result(w, (await key(w)).Arn!) };
  else if (part.startsWith('empty-')) {
    const block = structuredClone(before.Configuration.EngineConfiguration);
    if (part === 'empty-class-properties') block.Classifications[0].Properties = {};
    else block[engineKeys[part.slice(6)]!] = part === 'empty-classes' ? [] : {};
    patch = { EngineConfiguration: block };
  } else {
    patch = await field(w, id === 'edit-managed' ? 'managed-keyed' : part);
    for (const key of ['ResultConfiguration', 'ManagedQueryResultsConfiguration'])
      if (patch[key]) {
        patch[key + 'Updates'] = patch[key];
        delete patch[key];
      }
  }
  return { ConfigurationUpdates: patch };
}
export async function edit(w: Check, id: string) {
  const { name, e, s } = w,
    q = await w.api('group-form/requests'),
    part = id.slice(6);
  const fields: Data = id.startsWith('edit-') ? await complete(w, true) : await starting(w, part);
  if (id === 'edit-output')
    fields.Configuration.ResultConfiguration = {
      OutputLocation: w.location + 'old/',
      ExpectedBucketOwner: '123456789012',
      EncryptionConfiguration: mode,
    };
  await w.group(name, fields);
  const before = await w.detail(),
    tags = await w.tags(),
    patch = await changes(w, id, part, before);
  const input = { WorkGroup: name, ...patch };
  if (id === 'edit-missing') {
    await w.a.deleteWorkGroup({ WorkGroup: name });
    await refusal(w.a.updateWorkGroup(input), () => q.updateWorkGroup(e, input, s));
    await absent(w.detail());
    return;
  }
  const twin = await w.group(name + 'direct', fields);
  await w.a.updateWorkGroup({ ...patch, WorkGroup: twin });
  const expected = await w.detail(twin);
  await q.updateWorkGroup(e, input, s);
  w.wire('UpdateWorkGroup', input);
  const after = await w.detail();
  expect(after).toEqual({ ...expected, Name: name, CreationTime: before.CreationTime });
  expect(after).not.toEqual(before);
  expect(await w.tags()).toEqual(tags);
  const c: Data = after.Configuration!;
  const previous: Data = before.Configuration!;
  const updates = patch.ConfigurationUpdates ?? {};
  expect(after.State).toBe(patch.State ?? before.State);
  expect(after.Description).toBe(patch.Description ?? before.Description);
  for (const [member, original] of Object.entries(previous)) {
    const changes = updates[member + 'Updates'];
    if (changes && original) {
      for (const [child, prior] of Object.entries(original)) {
        if (!(child in changes) && !changes['Remove' + child]) expect(c[member]?.[child]).toEqual(prior);
      }
    } else if (!(member in updates) && !updates['Remove' + member]) expect(c[member]).toEqual(original);
  }
  for (const [member, value] of Object.entries(patch.ConfigurationUpdates ?? {})) {
    if (member.startsWith('Remove')) expect(c[member.slice(6)]).toBeUndefined();
    else if (member.endsWith('Updates')) {
      const block = c[member.slice(0, -7)];
      for (const [key, v] of Object.entries(value as Data)) {
        if (key.startsWith('Remove')) expect(block?.[key.slice(6)]).toBeUndefined();
        else expect(block[key]).toEqual(v);
      }
    } else if (member === 'EngineVersion') expect(c[member]).toMatchObject(value as Data);
    else expect(c[member]).toEqual(value);
  }
  if (part.startsWith('empty-')) {
    const prop = part === 'empty-class-properties' ? 'Classifications.0.Properties' : engineKeys[part.slice(6)]!;
    const sent = w.bodies('UpdateWorkGroup').at(-1).ConfigurationUpdates.EngineConfiguration;
    for (const block of [sent, c.EngineConfiguration]) {
      expect(block).toHaveProperty(prop);
      expect(block).toHaveProperty(prop, part === 'empty-classes' ? [] : {});
      expect(block).toStrictEqual(patch.ConfigurationUpdates.EngineConfiguration);
    }
  }
}
