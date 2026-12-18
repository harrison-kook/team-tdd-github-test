import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import App from './App.jsx';

// 예시 테스트: 골격이 빌드·테스트되는지 확인한다.
test('제목을 보여 준다', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: 'verify-gh' })).toBeTruthy();
});
