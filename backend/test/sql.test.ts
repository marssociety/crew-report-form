import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CREW_COLUMNS } from '../src/database/crewRepository';
import { REPORT_INSERT_COLUMNS, REPORT_READ_COLUMNS } from '../src/database/reportRepository';

const read = (file: string) => fs.readFileSync(path.join(__dirname, '..', 'src', 'database', file), 'utf8');
/** SQL with the comments taken out, on one line. */
const statements = (file: string) => read(file).replace(/--.*$/gm, '').replace(/\s+/g, ' ');
const list = (s: string) => s.split(',').map(c => c.trim());

test('schema.sql keeps the two dedup index names the archive database relies on', () => {
  const sql = statements('schema.sql');
  // The index is only made when its name is missing. Under another name it would be added
  // beside the archive's own, as a second rule that conflicts with imported reports.
  assert.equal(sql.match(/CREATE UNIQUE INDEX idx_reports_dedup ON reports/g)?.length, 1);
  assert.equal(sql.match(/CREATE UNIQUE INDEX idx_reports_dedup_no_sol ON reports/g)?.length, 1);
  // Both apply to form reports only, as the archive's do
  assert.equal(sql.match(/CREATE UNIQUE INDEX idx_reports_dedup\w* ON reports\(.+? WHERE [^;]*import_batch IS NULL/g)?.length, 2);
  // Two EVAs on one day, and photographs in two reports, are not duplicates
  assert.equal(sql.match(/eva_number/g)?.length, 2);
  assert.equal(sql.match(/md5\(coalesce\(email_body/g)?.length, 2);
});

test('report_rules.sql gives the same rule as schema.sql, and drops nothing but the two old indexes', () => {
  const rules = statements('report_rules.sql');
  const rule = (sql: string) => sql.match(/\(CASE WHEN report_type.+? END\)/g) ?? [];
  assert.equal(new Set([...rule(rules), ...rule(statements('schema.sql'))]).size, 1);
  assert.deepEqual(rules.match(/DROP \w+ IF EXISTS \w+/g), ['DROP INDEX IF EXISTS idx_reports_dedup', 'DROP INDEX IF EXISTS idx_reports_dedup_no_sol']);
});

test('schema.sql only adds: it never drops, renames or empties anything', () => {
  const sql = statements('schema.sql');
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|RENAME|DELETE FROM|ALTER COLUMN|SET NOT NULL|GRANT|REVOKE)\b/i);
  // Every table and plain index is created only when missing
  assert.doesNotMatch(sql, /CREATE TABLE (?!IF NOT EXISTS)/i);
  for (const added of sql.match(/ALTER TABLE \w+ ADD COLUMN[^;]*/gi) ?? []) assert.match(added, /ADD COLUMN IF NOT EXISTS/i, added);
});

test('form_access.sql holds no password and creates no login', () => {
  const sql = statements('form_access.sql');
  assert.doesNotMatch(sql, /PASSWORD|\bLOGIN\b|postgres(ql)?:\/\//i);
  assert.match(sql, /CREATE ROLE form_submitter NOLOGIN/);
});

test('form_access.sql grants reading and adding only', () => {
  const sql = statements('form_access.sql');
  const grants = sql.match(/GRANT [^;]+;/g) ?? [];
  assert.equal(grants.length, 6);
  // One function: it adds a photograph to a photo report that was filed in the last few minutes
  assert.deepEqual(grants.filter(g => g.includes('EXECUTE')).map(g => g.match(/ON FUNCTION (\w+)/)![1]), ['form_add_photo']);
  assert.match(sql, /REVOKE ALL ON FUNCTION form_add_photo\([^)]*\) FROM PUBLIC/);
  for (const grant of grants.filter(g => !g.includes('EXECUTE'))) {
    assert.match(grant, /^GRANT (USAGE ON SCHEMA public|SELECT|INSERT)\b/, grant);
    assert.doesNotMatch(grant, /\b(UPDATE|DELETE|TRUNCATE|ALL|CREATE|REFERENCES|TRIGGER|WITH GRANT OPTION)\b/, grant);
    assert.match(grant, / TO form_submitter;$/, grant);
  }
  // Nothing is granted on the reports table itself, and inserts are allowed on the view only
  assert.ok(!grants.some(g => /\bON (TABLE )?reports\b/.test(g)));
  assert.deepEqual(grants.filter(g => g.startsWith('GRANT INSERT')).map(g => g.match(/ON (\w+)/)![1]), ['form_reports']);
  // No changes to missions, and no access at all to people
  assert.ok(!grants.some(g => /INSERT[^;]*\bcrews\b/.test(g)));
  assert.ok(!grants.some(g => /crew_members|crew_assignments|crew_rosters|crew_member_history|report_reviews|published_reports/.test(g)));
});

test('the view and the grants match the columns the code uses', () => {
  const sql = statements('form_access.sql');
  const view = sql.match(/CREATE OR REPLACE VIEW form_reports WITH \(security_barrier = true\) AS SELECT (.+?) FROM reports WHERE import_batch IS NULL WITH CASCADED CHECK OPTION;/);
  assert.ok(view, 'the view shows form reports only, behind a security barrier, with a check option');
  assert.deepEqual(list(view![1]).sort(), [...REPORT_READ_COLUMNS].sort());

  const inserted = sql.match(/GRANT INSERT \(([^)]+)\) ON form_reports/);
  assert.deepEqual(list(inserted![1]), [...REPORT_INSERT_COLUMNS]);

  const crews = sql.match(/GRANT SELECT \(([^)]+)\) ON crews/);
  assert.deepEqual(list(crews![1]), [...CREW_COLUMNS]);
  assert.ok(!CREW_COLUMNS.includes('summary' as never), 'an unapproved mission summary is not readable');
});
