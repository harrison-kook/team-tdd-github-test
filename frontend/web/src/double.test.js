import { test, expect } from 'vitest';
import { double } from './double';

test('double 은 두 배', () => {
  expect(double(4)).toBe(8);
});
