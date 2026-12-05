// The AWS services listed in Studio's AWS area and on Home. Each service's label and crumb come from
// `area/services/<route>/service.json`, and its route comes from the folder name. A service is listed once its
// folder holds a `screens.ts`. Only the paths of those files are read, so this data does not load the area.

export interface Service {
  label: string;
  /**
   * The service's crumb in the area's breadcrumbs, its short name: the label without a leading "Amazon " or "AWS ",
   * the acronym where the route abbreviates the name (`S3`, `EC2`, `IAM`), "Systems Manager" for `ssm`.
   */
  crumb: string;
  /** The service's route inside the AWS area, `/<name>`; every path below it belongs to the service too. */
  route: string;
}

/** A service's `service.json`, by the path the file pattern gives it (`./area/services/<folder>/service.json`). */
export type ServiceFiles = Readonly<Record<string, Pick<Service, 'label' | 'crumb'>>>;

/** The folder's name of a path the file patterns give (`./area/services/<folder>/<file>`). */
function folderOf(file: string): string {
  return file.split('/').at(-2) ?? '';
}

const compareLabels = new Intl.Collator('en', { sensitivity: 'base' }).compare;

/**
 * The services whose folders have both a `service.json` in `files` and a `screens.ts` path in `screenFiles`,
 * each with its label, crumb and route, sorted by label.
 */
export function collectServices(files: ServiceFiles, screenFiles: readonly string[]): Service[] {
  const withScreens = new Set(screenFiles.map(folderOf));
  return Object.entries(files)
    .flatMap(([file, { label, crumb }]) => {
      const folder = folderOf(file);
      return withScreens.has(folder) ? [{ label, crumb, route: `/${folder}` }] : [];
    })
    .sort((a, b) => compareLabels(a.label, b.label));
}

export const SERVICES: readonly Service[] = collectServices(
  import.meta.glob<ServiceFiles[string]>('./area/services/*/service.json', { eager: true, import: 'default' }),
  // The keys alone: no loader of this pattern is kept or called, so no file of the area is loaded from here.
  Object.keys(import.meta.glob('./area/services/*/screens.ts')),
);
