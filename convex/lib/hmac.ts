/**
 * Runtime-agnostic HMAC-SHA256 request signing and verification using Web Crypto.
 * Compatible with Convex V8 isolates and Node.js runtimes.
 */

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const IDEMPOTENCY_HEADER = "x-lendloop-idempotency-key";
export const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

export type VerificationResult =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Canonical string signed for GET requests that carry no HTTP body.
 */
export function buildCanonicalGetMessage(method: string, pathname: string): string {
  return `${method.toUpperCase()}:${pathname}`;
}

/**
 * Builds the timestamp-bound message string hashed by HMAC-SHA256.
 * Binding the Unix epoch second prevents replay attacks with captured signatures.
 */
export function buildSignedMessage(timestampSec: number, payload: string): string {
  return `${timestampSec}.${payload}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

async function importHmacKey(
  secret: string,
  usage: "sign" | "verify"
): Promise<CryptoKey> {
  const keyBytes = new TextEncoder().encode(secret);
  return crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: { name: "SHA-256" } },
    false,
    [usage]
  );
}

/**
 * Signs a payload with HMAC-SHA256 and returns a `sha256=<hex>` header value.
 */
export async function signPayload(
  secret: string,
  timestampSec: number,
  payload: string
): Promise<string> {
  if (!secret) {
    throw new Error("Webhook signing secret is required");
  }
  const key = await importHmacKey(secret, "sign");
  const message = buildSignedMessage(timestampSec, payload);
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return `sha256=${bytesToHex(new Uint8Array(sigBuffer))}`;
}

/**
 * Verifies an incoming HMAC-SHA256 signature and timestamp freshness window.
 * Uses Web Crypto `crypto.subtle.verify` for constant-time comparison.
 */
export async function verifySignedRequest(params: {
  secret: string | undefined;
  signatureHeader: string | null;
  timestampHeader: string | null;
  rawPayload: string;
  nowSec?: number;
  maxDriftSeconds?: number;
}): Promise<VerificationResult> {
  const {
    secret,
    signatureHeader,
    timestampHeader,
    rawPayload,
    nowSec = Math.floor(Date.now() / 1000),
    maxDriftSeconds = MAX_TIMESTAMP_DRIFT_SECONDS,
  } = params;

  if (!secret) {
    return { ok: false, reason: "Missing webhook secret configuration" };
  }
  if (!signatureHeader || !timestampHeader) {
    return { ok: false, reason: "Missing signature or timestamp header" };
  }

  if (!/^\d+$/.test(timestampHeader.trim())) {
    return { ok: false, reason: "Invalid timestamp header" };
  }
  const timestampSec = Number(timestampHeader.trim());
  if (!Number.isSafeInteger(timestampSec)) {
    return { ok: false, reason: "Invalid timestamp range" };
  }

  if (Math.abs(nowSec - timestampSec) > maxDriftSeconds) {
    return { ok: false, reason: "Timestamp outside replay window" };
  }

  const trimmedSig = signatureHeader.trim();
  const hexSig = trimmedSig.startsWith("sha256=")
    ? trimmedSig.slice("sha256=".length)
    : trimmedSig;

  const sigBytes = hexToBytes(hexSig);
  if (!sigBytes) {
    return { ok: false, reason: "Malformed signature encoding" };
  }

  try {
    const key = await importHmacKey(secret, "verify");
    const message = buildSignedMessage(timestampSec, rawPayload);
    const dataBytes = new TextEncoder().encode(message);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    const isValid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigCopy.buffer,
      dataBytes
    );
    return isValid ? { ok: true } : { ok: false, reason: "Invalid signature" };
  } catch {
    return { ok: false, reason: "Signature verification error" };
  }
}
