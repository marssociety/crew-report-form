import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPORT_INSERT_COLUMNS, ReportRepository } from '../src/database/reportRepository';

function record() {
  const seen: { sql: string; params: unknown[] }[] = [];
  const repo = new ReportRepository();
  (repo as unknown as { db: unknown }).db = {
    query: async (sql: string, params: unknown[] = []) => {
      seen.push({ sql, params });
      return { rows: [{ total: 0, id: 'new-id' }], rowCount: 0 };
    },
  };
  return { repo, seen };
}

// Imported archive reports hold text that has not been reviewed. The form_reports view
// leaves them out, and the server's login has no right on the reports table itself.
test('every report query goes through the form_reports view, never the reports table', async () => {
  const { repo, seen } = record();

  await repo.save({ report_type: 'eva_report', crew_number: '261', report_date: '2026-01-31' });
  await repo.findById('00000000-0000-0000-0000-000000000000');
  await repo.findByType('eva_report');
  await repo.findByTypeAndCrewNumber('eva_report', '261');
  await repo.list({}, 50, 0);
  await repo.list({ station: 'MDRS', q: 'water' }, 50, 0);
  await repo.findByCrewId(1);
  await repo.search('water');

  assert.equal(seen.length, 10); // list runs a page query and a count query
  for (const { sql } of seen) {
    assert.match(sql, /\b(FROM|INTO) form_reports\b/, sql);
    assert.doesNotMatch(sql, /\b(FROM|INTO|JOIN|UPDATE)\s+reports\b/i, sql);
  }
});

test('nothing in the repository changes or removes a report', async () => {
  const { repo, seen } = record();
  assert.equal((repo as unknown as Record<string, unknown>).delete, undefined, 'there is no delete');
  await repo.save({ report_type: 'eva_report', crew_number: '261', report_date: '2026-01-31' });
  await repo.list({ crew: '261' }, 50, 0);
  for (const { sql } of seen) assert.doesNotMatch(sql, /\b(DELETE|UPDATE|TRUNCATE)\b/i, sql);
});

test('a new report sets only the columns the database login may insert', async () => {
  const { repo, seen } = record();
  const id = await repo.save({
    report_type: 'sol_summary', crew_number: '14', station: 'FMARS', report_date: '2026-07-20', sol: 3,
    report_data: { weather: 'clear' },
  });
  assert.equal(id, 'new-id');
  const { sql, params } = seen[0];
  const columns = sql.match(/INSERT INTO form_reports \(([^)]+)\)/)![1].split(',').map(c => c.trim());
  assert.deepEqual(columns, [...REPORT_INSERT_COLUMNS]);
  assert.equal(params.length, REPORT_INSERT_COLUMNS.length);
  for (const never of ['id', 'crew_id', 'import_batch', 'source', 'created_at', 'needs_review']) {
    assert.ok(!(columns as string[]).includes(never), `${never} is not set by the form`);
  }
  assert.equal(params[columns.indexOf('station')], 'FMARS');
  assert.equal(params[columns.indexOf('report_data')], '{"weather":"clear"}');
});

test('a report with no station is filed under MDRS', async () => {
  const { repo, seen } = record();
  await repo.save({ report_type: 'sol_summary', crew_number: '261', report_date: '2026-01-31' });
  const columns = seen[0].sql.match(/\(([^)]+)\)/)![1].split(',').map(c => c.trim());
  assert.equal(seen[0].params[columns.indexOf('station')], 'MDRS');
});
