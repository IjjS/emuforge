import type { AuthenticationMode } from '@aws-sdk/client-eks';

import type { AreaConnection } from '../../components/emulator-line';
import type { FlashResult } from '../../components/page-flash';
import { fillPattern } from '../../screen-paths';
import type { ClusterRecord, CreateClusterInput, UpdateClusterConfigInput } from './requests/clusters';

// What the parts of the cluster screens share: their addresses, and the props between a page and its sections.

export const EKS_PATH = '/aws/eks';
export const CLUSTERS_PATH = `${EKS_PATH}/clusters`;
export const CLUSTERS_TITLE = 'Clusters';
export const CREATE_CLUSTER_PATH = `${CLUSTERS_PATH}/create`;
export const CREATE_CLUSTER_TITLE = 'Create cluster';
export const REGISTER_CLUSTER_PATH = `${CLUSTERS_PATH}/register`;
export const REGISTER_CLUSTER_TITLE = 'Register cluster';
/** The segment `name` keeps a cluster named `create` or `register` off those routes. */
export const CLUSTER_PATH = `${CLUSTERS_PATH}/name/{name}`;
export const EDIT_CLUSTER_PATH = `${CLUSTER_PATH}/edit`;
export const EDIT_CLUSTER_TITLE = 'Edit cluster';

export function clusterPath(name: string): string {
  return fillPattern(CLUSTER_PATH, { name });
}

export function editClusterPath(name: string): string {
  return fillPattern(EDIT_CLUSTER_PATH, { name });
}

/** What the editor works on: a new cluster, or a managed one as it was read when the page opened. */
export type EditorSubject = { mode: 'create' } | { mode: 'edit'; cluster: ClusterRecord };

/**
 * One section's part of the request, holding only what it sends. The page merges fragments leaf by leaf, since
 * sections share parents such as `kubernetesNetworkConfig`, and takes every list whole.
 */
export type CreateFragment = Partial<CreateClusterInput>;
export type UpdateFragment = Partial<Omit<UpdateClusterConfigInput, 'name'>>;

/** A change the page confirms before it sends the update. */
export type ChangeConfirmation =
  { kind: 'authentication'; from: AuthenticationMode; to: AuthenticationMode } | { kind: 'customer-routed-egress' };

/** The messages of a section's invalid fields, by field. Empty when the section can be sent. */
export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

/** The logic of an editor section, without React. The page holds the draft and never looks inside it. */
export interface SectionModel<Draft, Field extends string> {
  /** The draft the page opens with: the create defaults, or the cluster's own settings. */
  initial: (subject: EditorSubject) => Draft;
  /** Whether `draft` differs from the draft the page opened with. */
  isChanged: (initial: Draft, draft: Draft) => boolean;
  errors: (subject: EditorSubject, draft: Draft) => FieldErrors<Field>;
  createFragment: (draft: Draft) => CreateFragment;
  /** Only what differs from `initial`. Empty when nothing does. */
  updateFragment: (initial: Draft, draft: Draft) => UpdateFragment;
  confirmations: (initial: Draft, draft: Draft) => readonly ChangeConfirmation[];
}

/** A section with nothing to send on an edit, or nothing to confirm, leaves those members out. */
export type CreateSectionModel<Draft, Field extends string> = Pick<
  SectionModel<Draft, Field>,
  'initial' | 'isChanged' | 'errors' | 'createFragment'
>;

export interface SectionProps<Draft, Field extends string> {
  connection: AreaConnection;
  subject: EditorSubject;
  draft: Draft;
  /** Takes an updater, so an answer that arrives late changes the current draft and not an older one. */
  onChange: (update: (current: Draft) => Draft) => void;
  /** The errors to show now: none before the first submission. */
  errors: FieldErrors<Field>;
  disabled: boolean;
}

/** What the detail page hands each of its sections. */
export interface ClusterSectionProps {
  connection: AreaConnection;
  cluster: ClusterRecord;
  /** Grows with each Refresh of the page. A section then reads its own data again. */
  refreshes: number;
  /** Reads the cluster again. */
  onRefreshCluster: () => void;
  /** Shows a result in the area's flash, which outlives the section and its dialogs. */
  onResult: (result: FlashResult) => void;
}

export interface EncryptionSectionProps extends ClusterSectionProps {
  /** Hands the ID of the submitted association to the activity section. */
  onUpdateSubmitted: (updateId: string) => void;
}

export interface ActivitySectionProps extends ClusterSectionProps {
  /** An update submitted elsewhere, selected even when the shown page of updates lacks it. */
  submittedUpdateId: string | undefined;
}
