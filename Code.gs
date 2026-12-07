/**
 * sWebStudio - Google Apps Script Web App entrypoints
 * Action routing via GET/POST: { action, ... }
 */

const SHEET_NAMES = {
  USERS: 'Users',
  TOKENS: 'EmailTokens',
  SESSIONS: 'Sessions',
  CATEGORY_PRIVS: 'CategoryPrivileges',
  USER_PRIV_OVERRIDES: 'UserPrivilegeOverrides',
  CONFIG: 'Config',
  AUDIT: 'AuditLog'
};

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'serveApp';
    if (action === 'serveApp') {
      return HtmlService.createHtmlOutputFromFile('index')
        .setTitle('sWebStudio')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    // Simple GET actions
    if (action === 'getPublicContent') {
      return jsonOut(apiGetPublicContent());
    }
    if (action === 'getSession') {
      const sessionToken = (e && e.parameter && e.parameter.sessionToken) || '';
      return jsonOut(apiGetSession(sessionToken));
    }
    return jsonOut({ ok: false, error: 'Unknown GET action' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const body = parsePostBody(e);
    const action = body.action;

    // Public
    if (action === 'signup') return jsonOut(apiSignup(body));
    if (action === 'login') return jsonOut(apiLogin(body));
    if (action === 'verifyEmail') return jsonOut(apiVerifyEmail(body));
    if (action === 'resendVerification') return jsonOut(apiResendVerification(body));
    if (action === 'forgotPassword') return jsonOut(apiForgotPassword(body));
    if (action === 'resetPassword') return jsonOut(apiResetPassword(body));
    if (action === 'logout') return jsonOut(apiLogout(body));

    // Admin (session required inside)
    if (action === 'adminSetAdminEmail') return jsonOut(apiAdminSetAdminEmail(body));
    if (action === 'adminGetConfig') return jsonOut(apiAdminGetConfig(body));
    if (action === 'adminUpdateContent') return jsonOut(apiAdminUpdateContent(body));
    if (action === 'adminListCategoriesPrivileges') return jsonOut(apiAdminListCategoriesPrivileges(body));
    if (action === 'adminUpdateCategoryPrivileges') return jsonOut(apiAdminUpdateCategoryPrivileges(body));
    if (action === 'adminSearchUsers') return jsonOut(apiAdminSearchUsers(body));
    if (action === 'adminGetUser') return jsonOut(apiAdminGetUser(body));
    if (action === 'adminUpdateUser') return jsonOut(apiAdminUpdateUser(body));

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function parsePostBody(e) {
  if (!e) return {};
  if (e.postData && e.postData.contents) {
    try {
      return JSON.parse(e.postData.contents);
    } catch (e2) {
      return {};
    }
  }
  // fallback form params
  return e.parameter || {};
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Health
function ping() {
  return { ok: true, time: new Date().toISOString() };
}