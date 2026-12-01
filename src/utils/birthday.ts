/** Insert separators while accepting eight digits or a pasted formatted date. */
export function formatBirthdayInput(value: string, previous = ''): string {
  let digits = value.replace(/\D/g, '').slice(0, 8);
  // Backspacing an auto-inserted trailing dash also removes the prior digit,
  // so the cursor can move back through year/month boundaries without getting stuck.
  if (previous.endsWith('-') && value === previous.slice(0, -1)) digits = digits.slice(0, -1);
  if (digits.length < 4) return digits;
  if (digits.length < 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}
