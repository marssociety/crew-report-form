import { render, screen } from '@testing-library/react';
import { CrewsList, CrewRoster } from './CrewsView';

// The test runner that comes with react-scripts cannot load react-router-dom 7, so the
// three things these pages use from it are stood in for here.
jest.mock('react-router-dom', () => ({
  useParams: () => ({ id: '201' }),
  useNavigate: () => () => {},
  Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
}), { virtual: true });

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const CREWS = [
  { id: 301, station: 'FMARS', crew_number: '14', rotation: '', crew_name: null, start_date: '2017-07-17', end_date: '2017-08-14', dates_basis: 'first and last report', season: '2017' },
  { id: 14, station: 'MDRS', crew_number: '14', rotation: '', crew_name: null, start_date: '2003-02-09', end_date: '2003-02-22', dates_basis: 'confirmed', season: '2002-2003' },
  { id: 130, station: 'MDRS', crew_number: '130', rotation: '', crew_name: null, start_date: '2013-11-30', end_date: '2013-12-14', dates_basis: 'first and last report', season: '2013-2014' },
  { id: 201, station: 'MDRS', crew_number: '245', rotation: '2021', crew_name: null, start_date: null, end_date: null, dates_basis: null, season: '2020-2021' },
];

beforeEach(() => { sessionStorage.clear(); global.fetch = jest.fn(); });

test('the crews list shows the station with every crew number, and tells repeated numbers apart', async () => {
  global.fetch.mockResolvedValue(reply(200, { success: true, data: CREWS, count: CREWS.length }));
  render(<CrewsList />);

  const rows = (await screen.findAllByRole('row')).slice(1).map(row => row.textContent);
  expect(rows[0]).toContain('FMARS14');
  expect(rows[0]).toContain('Reports from 2017-07-17 to 2017-08-14');
  expect(rows[1]).toContain('MDRS14');
  expect(rows[1]).toContain('2003-02-09 to 2003-02-22');
  expect(rows[1]).not.toContain('Reports from');
  expect(rows[2]).toContain('Not confirmed');
  expect(rows[2]).not.toContain('2013-11-30');
  expect(rows[3]).toContain('MDRS245 (2021)');
});

test('a mission page names the station, and says so when the roster is not available', async () => {
  global.fetch.mockImplementation(async (url) => (String(url).endsWith('/roster')
    ? reply(403, { success: false, message: 'Crew rosters are not available through the form. They are kept in the crew report archive.' })
    : reply(200, { success: true, data: CREWS[3] })));
  render(<CrewRoster />);

  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('MDRS Crew 245 (2021)');
  expect(screen.getByText(/Crew rosters are not available through the form/)).toBeInTheDocument();
  expect(screen.queryByText('No crew members assigned yet.')).toBeNull();
  expect(screen.getByRole('link')).toHaveTextContent('View Reports for MDRS Crew 245 (2021)');
});
