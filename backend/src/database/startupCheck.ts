import { CREW_COLUMNS } from './crewRepository';
import { FORM_REPORTS, REPORT_INSERT_COLUMNS, REPORT_READ_COLUMNS } from './reportRepository';

/**
 * The startup check. The server does not create or alter anything in the database, so
 * before it listens it confirms that the tables it needs exist and that its login may
 * use them. If not, it stops and says what is missing and who can fix it.
 */

export interface Need {
  relation: string;
  privilege: 'SELECT' | 'INSERT';
  /** Checked column by column when given, because a login can be granted single columns. */
  columns?: readonly string[];
}

/** Everything the server cannot run without. Matches the grants in form_access.sql. */
export const NEEDS: Need[] = [
  { relation: FORM_REPORTS, privilege: 'SELECT', columns: REPORT_READ_COLUMNS },
  { relation: FORM_REPORTS, privilege: 'INSERT', columns: REPORT_INSERT_COLUMNS },
  { relation: 'crews', privilege: 'SELECT', columns: CREW_COLUMNS },
  { relation: 'roles', privilege: 'SELECT' },
  { relation: 'equipment', privilege: 'SELECT' },
];

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;

export interface CheckResult {
  /** Reasons the server cannot run. Empty when the database is ready. */
  problems: string[];
  /** Things an administrator should know, which do not stop the server. */
  warnings: string[];
}

const HOW_TO_FIX =
  'An administrator must run "npm run migrate" and then "npm run migrate:access" in backend/, ' +
  'with a connection that owns the tables in MIGRATE_DATABASE_URL. See DEPLOYMENT.md, "Database setup".';

const CHECK_SQL = `
  SELECT n.relation, n.col, n.privilege,
         r.oid IS NOT NULL AS relation_exists,
         n.col = '' OR a.attnum IS NOT NULL AS column_exists,
         CASE WHEN r.oid IS NULL THEN FALSE
              WHEN n.col = '' THEN has_table_privilege(r.oid, n.privilege)
              WHEN a.attnum IS NULL THEN FALSE
              ELSE has_column_privilege(r.oid, a.attnum, n.privilege) END AS allowed
  FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS n(relation, col, privilege, position)
  LEFT JOIN pg_class r ON r.oid = to_regclass(quote_ident(n.relation))
  LEFT JOIN pg_attribute a ON a.attrelid = r.oid AND a.attname = n.col AND NOT a.attisdropped
  ORDER BY n.position`;

// True when the login could remove reports or change the schema: far more than the form needs.
const POWER_SQL = `
  SELECT current_user AS login,
         COALESCE(has_table_privilege(to_regclass('reports'), 'DELETE'), FALSE) AS can_delete_reports,
         has_schema_privilege(current_schema(), 'CREATE') AS can_create_tables`;

export async function checkDatabase(query: Query, needs: Need[] = NEEDS): Promise<CheckResult> {
  const relations: string[] = [], columns: string[] = [], privileges: string[] = [];
  for (const need of needs) {
    for (const column of need.columns ?? ['']) {
      relations.push(need.relation); columns.push(column); privileges.push(need.privilege);
    }
  }

  const { rows } = await query(CHECK_SQL, [relations, columns, privileges]);
  const found = new Set<string>();
  for (const row of rows) {
    if (!row.relation_exists) found.add(`${row.relation} does not exist`);
    else if (!row.column_exists) found.add(`${row.relation}.${row.col} does not exist`);
    else if (!row.allowed) found.add(`this login has no ${row.privilege} right on ${row.relation}${row.col ? `.${row.col}` : ''}`);
  }
  const problems = [...found];
  if (problems.length) return { problems: [...problems, HOW_TO_FIX], warnings: [] };

  const warnings: string[] = [];
  const power = (await query(POWER_SQL)).rows[0];
  if (power && (power.can_delete_reports || power.can_create_tables)) {
    const can = [power.can_delete_reports && 'delete reports', power.can_create_tables && 'create and change tables']
      .filter(Boolean).join(' and ');
    warnings.push(
      `The database login "${power.login}" can ${can}, which the form never needs. ` +
      'In production, connect with the limited form login. See DEPLOYMENT.md, "Limited database login".'
    );
  }
  return { problems, warnings };
}

/** The text printed when the server refuses to start. */
export function describeProblems(problems: string[]): string {
  return ['The database is not ready for this server, so it has not started.', ...problems.map(p => `  - ${p}`)].join('\n');
}
