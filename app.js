/***********************
 * sWebStudio Frontend
 ***********************/
const APP_KEY = 'sws_session';
let state = {
  sessionToken: localStorage.getItem(APP_KEY) || '',
  user: null,
  privileges: null,
  publicContent: null,
  adminCategoryPrivs: null,
  editingUserId: null
};

const $ = (id) => document.getElementById(id);

// Use google.script.run style is NOT available in this separated setup; we call Web App URL.
// If opened inside Apps Script HtmlService, relative calls work. For external hosting, set API_BASE.

const API_BASE = 'https://script.google.com/macros/s/AKfycbziUtQQL6c2qYdjOtBdKhb6bD3M42eK64cT3GpVVTs8KJalmp4ubsMcNssZQeiSsM0C/exec'; // same origin when served by Apps Script
function apiUrl() {
  return API_BASE + ''; // doGet/doPost to same URL
}

async function apiPost(action, payload = {}) {
  const body = Object.assign({ action }, payload);
  const res = await fetch(apiUrl() || (window.location.origin + window.location.pathname.split('?')[0]), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids preflight in some GAS setups
    body: JSON.stringify(body)
  });
  return res.json();
}

async function apiGet(action, params = {}) {
  const usp = new URLSearchParams(Object.assign({ action }, params));
  const url = (apiUrl() || window.location.href.split('?')[0]) + '?' + usp.toString();
  const res = await fetch(url);
  return res.json();
}

function showNotice(elId, msg, ok = true) {
  const el = $(elId);
  if (!el) return;
  el.className = 'notice show ' + (ok ? 'ok' : 'err');
  el.textContent = msg;
}

function hideViews() {
  document.querySelectorAll('.view').forEach(v => v.style.display = 'none');
}

function navigateTo(view, params = {}) {
  hideViews();
  if (view === 'login') $('view-login').style.display = 'block';
  if (view === 'signup') $('view-signup').style.display = 'block';
  if (view === 'forgot') $('view-forgot').style.display = 'block';
  if (view === 'reset') {
    $('view-reset').style.display = 'block';
    state.resetToken = params.token || state.resetToken || '';
  }
  if (view === 'verify') $('view-verify').style.display = 'block';
  if (view === 'app') $('view-app').style.display = 'block';
  if (view === 'admin') $('view-admin').style.display = 'block';
  updateTopbar();
}

function updateTopbar() {
  const loggedIn = !!state.user;
  $('userBadge').style.display = loggedIn ? 'inline-flex' : 'none';
  $('btnLogout').style.display = loggedIn ? 'inline-flex' : 'none';
  $('btnAdmin').style.display = (loggedIn && state.user.roleType === 'SUPERUSER') ? 'inline-flex' : 'none';
  if (loggedIn) {
    $('userBadge').textContent = state.user.fullName + (state.user.category ? (' • ' + state.user.category) : '') + (state.user.roleType === 'SUPERUSER' ? ' • SUPERUSER' : '');
  }
}

async function bootstrap() {
  $('yearSpan').textContent = new Date().getFullYear();

  // Handle query params (verify/reset)
  const qp = new URLSearchParams(window.location.search);
  const page = qp.get('page');
  const token = qp.get('token');

  // Load public content
  try {
    const pub = await apiGet('getPublicContent');
    if (pub && pub.ok) state.publicContent = pub;
  } catch (e) {
    console.warn('Public content load failed', e);
  }

  if (page === 'verify_email' && token) {
    navigateTo('verify');
    $('verifyTitle').textContent = 'Verifying...';
    $('verifyMsg').textContent = 'Please wait while we verify your email.';
    try {
      const r = await apiPost('verifyEmail', { token });
      if (r.ok) {
        $('verifyTitle').textContent = 'Email verified';
        $('verifyMsg').textContent = r.message || 'You can now log in.';
      } else {
        $('verifyTitle').textContent = 'Verification failed';
        $('verifyMsg').textContent = r.error || 'Invalid or expired token.';
      }
    } catch (e) {
      $('verifyTitle').textContent = 'Verification failed';
      $('verifyMsg').textContent = 'Network/error occurred.';
    }
    return;
  }

  if (page === 'reset_password' && token) {
    state.resetToken = token;
    navigateTo('reset');
    return;
  }

  // Try session
  if (state.sessionToken) {
    try {
      const s = await apiGet('getSession', { sessionToken: state.sessionToken });
      if (s && s.ok) {
        state.user = s.user;
        state.privileges = s.privileges;
        state.publicContent = Object.assign(state.publicContent || {}, s.configPublic || {});
        onLoggedIn();
        return;
      } else {
        localStorage.removeItem(APP_KEY);
        state.sessionToken = '';
      }
    } catch (e) {
      console.warn('Session check failed', e);
    }
  }

  navigateTo('login');
}

function onLoggedIn() {
  updateTopbar();
  if (state.user.roleType === 'SUPERUSER') {
    navigateTo('admin');
    loadAdminData();
  } else {
    navigateTo('app');
    applyPrivilegesToUI();
  }
}

function applyPrivilegesToUI() {
  const p = state.privileges || {};
  // Console visibility
  $('consoleWrap').style.display = p.can_use_console ? 'block' : 'none';
}

// LOGIN
$('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const identifier = $('loginIdentifier').value.trim();
  const password = $('loginPassword').value;
  try {
    const r = await apiPost('login', { identifier, password });
    if (!r.ok) {
      showNotice('loginNotice', r.error || 'Login failed', false);
      return;
    }
    state.sessionToken = r.sessionToken;
    state.user = r.user;
    state.privileges = r.privileges;
    localStorage.setItem(APP_KEY, state.sessionToken);
    showNotice('loginNotice', 'Login successful.', true);
    setTimeout(() => onLoggedIn(), 300);
  } catch (err) {
    showNotice('loginNotice', 'Network error. Please try again.', false);
  }
});

// SIGNUP
$('formSignup').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    fullName: $('suName').value.trim(),
    email: $('suEmail').value.trim(),
    category: $('suCategory').value,
    password: $('suPassword').value,
    confirmPassword: $('suConfirm').value,
    acceptTerms: $('suTerms').checked
  };
  try {
    const r = await apiPost('signup', payload);
    if (!r.ok) {
      showNotice('signupNotice', r.error || 'Signup failed', false);
      return;
    }
    showNotice('signupNotice', r.message || 'Signup successful. Check your email.', true);
    $('formSignup').reset();
  } catch (err) {
    showNotice('signupNotice', 'Network error. Please try again.', false);
  }
});

// FORGOT
$('formForgot').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('fpEmail').value.trim();
  try {
    const r = await apiPost('forgotPassword', { email });
    showNotice('forgotNotice', r.message || (r.ok ? 'If account exists, email sent.' : (r.error || 'Failed')), r.ok);
  } catch (err) {
    showNotice('forgotNotice', 'Network error.', false);
  }
});

// RESET
$('formReset').addEventListener('submit', async (e) => {
  e.preventDefault();
  const newPassword = $('rpPassword').value;
  const confirm = $('rpConfirm').value;
  if (newPassword !== confirm) {
    showNotice('resetNotice', 'Passwords do not match.', false);
    return;
  }
  try {
    const r = await apiPost('resetPassword', { token: state.resetToken || '', newPassword });
    if (!r.ok) {
      showNotice('resetNotice', r.error || 'Reset failed', false);
      return;
    }
    showNotice('resetNotice', r.message || 'Password reset successful.', true);
    setTimeout(() => navigateTo('login'), 900);
  } catch (err) {
    showNotice('resetNotice', 'Network error.', false);
  }
});

// LOGOUT
async function doLogout() {
  try {
    await apiPost('logout', { sessionToken: state.sessionToken });
  } catch (e) {}
  localStorage.removeItem(APP_KEY);
  state.sessionToken = '';
  state.user = null;
  state.privileges = null;
  updateTopbar();
  navigateTo('login');
}

// COMPILER
function runPreview() {
  const html = $('edHtml').value || '';
  const css = $('edCss').value || '';
  const js = $('edJs').value || '';
  const doc = `
    <!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head>
    <body>
      ${html}
      <script>
        (function(){
          const origLog = console.log;
          console.log = function(...args){
            parent.postMessage({type:'sws-console', msg: args.map(a => {try{return typeof a==='object'?JSON.stringify(a):String(a)}catch(e){return String(a)}}).join(' ')}, '*');
            origLog.apply(console,args);
          };
          window.onerror = function(msg, src, line){ parent.postMessage({type:'sws-console', msg: 'Error: '+msg+' (line '+line+')'}, '*'); };
        })();
      <\/script>
      <script>${js}<\/script>
    </body></html>`;
  $('consoleOut').textContent = '';
  $('previewFrame').srcdoc = doc;
}

window.addEventListener('message', (ev) => {
  if (ev.data && ev.data.type === 'sws-console') {
    const out = $('consoleOut');
    out.textContent += (out.textContent ? '\n' : '') + ev.data.msg;
    out.scrollTop = out.scrollHeight;
  }
});

function clearEditors() {
  $('edHtml').value = '';
  $('edCss').value = '';
  $('edJs').value = '';
  $('previewFrame').srcdoc = '';
  $('consoleOut').textContent = '';
}

// ADMIN
async function loadAdminData() {
  try {
    const cfg = await apiPost('adminGetConfig', { sessionToken: state.sessionToken });
    if (cfg && cfg.ok) {
      $('adminEmailInput').value = cfg.config.adminEmail || '';
      $('acDisclaimer').value = cfg.config.disclaimerText || '';
      $('acTerms').value = cfg.config.termsText || '';
      $('acCredits').value = cfg.config.creditsText || '';
    }
    await loadCategoryPrivileges();
  } catch (e) {
    console.warn('Admin load failed', e);
  }
}

async function loadCategoryPrivileges() {
  try {
    const r = await apiPost('adminListCategoriesPrivileges', { sessionToken: state.sessionToken });
    if (r && r.ok) {
      state.adminCategoryPrivs = r.privilegesByCategory || {};
      loadCategoryPrivilegesIntoForm();
    }
  } catch (e) {}
}

function loadCategoryPrivilegesIntoForm() {
  const cat = $('privCatSelect').value;
  const p = (state.adminCategoryPrivs && state.adminCategoryPrivs[cat]) || {};
  $('cp_can_compile').value = String(p.can_compile ?? 'true');
  $('cp_can_save_snippets').value = String(p.can_save_snippets ?? 'false');
  $('cp_can_load_snippets').value = String(p.can_load_snippets ?? 'false');
  $('cp_can_export').value = String(p.can_export ?? 'true');
  $('cp_can_use_console').value = String(p.can_use_console ?? 'true');
  $('cp_max_projects').value = String(p.max_projects ?? '5');
}

async function saveCategoryPrivileges() {
  const category = $('privCatSelect').value;
  const privileges = {
    can_compile: $('cp_can_compile').value,
    can_save_snippets: $('cp_can_save_snippets').value,
    can_load_snippets: $('cp_can_load_snippets').value,
    can_export: $('cp_can_export').value,
    can_use_console: $('cp_can_use_console').value,
    max_projects: $('cp_max_projects').value
  };
  try {
    const r = await apiPost('adminUpdateCategoryPrivileges', { sessionToken: state.sessionToken, category, privileges });
    showNotice('catPrivNotice', r.ok ? (r.message || 'Saved.') : (r.error || 'Failed'), r.ok);
    if (r.ok) loadCategoryPrivileges();
  } catch (e) {
    showNotice('catPrivNotice', 'Network error.', false);
  }
}

$('formAdminEmail').addEventListener('submit', async (e) => {
  e.preventDefault();
  const adminEmail = $('adminEmailInput').value.trim();
  try {
    const r = await apiPost('adminSetAdminEmail', { sessionToken: state.sessionToken, adminEmail });
    showNotice('adminEmailNotice', r.ok ? (r.message || 'Saved.') : (r.error || 'Failed'), r.ok);
  } catch (e) {
    showNotice('adminEmailNotice', 'Network error.', false);
  }
});

$('formAdminContent').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    sessionToken: state.sessionToken,
    disclaimerText: $('acDisclaimer').value,
    termsText: $('acTerms').value,
    creditsText: $('acCredits').value
  };
  try {
    const r = await apiPost('adminUpdateContent', payload);
    showNotice('adminContentNotice', r.ok ? (r.message || 'Saved.') : (r.error || 'Failed'), r.ok);
    if (r.ok) {
      state.publicContent = state.publicContent || {};
      state.publicContent.disclaimerText = payload.disclaimerText;
      state.publicContent.termsText = payload.termsText;
      state.publicContent.creditsText = payload.creditsText;
    }
  } catch (e) {
    showNotice('adminContentNotice', 'Network error.', false);
  }
});

async function searchUsers() {
  const q = $('userSearchQ').value.trim();
  try {
    const r = await apiPost('adminSearchUsers', { sessionToken: state.sessionToken, q });
    const tbody = $('usersTableBody');
    tbody.innerHTML = '';
    if (!r.ok) {
      tbody.innerHTML = '<tr><td colspan="5">' + (r.error || 'Failed') + '</td></tr>';
      return;
    }
    (r.users || []).forEach(u => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${escapeHtml(u.fullName)}</td><td>${escapeHtml(u.email)}</td><td>${escapeHtml(u.category || '')}</td><td>${escapeHtml(u.status)}</td>
        <td><button class="btn btn-ghost" type="button" onclick="openUserEditor('${u.userId}')">Edit</button></td>`;
      tbody.appendChild(tr);
    });
    if (!r.users || r.users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5">No users found.</td></tr>';
    }
  } catch (e) {
    console.warn(e);
  }
}

async function openUserEditor(userId) {
  state.editingUserId = userId;
  try {
    const r = await apiPost('adminGetUser', { sessionToken: state.sessionToken, userId });
    if (!r.ok) {
      showNotice('editUserNotice', r.error || 'Failed to load user', false);
      return;
    }
    $('userEditPanel').style.display = 'block';
    $('editUserLabel').textContent = (r.user.fullName || '') + ' (' + (r.user.email || '') + ')';
    $('euCategory').value = r.user.category || 'STUDENT';
    $('euStatus').value = r.user.status || 'ACTIVE';
    const ov = r.overrides || {};
    $('eu_can_compile').value = ov.can_compile || '';
    $('eu_can_export').value = ov.can_export || '';
    $('eu_can_use_console').value = ov.can_use_console || '';
    $('eu_max_projects').value = ov.max_projects || '';
  } catch (e) {
    showNotice('editUserNotice', 'Network error.', false);
  }
}

async function saveUserEdits() {
  if (!state.editingUserId) return;
  const privilegeOverrides = {
    can_compile: $('eu_can_compile').value.trim(),
    can_export: $('eu_can_export').value.trim(),
    can_use_console: $('eu_can_use_console').value.trim(),
    max_projects: $('eu_max_projects').value.trim()
  };
  try {
    const r = await apiPost('adminUpdateUser', {
      sessionToken: state.sessionToken,
      userId: state.editingUserId,
      category: $('euCategory').value,
      status: $('euStatus').value,
      privilegeOverrides
    });
    showNotice('editUserNotice', r.ok ? (r.message || 'Saved.') : (r.error || 'Failed'), r.ok);
    if (r.ok) searchUsers();
  } catch (e) {
    showNotice('editUserNotice', 'Network error.', false);
  }
}

// CONTENT MODAL
function openContentModal(which) {
  const c = state.publicContent || {};
  let title = 'Content';
  let body = 'No content available.';
  if (which === 'disclaimer') { title = 'Disclaimers'; body = c.disclaimerText || body; }
  if (which === 'terms') { title = 'Terms & Conditions'; body = c.termsText || body; }
  if (which === 'credits') { title = 'Credits'; body = c.creditsText || body; }
  $('contentModalTitle').textContent = title;
  $('contentModalBody').textContent = body;
  $('contentModal').style.display = 'grid';
}
function hideContentModal() { $('contentModal').style.display = 'none'; }
function closeContentModal(ev) { hideContentModal(); }

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

// Init
bootstrap();