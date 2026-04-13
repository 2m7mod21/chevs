/**
 * KeyManager Service
 *
 * SECURITY ARCHITECTURE:
 * - AES-128 keys are generated per video (never reused)
 * - Keys are stored on the filesystem in a directory NOT served by Express
 *   (or in a secrets manager in production)
 * - The DB stores only the key ID (a UUID), never the key bytes
 * - Keys are delivered to the player ONLY after JWT validation
 * - Key files are named by UUID with no extension, preventing guessing
 * - In production, replace filesystem storage with AWS KMS or HashiCorp Vault
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// Keys directory — MUST be outside the web-served directory
const KEYS_DIR = process.env.KEYS_DIR || path.join(__dirname, '../../keys');

// Ensure the keys directory exists and is not world-readable
if (!fs.existsSync(KEYS_DIR)) {
  fs.mkdirSync(KEYS_DIR, { recursive: true, mode: 0o700 });
}

/**
 * Generate a new AES-128 key (16 bytes) and persist it.
 * Returns the key ID (UUID) used to reference it later.
 */
function generateKey() {
  const keyId = uuidv4();
  const keyBytes = crypto.randomBytes(16); // AES-128 = 16 bytes
  const keyPath = path.join(KEYS_DIR, keyId);

  // Store raw binary key bytes
  fs.writeFileSync(keyPath, keyBytes, { mode: 0o600 }); // owner read-only

  return keyId;
}

/**
 * Retrieve key bytes by ID.
 * Returns Buffer or null if not found.
 * SECURITY: Only call this after authentication has been verified.
 */
function getKeyBytes(keyId) {
  // Sanitize: prevent path traversal
  if (!keyId || !/^[0-9a-f-]{36}$/.test(keyId)) {
    throw new Error('Invalid key ID format');
  }

  const keyPath = path.join(KEYS_DIR, keyId);

  // Ensure the resolved path is within KEYS_DIR (defense in depth)
  const resolvedPath = path.resolve(keyPath);
  const resolvedBase = path.resolve(KEYS_DIR);
  if (!resolvedPath.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal detected');
  }

  if (!fs.existsSync(keyPath)) {
    return null;
  }

  return fs.readFileSync(keyPath);
}

/**
 * Get key as a hex string (used in FFmpeg key file generation).
 */
function getKeyHex(keyId) {
  const bytes = getKeyBytes(keyId);
  if (!bytes) return null;
  return bytes.toString('hex');
}

/**
 * Delete a key (call when video is permanently deleted).
 */
function deleteKey(keyId) {
  if (!keyId || !/^[0-9a-f-]{36}$/.test(keyId)) return;
  const keyPath = path.join(KEYS_DIR, keyId);
  if (fs.existsSync(keyPath)) {
    // Overwrite with zeros before deleting (secure erase)
    const size = fs.statSync(keyPath).size;
    fs.writeFileSync(keyPath, Buffer.alloc(size, 0));
    fs.unlinkSync(keyPath);
  }
}

module.exports = { generateKey, getKeyBytes, getKeyHex, deleteKey };
