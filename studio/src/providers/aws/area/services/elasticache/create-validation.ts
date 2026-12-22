import { useState } from 'react';

import {
  CHOICE_OPERATIONS,
  checkParameterGroup,
  findChoice,
  isCompatibleParameterGroup,
  isMemcached,
  listVersions,
  needsClusterModeCheck,
  type EngineChoice,
  type ParameterGroupChoice,
  type VersionChoice,
} from './choice-api';
import { useChoiceCheck } from './choice-queries';
import { INITIAL_STANDALONE, type StandaloneFields } from './create-form-state';

export function useStandaloneFields(endpoint: string | undefined, active: boolean) {
  const [form, setForm] = useState(INITIAL_STANDALONE);
  const [visit, setVisit] = useState(0);
  const engine = form.engine?.Engine;
  const checkingOldVersion = form.version !== undefined && form.versionFor !== engine;

  const versionCheck = useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.engines,
    ['version', engine, form.version?.EngineVersion, visit],
    active && checkingOldVersion && engine !== undefined,
    async (at, signal) => {
      if (engine === undefined || form.version === undefined) return null;
      const found = await findChoice(
        (marker) => listVersions(at, engine, marker, signal),
        ({ EngineVersion }) => EngineVersion === form.version?.EngineVersion,
      );
      return found ?? null;
    },
  );

  if (checkingOldVersion && versionCheck.data !== undefined) {
    const version = versionCheck.data ?? undefined;
    setForm({
      ...form,
      version,
      versionFor: engine,
      parameter:
        form.parameter !== undefined &&
        isCompatibleParameterGroup(form.parameter, version?.CacheParameterGroupFamily, true)
          ? form.parameter
          : undefined,
    });
  }

  const parameter = form.parameter?.CacheParameterGroupName;
  const parameterCheck = useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.parameterMode,
    ['parameter-mode', engine, form.version?.EngineVersion, parameter, visit],
    active && !checkingOldVersion && parameter !== undefined && needsClusterModeCheck(engine),
    (at, signal) => (parameter === undefined ? Promise.resolve(false) : checkParameterGroup(at, parameter, signal)),
  );
  const modeBlocked = parameter !== undefined && needsClusterModeCheck(engine) && parameterCheck.data !== true;

  function change(fields: Partial<StandaloneFields>) {
    setForm((previous) => ({ ...previous, ...fields }));
  }

  function selectEngine(choice: EngineChoice | undefined) {
    const next = choice?.Engine;
    change({
      engine: choice,
      ...(!isMemcached(next)
        ? {
            count: '1',
            azMode: undefined,
            zones: {},
            ...(form.placement === 'per-node' ? { placement: 'automatic' as const } : {}),
          }
        : {}),
    });
    if (next !== engine) setVisit((previous) => previous + 1);
  }

  function selectVersion(version: VersionChoice | undefined) {
    change({
      version,
      versionFor: engine,
      parameter:
        form.parameter !== undefined &&
        isCompatibleParameterGroup(form.parameter, version?.CacheParameterGroupFamily, true)
          ? form.parameter
          : undefined,
    });
    setVisit((previous) => previous + 1);
  }

  function selectParameter(parameter: ParameterGroupChoice | undefined) {
    change({ parameter });
    setVisit((previous) => previous + 1);
  }

  return {
    form,
    change,
    selectEngine,
    selectVersion,
    selectParameter,
    versionCheck,
    parameterCheck,
    checkingOldVersion,
    blocked: checkingOldVersion || modeBlocked,
  };
}
