import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREW_COLUMNS } from '../src/database/crewRepository';
import { REPORT_INSERT_COLUMNS, REPORT_READ_COLUMNS } from '../src/database/reportRepository';
import { checkDatabase, describeProblems, NEEDS } from '../src/database/startupCheck';

type Row = { relation: string; col: string; privilege: string; relation_exists: boolean; column_exists: boolean; allowed: boolean };

/** A database where everything asked about exists and is allowed, unless `change` says otherwise. */
function database(change: (row: Row) => void = () => {}, power = { login: 'crew_reports_form', can_delete_reports: false, can_create_tables: false }) {
  const asked: { sql: string; params?: unknown[] }[] = [];
  const query = async (sql: string, params?: unknown[]) => {
    asked.push({ sql, params });
    if (!params) return { rows: [power] };
    const [relations, columns, privileges] = params as string[][];
    return {
      rows: relations.map((relation, i) => {
        const row: Row = { relation, col: columns[i], privilege: privileges[i], relation_exists: true, column_exists: true, allowed: true };
        change(row);
        return row;
      }),
    };
  };
  return { query, asked };
}

test('a database that is set up, with the limited login, passes with no warning', async () => {
  const { query, asked } = database();
  assert.deepEqual(await checkDatabase(query), { problems: [], warnings: [] });
  for (const { sql } of asked) assert.doesNotMatch(sql, /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|GRANT)\s/i, 'the check only reads');
});

test('the check covers every column the repositories use', async () => {
  const { query, asked } = database();
  await checkDatabase(query);
  const [relations, columns, privileges] = asked[0].params as string[][];
  const has = (relation: string, column: string, privilege: string) =>
    relations.some((r, i) => r === relation && columns[i] === column && privileges[i] === privilege);
  for (const c of REPORT_READ_COLUMNS) assert.ok(has('form_reports', c, 'SELECT'), `read form_reports.${c}`);
  for (const c of REPORT_INSERT_COLUMNS) assert.ok(has('form_reports', c, 'INSERT'), `insert form_reports.${c}`);
  for (const c of CREW_COLUMNS) assert.ok(has('crews', c, 'SELECT'), `read crews.${c}`);
  assert.ok(has('roles', '', 'SELECT') && has('equipment', '', 'SELECT'));
  assert.ok(!NEEDS.some(n => n.relation === 'reports'), 'the server needs nothing on the reports table itself');
});

test('a missing view stops the server and says who can fix it', async () => {
  const { query, asked } = database(row => { if (row.relation === 'form_reports') { row.relation_exists = false; row.allowed = false; } });
  const { problems } = await checkDatabase(query);
  assert.equal(problems[0], 'form_reports does not exist');
  assert.equal(problems.length, 2, 'one line for the view, however many columns it has, and one saying what to do');
  assert.match(problems[1], /npm run migrate/);
  assert.match(problems[1], /npm run migrate:access/);
  assert.match(problems[1], /MIGRATE_DATABASE_URL/);
  assert.equal(asked.length, 1, 'stops before looking at anything else');
  assert.match(describeProblems(problems), /^The database is not ready for this server, so it has not started\.\n {2}- form_reports does not exist/);
});

test('a missing column and a missing right are each named', async () => {
  const { query } = database(row => {
    if (row.relation === 'crews' && row.col === 'station') { row.column_exists = false; row.allowed = false; }
    if (row.relation === 'form_reports' && row.privilege === 'INSERT' && row.col === 'sol') row.allowed = false;
    if (row.relation === 'equipment') row.allowed = false;
  });
  const { problems } = await checkDatabase(query);
  assert.deepEqual(problems.slice(0, 3), [
    'this login has no INSERT right on form_reports.sol',
    'crews.station does not exist',
    'this login has no SELECT right on equipment',
  ]);
});

test('an owner login starts, with a warning to use the limited one', async () => {
  const { query } = database(undefined, { login: 'owner', can_delete_reports: true, can_create_tables: true });
  const { problems, warnings } = await checkDatabase(query);
  assert.deepEqual(problems, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"owner" can delete reports and create and change tables/);
  assert.match(warnings[0], /Limited database login/);
});
