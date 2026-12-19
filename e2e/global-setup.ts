import { randomBytes } from 'node:crypto';
import { pool, queryOne } from './support/db';
import { createUser } from './support/users';

/**
 * The database refuses to remove the last super administrator. On a freshly reset
 * database there is none, so the first test that creates a temporary super admin
 * could not clean it up. Keep one standing "anchor" super admin for the test run.
 * Nothing signs in as it: its password is random and thrown away.
 */
export default async function globalSetup(): Promise<void> {
  const existing = await queryOne<{ n: string }>(
    `select count(*)::text as n from public.user_roles where role = 'super_admin'`,
  );
  if (existing && Number(existing.n) === 0) {
    await createUser({
      email: 'e2e-anchor-superadmin@example.test',
      password: randomBytes(24).toString('base64url'),
      role: 'super_admin',
      firstName: 'E2E',
      lastName: 'Anchor',
    });
  }
  await pool.end();
}
