/**
 * Utility to build template-format payloads for form submissions.
 *
 * Converts the flat camelCase form data into the official crew-report-template
 * format with envelope fields + role_specific_data (snake_case).
 *
 * @see https://github.com/marssociety/crew-report-template
 */

// Convert a field name to snake_case: coordEasting, "CO alarm" and "HAB Upper" become
// coord_easting, co_alarm and hab_upper
function camelToSnake(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();
}

// Recursively convert object keys from camelCase to snake_case, applying aliases
function convertKeysToSnake(obj) {
  if (Array.isArray(obj)) {
    return obj.map(convertKeysToSnake);
  }
  if (obj !== null && typeof obj === 'object') {
    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      const snakeKey = camelToSnake(key);
      const finalKey = FIELD_ALIASES[snakeKey] || snakeKey;
      result[finalKey] = convertKeysToSnake(value);
    }
    return result;
  }
  return obj;
}

// Fields that belong in the envelope, not in role_specific_data
const ENVELOPE_FIELDS = new Set([
  'station', 'crewNumber', 'position', 'reportPreparedBy', 'date', 'sol',
  'reportDate', 'reportType', 'emailSubject', 'emailBody', 'submittedAt'
]);

const OPTIONAL_OPERATIONS_SELECTS = new Set([
  'mainWaterTankPipeHeater', 'mainWaterTankHeater',
  'toiletTankEmptied', 'greenhabHeater'
]);

// Map form field names (camelCase) to schema field names (snake_case)
// where the automatic camelToSnake conversion doesn't produce the right name
const FIELD_ALIASES = {
  'purpose_of_eva': 'purpose',
  // The safety checklist's column and row headings, as the template names them
  'sci_dome': 'sciencedome',
  'green_hab': 'greenhab',
  'radios_ch_10_22': 'radios',
};

/**
 * Build a template-format payload from form data.
 *
 * @param {Object} formData - The raw form data (camelCase)
 * @param {string} reportType - The report_type enum value (e.g., 'sol_summary')
 * @param {string} emailSubject - Generated email subject
 * @param {string} emailBody - Generated email body
 * @returns {Object} Template-format payload ready to POST
 */
export function buildTemplatePayload(formData, reportType, emailSubject, emailBody) {
  // Separate envelope fields from role-specific fields
  const roleSpecificData = {};

  for (const [key, value] of Object.entries(formData)) {
    // A blank optional selection must be absent, rather than an invalid enum value.
    if (reportType === 'operations_report' && OPTIONAL_OPERATIONS_SELECTS.has(key) && value === '') {
      continue;
    }
    if (!ENVELOPE_FIELDS.has(key)) {
      roleSpecificData[key] = value;
    }
  }

  return {
    report_type: reportType,
    station: formData.station || 'MDRS',
    crew_number: String(formData.crewNumber || ''),
    author: formData.reportPreparedBy || '',
    position: formData.position || '',
    report_date: formData.date || formData.reportDate || '',
    sol: Number(formData.sol) || 0,
    role_specific_data: convertKeysToSnake(roleSpecificData),
    email_subject: emailSubject || '',
    email_body: emailBody || '',
  };
}
