// What a route may log about an unexpected error (SECURITY-REVIEW-004 S-05, R-41).
// Our own codes (`sql_status_502`, `storage_head_403`, …) are logged as they are; anything else is reduced
// to the error's class name. A JSON parse error echoes the start of the text it could not parse
// (`Unexpected token 'M', "Mario Rossi…" is not valid JSON`), and that text can be a customer's data.
export function errorReason(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  return /^[a-z][a-z0-9_]{0,63}$/.test(error.message) ? error.message : error.name || 'Error';
}
