// Values stored in the station field. Keep the spelling: reports are filtered by exact match.
// The server accepts only these. When this list changes, change STATIONS in
// backend/src/validation.ts as well. A backend test fails if the two differ.
export const STATIONS = ['MDRS', 'FMARS', 'Seattle', 'HI-SEAS', 'LUNARES'];
