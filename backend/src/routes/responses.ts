import { RequestHandler, Response } from 'express';

/**
 * Answers shared by the routes for things the form does not do.
 *
 * The form shares its database with the crew report archive. It adds reports and reads
 * its own reports and some reference data. Everything else is done in the archive review
 * tool, by people who sign their decisions, so the API refuses it whatever the password.
 */

export const REPORTS_ARE_NOT_DELETED =
  'Reports cannot be deleted through the form. Deleting a report would also remove its review and its ' +
  'published copy. To take a report out of the archive, withdraw it in the archive review tool.';
export const MISSIONS_ARE_READ_ONLY =
  'Missions are managed in the archive review tool. The form can read them but cannot add, change or delete them.';
export const PEOPLE_ARE_READ_ONLY =
  'People and crew roles are managed in the archive review tool. The form cannot add, change or delete them.';
export const EQUIPMENT_IS_READ_ONLY =
  'Equipment cannot be changed through the form. A database administrator maintains the list.';

/** A route that always refuses, with a message saying where the action is done instead. */
export function refuse(message: string): RequestHandler {
  return (_req, res) => {
    res.set('Allow', 'GET, HEAD');
    res.status(405).json({ success: false, message });
  };
}

const code = (error: unknown) => (error as { code?: string } | null)?.code;

/** PostgreSQL refused the statement because the server's login is not allowed to run it. */
export const isPermissionDenied = (error: unknown) => code(error) === '42501';

/** PostgreSQL refused a row because one like it is already there. */
export const isDuplicate = (error: unknown) => code(error) === '23505';

/** PostgreSQL could not read a value as the date or number its column holds (class 22, data exception). */
export const isBadValue = (error: unknown) => /^22/.test(code(error) || '');

/** Report ids are UUIDs. Anything else cannot be a report, so it is "not found" without asking the database. */
export const isReportId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/**
 * Answer for a failed query. The limited database login cannot read everything a
 * stand-alone installation could (people, for one), so a refusal by the database gets a
 * plain answer that a crew member can be shown, instead of "Internal server error".
 */
export function sendDbError(res: Response, error: unknown, what: string): void {
  if (isPermissionDenied(error)) {
    res.status(403).json({
      success: false,
      message: `${what} are not available through the form. They are kept in the crew report archive.`,
    });
    return;
  }
  console.error(`Error reading ${what.toLowerCase()}:`, error);
  res.status(500).json({ success: false, message: 'Internal server error' });
}
