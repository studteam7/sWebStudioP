/*********************************
 * DB helpers (Google Sheets)
 *********************************/

function getSpreadsheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No active spreadsheet. Bind this Apps Script to a Google Sheet.');
  return ss;
}

function getOrCreateSheet_(name, headers) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (headers && headers.length) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    }
  } else {
    // Ensure headers exist
    if (headers && headers.length) {
      const lastCol = sh.getLastColumn();
      if (lastCol === 0) {
        sh.getRange(1, 1, 1, headers.length).setValues([headers]);
        sh.setFrozenRows(1);
      }
    }
  }
  return sh;
}

function ensureDbInitialized_() {
  // Users
  getOrCreateSheet_(SHEET_NAMES.USERS, [
    'userId','fullName','email','passwordHash','salt','roleType','category','status',
    'createdAt','updatedAt','lastLoginAt','mustChangePassword'
  ]);
  // Tokens
  getOrCreateSheet_(SHEET_NAMES.TOKENS, [
    'tokenId','email','type','tokenHash','expiresAt','used','createdAt'
  ]);
  // Sessions
  getOrCreateSheet_(SHEET_NAMES.SESSIONS, [
    'sessionId','userId','tokenHash','expiresAt','createdAt','revoked'
  ]);
  // CategoryPrivileges
  getOrCreateSheet_(SHEET_NAMES.CATEGORY_PRIVS, ['category','privilegeKey','privilegeValue']);
  // UserPrivilegeOverrides
  getOrCreateSheet_(SHEET_NAMES.USER_PRIV_OVERRIDES, ['userId','privilegeKey','privilegeValue','updatedAt']);
  // Config
  const cfg = getOrCreateSheet_(SHEET_NAMES.CONFIG, ['key','value']);
  // Audit
  getOrCreateSheet_(SHEET_NAMES.AUDIT, ['timestamp','actorUserId','action','details']);

  seedDefaults_();
}

function seedDefaults_() {
  const ss = getSpreadsheet_();

  // Config defaults
  const cfgSh = ss.getSheetByName(SHEET_NAMES.CONFIG);
  const cfgMap = readKeyValueSheet_(cfgSh);
  const defaults = {
    adminEmail: cfgMap.adminEmail || '',
    disclaimerText: cfgMap.disclaimerText || 'This is a learning tool. Use responsibly.',
    termsText: cfgMap.termsText || 'By using sWebStudio you agree to use it responsibly and lawfully.',
    creditsText: cfgMap.creditsText || 'Built with HTML, CSS, JavaScript, and Google Apps Script.',
    appName: 'sWebStudio',
    passwordResetExpiryMinutes: String(cfgMap.passwordResetExpiryMinutes || '60'),
    verifyEmailExpiryHours: String(cfgMap.verifyEmailExpiryHours || '24')
  };
  Object.keys(defaults).forEach(k => {
    if (!cfgMap.hasOwnProperty(k) || cfgMap[k] === '' || cfgMap[k] === null) {
      setConfigValue_(k, defaults[k]);
    }
  });

  // Category privileges defaults
  const cpSh = ss.getSheetByName(SHEET_NAMES.CATEGORY_PRIVS);
  const existing = readCategoryPrivilegesAll_();
  const defaultPrivs = {
    STUDENT: { can_compile: 'true', can_save_snippets: 'false', can_load_snippets: 'false', can_export: 'true', can_use_console: 'true', max_projects: '5' },
    TEACHER_PROFESSOR: { can_compile: 'true', can_save_snippets: 'true', can_load_snippets: 'true', can_export: 'true', can_use_console: 'true', max_projects: '50' },
    SPECIAL: { can_compile: 'true', can_save_snippets: 'true', can_load_snippets: 'true', can_export: 'true', can_use_console: 'true', max_projects: '20' }
  };
  ['STUDENT','TEACHER_PROFESSOR','SPECIAL'].forEach(cat => {
    Object.keys(defaultPrivs[cat]).forEach(pk => {
      const key = cat + '||' + pk;
      if (!existing[key]) {
        cpSh.appendRow([cat, pk, defaultPrivs[cat][pk]]);
      }
    });
  });

  // Superuser seed: sudo / admin123
  const usersSh = ss.getSheetByName(SHEET_NAMES.USERS);
  const users = readAllUsers_();
  const hasSudo = users.some(u => u.roleType === 'SUPERUSER' && String(u.email).toLowerCase() === 'sudo');
  if (!hasSudo) {
    const salt = makeSalt();
    const passHash = hashPassword('admin123', salt);
    usersSh.appendRow([
      genId('usr'),
      'Superuser',
      'sudo',
      passHash,
      salt,
      'SUPERUSER',
      '',
      'ACTIVE',
      nowIso(),
      nowIso(),
      '',
      true
    ]);
  }
}

function readKeyValueSheet_(sh) {
  const out = {};
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return out;
  const vals = sh.getRange(2, 1, lastRow - 1, 2).getValues();
  vals.forEach(r => {
    const k = String(r[0] || '').trim();
    if (k) out[k] = r[1];
  });
  return out;
}

function setConfigValue_(key, value) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.CONFIG);
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const vals = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === key) {
        sh.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sh.appendRow([key, value]);
}

function getConfigMap_() {
  ensureDbInitialized_();
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.CONFIG);
  return readKeyValueSheet_(sh);
}

function readAllUsers_() {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USERS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const vals = sh.getRange(2, 1, lastRow - 1, 12).getValues();
  return vals.map(r => ({
    userId: r[0],
    fullName: r[1],
    email: r[2],
    passwordHash: r[3],
    salt: r[4],
    roleType: r[5],
    category: r[6],
    status: r[7],
    createdAt: r[8],
    updatedAt: r[9],
    lastLoginAt: r[10],
    mustChangePassword: r[11] === true || String(r[11]).toUpperCase() === 'TRUE'
  }));
}

function findUserByEmail_(email) {
  const e = normalizeEmail(email);
  return readAllUsers_().find(u => normalizeEmail(u.email) === e) || null;
}

function findUserById_(userId) {
  return readAllUsers_().find(u => String(u.userId) === String(userId)) || null;
}

function updateUserRow_(userId, patch) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USERS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return false;
  const vals = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  let rowIndex = -1;
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]) === String(userId)) { rowIndex = i + 2; break; }
  }
  if (rowIndex < 0) return false;

  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  headers.forEach((h, idx) => {
    if (patch.hasOwnProperty(h)) {
      sh.getRange(rowIndex, idx + 1).setValue(patch[h]);
    }
  });
  return true;
}

function readCategoryPrivilegesAll_() {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.CATEGORY_PRIVS);
  const lastRow = sh.getLastRow();
  const map = {};
  if (lastRow < 2) return map;
  const vals = sh.getRange(2, 1, lastRow - 1, 3).getValues();
  vals.forEach(r => {
    const cat = String(r[0] || '');
    const pk = String(r[1] || '');
    if (cat && pk) map[cat + '||' + pk] = String(r[2]);
  });
  return map;
}

function getCategoryPrivilegesMap_(category) {
  const all = readCategoryPrivilegesAll_();
  const out = {};
  Object.keys(all).forEach(k => {
    if (k.startsWith(category + '||')) {
      out[k.split('||')[1]] = all[k];
    }
  });
  return out;
}

function setCategoryPrivilege_(category, privilegeKey, privilegeValue) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.CATEGORY_PRIVS);
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const vals = sh.getRange(2, 1, lastRow - 1, 2).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === category && String(vals[i][1]) === privilegeKey) {
        sh.getRange(i + 2, 3).setValue(String(privilegeValue));
        return;
      }
    }
  }
  sh.appendRow([category, privilegeKey, String(privilegeValue)]);
}

function getUserOverrideMap_(userId) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USER_PRIV_OVERRIDES);
  const lastRow = sh.getLastRow();
  const out = {};
  if (lastRow < 2) return out;
  const vals = sh.getRange(2, 1, lastRow - 1, 3).getValues();
  vals.forEach(r => {
    if (String(r[0]) === String(userId)) {
      out[String(r[1])] = String(r[2]);
    }
  });
  return out;
}

function setUserOverride_(userId, privilegeKey, privilegeValue) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USER_PRIV_OVERRIDES);
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const vals = sh.getRange(2, 1, lastRow - 1, 2).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === String(userId) && String(vals[i][1]) === privilegeKey) {
        sh.getRange(i + 2, 3).setValue(String(privilegeValue));
        sh.getRange(i + 2, 4).setValue(nowIso());
        return;
      }
    }
  }
  sh.appendRow([userId, privilegeKey, String(privilegeValue), nowIso()]);
}

function clearUserOverride_(userId, privilegeKey) {
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USER_PRIV_OVERRIDES);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return;
  const vals = sh.getRange(2, 1, lastRow - 1, 2).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(userId) && String(vals[i][1]) === privilegeKey) {
      sh.deleteRow(i + 2);
    }
  }
}

function computeEffectivePrivileges_(user) {
  if (!user || user.roleType === 'SUPERUSER') {
    return { isSuperuser: true, can_compile: true, can_save_snippets: true, can_load_snippets: true, can_export: true, can_use_console: true, max_projects: 999 };
  }
  const cat = String(user.category || '').toUpperCase();
  const base = getCategoryPrivilegesMap_(cat);
  const overrides = getUserOverrideMap_(user.userId);
  const effective = Object.assign({}, base, overrides);
  // normalize types
  const out = {};
  Object.keys(effective).forEach(k => {
    const v = String(effective[k]);
    if (v === 'true') out[k] = true;
    else if (v === 'false') out[k] = false;
    else if (!isNaN(Number(v)) && v.trim() !== '') out[k] = Number(v);
    else out[k] = v;
  });
  return out;
}