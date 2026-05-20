// ===================== CONFIG =====================
const SUPABASE_URL = 'https://tjdzkhuekfvnxzaupjsp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqZHpraHVla2Z2bnh6YXVwanNwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkyMDA3ODUsImV4cCI6MjA5NDc3Njc4NX0.xUk3M-Tt0CdMOMYsy1Vc7qsupl5mVK-uZVHc6SQmFLM';
// ==================================================

let supabaseClient = null;
if (typeof supabase !== 'undefined' && SUPABASE_URL && !SUPABASE_URL.includes('YOUR_PROJECT')) {
  supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// ===================== VALIDATION =====================
const validators = {
  email: (v) => {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!v) return 'Email is required';
    if (!re.test(v)) return 'Please enter a valid email address';
    return null;
  },
  password: (v, minLen = 6) => {
    if (!v) return 'Password is required';
    if (v.length < minLen) return `Password must be at least ${minLen} characters`;
    return null;
  },
  confirmPassword: (v, matchV) => {
    if (!v) return 'Please confirm your password';
    if (v !== matchV) return 'Passwords do not match';
    return null;
  }
};

function showFieldError(inputId, msg) {
  const input = document.getElementById(inputId);
  const errEl = document.getElementById(inputId + '-error');
  if (input) input.classList.add('error');
  if (errEl) { errEl.querySelector('span').textContent = msg; errEl.classList.add('visible'); }
}

function clearFieldError(inputId) {
  const input = document.getElementById(inputId);
  const errEl = document.getElementById(inputId + '-error');
  if (input) input.classList.remove('error');
  if (errEl) errEl.classList.remove('visible');
}

function clearAllErrors() {
  document.querySelectorAll('.form-input').forEach(el => el.classList.remove('error'));
  document.querySelectorAll('.error-msg').forEach(el => el.classList.remove('visible'));
}

function checkPasswordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return score;
}

function updateStrengthBar(pw) {
  const bar = document.getElementById('strengthFill');
  if (!bar) return;
  const score = checkPasswordStrength(pw);
  const colors = ['var(--red)', 'var(--orange)', 'var(--yellow)', 'var(--green)'];
  const widths = ['25%', '50%', '75%', '100%'];
  bar.style.width = widths[Math.min(score, 3)] || '0%';
  bar.style.background = colors[Math.min(score, 3)] || 'var(--red)';
}

// ===================== TABS =====================
function setAuthTab(tab) {
  clearAllErrors();
  document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.auth-tab[data-tab="${tab}"]`).classList.add('active');

  if (tab === 'login') {
    document.getElementById('loginForm').classList.remove('hidden');
    document.getElementById('registerForm').classList.add('hidden');
    document.getElementById('authFooter').innerHTML =
      `Don't have an account? <a onclick="setAuthTab('register')">Create one</a>`;
  } else {
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('registerForm').classList.remove('hidden');
    document.getElementById('authFooter').innerHTML =
      `Already have an account? <a onclick="setAuthTab('login')">Sign in</a>`;
  }
}

// ===================== AUTH HANDLERS =====================
async function handleLogin(e) {
  e.preventDefault();
  clearAllErrors();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  let hasError = false;
  const emailErr = validators.email(email);
  if (emailErr) { showFieldError('loginEmail', emailErr); hasError = true; }
  const pwErr = validators.password(password);
  if (pwErr) { showFieldError('loginPassword', pwErr); hasError = true; }
  if (hasError) return;

  if (!supabaseClient) { showToast('⚠️', 'Supabase not configured.', 'error'); return; }

  const btn = document.getElementById('loginBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Signing in…';

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  btn.innerHTML = '<i class="ph ph-sign-in"></i> Sign In';

  if (error) {
    showToast('⚠️', error.message, 'error');
    return;
  }
  if (data?.session) {
    showToast('✓', 'Signed in successfully!', 'success');
    setTimeout(() => window.location.href = 'dashboard.html', 600);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  clearAllErrors();
  const email = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;
  const confirm = document.getElementById('regPassword2').value;
  let hasError = false;
  const emailErr = validators.email(email);
  if (emailErr) { showFieldError('regEmail', emailErr); hasError = true; }
  const pwErr = validators.password(password, 6);
  if (pwErr) { showFieldError('regPassword', pwErr); hasError = true; }
  const confirmErr = validators.confirmPassword(confirm, password);
  if (confirmErr) { showFieldError('regPassword2', confirmErr); hasError = true; }
  if (hasError) return;

  if (!supabaseClient) { showToast('⚠️', 'Supabase not configured.', 'error'); return; }

  const btn = document.getElementById('regBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Creating account…';

  const { data, error } = await supabaseClient.auth.signUp({
    email, password,
    options: { emailRedirectTo: window.location.origin + '/dashboard.html' }
  });

  btn.disabled = false;
  btn.innerHTML = '<i class="ph ph-user-plus"></i> Create Account';

  if (error) { showToast('⚠️', error.message, 'error'); return; }

  if (data?.user) {
    if (data.user.identities && data.user.identities.length === 0) {
      showToast('ℹ️', 'Email already registered. Try signing in.', 'error');
      setAuthTab('login');
    } else {
      showToast('✓', 'Account created! Check your email to confirm.', 'success');
      setAuthTab('login');
      document.getElementById('loginEmail').value = email;
    }
  }
}

async function initAuthPage() {
  if (!supabaseClient) { console.warn('Supabase not configured — demo mode'); return; }
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session?.user) window.location.href = 'dashboard.html';
}

function showToast(icon, msg, type = 'success') {
  const t = document.getElementById('toast');
  if (!t) return;
  t.className = 'toast ' + type;
  const iconEl = document.getElementById('toast-icon');
  if (iconEl) {
    if (type === 'error') iconEl.innerHTML = '<i class="ph ph-warning-circle"></i>';
    else if (type === 'success') iconEl.innerHTML = '<i class="ph ph-check-circle"></i>';
    else iconEl.innerHTML = '<i class="ph ph-info"></i>';
  }
  document.getElementById('toast-msg').textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

document.addEventListener('DOMContentLoaded', () => {
  initAuthPage();
  const regPw = document.getElementById('regPassword');
  if (regPw) regPw.addEventListener('input', (e) => updateStrengthBar(e.target.value));
  ['loginEmail', 'loginPassword', 'regEmail', 'regPassword', 'regPassword2'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => clearFieldError(id));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
      const activeForm = document.querySelector('.auth-form:not(.hidden)');
      if (activeForm) {
        const btn = activeForm.querySelector('button[type="submit"]');
        if (btn && !btn.disabled) btn.click();
      }
    }
  });
});