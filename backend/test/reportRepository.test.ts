import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReportRepository } from '../src/database/reportRepository';

// Every query that reads or deletes reports must leave out imported archive reports.
test('report queries are limited to reports filed through the form', async () => {
  const seen: string[] = [];
  const repo = new ReportRepository();
  (repo as unknown as { db: unknown }).db = {
    query: async (sql: string) => {
      seen.push(sql);
      return { rows: [{ total: 0 }], rowCount: 0 };
    },
  };

  await repo.findById('00000000-0000-0000-0000-000000000000');
  await repo.findByType('eva_report');
  await repo.findByTypeAndCrewNumber('eva_report', '261');
  await repo.list({}, 50, 0);
  await repo.list({ station: 'MDRS', q: 'water' }, 50, 0);
  await repo.findByCrewId(1);
  await repo.search('water');
  await repo.delete('00000000-0000-0000-0000-000000000000');

  assert.equal(seen.length, 10); // list runs a page query and a count query
  for (const sql of seen) {
    assert.match(sql, /import_batch IS NULL/, sql);
  }
});
