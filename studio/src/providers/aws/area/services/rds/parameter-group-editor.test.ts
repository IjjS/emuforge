import { describe, expect, it } from 'vitest';

import { distinctFamilies, type GroupParameter } from './parameter-group-api';
import { applyMethodsOf, listValue, parameterChange, parameterControl } from './parameter-group-editor';

const parameter = (changes: Partial<GroupParameter> = {}): GroupParameter => ({ name: 'p', ...changes });

describe('the control of a parameter', () => {
  it.each([
    ['boolean', '0,1', { kind: 'choice', values: ['0', '1'] }],
    ['string', 'read committed,serializable', { kind: 'choice', values: ['read committed', 'serializable'] }],
    ['list', 'receipt, all, all', { kind: 'list', values: ['receipt', 'all'] }],
    ['integer', '-1-2147483647', { kind: 'text', offersEmpty: false }],
    ['integer', '-10--1', { kind: 'text', offersEmpty: false }],
    ['float', '0-1.79769e+308', { kind: 'text', offersEmpty: false }],
    ['integer', '0,1024-65535', { kind: 'text', offersEmpty: false }],
    ['string', undefined, { kind: 'text', offersEmpty: true }],
    ['list', undefined, { kind: 'text', offersEmpty: true }],
  ])('of type %s with %s', (dataType, allowedValues, control) => {
    expect(
      parameterControl(parameter({ dataType, ...(allowedValues === undefined ? {} : { allowedValues }) })),
    ).toEqual(control);
  });

  it('offers "immediate" for a dynamic parameter alone', () => {
    expect(applyMethodsOf(parameter({ applyType: 'dynamic' }))).toEqual(['immediate', 'pending-reboot']);
    expect(applyMethodsOf(parameter({ applyType: 'static' }))).toEqual(['pending-reboot']);
    expect(applyMethodsOf(parameter())).toEqual(['pending-reboot']);
  });
});

describe('the change of a parameter', () => {
  const start = parameter({ value: 'a, b', applyType: 'dynamic', applyMethod: 'pending-reboot' });

  it('keeps the text of unchanged members, and tells no member from an empty value', () => {
    expect(listValue(['a', 'b'], start)).toBe('a, b');
    expect(listValue(['b', 'a'], start)).toBe('b,a');
    expect(listValue([], start)).toBeUndefined();
  });

  it('is a whole tuple of something changed, or nothing', () => {
    expect(parameterChange(start, { value: 'a, b', method: 'pending-reboot' })).toBeUndefined();
    expect(parameterChange(start, { value: undefined, method: 'immediate' })).toBeUndefined();
    expect(parameterChange(start, { value: 'c', method: undefined })).toBeUndefined();
    expect(parameterChange(start, { value: 'a, b', method: 'immediate' })).toEqual({
      name: 'p',
      value: 'a, b',
      method: 'immediate',
    });
    expect(parameterChange(start, { value: '', method: 'pending-reboot' })).toEqual({
      name: 'p',
      value: '',
      method: 'pending-reboot',
    });
  });
});

describe('the families', () => {
  it('keep the first engine version of each', () => {
    const first = { family: 'postgres18', engine: 'postgres', version: '18.4' };
    expect(distinctFamilies([first, { family: 'postgres18', version: '18.3' }, { family: 'mysql8.0' }])).toEqual([
      first,
      { family: 'mysql8.0' },
    ]);
  });
});
