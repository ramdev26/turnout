import { describe, expect, it } from 'vitest';
import { safeStudentFormUrl } from '../src/utils/studentForm';

describe('safeStudentFormUrl', () => {
  it('accepts https form links and trims them', () => {
    expect(safeStudentFormUrl('  https://forms.gle/example  ')).toBe('https://forms.gle/example');
    expect(safeStudentFormUrl('https://docs.google.com/forms/d/e/example/viewform?usp=sf_link')).toBe(
      'https://docs.google.com/forms/d/e/example/viewform?usp=sf_link'
    );
  });

  it.each([
    '',
    undefined,
    null,
    42,
    'forms.gle/example',
    'http://forms.gle/example',
    'javascript:alert(1)',
    'data:text/html,hi',
    '//forms.gle/example',
    'https://',
    'https://localhost/form',
    'https://user:pw@forms.gle/example',
    'https://forms.gle/a b',
    `https://forms.gle/${'a'.repeat(2048)}`,
  ])('rejects %j', (value) => {
    expect(safeStudentFormUrl(value)).toBeNull();
  });
});
