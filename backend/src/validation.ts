import Ajv, { ValidateFunction, ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';
import reportSchema from './report_schema.json';
import { label } from './reportText';

// Canonical (preferred/stored) report_type values per MDRS definitive field specs
const REPORT_TYPES = [
  'sol_summary', 'operations_report', 'greenhab_report', 'eva_report', 'eva_request',
  'journalist_report', 'astronomy_report', 'photos_of_the_day', 'hso_checklist',
  'science_report', 'end_of_mission_report', 'checkout_checklist', 'food_inventory'
] as const;

export type ReportType = typeof REPORT_TYPES[number];

// Short aliases that map to canonical forms.
// Both forms are accepted on input; the canonical form is stored.
const TYPE_ALIASES: Record<string, string> = {
  'operations': 'operations_report',
  'greenhab': 'greenhab_report',
  'journalist': 'journalist_report',
  'astronomy': 'astronomy_report',
  'photos': 'photos_of_the_day',
  'science': 'science_report',
  'end_of_mission': 'end_of_mission_report',
  'checkout': 'checkout_checklist',
};

// Map canonical type → schema definition prefix (when they differ)
const TYPE_TO_DEFINITION: Record<string, string> = {
  'operations_report': 'operations',
  'greenhab_report': 'greenhab',
  'journalist_report': 'journalist',
  'astronomy_report': 'astronomy',
  'photos_of_the_day': 'photos',
  'science_report': 'science',
  'end_of_mission_report': 'end_of_mission',
  'checkout_checklist': 'checkout',
};

/**
 * Normalize a report_type to its canonical form.
 * Accepts both short ("operations") and long ("operations_report") forms.
 */
export function normalizeReportType(reportType: string): string {
  return TYPE_ALIASES[reportType] || reportType;
}

// All accepted type values (canonical + aliases)
const ALL_ACCEPTED_TYPES = [...REPORT_TYPES, ...Object.keys(TYPE_ALIASES)];

export interface ValidationResult {
  valid: boolean;
  errors?: ErrorObject[] | null;
  /** A sentence a crew member can be shown. Set for the station, crew number and date checks. */
  message?: string;
}

/**
 * The stations a report can be filed for. The same list as STATIONS in
 * frontend/src/utils/stations.js; a test fails if the two differ.
 *
 * Station and crew number are checked here, and not only in the browser, because they are
 * the two fields that leave the review queue. The archive's nightly queue step makes a
 * mission from a new report's station and crew number, and the public site lists every
 * mission, including ones whose reports are still under review. Free text in either
 * field would be shown to the public without anyone having read it.
 */
export const STATIONS = ['MDRS', 'FMARS', 'Seattle', 'HI-SEAS', 'LUNARES'] as const;

/** A whole number from 1 to 9999, written without leading zeros, so "7" and "007" cannot become two missions. */
const CREW_NUMBER = /^[1-9][0-9]{0,3}$/;

/**
 * A calendar date as the form sends it, 2026-01-31, with an optional time after it.
 * Returns the date part, or null when the value is not a real date from 2000 to 2100.
 *
 * PostgreSQL would also read "infinity", "today" or "2026-01-31 BC" as dates. One report
 * dated "infinity" stops the archive's nightly queue step for every report, because the
 * step works out a season from the year. So only a plain date is passed on.
 */
const DATE_AND_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
export function calendarDate(value: unknown): string | null {
  const match = typeof value === 'string' ? DATE_AND_TIME.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 2000 && year <= 2100 ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

// --- AJV instance ---

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
ajv.addSchema(reportSchema, 'report_schema');

// --- Full report validator (validates complete template-format report) ---

const fullReportValidator: ValidateFunction = ajv.compile(reportSchema);

export function validateFullReport(report: unknown): ValidationResult {
  const valid = fullReportValidator(report);
  return { valid: !!valid, errors: valid ? null : fullReportValidator.errors };
}

// --- Tidying what the browser sends ---

/**
 * Browsers send an untouched field as empty text and a number as text. Neither is an answer of
 * the wrong kind, so take out the empty fields and read the numbers before checking. Required
 * fields are still required: an empty one is then missing.
 */
export function tidyRoleData(reportType: string, data: Record<string, unknown>): Record<string, unknown> {
  const canonical = normalizeReportType(reportType);
  const definitions = (reportSchema as { definitions: Record<string, { properties?: Record<string, { type?: string }> }> }).definitions;
  const fields = definitions[`${TYPE_TO_DEFINITION[canonical] || canonical}_specific`]?.properties ?? {};
  const tidy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) continue;
    const type = fields[key]?.type;
    if ((type === 'number' || type === 'integer') && typeof value === 'string' && Number.isFinite(Number(value))) tidy[key] = Number(value);
    else if (type === 'string' && typeof value === 'number') tidy[key] = String(value);
    else tidy[key] = value;
  }
  return tidy;
}

/** What is wrong, in words a crew member can act on. */
export function explain(errors: ErrorObject[] | null | undefined): string {
  const parts = (errors ?? []).slice(0, 3).map(error => {
    const path = error.instancePath.split('/').filter(part => part && !/^\d+$/.test(part));
    const name = error.keyword === 'required' ? String(error.params.missingProperty) : path[path.length - 1];
    if (!name) return error.message || 'something in the report was not accepted';
    if (error.keyword === 'required') return `${label(name)} is missing`;
    if (error.keyword === 'enum') return `${label(name)} must be one of: ${(error.params.allowedValues as unknown[]).join(', ')}`;
    return `${label(name)} ${error.message}`;
  });
  return `The report was not saved. ${parts.join('. ')}.`;
}

// --- Per-type role_specific_data validators ---

const typeValidators: Record<string, ValidateFunction> = {};

for (const reportType of REPORT_TYPES) {
  const defPrefix = TYPE_TO_DEFINITION[reportType] || reportType;
  typeValidators[reportType] = ajv.compile({
    $ref: `report_schema#/definitions/${defPrefix}_specific`
  });
}

export function validateRoleSpecificData(
  reportType: string,
  data: unknown
): ValidationResult {
  const canonical = normalizeReportType(reportType);
  if (!REPORT_TYPES.includes(canonical as ReportType)) {
    return {
      valid: false,
      errors: [{
        keyword: 'enum',
        message: `Unknown report_type: ${reportType}. Valid types: ${ALL_ACCEPTED_TYPES.join(', ')}`,
        params: { allowedValues: ALL_ACCEPTED_TYPES },
        instancePath: '/report_type',
        schemaPath: '#/properties/report_type/enum'
      }]
    };
  }

  const validator = typeValidators[canonical];
  const valid = validator(data);
  return { valid: !!valid, errors: valid ? null : validator.errors };
}

// --- Envelope validation (common fields required for all submissions) ---

const REQUIRED_ENVELOPE_FIELDS = ['crew_number', 'report_date', 'report_type'] as const;

export function validateEnvelope(body: Record<string, unknown>): ValidationResult {
  const missing: string[] = [];
  for (const field of REQUIRED_ENVELOPE_FIELDS) {
    if (!body[field] && body[field] !== 0) {
      missing.push(field);
    }
  }

  if (missing.length > 0) {
    return {
      valid: false,
      errors: missing.map(field => ({
        keyword: 'required',
        message: `Missing required field: ${field}`,
        params: { missingProperty: field },
        instancePath: '',
        schemaPath: '#/required'
      }))
    };
  }

  const refused = (field: string, message: string): ValidationResult => ({
    valid: false,
    message,
    errors: [{ keyword: 'pattern', message, params: {}, instancePath: `/${field}`, schemaPath: `#/properties/${field}` }],
  });

  // A number is accepted as well as text, and stored as text
  const crewNumber = typeof body.crew_number === 'number' ? String(body.crew_number) : body.crew_number;
  if (typeof crewNumber !== 'string' || !CREW_NUMBER.test(crewNumber)) {
    return refused('crew_number', 'The crew number must be a whole number, such as 271. The report was not saved.');
  }
  body.crew_number = crewNumber;

  // No station means MDRS, as before. Anything else must be one of the stations the form offers.
  const station = body.station;
  if (station !== undefined && station !== null && station !== '' &&
      !(typeof station === 'string' && (STATIONS as readonly string[]).includes(station))) {
    return refused('station', `The station must be one of: ${STATIONS.join(', ')}. The report was not saved.`);
  }

  // Dates are stored as the date alone. mission_start_date is optional.
  const reportDate = calendarDate(body.report_date);
  if (!reportDate) {
    return refused('report_date', 'The report date must be a date such as 2026-01-31. The report was not saved.');
  }
  body.report_date = reportDate;
  if (body.mission_start_date !== undefined && body.mission_start_date !== null && body.mission_start_date !== '') {
    const missionStart = calendarDate(body.mission_start_date);
    if (!missionStart) {
      return refused('mission_start_date', 'The mission start date must be a date such as 2026-01-31. The report was not saved.');
    }
    body.mission_start_date = missionStart;
  }

  return { valid: true, errors: null };
}

// --- Combined validation for incoming submissions ---

export function validateSubmission(body: Record<string, unknown>): ValidationResult {
  // 1. Check envelope fields
  const envelopeResult = validateEnvelope(body);
  if (!envelopeResult.valid) {
    return envelopeResult;
  }

  // 2. Normalize report_type (accept both short and canonical forms)
  const rawType = body.report_type as string;
  const canonicalType = normalizeReportType(rawType);

  if (!REPORT_TYPES.includes(canonicalType as ReportType)) {
    return {
      valid: false,
      errors: [{
        keyword: 'enum',
        message: `Invalid report_type: ${rawType}. Valid types: ${ALL_ACCEPTED_TYPES.join(', ')}`,
        params: { allowedValues: ALL_ACCEPTED_TYPES },
        instancePath: '/report_type',
        schemaPath: '#/properties/report_type/enum'
      }]
    };
  }

  // Update body with canonical type for downstream use
  body.report_type = canonicalType;

  // 3. Validate role_specific_data if present
  if (body.role_specific_data && typeof body.role_specific_data === 'object') {
    body.role_specific_data = tidyRoleData(canonicalType, body.role_specific_data as Record<string, unknown>);
    const result = validateRoleSpecificData(canonicalType, body.role_specific_data);
    return result.valid ? result : { ...result, message: explain(result.errors) };
  }

  return { valid: true, errors: null };
}

// --- Exports for route-level use ---

export { REPORT_TYPES, ALL_ACCEPTED_TYPES };
