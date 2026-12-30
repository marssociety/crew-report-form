import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

/**
 * Database setup, run by hand by an administrator. The server never runs it.
 *
 *   npm run migrate          schema.sql: tables, indexes, triggers and views. Adds what is
 *                            missing and changes nothing that already exists.
 *   npm run migrate:access   form_access.sql: the form_reports view and the form_submitter
 *                            group role with its grants.
 *   npm run migrate:rules    report_rules.sql: changes the rule against sending a report twice,
 *                            on a database made before 30 December 2026.
 *
 * They need a login that owns the tables. Give it in MIGRATE_DATABASE_URL, so that the
 * server's own DATABASE_URL can be the limited login. DATABASE_URL is used only when
 * MIGRATE_DATABASE_URL is not set, which suits a local development database.
 *
 * Each file runs in one transaction: it is applied completely or not at all.
 */

export const STEPS = { schema: 'schema.sql', access: 'form_access.sql', rules: 'report_rules.sql' } as const;
export type Step = keyof typeof STEPS;

export function pickConnection(env: NodeJS.ProcessEnv): { name: string; url: string } {
  for (const name of ['MIGRATE_DATABASE_URL', 'DATABASE_URL']) {
    const url = env[name]?.trim();
    if (url) return { name, url };
  }
  throw new Error('Set MIGRATE_DATABASE_URL to a connection that owns the tables.');
}

export async function migrate(step: Step, url: string, log: (line: string) => void = console.log): Promise<void> {
  const sql = fs.readFileSync(path.join(__dirname, STEPS[step]), 'utf8');
  const client = new Client({ connectionString: url });
  // "already exists, skipping" is the normal answer on a database that is set up, so leave it out
  client.on('notice', notice => {
    if (!/already exists, skipping/.test(notice.message || '')) log(`  ${notice.severity}: ${notice.message}`);
  });
  await client.connect();
  try {
    const who = (await client.query('SELECT current_user AS login, current_database() AS database')).rows[0];
    log(`Applying ${STEPS[step]} to database "${who.database}" as "${who.login}"`);

    // Say so plainly if this is the wrong login, before anything is tried.
    const notOwned = (await client.query(
      `SELECT c.relname FROM pg_class c
       WHERE c.oid IN (to_regclass('reports'), to_regclass('crews'))
         AND NOT pg_has_role(current_user, c.relowner, 'USAGE')`
    )).rows.map(r => r.relname);
    if (notOwned.length) {
      throw new Error(
        `The login "${who.login}" does not own ${notOwned.join(' or ')}, so it cannot apply ${STEPS[step]}. ` +
        'Put the owner connection in MIGRATE_DATABASE_URL. Nothing was changed.'
      );
    }

    await client.query('BEGIN');
    try {
      // Do not wait behind a long query on a busy database: fail, and let the administrator retry.
      await client.query("SET LOCAL lock_timeout = '15s'");
      await client.query(sql);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
    log(`Done: ${STEPS[step]} applied.`);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const step = process.argv[2] as Step;
  (async () => {
    if (!Object.keys(STEPS).includes(step)) throw new Error(`Usage: migrate <${Object.keys(STEPS).join('|')}>`);
    const { name, url } = pickConnection(process.env);
    console.log(`Using the connection in ${name}`);
    await migrate(step, url);
  })().catch(error => {
    // pg error messages do not include the connection string or password
    console.error(`Failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
