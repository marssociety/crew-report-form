/**
 * The readable text of a submitted report, for the `content` column.
 *
 * The archive reviews and publishes `content`. The form sends most of a report as separate
 * fields, so without this a filed report would reach review with a title and no text.
 * The text holds the crew's own words. Empty fields, unticked boxes, and list items with
 * nothing filled in are left out. The author, crew, date and sol have columns of their own.
 */

const WORDS: Record<string, string> = {
  eva: 'EVA', musk: 'MUSK', ram: 'RAM', hab: 'Hab', greenhab: 'GreenHab', sciencedome: 'Science Dome',
  internet: 'internet', co: 'CO',
};

/** Keys that only name a list item. An item with nothing else filled in has nothing to say. */
const NAMING_KEYS = new Set(['rover_name', 'section', 'item_description', 'food_type', 'item_name', 'unit',
  'weight_lbs', 'starting_amount', 'filename', 'original_name', 'file_path']);

export function label(key: string): string {
  const text = key.split('_').filter(Boolean).map(word => WORDS[word] ?? word).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Text of a single value, or '' when it is empty. False counts as empty: an unticked box. */
function plain(value: unknown): string {
  if (typeof value === 'string') return value.replace(/\r\n?/g, '\n').trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return value === true ? 'Yes' : '';
}

function listItem(item: unknown): string {
  if (!isObject(item)) return plain(item);
  const filled = Object.entries(item).filter(([, value]) => plain(value) !== '');
  if (!filled.some(([key]) => !NAMING_KEYS.has(key))) return '';
  const get = (key: string) => plain(item[key]);

  if ('item_description' in item) {
    const signed = [item.crew_confirmed === true && 'crew confirmed', item.staff_confirmed === true && 'staff confirmed'].filter(Boolean);
    return `${[get('section'), get('item_description')].filter(Boolean).join(', ')}: ${[...signed, get('notes')].filter(Boolean).join('; ')}`;
  }
  if ('item_name' in item) return `${get('item_name')}: ${get('remaining_fraction')} remaining of ${[get('starting_amount'), get('unit')].filter(Boolean).join(' ')}`;
  if ('caption' in item) return get('caption');

  const name = 'rover_name' in item ? get('rover_name') : '';
  const rest = filled.filter(([key]) => key !== 'rover_name').map(([key, value]) => `${label(key).toLowerCase()} ${plain(value)}`).join(', ');
  return name ? `${name}: ${rest}` : rest;
}

function section(key: string, value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.map(listItem).filter(Boolean);
    return items.length ? `${label(key)}:\n${items.map(item => `- ${item}`).join('\n')}` : '';
  }
  if (isObject(value)) {
    const items = Object.entries(value).map(([name, inner]) => {
      const text = isObject(inner)
        ? Object.entries(inner).filter(([, on]) => plain(on) !== '').map(([k, on]) => (on === true ? label(k) : `${label(k)} ${plain(on)}`)).join(', ')
        : plain(inner);
      return text && `${label(name)}: ${text}`;
    }).filter(Boolean);
    return items.length ? `${label(key)}:\n${items.map(item => `- ${item}`).join('\n')}` : '';
  }
  const text = plain(value);
  if (!text) return '';
  return text.includes('\n') ? `${label(key)}:\n${text}` : `${label(key)}: ${text}`;
}

export function reportText(reportType: string, data: unknown): string {
  if (!isObject(data)) return '';
  // A journalist report is one piece of writing, and needs no label.
  if (reportType === 'journalist_report') return plain(data.report_body);
  return Object.entries(data).map(([key, value]) => section(key, value)).filter(Boolean).join('\n\n');
}
