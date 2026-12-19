import { describe, expect, it } from 'vitest';
import { safeNextPath } from './paths';
import { canAccess } from './roles';

describe('safeNextPath', () => {
  it('keeps same-site paths', () => expect(safeNextPath('/member/giving?tab=1')).toBe('/member/giving?tab=1'));
  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '', null, 'member', '/\t/evil.example/x', '/\n/evil.example', '/\r//evil.example', '/x\u0000', '/\u007f/evil'])(
    'falls back for %s',
    (v) => expect(safeNextPath(v)).toBe('/member'),
  );
});

describe('canAccess', () => {
  it('keeps finance away from non-finance roles', () => {
    expect(canAccess('finance', ['ministry_admin', 'media_manager', 'prayer_team', 'events_manager'])).toBe(false);
    expect(canAccess('finance', ['finance_manager'])).toBe(true);
    expect(canAccess('roles', ['ministry_admin'])).toBe(false);
    expect(canAccess('roles', ['super_admin'])).toBe(true);
  });
});
