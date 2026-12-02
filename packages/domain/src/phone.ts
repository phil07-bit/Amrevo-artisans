/**
 * Normalise a Ghanaian mobile number to E.164 (+233XXXXXXXXX).
 * Accepts 0241234567, 241234567, 233241234567, +233 24 123 4567.
 */
export function normaliseGhPhone(input: string): string {
  const digits = input.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  let national: string;
  if (/^233\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^\d{9}$/.test(digits)) national = digits;
  else throw new RangeError('Enter a Ghana mobile number, e.g. 024 123 4567');
  if (!/^[235]\d{8}$/.test(national)) throw new RangeError('That does not look like a Ghana mobile number');
  return `+233${national}`;
}
