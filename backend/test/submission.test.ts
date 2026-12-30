import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import Database from '../src/database/database';
import { reportText } from '../src/reportText';
import { assetId, photoSize, photoType } from '../src/photoStorage';
import { validateSubmission } from '../src/validation';
import photosRouter from '../src/routes/photos';

/** No test here touches a real database or real storage. */
const statements: { sql: string; params: unknown[] }[] = [];
const run = async (sql: string, params: unknown[] = []) => { statements.push({ sql, params }); return { rows: [{ id: 'new-report' }] }; };
const db = Database.getInstance() as unknown as { query: unknown; transaction: unknown };
db.query = run;
db.transaction = async (work: (client: unknown) => Promise<unknown>) => {
  statements.push({ sql: 'BEGIN', params: [] });
  const result = await work({ query: run });
  statements.push({ sql: 'COMMIT', params: [] });
  return result;
};

const submission = (report_type: string, role_specific_data: Record<string, unknown>) =>
  ({ report_type, crew_number: '261', station: 'MDRS', report_date: '2026-01-31', sol: 3, role_specific_data });

test('an operations report with untouched fields is accepted, and its numbers are numbers', () => {
  const body = submission('operations_report', {
    greenhab_water_use_gallons: '12.5', main_water_tank_heater: '', greenhab_heater: 'ON', summary_of_ram: '', rovers: [],
  });
  const result = validateSubmission(body);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.deepEqual(body.role_specific_data, { greenhab_water_use_gallons: 12.5, greenhab_heater: 'ON', rovers: [] });
});

test('an astronomy report without a telescope is accepted', () => {
  assert.equal(validateSubmission(submission('astronomy_report', { robotic_telescope_requested: '', solar_features_observed: 'Two spots' })).valid, true);
});

test('a refused report says what is wrong', () => {
  const wrong = validateSubmission(submission('operations_report', { greenhab_water_use_gallons: 'a lot', greenhab_heater: 'MAYBE' }));
  assert.equal(wrong.valid, false);
  assert.match(wrong.message!, /GreenHab water use gallons must be number/);
  assert.match(wrong.message!, /GreenHab heater must be one of: ON, OFF/);
  assert.match(validateSubmission(submission('journalist_report', { report_body: '  ' })).message!, /Report body is missing/);
});

test('the text keeps what the crew filled in and nothing else', () => {
  assert.equal(reportText('journalist_report', { journalist_report_title: 'Dust', report_body: 'First line.\r\nSecond line. ' }), 'First line.\nSecond line.');
  assert.equal(reportText('operations_report', {
    water_use: '20 gal', toilet_tank_emptied: 'NO',
    rovers: [{ rover_name: 'Spirit', rover_used: 'Yes', hours: '101' }, { rover_name: 'Opportunity', rover_used: '', hours: '' }],
    summary_of_hab_operations: 'All well.\nNothing to add.',
  }), 'Water use: 20 gal\n\nToilet tank emptied: NO\n\nRovers:\n- Spirit: rover used Yes, hours 101\n\nSummary of Hab operations:\nAll well.\nNothing to add.');
  assert.equal(reportText('hso_checklist', { equipment: { co_alarm: { ram: true, greenhab: false }, eyewash: { sciencedome: false } } }),
    'Equipment:\n- CO alarm: RAM');
  assert.equal(reportText('checkout_checklist', { checklist: [
    { section: 'RAM', item_description: 'Swept', crew_confirmed: true, staff_confirmed: false, notes: 'Broom missing' },
    { section: 'RAM', item_description: 'Locked', crew_confirmed: false, staff_confirmed: false, notes: '' }] }),
    'Checklist:\n- RAM, Swept: crew confirmed; Broom missing');
  assert.equal(reportText('food_inventory', { items: [
    { food_type: 'Baking', item_name: 'Sugar', starting_amount: '4', unit: 'lbs', remaining_fraction: '1/2' },
    { food_type: 'Baking', item_name: 'Flour', starting_amount: '5', unit: 'lbs', remaining_fraction: '' }] }),
    'Items:\n- Sugar: 1/2 remaining of 4 lbs');
  assert.equal(reportText('photos_of_the_day', undefined), '');
});

// A 3 x 2 pixel PNG header is enough: the original is stored as it is
const png = (tail: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d4948445200000003000000020802000000', 'hex'), Buffer.from(tail)]);

test('photographs are recognised by their content and named as in the image archive', () => {
  assert.deepEqual(photoType(png('x')), { ext: 'png', mime: 'image/png' });
  assert.equal(photoType(Buffer.from('<svg onload=alert(1)>                      ')), null);
  assert.deepEqual(photoSize(png('x'), { ext: 'png', mime: 'image/png' }), { width: 3, height: 2 });
  assert.deepEqual(photoSize(Buffer.from('ffd8ffe000044a46ffc0001108000a00140300', 'hex'), { ext: 'jpg', mime: 'image/jpeg' }), { width: 20, height: 10 });
  assert.equal(assetId('ab'.repeat(32)), '77998a26-8e4f-504f-af8e-bc53851da354'); // Python's uuid5 gives the same
});

async function photoServer(t: { after: (fn: () => void) => void }, storageStatus = 201) {
  statements.length = 0;
  const stored: { url: string; type?: string; match?: string; length: number }[] = [];
  const storage = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', part => parts.push(part)).on('end', () => {
      stored.push({ url: req.url!, type: req.headers['content-type'], match: req.headers['if-none-match'] as string, length: Buffer.concat(parts).length });
      res.writeHead(storageStatus, storageStatus === 201 ? {} : { 'x-ms-error-code': 'AuthenticationFailed' }).end();
    });
  }).listen(0);
  const app = express();
  app.use(express.json());
  app.use('/photos', photosRouter);
  const server = app.listen(0);
  process.env.IMAGE_STORAGE_URL = `http://127.0.0.1:${(storage.address() as AddressInfo).port}`;
  process.env.IMAGE_ORIGINALS_SAS = 'sig=secret';
  t.after(() => { server.close(); storage.close(); delete process.env.IMAGE_STORAGE_URL; delete process.env.IMAGE_ORIGINALS_SAS; });
  const send = async (files: [string, Buffer][], captions: string[]) => {
    const form = new FormData();
    form.append('report', JSON.stringify(submission('photos_of_the_day', {})));
    form.append('captions', JSON.stringify(captions));
    for (const [name, data] of files) form.append('photos', new Blob([new Uint8Array(data)]), name);
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/photos`, { method: 'POST', body: form });
    return { status: r.status, body: await r.json() as { message: string } };
  };
  return { send, stored };
}

test('originals are stored first, then the report and its photographs in one transaction', async (t) => {
  const { send, stored } = await photoServer(t);
  const file = png('one');
  const sha = createHash('sha256').update(file).digest('hex');
  const r = await send([['Mars é.png', file], ['copy.png', file], ['two.png', png('two')]], ['Sunrise ', '', 'Two']);
  assert.equal(r.status, 201, r.body.message);
  assert.equal(stored[0].url, `/originals/${sha.slice(0, 2)}/${sha}.png?sig=secret`);
  assert.equal(stored[0].match, '*');
  assert.equal(stored[0].type, 'image/png');
  assert.equal(stored[0].length, file.length);
  assert.equal(statements[0].sql, 'BEGIN');
  assert.equal(statements[statements.length - 1].sql, 'COMMIT');
  const photos = statements.filter(s => s.sql.includes('form_add_photo'));
  assert.equal(photos.length, 2, 'the same file chosen twice is one photograph');
  assert.deepEqual(photos[0].params, ['new-report', assetId(sha), sha, `${sha.slice(0, 2)}/${sha}.png`, 'image/png', file.length, 3, 2, 'Mars é.png', 'Sunrise', 0]);
  const insert = statements.find(s => s.sql.includes('INSERT'))!;
  assert.ok(insert.params.includes('Photos:\n- Sunrise\n- Two'));
});

test('nothing is saved when storage refuses, when a file is not a photograph, or when storage is not set up', async (t) => {
  const { send, stored } = await photoServer(t, 403);
  t.mock.method(console, 'error', (...args: unknown[]) => assert.doesNotMatch(args.join(' '), /secret/));
  const refused = await send([['a.png', png('a')]], []);
  assert.equal(refused.status, 502);
  assert.match(refused.body.message, /could not be stored\. The report was not saved/);
  const wrong = await send([['note.jpg', Buffer.from('this is text, not a photograph')]], []);
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.message, /note\.jpg/);
  delete process.env.IMAGE_ORIGINALS_SAS;
  assert.equal((await send([['a.png', png('a')]], [])).status, 503);
  assert.equal(stored.length, 1);
  assert.equal(statements.length, 0);
});
