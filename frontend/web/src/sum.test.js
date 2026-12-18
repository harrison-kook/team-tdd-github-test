import { test, expect } from 'vitest';
import { sum } from './sum';

test('sum 은 두 수를 더한다', () => {
  expect(sum(1, 2)).toBe(3);
});
