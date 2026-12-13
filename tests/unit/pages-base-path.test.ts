import { describe, expect, it } from 'vitest';

import { assertBasePathMatchesPages, normalizeBasePath } from '../../config/base-path';

describe('Pages base path handling', () => {
  it.each([
    [undefined, '/'],
    ['', '/'],
    ['/', '/'],
    ['optionslab', '/optionslab/'],
    ['/optionslab', '/optionslab/'],
    ['/optionslab/', '/optionslab/'],
    ['/optionslab///', '/optionslab/'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeBasePath(input)).toBe(expected);
  });

  it.each([
    'https://optionslab.quintelier.dev/',
    '/optionslab?preview=true',
    '/optionslab#app',
    '..',
    '/optionslab/../private',
    '\\optionslab',
  ])('rejects invalid base path %s', (input) => {
    expect(() => normalizeBasePath(input)).toThrow('Invalid base path');
  });

  it('accepts equivalent trailing-slash forms', () => {
    expect(assertBasePathMatchesPages('/optionslab', '/optionslab/')).toBe(
      '/optionslab/',
    );
  });

  it('rejects a build path that differs from the Pages output', () => {
    expect(() => assertBasePathMatchesPages('/', '/optionslab/')).toThrow(
      'BASE_PATH "/optionslab/" does not match Pages base_path "/"',
    );
  });
});
