/*********************************
 * Auth + session + tokens
 *********************************/

function apiSignup(body) {
  ensureDbInitialized_();
  const fullName = clampText(body.fullName || '', 80);
  const email = normalizeEmail(body.email);
  const password = String(body.password || '');
  const confirmPassword = String(body.confirmPassword || '');
  const category = String(body.category || '').toUpperCase();
  const acceptTerms = !!body.acceptTerms;

  if (!fullName) return { ok: false, error: 'Full name is required.' };
  if (!isValidEmail(email)) return { ok: false, error: 'Valid email is required.' };
  if (password !== confirmPassword) return { ok: false, error: 'Passwords do not match.' };
  const pwErr = validatePassword(password);
  if (pwErr) return { ok: false, error: pwErr };
  if (!['STUDENT', 'TEACHER_PROFESSOR', 'SPECIAL'].includes(category)) {
    return { ok: false, error: 'Please select a valid category.' };
  }
  if (!acceptTerms) return { ok: false, error: 'You must accept Terms & Conditions.' };

  const existing = findUserByEmail_(email);
  if (existing) return { ok: false, error: 'An account with this email already exists.' };

  const salt = makeSalt();
  const passwordHash = hashPassword(password, salt);
  const userId = genId('usr');

  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.USERS);
  sh.appendRow([
    userId,
    fullName,
    email,
    passwordHash,
    salt,
    'USER',
    category,
    'PENDING_VERIFICATION',
    nowIso(),
    nowIso(),
    '',
    false
  ]);

  // Create verification token
  const token = randomTokenHex(24);
  const tokenHash = sha256Hex(token);
  const cfg = getConfigMap_();
  const expHours = Number(cfg.verifyEmailExpiryHours || 24);
  const expiresAt = new Date(Date.now() + expHours * 3600 * 1000).toISOString();

  const tsh = getSpreadsheet_().getSheetByName(SHEET_NAMES.TOKENS);
  tsh.appendRow([genId('tok'), email, 'VERIFY_EMAIL', tokenHash, expiresAt, false, nowIso()]);

  // Send email
  const baseUrl = getWebAppBaseUrl_();
  const link = baseUrl ? (baseUrl + '?page=verify_email&token=' + encodeURIComponent(token)) : ('(set Web App URL) token=' + token);
  const subject = 'Verify your sWebStudio account';
  const bodyText = 'Hi ' + fullName + ',\n\nPlease verify your email by clicking this link:\n' + link + '\n\nThis link expires in ' + expHours + ' hours.\n\n- sWebStudio';
  try {
    MailApp.sendEmail({ to: email, subject, body: bodyText });
  } catch (e) {
    // If mail fails, still return ok but warn
    return { ok: true, warning: 'Account created but verification email failed to send. Contact admin.', emailSent: false };
  }

  return { ok: true, message: 'Signup successful. Please check your email to verify your account.', emailSent: true };
}

function apiVerifyEmail(body) {
  ensureDbInitialized_();
  const token = String(body.token || '').trim();
  if (!token) return { ok: false, error: 'Missing token.' };
  const tokenHash = sha256Hex(token);

  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.TOKENS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'Invalid token.' };

  const vals = sh.getRange(2, 1, lastRow - 1, 7).getValues();
  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    const tHash = String(r[3]);
    const type = String(r[2]);
    const used = r[5] === true || String(r[5]).toUpperCase() === 'TRUE';
    const expiresAt = new Date(r[4]);
    if (type === 'VERIFY_EMAIL' && tHash === tokenHash && !used) {
      if (expiresAt.getTime() < Date.now()) return { ok: false, error: 'Token expired. Please resend verification.' };
      // mark used
      sh.getRange(i + 2, 6).setValue(true);
      const email = normalizeEmail(r[1]);
      const user = findUserByEmail_(email);
      if (!user) return { ok: false, error: 'User not found.' };
      updateUserRow_(user.userId, { status: 'ACTIVE', updatedAt: nowIso() });
      return { ok: true, message: 'Email verified. You can now log in.' };
    }
  }
  return { ok: false, error: 'Invalid or used token.' };
}

function apiResendVerification(body) {
  ensureDbInitialized_();
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return { ok: false, error: 'Valid email required.' };
  const user = findUserByEmail_(email);
  if (!user) return { ok: false, error: 'No account found for this email.' };
  if (user.status === 'ACTIVE') return { ok: false, error: 'Account is already verified.' };

  const token = randomTokenHex(24);
  const tokenHash = sha256Hex(token);
  const cfg = getConfigMap_();
  const expHours = Number(cfg.verifyEmailExpiryHours || 24);
  const expiresAt = new Date(Date.now() + expHours * 3600 * 1000).toISOString();

  const tsh = getSpreadsheet_().getSheetByName(SHEET_NAMES.TOKENS);
  tsh.appendRow([genId('tok'), email, 'VERIFY_EMAIL', tokenHash, expiresAt, false, nowIso()]);

  const baseUrl = getWebAppBaseUrl_();
  const link = baseUrl ? (baseUrl + '?page=verify_email&token=' + encodeURIComponent(token)) : ('token=' + token);
  try {
    MailApp.sendEmail({
      to: email,
      subject: 'Verify your sWebStudio account (resend)',
      body: 'Click to verify: ' + link + '\nExpires in ' + expHours + ' hours.'
    });
  } catch (e) {
    return { ok: false, error: 'Failed to send email.' };
  }
  return { ok: true, message: 'Verification email sent.' };
}

function apiLogin(body) {
  ensureDbInitialized_();
  const identifier = String(body.identifier || '').trim();
  const password = String(body.password || '');
  if (!identifier || !password) return { ok: false, error: 'Identifier and password are required.' };

  let user = null;
  if (identifier.toLowerCase() === 'sudo') {
    const users = readAllUsers_();
    user = users.find(u => u.roleType === 'SUPERUSER' && String(u.email).toLowerCase() === 'sudo') || null;
  } else {
    user = findUserByEmail_(normalizeEmail(identifier));
  }
  if (!user) return { ok: false, error: 'Invalid credentials.' };
  if (user.status !== 'ACTIVE') {
    if (user.status === 'PENDING_VERIFICATION') return { ok: false, error: 'Please verify your email before logging in.' };
    return { ok: false, error: 'Account is disabled.' };
  }

  const hash = hashPassword(password, user.salt);
  if (hash !== user.passwordHash) return { ok: false, error: 'Invalid credentials.' };

  // Create session
  const sessionToken = randomTokenHex(32);
  const tokenHash = sha256Hex(sessionToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(); // 7 days

  const ssh = getSpreadsheet_().getSheetByName(SHEET_NAMES.SESSIONS);
  ssh.appendRow([genId('ses'), user.userId, tokenHash, expiresAt, nowIso(), false]);

  updateUserRow_(user.userId, { lastLoginAt: nowIso(), updatedAt: nowIso() });

  const privileges = computeEffectivePrivileges_(user);
  return {
    ok: true,
    sessionToken,
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      roleType: user.roleType,
      category: user.category,
      mustChangePassword: user.mustChangePassword
    },
    privileges
  };
}

function apiLogout(body) {
  ensureDbInitialized_();
  const sessionToken = String(body.sessionToken || '').trim();
  if (!sessionToken) return { ok: true };
  const tokenHash = sha256Hex(sessionToken);
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.SESSIONS);
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const vals = sh.getRange(2, 1, lastRow - 1, 6).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][2]) === tokenHash) {
        sh.getRange(i + 2, 6).setValue(true);
        break;
      }
    }
  }
  return { ok: true };
}

function validateSession_(sessionToken) {
  ensureDbInitialized_();
  if (!sessionToken) return null;
  const tokenHash = sha256Hex(sessionToken);
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.SESSIONS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return null;
  const vals = sh.getRange(2, 1, lastRow - 1, 6).getValues();
  let session = null;
  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    if (String(r[2]) === tokenHash) {
      const revoked = r[5] === true || String(r[5]).toUpperCase() === 'TRUE';
      const expiresAt = new Date(r[3]);
      if (revoked || expiresAt.getTime() < Date.now()) return null;
      session = { sessionId: r[0], userId: r[1], expiresAt: r[3] };
      break;
    }
  }
  if (!session) return null;
  const user = findUserById_(session.userId);
  if (!user || user.status !== 'ACTIVE') return null;
  return { user, session };
}

function apiGetSession(sessionToken) {
  const v = validateSession_(sessionToken);
  if (!v) return { ok: false, error: 'Invalid session' };
  const privileges = computeEffectivePrivileges_(v.user);
  const cfg = getConfigMap_();
  return {
    ok: true,
    user: {
      userId: v.user.userId,
      fullName: v.user.fullName,
      email: v.user.email,
      roleType: v.user.roleType,
      category: v.user.category,
      mustChangePassword: v.user.mustChangePassword
    },
    privileges,
    configPublic: {
      appName: cfg.appName || 'sWebStudio',
      disclaimerText: cfg.disclaimerText || '',
      termsText: cfg.termsText || '',
      creditsText: cfg.creditsText || '',
      adminEmail: cfg.adminEmail || ''
    }
  };
}

function apiForgotPassword(body) {
  ensureDbInitialized_();
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return { ok: false, error: 'Valid email required.' };
  const user = findUserByEmail_(email);
  if (!user) return { ok: true, message: 'If an account exists, a reset email has been sent.' }; // do not leak

  const token = randomTokenHex(24);
  const tokenHash = sha256Hex(token);
  const cfg = getConfigMap_();
  const expMin = Number(cfg.passwordResetExpiryMinutes || 60);
  const expiresAt = new Date(Date.now() + expMin * 60 * 1000).toISOString();

  const tsh = getSpreadsheet_().getSheetByName(SHEET_NAMES.TOKENS);
  tsh.appendRow([genId('tok'), email, 'RESET_PASSWORD', tokenHash, expiresAt, false, nowIso()]);

  const baseUrl = getWebAppBaseUrl_();
  const link = baseUrl ? (baseUrl + '?page=reset_password&token=' + encodeURIComponent(token)) : ('token=' + token);
  try {
    MailApp.sendEmail({
      to: email,
      subject: 'Reset your sWebStudio password',
      body: 'Click to reset your password: ' + link + '\nThis link expires in ' + expMin + ' minutes.'
    });
  } catch (e) {
    return { ok: false, error: 'Failed to send reset email.' };
  }
  return { ok: true, message: 'If an account exists, a reset email has been sent.' };
}

function apiResetPassword(body) {
  ensureDbInitialized_();
  const token = String(body.token || '').trim();
  const newPassword = String(body.newPassword || '');
  if (!token) return { ok: false, error: 'Missing token.' };
  const pwErr = validatePassword(newPassword);
  if (pwErr) return { ok: false, error: pwErr };

  const tokenHash = sha256Hex(token);
  const sh = getSpreadsheet_().getSheetByName(SHEET_NAMES.TOKENS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'Invalid token.' };
  const vals = sh.getRange(2, 1, lastRow - 1, 7).getValues();
  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    if (String(r[2]) === 'RESET_PASSWORD' && String(r[3]) === tokenHash && !(r[5] === true || String(r[5]).toUpperCase() === 'TRUE')) {
      const expiresAt = new Date(r[4]);
      if (expiresAt.getTime() < Date.now()) return { ok: false, error: 'Token expired.' };
      sh.getRange(i + 2, 6).setValue(true);
      const email = normalizeEmail(r[1]);
      const user = findUserByEmail_(email);
      if (!user) return { ok: false, error: 'User not found.' };
      const salt = makeSalt();
      const passwordHash = hashPassword(newPassword, salt);
      updateUserRow_(user.userId, { passwordHash, salt, mustChangePassword: false, updatedAt: nowIso() });
      return { ok: true, message: 'Password reset successful. Please log in.' };
    }
  }
  return { ok: false, error: 'Invalid or used token.' };
}