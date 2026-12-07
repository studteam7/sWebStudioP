/*********************************
 * Admin APIs (Superuser only)
 *********************************/

function requireSuperuser_(sessionToken) {
  const v = validateSession_(sessionToken);
  if (!v) return { ok: false, error: 'Invalid session.' };
  if (v.user.roleType !== 'SUPERUSER') return { ok: false, error: 'Forbidden: superuser only.' };
  return { ok: true, user: v.user };
}

function apiAdminSetAdminEmail(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const adminEmail = normalizeEmail(body.adminEmail);
  if (!isValidEmail(adminEmail)) return { ok: false, error: 'Valid admin email required.' };
  setConfigValue_('adminEmail', adminEmail);
  return { ok: true, message: 'Admin email updated.', adminEmail };
}

function apiAdminGetConfig(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const cfg = getConfigMap_();
  return { ok: true, config: cfg };
}

function apiAdminUpdateContent(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const disclaimerText = String(body.disclaimerText || '');
  const termsText = String(body.termsText || '');
  const creditsText = String(body.creditsText || '');
  setConfigValue_('disclaimerText', disclaimerText);
  setConfigValue_('termsText', termsText);
  setConfigValue_('creditsText', creditsText);
  return { ok: true, message: 'Content updated.' };
}

function apiAdminListCategoriesPrivileges(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const cats = ['STUDENT', 'TEACHER_PROFESSOR', 'SPECIAL'];
  const out = {};
  cats.forEach(c => {
    out[c] = getCategoryPrivilegesMap_(c);
  });
  return { ok: true, privilegesByCategory: out };
}

function apiAdminUpdateCategoryPrivileges(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const category = String(body.category || '').toUpperCase();
  if (!['STUDENT', 'TEACHER_PROFESSOR', 'SPECIAL'].includes(category)) {
    return { ok: false, error: 'Invalid category.' };
  }
  const privileges = body.privileges || {};
  Object.keys(privileges).forEach(pk => {
    setCategoryPrivilege_(category, pk, privileges[pk]);
  });
  return { ok: true, message: 'Category privileges updated.' };
}

function apiAdminSearchUsers(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const q = String(body.q || '').trim().toLowerCase();
  const users = readAllUsers_().filter(u => u.roleType !== 'SUPERUSER');
  const filtered = q
    ? users.filter(u =>
        String(u.fullName || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q)
      )
    : users;
  // return safe fields
  const safe = filtered.map(u => ({
    userId: u.userId,
    fullName: u.fullName,
    email: u.email,
    category: u.category,
    status: u.status,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt
  }));
  return { ok: true, users: safe };
}

function apiAdminGetUser(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const userId = String(body.userId || '');
  const user = findUserById_(userId);
  if (!user || user.roleType === 'SUPERUSER') return { ok: false, error: 'User not found.' };
  const overrides = getUserOverrideMap_(userId);
  return {
    ok: true,
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      category: user.category,
      status: user.status,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastLoginAt: user.lastLoginAt
    },
    overrides
  };
}

function apiAdminUpdateUser(body) {
  const auth = requireSuperuser_(body.sessionToken);
  if (!auth.ok) return auth;
  const userId = String(body.userId || '');
  const user = findUserById_(userId);
  if (!user || user.roleType === 'SUPERUSER') return { ok: false, error: 'User not found.' };

  const patch = { updatedAt: nowIso() };
  if (body.category) {
    const cat = String(body.category).toUpperCase();
    if (!['STUDENT', 'TEACHER_PROFESSOR', 'SPECIAL'].includes(cat)) {
      return { ok: false, error: 'Invalid category.' };
    }
    patch.category = cat;
  }
  if (body.status) {
    const st = String(body.status).toUpperCase();
    if (!['ACTIVE', 'DISABLED', 'PENDING_VERIFICATION'].includes(st)) {
      return { ok: false, error: 'Invalid status.' };
    }
    patch.status = st;
  }
  updateUserRow_(userId, patch);

  // Overrides
  if (body.privilegeOverrides && typeof body.privilegeOverrides === 'object') {
    const ov = body.privilegeOverrides;
    Object.keys(ov).forEach(pk => {
      const val = ov[pk];
      if (val === null || val === '') {
        clearUserOverride_(userId, pk);
      } else {
        setUserOverride_(userId, pk, val);
      }
    });
  }

  return { ok: true, message: 'User updated.' };
}

function apiGetPublicContent() {
  ensureDbInitialized_();
  const cfg = getConfigMap_();
  return {
    ok: true,
    appName: cfg.appName || 'sWebStudio',
    disclaimerText: cfg.disclaimerText || '',
    termsText: cfg.termsText || '',
    creditsText: cfg.creditsText || ''
  };
}