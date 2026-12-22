import { useState } from 'react';

import type { CacheCluster } from './api';
import {
  CHOICE_OPERATIONS,
  findChoice,
  isCompatibleParameterGroup,
  listParameterGroups,
  listVersions,
  matchListedVersion,
  type EngineChoice,
  type ParameterGroupChoice,
  type VersionChoice,
} from './choice-api';
import { useChoiceCheck } from './choice-queries';

async function readCurrentVersion(endpoint: string, engine: string, value: string, signal: AbortSignal) {
  const versions: VersionChoice[] = [];
  let marker: string | undefined;
  do {
    const page = await listVersions(endpoint, engine, marker, signal);
    const exact = page.items.find(({ EngineVersion }) => EngineVersion === value);
    if (exact !== undefined) return exact;
    versions.push(...page.items);
    marker = page.next;
  } while (marker !== undefined);
  return matchListedVersion(value, versions) ?? null;
}

interface EngineSettings {
  engine: EngineChoice | undefined;
  version: VersionChoice | undefined;
  versionEngine: string | undefined;
  group: ParameterGroupChoice | undefined;
  groupScope: string;
  groupCleared: boolean;
  visit: number;
}

const groupScope = (engine: string | undefined, family: string | undefined) => JSON.stringify([engine, family]);

export function useModifyEngine(endpoint: string | undefined, cluster: CacheCluster) {
  const [start] = useState(() => ({
    engine: cluster.Engine ? { Engine: cluster.Engine } : undefined,
    version: cluster.EngineVersion ? { EngineVersion: cluster.EngineVersion } : undefined,
    group: cluster.CacheParameterGroup?.CacheParameterGroupName
      ? { CacheParameterGroupName: cluster.CacheParameterGroup.CacheParameterGroupName }
      : undefined,
  }));

  const [form, setForm] = useState<EngineSettings>({
    ...start,
    versionEngine: cluster.Engine,
    groupScope: '',
    groupCleared: false,
    visit: 0,
  });
  const current = useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.engines,
    ['current-version', cluster.Engine, cluster.EngineVersion],
    cluster.Engine !== undefined && cluster.EngineVersion !== undefined,
    (at, signal) =>
      cluster.Engine === undefined || cluster.EngineVersion === undefined
        ? Promise.resolve(null)
        : readCurrentVersion(at, cluster.Engine, cluster.EngineVersion, signal),
  );
  const startVersion: VersionChoice | undefined = current.data ?? start.version;
  const startFamily = current.data?.CacheParameterGroupFamily;
  const engine = form.engine?.Engine;
  const engineChanged = engine !== cluster.Engine;
  const version = form.version === start.version ? startVersion : form.version;
  const checkingVersion = form.versionEngine !== engine && version !== undefined;
  const versionCheck = useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.engines,
    ['modify-version', engine, version?.EngineVersion, form.visit],
    checkingVersion && engine !== undefined && (!current.checking || form.version !== start.version),
    async (at, signal) =>
      engine === undefined
        ? null
        : ((await findChoice(
            (marker) => listVersions(at, engine, marker, signal),
            (row) => row.EngineVersion === version?.EngineVersion,
          )) ?? null),
  );

  const family = checkingVersion ? undefined : version?.CacheParameterGroupFamily;
  const atStartFamily = !engineChanged && (form.version === start.version || family === startFamily);
  const scope = groupScope(engine, family);
  const checkingGroup =
    !checkingVersion &&
    family !== undefined &&
    form.group !== undefined &&
    (form.groupScope !== '' || !atStartFamily) &&
    form.groupScope !== scope;
  const groupCheck = useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.parameters,
    ['modify-group', engine, family, form.group?.CacheParameterGroupName, form.visit],
    checkingGroup,
    async (at, signal) =>
      (await findChoice(
        (marker) => listParameterGroups(at, marker, signal),
        (row) =>
          row.CacheParameterGroupName === form.group?.CacheParameterGroupName &&
          isCompatibleParameterGroup(row, family, false),
      )) ?? null,
  );

  if (checkingVersion && versionCheck.data !== undefined) {
    setForm({
      ...form,
      version: versionCheck.data ?? (!engineChanged ? start.version : undefined),
      versionEngine: engine,
    });
  } else if (checkingGroup && groupCheck.data !== undefined) {
    setForm({
      ...form,
      group: groupCheck.data ?? (atStartFamily ? start.group : undefined),
      groupScope: scope,
      groupCleared: groupCheck.data === null && !atStartFamily,
    });
  } else if (
    !checkingVersion &&
    atStartFamily &&
    form.group === undefined &&
    (start.group !== undefined || form.groupCleared)
  ) {
    setForm({ ...form, group: start.group, groupScope: scope, groupCleared: false });
  }

  function selectEngine(next: EngineChoice | undefined) {
    const nextEngine = next?.Engine;
    if (nextEngine === engine) return;
    const restore = nextEngine === cluster.Engine && form.version === undefined;
    setForm({
      ...form,
      engine: next,
      version: restore ? start.version : form.version,
      versionEngine: restore || form.version === undefined ? nextEngine : form.versionEngine,
      visit: form.visit + 1,
    });
  }

  function selectVersion(next: VersionChoice | undefined) {
    setForm({ ...form, version: next, versionEngine: engine, visit: form.visit + 1 });
  }

  function selectGroup(group: ParameterGroupChoice | undefined) {
    setForm({ ...form, group, groupScope: scope, groupCleared: false });
  }

  const versionChanged =
    !engineChanged &&
    form.version !== start.version &&
    version?.EngineVersion !== startVersion?.EngineVersion &&
    version?.EngineVersion !== cluster.EngineVersion;
  const versionError =
    engineChanged && version === undefined
      ? `Choose an engine version for ${engine ?? 'the selected engine'}.`
      : undefined;
  const groupError =
    (engineChanged || form.groupCleared || (versionChanged && !atStartFamily && start.group !== undefined)) &&
    family !== undefined &&
    form.group === undefined
      ? `Choose a parameter group for ${family}.`
      : undefined;

  return {
    ...form,
    start,
    startVersion,
    version,
    family,
    engineChanged,
    current,
    versionCheck,
    groupCheck,
    checkingVersion,
    checkingGroup,
    versionError,
    groupError,
    blocked:
      checkingVersion ||
      checkingGroup ||
      versionError !== undefined ||
      groupError !== undefined ||
      ((engineChanged || versionChanged) && current.checking) ||
      (engineChanged && (family === undefined || form.group === undefined)),
    selectEngine,
    selectVersion,
    selectGroup,
  };
}
