import Database from './database';

export interface CrewInput {
  crew_number: string;
  /** Defaults to MDRS. Crew numbers repeat between stations, so a crew is not known without it. */
  station?: string;
  /** Tells apart two missions that share a station and crew number. Usually empty. */
  rotation?: string;
  crew_rotation_order?: number;
  crew_name?: string;
  start_date?: string;
  end_date?: string;
  patch_url?: string;
  mission_plan_report_id?: string;
  mission_summary_report_id?: string;
}

export interface CrewRow {
  id: number;
  station: string;
  crew_number: string;
  rotation: string;
  crew_name: string | null;
  start_date: string | null;
  end_date: string | null;
  /** How the dates are known. Only "confirmed" means they are the mission's own dates. */
  dates_basis: string | null;
  season: string | null;
  slug: string | null;
  crew_rotation_order: number | null;
  patch_url: string | null;
}

export interface RosterRow {
  crew_id: number;
  crew_number: string;
  crew_name: string | null;
  start_date: string | null;
  end_date: string | null;
  crew_member_id: number;
  member_name: string;
  member_email: string | null;
  member_affiliation: string | null;
  role_name: string;
  role_description: string | null;
}

/**
 * The columns of crews this server reads. The crews table belongs to the archive, which
 * keeps more in it than the form should see, so the database login is granted these
 * columns only (form_access.sql) and no query here may use SELECT *.
 */
export const CREW_COLUMNS = [
  'id', 'station', 'crew_number', 'rotation', 'crew_name', 'start_date', 'end_date', 'dates_basis',
  'season', 'slug', 'crew_rotation_order', 'patch_url',
] as const;

// Dates as written (2026-01-31), not as timestamps that depend on the server's time zone
const CREW_FIELDS = CREW_COLUMNS.map(c => (c.endsWith('_date') ? `${c}::text AS ${c}` : c)).join(', ');
const SELECT_CREW = `SELECT ${CREW_FIELDS} FROM crews`;
// Crew numbers are text. Order them as numbers, so that 9 comes before 10. As numeric and
// not as int: one over-long crew number would otherwise make every listing fail.
const CREW_ORDER = `station, (substring(crew_number from '^[0-9]+'))::numeric NULLS LAST, crew_number, rotation`;

/**
 * Missions are read here and managed in the archive review tool. The API refuses every
 * change to them (routes/crews.ts) and the limited database login cannot make one.
 * save, update and delete remain for a stand-alone database with an owner login.
 */
export class CrewRepository {
  private db: Database;

  constructor() {
    this.db = Database.getInstance();
  }

  async save(input: CrewInput): Promise<number> {
    const sql = `
      INSERT INTO crews (
        station, crew_number, rotation, crew_rotation_order, crew_name,
        start_date, end_date, patch_url,
        mission_plan_report_id, mission_summary_report_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING id
    `;
    const params = [
      input.station || 'MDRS',
      input.crew_number,
      input.rotation || '',
      input.crew_rotation_order ?? null,
      input.crew_name || null,
      input.start_date || null,
      input.end_date || null,
      input.patch_url || null,
      input.mission_plan_report_id || null,
      input.mission_summary_report_id || null,
    ];
    const result = await this.db.query(sql, params);
    return result.rows[0].id;
  }

  async findById(id: number): Promise<CrewRow | null> {
    const result = await this.db.query(`${SELECT_CREW} WHERE id = $1`, [id]);
    return result.rows[0] || null;
  }

  /**
   * Every mission with this crew number. There can be more than one: MDRS and FMARS both
   * have a Crew 14, and two MDRS missions used the number 245 (2021 and 2022). Give a station to narrow it down.
   */
  async findByCrewNumber(crewNumber: string, station?: string): Promise<CrewRow[]> {
    const result = station
      ? await this.db.query(
          `${SELECT_CREW} WHERE crew_number = $1 AND lower(station) = lower($2) ORDER BY ${CREW_ORDER}`,
          [crewNumber, station]
        )
      : await this.db.query(`${SELECT_CREW} WHERE crew_number = $1 ORDER BY ${CREW_ORDER}`, [crewNumber]);
    return result.rows;
  }

  async findAll(): Promise<CrewRow[]> {
    const result = await this.db.query(`${SELECT_CREW} ORDER BY crew_rotation_order ASC NULLS LAST, ${CREW_ORDER}`);
    return result.rows;
  }

  async update(id: number, input: Partial<CrewInput>): Promise<CrewRow | null> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (input.station !== undefined) { fields.push(`station = $${idx++}`); params.push(input.station); }
    if (input.crew_number !== undefined) { fields.push(`crew_number = $${idx++}`); params.push(input.crew_number); }
    if (input.rotation !== undefined) { fields.push(`rotation = $${idx++}`); params.push(input.rotation); }
    if (input.crew_rotation_order !== undefined) { fields.push(`crew_rotation_order = $${idx++}`); params.push(input.crew_rotation_order); }
    if (input.crew_name !== undefined) { fields.push(`crew_name = $${idx++}`); params.push(input.crew_name); }
    if (input.start_date !== undefined) { fields.push(`start_date = $${idx++}`); params.push(input.start_date); }
    if (input.end_date !== undefined) { fields.push(`end_date = $${idx++}`); params.push(input.end_date); }
    if (input.patch_url !== undefined) { fields.push(`patch_url = $${idx++}`); params.push(input.patch_url); }
    if (input.mission_plan_report_id !== undefined) { fields.push(`mission_plan_report_id = $${idx++}`); params.push(input.mission_plan_report_id); }
    if (input.mission_summary_report_id !== undefined) { fields.push(`mission_summary_report_id = $${idx++}`); params.push(input.mission_summary_report_id); }

    if (fields.length === 0) return this.findById(id);

    params.push(id);
    const sql = `UPDATE crews SET ${fields.join(', ')} WHERE id = $${idx} RETURNING ${CREW_FIELDS}`;
    const result = await this.db.query(sql, params);
    return result.rows[0] || null;
  }

  async delete(id: number): Promise<boolean> {
    const result = await this.db.query('DELETE FROM crews WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
  }

  async findRoster(crewId: number): Promise<RosterRow[]> {
    const result = await this.db.query(
      'SELECT * FROM crew_rosters WHERE crew_id = $1',
      [crewId]
    );
    return result.rows;
  }
}

export default CrewRepository;
