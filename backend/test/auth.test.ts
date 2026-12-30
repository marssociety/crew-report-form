import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { createAuth } from '../src/auth';

const CREW = 'crew-password-1', ADMIN = 'admin-password-1';

async function serve(t: any, options: object = {}) {
  let time = Date.now();
  const auth = createAuth({ stationPassword: CREW, adminPassword: ADMIN, now: () => time, ...options });
  const app = express();
  app.post('/api/login', auth.login);
  app.use('/api', auth.requireLogin);
  app.use((_req, res) => { res.json({ reached: true }); });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, token?: string) =>
    (await fetch(base + path, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} })).status;
  const login = async (password: unknown) => {
    const r = await fetch(`${base}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
    });
    return { status: r.status, body: await r.json() as any };
  };
  return { call, login, advance: (ms: number) => { time += ms; } };
}

test('refuses every method without a token', async (t) => {
  const { call } = await serve(t);
  for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(await call(m, '/api/reports/x'), 401, m);
});

test('crew can read and submit but not change or delete', async (t) => {
  const { call, login } = await serve(t);
  const { body } = await login(CREW);
  assert.equal(body.role, 'crew');
  for (const [m, p] of [['GET', '/api/reports'], ['GET', '/api/crews/1/roster'], ['POST', '/api/reports/eva'], ['POST', '/api/validate']])
    assert.equal(await call(m, p, body.token), 200, `${m} ${p}`);
  for (const [m, p] of [['DELETE', '/api/reports/eva/1'], ['POST', '/api/crews'], ['PUT', '/api/crews/1'], ['DELETE', '/api/crews/1'],
    ['POST', '/api/crew-members'], ['POST', '/api/reportsx'], ['DELETE', '/API/Reports/eva/1']])
    assert.equal(await call(m, p, body.token), 403, `${m} ${p}`);
});

// This is the login check only. The routes behind it refuse deletes: see routes.test.ts.
test('admin passes the login check for a delete', async (t) => {
  const { call, login } = await serve(t);
  const { body } = await login(ADMIN);
  assert.equal(await call('DELETE', '/api/reports/eva/1', body.token), 200);
});

test('rejects wrong passwords, forged tokens and expired tokens', async (t) => {
  const { call, login, advance } = await serve(t);
  for (const p of ['wrong', '', null, 5, ['crew-password-1'], { a: 1 }]) assert.equal((await login(p)).status, 401);
  const { token } = (await login(CREW)).body;
  assert.equal(await call('GET', '/api/reports', token.replace(/^crew/, 'admin')), 401);
  assert.equal(await call('GET', '/api/reports', token + '.x'), 401);
  assert.equal(await call('GET', '/api/reports', 'crew.99999999999999'), 401);
  const other = await serve(t);
  assert.equal(await other.call('GET', '/api/reports', token), 401, 'token from another server run');
  advance(12 * 60 * 60 * 1000 + 1);
  assert.equal(await call('GET', '/api/reports', token), 401, 'expired');
});

test('limits failed attempts', async (t) => {
  const { login } = await serve(t);
  for (let i = 0; i < 10; i++) assert.equal((await login('wrong')).status, 401);
  assert.equal((await login(CREW)).status, 429);
});

test('will not start with a missing, short, shared or published password', () => {
  for (const o of [{}, { stationPassword: '' }, { stationPassword: 'short' }, { stationPassword: 'hanksville-2026' },
    { stationPassword: CREW, adminPassword: CREW }, { stationPassword: CREW, adminPassword: 'short' }])
    assert.throws(() => createAuth(o));
  createAuth({ stationPassword: CREW });
});
