import type { ResourceWeight, ScoringStrategyType } from '@aws-sdk/client-eks';

import type { EditorSubject, FieldErrors, SectionModel, UpdateFragment } from '../contracts';
import { changedRows, isBlank, numberOf, sameNumber, textOf, UNSET, wholeNumberError } from './values';

export interface ResourceRow {
  name: string;
  weight: string;
}

/** Every number is held as typed. An empty text sends nothing. */
export interface ControlPlaneDraft {
  eventTtl: string;
  minPort: string;
  maxPort: string;
  scoringType: typeof UNSET | ScoringStrategyType;
  resources: readonly ResourceRow[];
  podGcThreshold: string;
  autoscalerSyncPeriod: string;
}

export type ControlPlaneField =
  | 'eventTtl'
  | 'minPort'
  | 'maxPort'
  | 'podGcThreshold'
  | 'autoscalerSyncPeriod'
  | `resources.${number}.${keyof ResourceRow}`;

export const SCORING_TYPES = ['LeastAllocated', 'MostAllocated'] as const satisfies readonly ScoringStrategyType[];

export const MAX_WEIGHT = 100;
export const WEIGHT_RULE = `Weight must be at most ${String(MAX_WEIGHT)}.`;

const CREATE_START: ControlPlaneDraft = {
  eventTtl: '',
  minPort: '',
  maxPort: '',
  scoringType: UNSET,
  resources: [],
  podGcThreshold: '',
  autoscalerSyncPeriod: '',
};

function initial(subject: EditorSubject): ControlPlaneDraft {
  if (subject.mode === 'create') return CREATE_START;
  const {
    kubeApiServerConfig: api,
    kubeSchedulerConfig: scheduler,
    kubeControllerManagerConfig: manager,
  } = subject.cluster;
  const scoring = scheduler?.nodeResourcesFit?.scoringStrategy;
  return {
    eventTtl: api?.eventTtl ?? '',
    minPort: textOf(api?.serviceNodePortRange?.minPort),
    maxPort: textOf(api?.serviceNodePortRange?.maxPort),
    scoringType: scoring?.type ?? UNSET,
    resources: (scoring?.resources ?? []).map(({ name, weight }) => ({ name: name ?? '', weight: textOf(weight) })),
    podGcThreshold: textOf(manager?.podGcControllerConfig?.terminatedPodGcThreshold),
    autoscalerSyncPeriod: manager?.horizontalPodAutoscalerControllerConfig?.horizontalPodAutoscalerSyncPeriod ?? '',
  };
}

function portsChanged(start: ControlPlaneDraft, draft: ControlPlaneDraft): boolean {
  return !sameNumber(start.minPort, draft.minPort) || !sameNumber(start.maxPort, draft.maxPort);
}

function resourcesChanged(start: ControlPlaneDraft, draft: ControlPlaneDraft): boolean {
  return changedRows(start.resources, draft.resources, (a, b) => a.name === b.name && sameNumber(a.weight, b.weight));
}

function weightError(weight: string): string | undefined {
  return wholeNumberError(weight, 'weight') ?? (Number(weight) > MAX_WEIGHT ? WEIGHT_RULE : undefined);
}

/** Only a changed field is checked: a returned value is never the developer's mistake. */
function errors(subject: EditorSubject, draft: ControlPlaneDraft): FieldErrors<ControlPlaneField> {
  const start = initial(subject);
  const found: FieldErrors<ControlPlaneField> = {};
  const report = (field: ControlPlaneField, message: string | undefined) => {
    if (message !== undefined) found[field] = message;
  };

  if (draft.eventTtl !== start.eventTtl && isBlank(draft.eventTtl)) report('eventTtl', 'Enter event TTL.');
  if (portsChanged(start, draft)) {
    report('minPort', wholeNumberError(draft.minPort, 'minimum node port'));
    report('maxPort', wholeNumberError(draft.maxPort, 'maximum node port'));
  }
  if (resourcesChanged(start, draft)) {
    draft.resources.forEach(({ name, weight }, index) => {
      report(`resources.${index}.name`, isBlank(name) ? 'Enter resource name.' : undefined);
      report(`resources.${index}.weight`, weightError(weight));
    });
  }
  if (!sameNumber(draft.podGcThreshold, start.podGcThreshold)) {
    report('podGcThreshold', wholeNumberError(draft.podGcThreshold, 'terminated pod threshold'));
  }
  if (draft.autoscalerSyncPeriod !== start.autoscalerSyncPeriod && isBlank(draft.autoscalerSyncPeriod)) {
    report('autoscalerSyncPeriod', 'Enter autoscaler sync period.');
  }
  return found;
}

function weighted({ name, weight }: ResourceRow): ResourceWeight {
  return { name, weight: numberOf(weight) };
}

function changes(start: ControlPlaneDraft, draft: ControlPlaneDraft): UpdateFragment {
  const api = {
    ...(draft.eventTtl !== start.eventTtl && { eventTtl: draft.eventTtl }),
    // A port sent alone sets the other one to 0.
    ...(portsChanged(start, draft) && {
      serviceNodePortRange: { minPort: numberOf(draft.minPort), maxPort: numberOf(draft.maxPort) },
    }),
  };
  const scoringStrategy = {
    ...(draft.scoringType !== start.scoringType && draft.scoringType !== UNSET && { type: draft.scoringType }),
    ...(resourcesChanged(start, draft) && { resources: draft.resources.map(weighted) }),
  };
  const manager = {
    ...(!sameNumber(draft.podGcThreshold, start.podGcThreshold) && {
      podGcControllerConfig: { terminatedPodGcThreshold: numberOf(draft.podGcThreshold) },
    }),
    ...(draft.autoscalerSyncPeriod !== start.autoscalerSyncPeriod && {
      horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: draft.autoscalerSyncPeriod },
    }),
  };
  return {
    ...(Object.keys(api).length > 0 && { kubeApiServerConfig: api }),
    ...(Object.keys(scoringStrategy).length > 0 && {
      kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy } },
    }),
    ...(Object.keys(manager).length > 0 && { kubeControllerManagerConfig: manager }),
  };
}

export const controlPlaneModel: SectionModel<ControlPlaneDraft, ControlPlaneField> = {
  initial,
  isChanged: (start, draft) =>
    draft.eventTtl !== start.eventTtl ||
    portsChanged(start, draft) ||
    draft.scoringType !== start.scoringType ||
    resourcesChanged(start, draft) ||
    !sameNumber(draft.podGcThreshold, start.podGcThreshold) ||
    draft.autoscalerSyncPeriod !== start.autoscalerSyncPeriod,
  errors,
  createFragment: (draft) => changes(CREATE_START, draft),
  updateFragment: changes,
  confirmations: () => [],
};
