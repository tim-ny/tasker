/**
 * PIN hashing (spec §3): PBKDF2-SHA256 via WebCrypto with a high iteration
 * count and a server-side pepper. Argon2id is not available natively on
 * Workers; PBKDF2 keeps us inside the CPU budget without WASM.
 *
 * Stored format: `pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>`
 * The pepper is mixed into the PBKDF2 input, never stored with the hash.
 */

const ALGO = "pbkdf2-sha256";
/**
 * Workers' WebCrypto rejects iteration counts above 100_000 (platform CPU
 * guard), so 100k is the strongest PBKDF2 allowed here — spec §3/§10.
 * The stored format carries the count, so hashes stay verifiable if this
 * ever changes (or on other platforms).
 */
export const DEFAULT_ITERATIONS = 100_000;

async function derive(password: string, pepper: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${pepper}\u0000${password}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Constant-time comparison; length differences are not secret (format is fixed). */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

export async function hashPassword(
  password: string,
  pepper: string,
  iterations: number = DEFAULT_ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, pepper, salt, iterations);
  return `${ALGO}$${iterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPassword(password: string, pepper: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== ALGO) return false;
  const iterations = Number(parts[1]);
  const [saltPart, hashPart] = [parts[2], parts[3]];
  if (!Number.isInteger(iterations) || iterations < 1 || !saltPart || !hashPart) return false;
  let expected: Uint8Array;
  try {
    expected = fromBase64(hashPart);
    const actual = await derive(password, pepper, fromBase64(saltPart), iterations);
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}
