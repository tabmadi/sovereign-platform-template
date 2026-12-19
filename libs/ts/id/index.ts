/**
 * Entity identifiers on the TypeScript side, per ADR-0003: a UUIDv7 carried in TypeID form.
 * Tests check it against the published TypeID vectors, never against libs/go/id. So neither can drift into a private encoding.
 * A consumer treats an identifier as opaque, per AIP-122. Parsing only validates the value that arrived and names its type.
 */
/** Crockford base32 in TypeID's order: no i, l, o, or u. */
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

const ENCODED_LENGTH = 26;

const MAX_PREFIX_LENGTH = 63;

const PREFIX_PATTERN = /^[a-z_]+$/u;
const HEX_UUID_PATTERN = /^[0-9a-f]{32}$/u;
const HYPHEN_PATTERN = /-/gu;

const DECODE = new Map<string, number>(
  ALPHABET.split("").map((character, value) => [character, value]),
);

export type ParsedId = {
  readonly prefix: string;
  /** Canonical 8-4-4-4-12 lowercase hex, the form a `uuid` column holds. */
  readonly uuid: string;
};

export class InvalidIdError extends Error {
  constructor(message: string) {
    super(`invalid identifier: ${message}`);
    this.name = "InvalidIdError";
  }
}

/** Reports whether a prefix is well-formed: lowercase `a-z` and underscores, with no underscore at either end. */
export function isValidPrefix(prefix: string): boolean {
  if (prefix.length === 0 || prefix.length > MAX_PREFIX_LENGTH) {
    return false;
  }
  // The LAST underscore separates prefix from suffix, so a trailing one makes
  // the prefix ambiguous.
  if (prefix.startsWith("_") || prefix.endsWith("_")) {
    return false;
  }
  return PREFIX_PATTERN.test(prefix);
}

/**
 * Parse a wire identifier and require the expected type. `expectedPrefix` stops an `order_` from reaching a
 * function that wants a `product_`. Omit it only where the type is not known in advance.
 */
export function parseId(value: string, expectedPrefix?: string): ParsedId {
  const separator = value.lastIndexOf("_");
  if (separator < 0) {
    throw new InvalidIdError("no prefix separator");
  }

  const prefix = value.slice(0, separator);
  const suffix = value.slice(separator + 1);

  if (!isValidPrefix(prefix)) {
    throw new InvalidIdError(`bad prefix ${JSON.stringify(prefix)}`);
  }
  if (expectedPrefix !== undefined && prefix !== expectedPrefix) {
    throw new InvalidIdError(`want ${expectedPrefix}, got ${prefix}`);
  }

  return { prefix, uuid: decodeSuffix(suffix) };
}

/** Reports whether a value is a well-formed identifier, optionally of a given type. */
export function isId(value: string, expectedPrefix?: string): boolean {
  try {
    parseId(value, expectedPrefix);
    return true;
  } catch {
    return false;
  }
}

/** The type a wire identifier names, or null when it is not one. */
export function prefixOf(value: string): string | null {
  try {
    return parseId(value).prefix;
  } catch {
    return null;
  }
}

/**
 * Render a UUID in the wire form. It is for a rare boundary that holds a bare UUID,
 * such as a log processor or a migration script. Application code does not use it,
 * because it receives identifiers already encoded.
 */
export function formatId(prefix: string, uuid: string): string {
  if (!isValidPrefix(prefix)) {
    throw new InvalidIdError(`bad prefix ${JSON.stringify(prefix)}`);
  }
  return `${prefix}_${encodeUuid(uuid)}`;
}

/** Decode 26 base32 characters into a canonical hyphenated UUID. */
function decodeSuffix(suffix: string): string {
  if (suffix.length !== ENCODED_LENGTH) {
    throw new InvalidIdError(`suffix must be ${ENCODED_LENGTH} characters`);
  }

  const first = DECODE.get(suffix[0] ?? "");
  if (first === undefined) {
    throw new InvalidIdError("suffix is not Crockford base32");
  }
  // 26 characters hold 130 bits and a UUID has 128, so a first value above 7 does
  // not fit. The rejection stops a wrap that gives no error.
  if (first > 7) {
    throw new InvalidIdError("suffix overflows 128 bits");
  }

  const bytes = new Uint8Array(16);
  bytes[0] = first << 5;

  let bit = 3;
  for (let i = 1; i < ENCODED_LENGTH; i++) {
    const value = DECODE.get(suffix[i] ?? "");
    if (value === undefined) {
      throw new InvalidIdError("suffix is not Crockford base32");
    }
    for (let shift = 4; shift >= 0; shift--) {
      const byteIndex = bit >> 3;
      const bitIndex = bit & 7;
      bytes[byteIndex] = (bytes[byteIndex] ?? 0) | (((value >> shift) & 1) << (7 - bitIndex));
      bit++;
    }
  }
  return toHyphenated(bytes);
}

function encodeUuid(uuid: string): string {
  const hex = uuid.replace(HYPHEN_PATTERN, "").toLowerCase();
  if (!HEX_UUID_PATTERN.test(hex)) {
    throw new InvalidIdError("not a UUID");
  }

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  const out: string[] = [ALPHABET[((bytes[0] ?? 0) & 0xe0) >> 5] ?? "0"];
  let bit = 3;
  for (let i = 1; i < ENCODED_LENGTH; i++) {
    let value = 0;
    for (let n = 0; n < 5; n++) {
      const byteIndex = bit >> 3;
      const bitIndex = bit & 7;
      value = (value << 1) | (((bytes[byteIndex] ?? 0) >> (7 - bitIndex)) & 1);
      bit++;
    }
    out.push(ALPHABET[value] ?? "0");
  }
  return out.join("");
}

function toHyphenated(bytes: Uint8Array): string {
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}
