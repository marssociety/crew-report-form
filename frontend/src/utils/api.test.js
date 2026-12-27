import { apiFetch, hasToken, login, setLoginNeededHandler } from './api';
import { buildTemplatePayload } from './templatePayload';

const reply = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => { sessionStorage.clear(); global.fetch = jest.fn(); });

test('login keeps the token and later requests send it', async () => {
  global.fetch.mockResolvedValue(reply(200, { token: 'abc' }));
  await login('pw');
  expect(hasToken()).toBe(true);
  await apiFetch('/x', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  expect(global.fetch).toHaveBeenLastCalledWith('/x', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer abc' },
  });
});

test('a wrong password shows the server message and keeps no token', async () => {
  global.fetch.mockResolvedValue(reply(401, { message: 'Incorrect password' }));
  await expect(login('no')).rejects.toThrow('Incorrect password');
  expect(hasToken()).toBe(false);
});

test('only a 401 asks for the password again', async () => {
  const handler = jest.fn();
  setLoginNeededHandler(handler);
  for (const status of [200, 403, 500]) { global.fetch.mockResolvedValue(reply(status)); await apiFetch('/x'); }
  expect(handler).not.toHaveBeenCalled();
  global.fetch.mockResolvedValue(reply(401));
  await apiFetch('/x');
  expect(handler).toHaveBeenCalledTimes(1);
});

test('the station is sent in the envelope, not in role_specific_data', () => {
  const p = buildTemplatePayload({ station: 'Seattle', crewNumber: '1', weather: 'Rain' }, 'sol_summary');
  expect(p.station).toBe('Seattle');
  expect(p.role_specific_data).toEqual({ weather: 'Rain' });
});
