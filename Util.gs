/*********************************
 * Utilities: hashing, tokens, validation
 *********************************/

function nowIso() {
  return new Date().toISOString();
}

function genId(prefix) {
  prefix = prefix || 'id';
  return prefix + '_' + Utilities.getUuid();
}

function randomTokenHex(bytesLen) {
  bytesLen = bytesLen || 24;
  const bytes = [];
  for (let i = 0; i < bytesLen; i++) {
    bytes.push(Math.floor(Math.random() * 256));
  }
  return bytes.map(b => ('0' + b.toString(16)).slice(-2)).join('');
}

function sha256Hex(str) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function hashPassword(password, salt) {
  // Simple salted SHA-256 (documented). For production consider stronger KDF.
  return sha256Hex(salt + '::' + password);
}

function makeSalt() {
  return randomTokenHex(16);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  email = normalizeEmail(email);
  // Basic validation
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password) {
  const p = String(password || '');
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(p)) return 'Password must contain at least one letter.';
  if (!/[0-9]/.test(p)) return 'Password must contain at least one number.';
  return '';
}

function clampText(s, maxLen) {
  s = String(s || '');
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen);
}

function getWebAppBaseUrl_() {
  // When deployed as Web App, ScriptApp.getService().getUrl() gives base URL
  try {
    return ScriptApp.getService().getUrl();
  } catch (e) {
    return '';
  }
}