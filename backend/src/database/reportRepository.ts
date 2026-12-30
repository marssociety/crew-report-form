import Database from './database';
import type { StoredPhoto } from '../photoStorage';

type Run = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;

/** A photograph whose original is already in private storage. */
export interface ReportPhoto extends StoredPhoto { filename: string; caption: string }

export interface ReportInput {
  report_type: string;
  title?: string;
  author?: string;
  position?: string;
  station?: string;
  mission_name?: string;
  crew_number: string;
  mission_type?: string;
  mission_start_date?: string;
  mission_duration_day?: number;
  report_date: string;
  sol?: number;
  content?: string;
  report_data?: Record<string, unknown>;
  email_subject?: string;
  email_body?: string;
}

export interface ReportRow {
  id: string;
  report_type: string;
  title: string | null;
  author: string | null;
  position: string | null;
  station: string | null;
  mission_name: string | null;
  crew_number: string;
  crew_id: number | null;
  mission_type: string | null;
  mission_start_date: string | null;
  mission_duration_day: number | null;
  report_date: string;
  sol: number | null;
  content: string | null;
  report_data: Record<string, unknown>;
  email_subject: string | null;
  email_body: string | null;
  search_vector: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReportFilters {
  station?: string;
  type?: string;
  from?: string;
  to?: string;
  crew?: string;
  author?: string;
  q?: string;
}

/**
 * This API serves only reports filed through the form. Imported archive reports include
 * text that has not been reviewed for publication, so they are never read here.
 *
 * Every query goes through the form_reports view, which shows only form reports
 * (import_batch IS NULL). The server's database login has no right on the reports table
 * itself, so the database enforces this as well as the code. The view and its grants are
 * in form_access.sql.
 *
 * Nothing here changes or removes a report. Deleting a row in reports would also delete
 * its review and its published copy in the archive, so a report is withdrawn in the
 * archive review tool instead.
 */
export const FORM_REPORTS = 'form_reports';

/** Columns the form sets when it adds a report. The login may insert these and no others. */
export const REPORT_INSERT_COLUMNS = [
  'report_type', 'title', 'author', 'position', 'station', 'mission_name', 'crew_number',
  'mission_type', 'mission_start_date', 'mission_duration_day', 'report_date', 'sol', 'content',
  'report_data', 'email_subject', 'email_body',
] as const;

/** Columns of the view, all readable. */
export const REPORT_READ_COLUMNS = [
  'id', ...REPORT_INSERT_COLUMNS, 'crew_id', 'search_vector', 'created_at', 'updated_at',
] as const;

export class ReportRepository {
  private db: Database;

  constructor() {
    this.db = Database.getInstance();
  }

  async save(input: ReportInput): Promise<string> {
    return this.insert((sql, params) => this.db.query(sql, params), input);
  }

  /** The report and its photographs together, or neither. The files must be in storage already. */
  async saveWithPhotos(input: ReportInput, photos: ReportPhoto[]): Promise<string> {
    return this.db.transaction(async client => {
      const run: Run = (sql, params) => client.query(sql, params);
      const id = await this.insert(run, input);
      for (const [index, photo] of photos.entries()) {
        await run('SELECT form_add_photo($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [
          id, photo.id, photo.sha256, photo.key, photo.mime, photo.size, photo.width, photo.height,
          photo.filename || null, photo.caption || null, index,
        ]);
      }
      return id;
    });
  }

  private async insert(run: Run, input: ReportInput): Promise<string> {
    const values: Record<typeof REPORT_INSERT_COLUMNS[number], unknown> = {
      report_type: input.report_type,
      title: input.title || null,
      author: input.author || null,
      position: input.position || null,
      station: input.station || 'MDRS',
      mission_name: input.mission_name || null,
      crew_number: input.crew_number,
      mission_type: input.mission_type || null,
      mission_start_date: input.mission_start_date || null,
      mission_duration_day: input.mission_duration_day ?? null,
      report_date: input.report_date,
      sol: input.sol ?? null,
      content: input.content || null,
      report_data: JSON.stringify(input.report_data || {}),
      email_subject: input.email_subject || null,
      email_body: input.email_body || null,
    };
    const sql = `
      INSERT INTO ${FORM_REPORTS} (${REPORT_INSERT_COLUMNS.join(', ')})
      VALUES (${REPORT_INSERT_COLUMNS.map((_, i) => `$${i + 1}`).join(', ')})
      RETURNING id
    `;
    const result = await run(sql, REPORT_INSERT_COLUMNS.map(column => values[column]));
    return result.rows[0].id;
  }

  async findById(id: string): Promise<ReportRow | null> {
    const result = await this.db.query(
      `SELECT * FROM ${FORM_REPORTS} WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async findByType(reportType: string): Promise<ReportRow[]> {
    const result = await this.db.query(
      `SELECT * FROM ${FORM_REPORTS} WHERE report_type = $1 ORDER BY created_at DESC`,
      [reportType]
    );
    return result.rows;
  }

  async findByTypeAndCrewNumber(reportType: string, crewNumber: string): Promise<ReportRow[]> {
    const result = await this.db.query(
      `SELECT * FROM ${FORM_REPORTS} WHERE report_type = $1 AND crew_number = $2 ORDER BY created_at DESC`,
      [reportType, crewNumber]
    );
    return result.rows;
  }

  /** One page of the report list, newest report date first. Leaves out the text, which can be large. */
  async list(filters: ReportFilters, limit: number, offset: number): Promise<{ rows: ReportRow[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace(/\?/g, `$${params.length}`));
    };
    // Match the text as typed: % and _ are not wildcards
    const contains = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

    if (filters.station) add("COALESCE(station, 'MDRS') = ?", filters.station);
    if (filters.type) add('report_type = ?', filters.type);
    if (filters.from) add('report_date >= ?', filters.from);
    if (filters.to) add('report_date <= ?', filters.to);
    if (filters.crew) add('crew_number ILIKE ?', contains(filters.crew));
    if (filters.author) add('author ILIKE ?', contains(filters.author));
    if (filters.q) add('(title ILIKE ? OR content ILIKE ? OR email_body ILIKE ? OR mission_name ILIKE ?)', contains(filters.q));

    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [page, count] = await Promise.all([
      this.db.query(
        `SELECT id, title, author, station, mission_name, crew_number, mission_type,
                report_date::text AS report_date, report_type, sol
         FROM ${FORM_REPORTS} ${condition}
         ORDER BY report_date DESC, created_at DESC, id
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
      this.db.query(`SELECT count(*)::int AS total FROM ${FORM_REPORTS} ${condition}`, params),
    ]);
    return { rows: page.rows, total: count.rows[0].total };
  }

  async findByCrewId(crewId: number): Promise<ReportRow[]> {
    const result = await this.db.query(
      `SELECT * FROM ${FORM_REPORTS} WHERE crew_id = $1 ORDER BY report_date DESC, sol DESC`,
      [crewId]
    );
    return result.rows;
  }

  async search(query: string): Promise<ReportRow[]> {
    const result = await this.db.query(
      `SELECT *, ts_rank(search_vector, plainto_tsquery('english', $1)) AS rank
       FROM ${FORM_REPORTS}
       WHERE search_vector @@ plainto_tsquery('english', $1)
       ORDER BY rank DESC
       LIMIT 50`,
      [query]
    );
    return result.rows;
  }
}

export default ReportRepository;
