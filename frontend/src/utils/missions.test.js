import { missionDates, missionLabel } from './missions';

test('a mission is named with its station, and its rotation when it has one', () => {
  expect(missionLabel({ station: 'FMARS', crew_number: '14', rotation: '' })).toBe('FMARS Crew 14');
  expect(missionLabel({ station: 'MDRS', crew_number: '14', rotation: '' })).toBe('MDRS Crew 14');
  expect(missionLabel({ station: 'MDRS', crew_number: '245', rotation: '2021' })).toBe('MDRS Crew 245 (2021)');
  expect(missionLabel({ station: 'MDRS', crew_number: '245', rotation: '2022' })).toBe('MDRS Crew 245 (2022)');
  expect(missionLabel({ crew_number: '261' })).toBe('MDRS Crew 261');
});

const crew = (season, dates_basis) => ({ season, dates_basis, start_date: '2013-01-05', end_date: '2013-01-19' });

test('confirmed dates are shown as the mission dates', () => {
  expect(missionDates(crew('2012-2013', 'confirmed'))).toBe('2013-01-05 to 2013-01-19');
  expect(missionDates(crew('2021-2022', 'confirmed'))).toBe('2013-01-05 to 2013-01-19');
});

test('unconfirmed dates for seasons 2010-2011 to 2016-2017 are not shown', () => {
  for (const season of ['2010-2011', '2012-2013', '2016-2017']) {
    expect(missionDates(crew(season, 'first and last report'))).toBe('Not confirmed');
    expect(missionDates(crew(season, null))).toBe('Not confirmed');
  }
});

test('outside those seasons, dates taken from reports are labelled as report dates', () => {
  for (const season of ['2009-2010', '2017-2018', '2025-2026', '2017']) {
    expect(missionDates(crew(season, 'first and last report'))).toBe('Reports from 2013-01-05 to 2013-01-19');
  }
});

test('a mission with no dates, one date, or a database without these fields still reads sensibly', () => {
  expect(missionDates({ start_date: null, end_date: null, season: '2012-2013' })).toBe('');
  expect(missionDates({ start_date: '2026-01-05', end_date: '2026-01-05', dates_basis: 'first and last report', season: '2025-2026' })).toBe('Reports from 2026-01-05');
  expect(missionDates({ start_date: '2026-01-05', end_date: '2026-01-18' })).toBe('2026-01-05 to 2026-01-18');
});
