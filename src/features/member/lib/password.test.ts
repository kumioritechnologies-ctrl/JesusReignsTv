import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH, passwordByteLength, passwordStrength } from './password';

describe('passwordStrength', () => {
  it('flags passwords under the minimum', () => {
    expect(passwordStrength('a'.repeat(PASSWORD_MIN_LENGTH - 1)).level).toBe(0);
  });
  it('calls common passwords weak', () => {
    expect(passwordStrength('password123').level).toBe(1);
    expect(passwordStrength('Jesus123').label).toBe('Weak');
  });
  it('rewards length and variety', () => {
    expect(passwordStrength('abcdefgh').level).toBeLessThanOrEqual(1);
    const strong = passwordStrength('Quiet-River-Lamp-42');
    expect(strong.level).toBe(4);
    expect(strong.suggestions).toEqual([]);
  });
  it('penalises sequences and personal details', () => {
    expect(passwordStrength('Mokoena2024!x', ['Mokoena']).suggestions.join(' ')).toMatch(/name or email/);
    expect(passwordStrength('Zx1234abcdQQ').suggestions.join(' ')).toMatch(/1234/);
  });
});

describe('passwordByteLength', () => {
  it('counts UTF-8 bytes', () => {
    expect(passwordByteLength('abc')).toBe(3);
    expect(passwordByteLength('é')).toBe(2);
  });
});
