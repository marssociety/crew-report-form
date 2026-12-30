import { dayMonthYear, today } from './dates';

test('today is the local calendar day, also in the evening', () => {
  expect(today(new Date(2026, 0, 31, 23, 30))).toBe('2026-01-31');
  expect(today(new Date(2026, 11, 1, 0, 5))).toBe('2026-12-01');
});

test('a date is shown as it was entered, in every time zone', () => {
  expect(dayMonthYear('2026-01-31')).toBe('31/01/2026');
  expect(dayMonthYear('')).toBe('');
});
