/**
 * Escape a string for safe use inside a RegExp.
 *
 * Several endpoints build case-insensitive regexes from caller-supplied area
 * names and search terms. Unescaped, that is a ReDoS vector on public routes —
 * a crafted term can pin the event loop.
 */
export const escapeRegex = (input: string): string =>
  input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive RegExp built from untrusted input. */
export const safeCaseInsensitiveRegex = (input: string): RegExp =>
  new RegExp(escapeRegex(input), "i");
