// How the form names and dates a mission. A crew number alone does not identify one:
// MDRS and FMARS both have a Crew 14, and two MDRS missions used the number 245 (2021 and 2022).

/** "MDRS Crew 245 (2021)". The station is always shown with the crew number. */
export function missionLabel(crew) {
  const rotation = crew.rotation ? ` (${crew.rotation})` : '';
  return `${crew.station || 'MDRS'} Crew ${crew.crew_number}${rotation}`;
}

const range = (start, end) => (start && end && start !== end ? `${start} to ${end}` : start || end || '');

/**
 * The dates to show for a mission, as text.
 *
 * Most dates in the archive are those of the first and last report on file, which are
 * not the mission's own dates, so they are labelled as report dates. For seasons
 * 2010-2011 to 2016-2017 they are too unreliable to show until someone has confirmed them.
 */
export function missionDates(crew) {
  const dates = range(crew.start_date, crew.end_date);
  if (!dates) return '';
  if (crew.dates_basis === 'confirmed') return dates;
  const seasonStart = Number(String(crew.season || '').slice(0, 4));
  if (seasonStart >= 2010 && seasonStart <= 2016) return 'Not confirmed';
  if (crew.dates_basis === 'first and last report') return `Reports from ${dates}`;
  return dates;
}
