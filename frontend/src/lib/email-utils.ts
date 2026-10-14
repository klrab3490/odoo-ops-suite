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
