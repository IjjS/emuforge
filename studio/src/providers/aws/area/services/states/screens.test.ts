import { describe, expect, it } from 'vitest';

import { registryFaults } from '../../screens';
import { NAVIGATION, SCREENS } from './screens';

function screenAt(path: string) {
  const screen = SCREENS.find((candidate) => candidate.paths.includes(path));
  expect(screen, path).toBeDefined();
  return screen as NonNullable<typeof screen>;
}

describe("Step Functions' screens", () => {
  it('register S1 at the service route and at its own path, and nothing else yet', () => {
    expect(SCREENS.map((screen) => screen.paths)).toEqual([['/aws/states', '/aws/states/state-machines']]);
  });

  it('title S1 "State machines" with the crumb "State machines"', () => {
    const screen = screenAt('/aws/states/state-machines');
    expect(screen.title).toBe('State machines');
    expect(screen.crumbs).toEqual([{ text: 'State machines' }]);
    expect(screenAt('/aws/states').crumbs).toEqual([{ text: 'State machines' }]);
  });

  it('give the navigation the header "Step Functions" leading to /aws/states, with "State machines" current', () => {
    expect(NAVIGATION.header).toEqual({ text: 'Step Functions', href: '/aws/states' });
    expect(NAVIGATION.activeHref).toBe('/aws/states/state-machines');
    expect(screenAt('/aws/states/state-machines').navigation).toBe(NAVIGATION);
    expect(screenAt('/aws/states').navigation).toBe(NAVIGATION);
  });

  it("the registry reports no fault for the folder's screens", () => {
    expect(registryFaults([{ folder: 'states', screens: SCREENS }], (folder) => folder === 'states')).toEqual([]);
  });
});
