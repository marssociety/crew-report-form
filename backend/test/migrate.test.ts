import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pickConnection, STEPS } from '../src/database/migrate';

const src = (...parts: string[]) => path.join(__dirname, '..', 'src', ...parts);

test('migrate uses the owner connection when one is given, and says which setting it used', () => {
  assert.deepEqual(pickConnection({ MIGRATE_DATABASE_URL: 'owner', DATABASE_URL: 'limited' }), { name: 'MIGRATE_DATABASE_URL', url: 'owner' });
  assert.deepEqual(pickConnection({ DATABASE_URL: 'local' }), { name: 'DATABASE_URL', url: 'local' });
  assert.deepEqual(pickConnection({ MIGRATE_DATABASE_URL: '  ', DATABASE_URL: 'local' }), { name: 'DATABASE_URL', url: 'local' });
  assert.throws(() => pickConnection({}), /MIGRATE_DATABASE_URL/);
});

test('both SQL files exist and the build copies them', () => {
  for (const file of Object.values(STEPS)) assert.ok(fs.existsSync(src('database', file)), file);
  const build = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).scripts.build;
  for (const file of Object.values(STEPS)) assert.ok(build.includes(file), `build copies ${file}`);
});

test('the server never applies the schema itself', () => {
  for (const file of ['index.ts', path.join('database', 'database.ts'), path.join('database', 'startupCheck.ts')]) {
    const code = fs.readFileSync(src(file), 'utf8');
    assert.doesNotMatch(code, /schema\.sql'|form_access\.sql'|readFileSync|from '\.\/migrate'|from '\.\/database\/migrate'/, file);
  }
});
