/**
 * Small input validators shared by the controllers.
 *
 * Everything that arrives in a request body or URL is untrusted: these helpers
 * coerce it to the type the database expects, refuse anything ambiguous, and cap
 * the length of free text so a single request cannot store an unbounded blob.
 * Each returns null (or the fallback) when the value is not acceptable; the
 * controller turns that into a 400 with a specific message.
 */

/** Integer in [min, max], or null when the value is missing / not an integer. */
const toInt = (value, { min = null, max = null } = {}) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  if (min !== null && n < min) return null;
  if (max !== null && n > max) return null;
  return n;
};

/**
 * Strict boolean. Returns { ok, value } so a caller can tell "absent" (use the
 * default) from "present but garbage" (reject).
 */
const toBool = (value, fallback = false) => {
  if (value === undefined) return { ok: true, value: fallback };
  if (typeof value === 'boolean') return { ok: true, value };
  if (value === 1 || value === '1' || value === 'true') return { ok: true, value: true };
  if (value === 0 || value === '0' || value === 'false') return { ok: true, value: false };
  return { ok: false, value: fallback };
};

/** Trimmed, NUL-stripped text, capped at maxLength. Empty becomes null. */
const cleanText = (value, maxLength = 2000) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return null;
  const text = String(value).replace(/\u0000/g, '').trim();
  if (!text) return null;
  return text.slice(0, maxLength);
};

/** ISO string for a parseable timestamp, or null. */
const toTimestamp = (value) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
};

/** True when the body actually carries the key (so null can mean "clear it"). */
const has = (body, key) => Object.prototype.hasOwnProperty.call(body || {}, key);

module.exports = { toInt, toBool, cleanText, toTimestamp, has };
