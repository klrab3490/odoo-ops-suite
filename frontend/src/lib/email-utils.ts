/**
 * Parses a combined email string from Odoo into an array of clean, trimmed email addresses.
 * Handles delimiters like ';', ',', and newline.
 */
export function parseEmailList(emailStr: string | null | undefined): string[] {
  if (!emailStr || !emailStr.trim()) return [];
  return emailStr
    .split(/[;,\n]/)
    .map((e) => e.trim())
    .filter((e) => e.length > 0 && e.includes("@"));
}

/**
 * Formats email list with trailing ';' for each entry.
 */
export function formatEmailWithSemicolon(email: string): string {
  const clean = email.trim().replace(/;$/, "");
  return `${clean};`;
}

/**
 * Splits an Odoo combined email string into default To and CC lists.
 * The 1st email address is assigned to 'To', and any subsequent addresses are assigned to 'Cc'.
 */
export function splitToAndCc(emailStr: string | null | undefined): { to: string[]; cc: string[] } {
  const list = parseEmailList(emailStr);
  if (list.length === 0) return { to: [], cc: [] };
  if (list.length === 1) return { to: [list[0]], cc: [] };
  return {
    to: [list[0]],
    cc: list.slice(1),
  };
}

/**
 * Validates basic email structure.
 */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
