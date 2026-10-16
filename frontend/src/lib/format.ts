/**
 * Formats a number as an AED amount, e.g. "AED 7,476.00".
 */
export function formatAED(value: number | null | undefined, fractionDigits = 2): string {
  return `AED ${(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}`;
}

/**
 * Formats a number without the currency prefix, e.g. "7,476.00".
 */
export function formatAmount(value: number | null | undefined, fractionDigits = 2): string {
  return (value || 0).toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}
