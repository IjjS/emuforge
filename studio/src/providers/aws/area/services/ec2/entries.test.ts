import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const SERVICE = '/ec2';
const SERVICE_PATH = '/aws/ec2';
const screens = collectScreens([{ folder: 'ec2', screens: SCREENS }]);
const originalLinks = [
  { label: 'Instances', path: '/aws/ec2/instances' },
  { label: 'Volumes', path: '/aws/ec2/volumes' },
  { label: 'Security groups', path: '/aws/ec2/security-groups' },
  { label: 'Key pairs', path: '/aws/ec2/key-pairs' },
];
const addedLinks = [
  { label: 'Elastic IP addresses', path: '/aws/ec2/addresses' },
  { label: 'Images (AMIs)', path: '/aws/ec2/images' },
  { label: 'Launch templates', path: '/aws/ec2/launch-templates' },
  { label: 'Snapshots', path: '/aws/ec2/snapshots' },
];

describe("EC2's entries", () => {
  it('follows the area entry rules', () => {
    expect(entryFaults([{ folder: 'ec2', groups: ENTRIES }], screens)).toEqual([]);
  });

  it('keeps each original navigation label and address at a registered screen below the service route', () => {
    const entries = ENTRIES.flatMap((group) => group.entries);
    for (const link of originalLinks) {
      expect(entries).toContainEqual(expect.objectContaining(link));
      expect(entryHasScreen(screens, SERVICE, link.path)).toBe(true);
    }
    expect(entries.map(({ path }) => path)).not.toContain(SERVICE_PATH);
  });

  it('names the groups in model order and gives each sub-service its own entry', () => {
    expect(ENTRIES.map(({ name, subService }) => ({ name, subService }))).toEqual([
      { name: 'Amazon EC2', subService: undefined },
      {
        name: 'Elastic Load Balancing',
        subService: { name: 'Elastic Load Balancing', path: '/aws/ec2/elastic-load-balancing' },
      },
      {
        name: 'Classic Load Balancing',
        subService: { name: 'Classic Load Balancing', path: '/aws/ec2/classic-load-balancing' },
      },
      {
        name: 'EC2 Auto Scaling',
        subService: { name: 'EC2 Auto Scaling', path: '/aws/ec2/ec2-auto-scaling' },
      },
    ]);
  });

  it('lists the entries with screens in the original navigation order', () => {
    const builtLinks = ENTRIES.flatMap((group) => group.entries)
      .filter(({ path }) => entryHasScreen(screens, SERVICE, path))
      .map(({ label, path }) => ({ label, path }));
    expect(builtLinks).toEqual([...originalLinks, ...addedLinks]);
  });
});

describe("EC2's landing page and list (issue 699)", () => {
  const route = '/aws/ec2';
  const list = '/aws/ec2/instances';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Virtual machines, with their volumes, key pairs and security groups.');
  });

  it('registers no screen at its route and its list at its own path', () => {
    expect(SCREENS.filter((screen) => screen.paths.includes(route))).toEqual([]);
    const own = SCREENS.filter((screen) => screen.paths.includes(list));
    expect(own).toHaveLength(1);
    expect(own[0]?.paths).toEqual(listPaths);
  });

  it('shows the landing page at its route and the list, with its title and crumbs, at its own path', () => {
    expect(areaPage(route)).toMatchObject({ kind: 'landing', introduction: INTRODUCTION });
    for (const path of listPaths) {
      expect(areaPage(path)).toMatchObject({
        kind: 'screen',
        screen: { title: 'Instances', crumbs: [{ text: 'Instances' }] },
      });
    }
  });
});
