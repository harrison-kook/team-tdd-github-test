import { test, expect } from 'vitest';
import { triple } from './triple';

test('triple 은 세 배', () => {
  expect(triple(2)).toBe(6);
});
