/** Limits a string by Unicode code points without splitting an emoji surrogate pair. */
export function takeCodePoints(value: string, max: number): string {
  if (value.length <= max) return value;
  let offset = 0;
  for (let count = 0; count < max && offset < value.length; count += 1) {
    const point = value.codePointAt(offset) ?? 0;
    offset += point > 0xFFFF ? 2 : 1;
  }
  return value.slice(0, offset);
}

export function truncateUnicode(value: string, max: number): string {
  return takeCodePoints(value.trim(), max);
}
