import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import Database from '../src/database/database';
import { CrewRepository } from '../src/database/crewRepository';
import crewAssignmentsRouter from '../src/routes/crewAssignments';
import crewMembersRouter from '../src/routes/crewMembers';
import crewsRouter from '../src/routes/crews';
import equipmentRouter from '../src/routes/equipment';
import evaReportRouter from '../src/routes/evaReport';

/**
 * The routes with the database replaced by `answer`, which sees every query. No test here
 * touches a real database. Logging in is tested in auth.test.ts, so these have no login.
 */
type Answer = (sql: string, params: unknown[]) => { rows: unknown[]; rowCount?: number };
const queries: { sql: string; params: unknown[] }[] = [];
let answer: Answer = () => ({ rows: [] });
(Database.getInstance() as unknown as { query: unknown }).query = async (sql: string, params: unknown[] = []) => {
  queries.push({ sql, params });
  return answer(sql, params);
};

async function serve(t: { after: (fn: () => void) => void }, respond: Answer = () => ({ rows: [] })) {
  queries.length = 0;
  answer = respond;
  const app = express();
  app.use(express.json());
  app.use('/api/reports/eva', evaReportRouter);
  app.use('/api/crews', crewsRouter);
  app.use('/api/crew-members', crewMembersRouter);
  app.use('/api/crew-assignments', crewAssignmentsRouter);
  app.use('/api/equipment', equipmentRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, allow: r.headers.get('allow'), body: await r.json() as any };
  };
}

const denied = () => { throw Object.assign(new Error('permission denied for view crew_rosters'), { code: '42501' }); };
const EVA = {
  crew_number: '261', station: 'MDRS', report_date: '2026-01-31', sol: 4,
  role_specific_data: { eva_number: '7', purpose: 'Sample collection', narrative: 'Out and back.' },
};

test('deleting a report is refused, whoever asks, and reaches no database', async (t) => {
  const call = await serve(t);
  const r = await call('DELETE', '/api/reports/eva/00000000-0000-0000-0000-000000000000');
  assert.equal(r.status, 405);
  assert.equal(r.allow, 'GET, HEAD');
  assert.equal(r.body.success, false);
  assert.match(r.body.message, /cannot be deleted through the form/);
  assert.match(r.body.message, /withdraw it in the archive review tool/);
  assert.equal(queries.length, 0);
});

test('adding, changing and deleting missions is refused with a pointer to the review tool', async (t) => {
  const call = await serve(t);
  for (const [method, path] of [['POST', '/api/crews'], ['PUT', '/api/crews/12'], ['DELETE', '/api/crews/12']]) {
    const r = await call(method, path, { crew_number: '999', crew_name: 'x' });
    assert.equal(r.status, 405, `${method} ${path}`);
    assert.match(r.body.message, /^Missions are managed in the archive review tool\./, `${method} ${path}`);
  }
  assert.equal(queries.length, 0, 'no statement was sent to the database');
});

test('people, crew roles and equipment cannot be changed through the form either', async (t) => {
  const call = await serve(t);
  for (const [method, path, message] of [
    ['POST', '/api/crew-members', /People and crew roles are managed in the archive review tool/],
    ['PUT', '/api/crew-members/3', /People and crew roles/],
    ['DELETE', '/api/crew-members/3', /People and crew roles/],
    ['POST', '/api/crew-assignments', /People and crew roles/],
    ['DELETE', '/api/crew-assignments/3', /People and crew roles/],
    ['POST', '/api/equipment', /Equipment cannot be changed through the form/],
    ['PUT', '/api/equipment/3', /Equipment cannot be changed/],
    ['DELETE', '/api/equipment/3', /Equipment cannot be changed/],
  ] as [string, string, RegExp][]) {
    const r = await call(method, path, { name: 'x', crew_id: 1, crew_member_id: 1, role_id: 1 });
    assert.equal(r.status, 405, `${method} ${path}`);
    assert.match(r.body.message, message, `${method} ${path}`);
  }
  assert.equal(queries.length, 0);
});

test('a crew number shared by two missions returns both', async (t) => {
  const both = [
    { id: 201, station: 'MDRS', crew_number: '245', rotation: '2021', slug: 'mdrs-245-2021' },
    { id: 202, station: 'MDRS', crew_number: '245', rotation: '2022', slug: 'mdrs-245-2022' },
  ];
  const call = await serve(t, () => ({ rows: both }));
  const r = await call('GET', '/api/crews/number/245');
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 2);
  assert.deepEqual(r.body.data.map((c: any) => c.slug), ['mdrs-245-2021', 'mdrs-245-2022']);
  assert.deepEqual(queries[0].params, ['245']);
  assert.doesNotMatch(queries[0].sql, /SELECT \*/, 'only the granted columns are read');
  assert.doesNotMatch(queries[0].sql, /LIMIT 1\b/);
});

test('a crew number shared by two stations returns both, or one when a station is given', async (t) => {
  const rows = [
    { id: 301, station: 'FMARS', crew_number: '14', rotation: '', slug: 'fmars-14' },
    { id: 14, station: 'MDRS', crew_number: '14', rotation: '', slug: 'mdrs-14' },
  ];
  const call = await serve(t, (_sql, params) => ({ rows: rows.filter(c => !params[1] || c.station.toLowerCase() === String(params[1]).toLowerCase()) }));

  const all = await call('GET', '/api/crews/number/14');
  assert.deepEqual(all.body.data.map((c: any) => c.station), ['FMARS', 'MDRS']);

  const one = await call('GET', '/api/crews/number/14?station=fmars');
  assert.equal(one.body.count, 1);
  assert.equal(one.body.data[0].slug, 'fmars-14');
  assert.deepEqual(queries[1].params, ['14', 'fmars']);
  assert.match(queries[1].sql, /lower\(station\) = lower\(\$2\)/);

  const blank = await call('GET', '/api/crews/number/14?station=');
  assert.equal(blank.body.count, 2, 'an empty station means any station');
});

test('an unknown crew number is a 404, and the answer is always a list when found', async (t) => {
  const call = await serve(t, (_sql, params) => ({ rows: params[0] === '261' ? [{ id: 261, station: 'MDRS', crew_number: '261', rotation: '' }] : [] }));
  assert.equal((await call('GET', '/api/crews/number/9999')).status, 404);
  const found = await call('GET', '/api/crews/number/261');
  assert.ok(Array.isArray(found.body.data));
  assert.equal(found.body.count, 1);
});

test('a new crew is stored with its station, and MDRS when none is given', async () => {
  queries.length = 0;
  answer = () => ({ rows: [{ id: 1 }] });
  const repo = new CrewRepository();
  await repo.save({ crew_number: '14', station: 'FMARS', crew_name: 'Arctic test' });
  await repo.save({ crew_number: '245', rotation: '2022' });
  const columns = (sql: string) => sql.match(/INSERT INTO crews \(([^)]+)\)/)![1].split(',').map(c => c.trim());
  for (const { sql } of queries) assert.deepEqual(columns(sql).slice(0, 3), ['station', 'crew_number', 'rotation']);
  assert.deepEqual(queries[0].params.slice(0, 3), ['FMARS', '14', '']);
  assert.deepEqual(queries[1].params.slice(0, 3), ['MDRS', '245', '2022']);
});

test('when the database login may not read something, the answer says so instead of "Internal server error"', async (t) => {
  const call = await serve(t, denied);
  for (const path of ['/api/crews/12/roster', '/api/crew-members', '/api/crew-members/3/history', '/api/crew-assignments/crew/12']) {
    const r = await call('GET', path);
    assert.equal(r.status, 403, path);
    assert.equal(r.body.success, false);
    assert.match(r.body.message, /are not available through the form\. They are kept in the crew report archive\./, path);
    assert.doesNotMatch(JSON.stringify(r.body), /permission denied|crew_rosters/, 'no database detail is passed on');
  }
});

test('any other database failure is still a 500 with no detail', async (t) => {
  const call = await serve(t, () => { throw new Error('connection terminated: host db.internal'); });
  const r = await call('GET', '/api/crews');
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { success: false, message: 'Internal server error' });
});

test('a report is saved through the view', async (t) => {
  const call = await serve(t, () => ({ rows: [{ id: 'abc' }] }));
  const r = await call('POST', '/api/reports/eva', EVA);
  assert.equal(r.status, 201);
  assert.equal(r.body.data.id, 'abc');
  assert.match(queries[0].sql, /INSERT INTO form_reports/);
});

test('a second report of the same type for the same station, crew, date and sol gets a plain 409', async (t) => {
  const call = await serve(t, () => {
    throw Object.assign(new Error('duplicate key value violates unique constraint "idx_reports_dedup"'), { code: '23505' });
  });
  const r = await call('POST', '/api/reports/eva', EVA);
  assert.equal(r.status, 409);
  assert.equal(r.body.success, false);
  assert.match(r.body.message, /^A EVA Report report for this station, crew, date and sol has already been submitted/);
  assert.doesNotMatch(r.body.message, /idx_reports_dedup|duplicate key/);
});
