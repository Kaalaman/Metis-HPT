const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * Zufällige Kennung (16 Zeichen, a–z und 0–9).
 * Bewusst nicht crypto.randomUUID(): das gibt es im Browser nur über HTTPS,
 * die App läuft im Heimnetz aber über HTTP.
 */
export function newId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}
