import { describe, expect, it } from 'vitest';

import { registryFaults } from '../../screens';
import { NAVIGATION, SCREENS } from './screens';

function screenAt(path: string) {
  const screen = SCREENS.find((candidate) => candidate.paths.includes(path));
  expect(screen, path).toBeDefined();
  return screen as NonNullable<typeof screen>;
}

describe("Step Functions' screens", () => {
  it("register S1 at the service route and at its own path, S2 below it, and S3 at a machine's address", () => {
    expect(SCREENS.map((screen) => screen.paths)).toEqual([
      ['/aws/states', '/aws/states/state-machines'],
      ['/aws/states/state-machines/create'],
      ['/aws/states/state-machines/machine/{arn}'],
      ['/aws/states/state-machines/machine/{arn}/edit'],
      ['/aws/states/state-machines/machine/{arn}/start'],
      ['/aws/states/executions/execution/{arn}'],
    ]);
  });

  it('title S2 "Create state machine" with the crumbs State machines > Create state machine', () => {
    const screen = screenAt('/aws/states/state-machines/create');
    expect(screen.title).toBe('Create state machine');
    expect(screen.crumbs).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'Create state machine' },
    ]);
    expect(screen.navigation).toBe(NAVIGATION);
  });

  it("title S3 by the machine's name off the ARN, with the crumbs State machines > {name}", () => {
    const screen = screenAt('/aws/states/state-machines/machine/{arn}');
    const arn = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
    const query = new URLSearchParams();
    expect(typeof screen.title === 'function' && screen.title({ arn }, query)).toBe('orders');
    expect(typeof screen.crumbs === 'function' && screen.crumbs({ arn }, query)).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders' },
    ]);
    expect(typeof screen.title === 'function' && screen.title({ arn: 'not-an-arn' }, query)).toBe('not-an-arn');
    expect(screen.navigation).toBe(NAVIGATION);
  });

  it('title S4 "Edit {name}" with the crumbs State machines > {name} > Edit, the name leading back to S3', () => {
    const screen = screenAt('/aws/states/state-machines/machine/{arn}/edit');
    const arn = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
    const query = new URLSearchParams();
    expect(typeof screen.title === 'function' && screen.title({ arn }, query)).toBe('Edit orders');
    expect(typeof screen.crumbs === 'function' && screen.crumbs({ arn }, query)).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders', href: `/aws/states/state-machines/machine/${encodeURIComponent(arn)}` },
      { text: 'Edit' },
    ]);
    expect(screen.navigation).toBe(NAVIGATION);
  });

  it('title S5 "Start execution" with the crumbs State machines > {name} > Start execution, the name leading back to S3', () => {
    const screen = screenAt('/aws/states/state-machines/machine/{arn}/start');
    const arn = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
    const query = new URLSearchParams();
    expect(screen.title).toBe('Start execution');
    expect(typeof screen.crumbs === 'function' && screen.crumbs({ arn }, query)).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders', href: `/aws/states/state-machines/machine/${encodeURIComponent(arn)}` },
      { text: 'Start execution' },
    ]);
    expect(screen.navigation).toBe(NAVIGATION);
  });

  it("title S6 by the execution's name off the ARN, with the crumbs State machines > {machine} > {name} before any read", () => {
    const screen = screenAt('/aws/states/executions/execution/{arn}');
    const machineArn = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
    const arn = 'arn:aws:states:us-east-1:000000000000:execution:orders:run-1';
    const query = new URLSearchParams();
    expect(typeof screen.title === 'function' && screen.title({ arn }, query)).toBe('run-1');
    expect(typeof screen.crumbs === 'function' && screen.crumbs({ arn }, query)).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders', href: `/aws/states/state-machines/machine/${encodeURIComponent(machineArn)}` },
      { text: 'run-1' },
    ]);
    expect(typeof screen.title === 'function' && screen.title({ arn: 'not-an-arn' }, query)).toBe('not-an-arn');
    expect(typeof screen.crumbs === 'function' && screen.crumbs({ arn: 'not-an-arn' }, query)).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'not-an-arn' },
    ]);
    expect(screen.navigation).toBe(NAVIGATION);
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
