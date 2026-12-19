// deno test supabase/functions/_shared/dispatch.test.ts
import { assertEquals, assertStrictEquals } from 'jsr:@std/assert@1';
import { ownHandler } from './dispatch.ts';

const run = () => 'ran';
const TABLE = { record_manual_donation: run } as const;

Deno.test('ownHandler returns a registered handler', () => {
  assertStrictEquals(ownHandler(TABLE, 'record_manual_donation'), run);
});

Deno.test('ownHandler ignores Object.prototype members (audit sec-app-admin-finance-proto-dispatch)', () => {
  for (const name of ['toString', 'valueOf', 'hasOwnProperty', 'constructor', '__proto__', '__defineGetter__', 'isPrototypeOf']) {
    assertEquals(ownHandler(TABLE, name), null, name);
  }
});

Deno.test('ownHandler ignores non-strings and unknown names', () => {
  for (const name of [undefined, null, 1, {}, ['record_manual_donation'], 'nope', '']) {
    assertEquals(ownHandler(TABLE, name), null, String(name));
  }
});
