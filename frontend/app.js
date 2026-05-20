// ===================== CONFIG =====================
const SUPABASE_URL = 'https://tjdzkhuekfvnxzaupjsp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqZHpraHVla2Z2bnh6YXVwanNwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkyMDA3ODUsImV4cCI6MjA5NDc3Njc4NX0.xUk3M-Tt0CdMOMYsy1Vc7qsupl5mVK-uZVHc6SQmFLM';

// Backend proxy URL — set this to your Railway/Render URL in production.
// In dev, run the Express server locally on port 3000.
const BACKEND_URL = (typeof __BACKEND_URL__ !== 'undefined')
  ? __BACKEND_URL__                     // injected by Vite/build tool at build time
  : (window.CAREEROS_BACKEND_URL        // or set window.CAREEROS_BACKEND_URL in a <script> tag
      || 'http://localhost:3000');       // fallback for local dev

// Shared secret — must match API_SECRET in backend .env.
// For Vite projects: set VITE_API_SECRET in .env and reference import.meta.env.VITE_API_SECRET.
// For plain HTML: set window.CAREEROS_API_SECRET in a <script> tag (still client-visible,
// but prevents casual scraping of your proxy endpoint).
const API_SECRET = (typeof __API_SECRET__ !== 'undefined')
  ? __API_SECRET__
  : (window.CAREEROS_API_SECRET || '');
// ==================================================

const hasSupabase = SUPABASE_URL && !SUPABASE_URL.includes('YOUR_PROJECT');

let supabaseClient = null;
if (hasSupabase && typeof supabase !== 'undefined') {
  supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// ===================== STATE =====================
let applications = [];
let emailHistory = JSON.parse(localStorage.getItem('careeros_emails') || '[]');
let notifications = [];
let reminderSettings = JSON.parse(localStorage.getItem('careeros_reminders') || '{"interviewDay":true,"interview1Hour":true,"followUp":true}');
let currentFilter = 'all';
let editId = null;
let currentUser = null;
let assistantGenerated = false;

// ===================== AI CALL =====================
// All AI requests go through your backend proxy.
// The OpenAI key never leaves the server.
async function callClaude(prompt, systemPrompt = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (API_SECRET) headers['x-api-secret'] = API_SECRET;

  const resp = await fetch(`${BACKEND_URL}/api/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt, systemPrompt })
  });

  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error || `HTTP ${resp.status}`);
  return data.text || '';
}

// ===================== AUTH GUARD =====================
async function initApp() {
  if (!supabaseClient) {
    currentUser = { email: 'local@mode.dev', id: 'local' };
    document.getElementById('userEmail').textContent = 'Local Mode';
    loadLocalData();
    renderTable();
    renderInterviews();
    checkNotifications();
    return;
  }
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session?.user) { window.location.href = 'index.html'; return; }
  currentUser = session.user;
  document.getElementById('userEmail').textContent = currentUser.email;
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session) window.location.href = 'index.html';
  });
  loadApplications();
  checkNotifications();
}

async function handleLogout() {
  if (supabaseClient) await supabaseClient.auth.signOut();
  applications = []; currentUser = null;
  window.location.href = 'index.html';
}

// ===================== DATA LAYER =====================
function loadLocalData() {
  applications = JSON.parse(localStorage.getItem('careeros_apps') || '[]');
  // Demo data on first run
  if (applications.length === 0) {
    applications = [
      { id: 'demo1', company: 'Stripe', role: 'Senior Frontend Engineer', status: 'interviewing', date: '2025-01-08', salary: '$140k–$180k', location: 'Remote', url: '', contact: 'sarah@stripe.com', notes: 'Had a great first call, technical round next week.', interview_date: '', interview_time: '' },
      { id: 'demo2', company: 'Notion', role: 'Product Engineer', status: 'applied', date: '2025-01-10', salary: '$120k–$150k', location: 'San Francisco', url: '', contact: '', notes: '', interview_date: '', interview_time: '' },
      { id: 'demo3', company: 'Linear', role: 'Full Stack Developer', status: 'offer', date: '2024-12-20', salary: '$130k–$160k', location: 'Remote', url: '', contact: 'hiring@linear.app', notes: 'Offer letter received!', interview_date: '', interview_time: '' },
      { id: 'demo4', company: 'Vercel', role: 'DX Engineer', status: 'rejected', date: '2024-12-15', salary: '$100k–$130k', location: 'Remote', url: '', contact: '', notes: 'Got a rejection after final round.', interview_date: '', interview_time: '' },
      { id: 'demo5', company: 'Loom', role: 'React Developer', status: 'applied', date: '2025-01-12', salary: '$110k–$135k', location: 'New York', url: '', contact: '', notes: '', interview_date: '', interview_time: '' },
    ];
    localStorage.setItem('careeros_apps', JSON.stringify(applications));
  }
}

async function loadApplications() {
  if (!supabaseClient || !currentUser) { loadLocalData(); renderTable(); renderInterviews(); return; }
  const { data, error } = await supabaseClient
    .from('applications').select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false });

  if (error) { loadLocalData(); }
  else {
    applications = (data || []).map(row => ({
      id: row.id, company: row.company, role: row.role, status: row.status,
      date: row.date_applied, salary: row.salary || '', location: row.location || '',
      url: row.job_url || '', contact: row.contact || '', notes: row.notes || '',
      interview_date: row.interview_date || '', interview_time: row.interview_time || ''
    }));
  }
  renderTable(); renderInterviews();
}

async function saveOne(app) {
  if (!supabaseClient || !currentUser || currentUser.id === 'local') {
    localStorage.setItem('careeros_apps', JSON.stringify(applications)); return;
  }
  const row = {
    id: app.id, user_id: currentUser.id, company: app.company, role: app.role,
    status: app.status, date_applied: app.date, salary: app.salary, location: app.location,
    job_url: app.url, contact: app.contact, notes: app.notes,
    interview_date: app.interview_date || null, interview_time: app.interview_time || null,
    updated_at: new Date().toISOString()
  };
  const { error } = await supabaseClient.from('applications').upsert([row], { onConflict: 'id' });
  if (error) showToast('warning', 'Save failed: ' + error.message, 'error');
}

async function deleteOne(id) {
  if (!supabaseClient || !currentUser || currentUser.id === 'local') {
    localStorage.setItem('careeros_apps', JSON.stringify(applications)); return;
  }
  await supabaseClient.from('applications').delete().eq('id', id).eq('user_id', currentUser.id);
}

// ===================== PAGE NAV (SPA — no reload) =====================
function showPage(name, el) {
  // Prevent default link navigation
  if (event) event.preventDefault();

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + name).classList.add('active');

  // Activate sidebar item
  const navEl = el || document.getElementById('nav-' + name);
  if (navEl) navEl.classList.add('active');

  // Update hash without reload
  history.replaceState(null, '', '#' + name);

  // Page-specific hooks
  if (name === 'summary') renderSummary();
  if (name === 'emails') renderEmailHistory();
  if (name === 'interviews') renderInterviews();
}

function restorePage() {
  const hash = window.location.hash.replace('#', '') || 'applications';
  const validPages = ['applications', 'interviews', 'assistant', 'summary', 'emails'];
  const page = validPages.includes(hash) ? hash : 'applications';
  const navEl = document.getElementById('nav-' + page);
  showPage(page, navEl);
}

// ===================== STATS =====================
function updateStats() {
  const total = applications.length;
  const applied = applications.filter(a => a.status === 'applied').length;
  const interview = applications.filter(a => a.status === 'interviewing').length;
  const offer = applications.filter(a => a.status === 'offer').length;
  const rejected = applications.filter(a => a.status === 'rejected').length;

  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-applied').textContent = applied;
  document.getElementById('stat-interview').textContent = interview;
  document.getElementById('stat-offer').textContent = offer;
  document.getElementById('stat-rejected').textContent = rejected;
  document.getElementById('app-subtitle').textContent = `${total} total application${total !== 1 ? 's' : ''} tracked`;

  const upcoming = getUpcomingInterviews().length;
  const badge = document.getElementById('interviewBadge');
  if (badge) { badge.textContent = upcoming; badge.style.display = upcoming > 0 ? 'inline-flex' : 'none'; }
}

// ===================== TABLE =====================
const brandColors = ['#5b9bd5','#4ecdc4','#f7c948','#e87474','#6fa8dc','#f4a261','#a78bfa','#34d399','#60a5fa','#fb923c'];
function companyColor(company) {
  let h = 0;
  for (let c of company) h = (h * 31 + c.charCodeAt(0)) % brandColors.length;
  return brandColors[h];
}

function renderTable() {
  updateStats();
  const search = document.getElementById('searchInput').value.toLowerCase();
  let data = applications.filter(a => {
    const matchFilter = currentFilter === 'all' || a.status === currentFilter;
    const matchSearch = !search || a.company.toLowerCase().includes(search) || a.role.toLowerCase().includes(search);
    return matchFilter && matchSearch;
  });

  const tbody = document.getElementById('appTableBody');
  if (data.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state">
      <div class="empty-icon"><i class="ph ph-tray" style="font-size:48px"></i></div>
      <p>No applications found</p>
      <div class="empty-hint">Click "Add Application" to track your first job</div>
    </div></td></tr>`;
    return;
  }

  tbody.innerHTML = data.map(a => {
    const bg = companyColor(a.company);
    const initial = a.company[0].toUpperCase();
    const statusLabels = { saved: 'Saved', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer', rejected: 'Rejected' };
    const note = a.notes ? (a.notes.length > 35 ? a.notes.slice(0, 35) + '…' : a.notes) : '—';
    const dateStr = a.date ? new Date(a.date + 'T00:00:00').toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'2-digit' }) : '—';
    return `
      <tr onclick="openEditModal('${a.id}')">
        <td>
          <div class="company-cell">
            <div class="company-logo" style="background:${bg}18;color:${bg}">${initial}</div>
            <div>
              <div class="company-name">${escapeHtml(a.company)}</div>
              <div class="company-domain">${escapeHtml(a.location || '')}</div>
            </div>
          </div>
        </td>
        <td>${escapeHtml(a.role)}</td>
        <td><span class="badge ${a.status}"><span class="badge-dot"></span>${statusLabels[a.status]}</span></td>
        <td><span class="salary-cell">${escapeHtml(a.salary || '—')}</span></td>
        <td><span class="date-cell">${dateStr}</span></td>
        <td style="color:var(--text3);font-size:12px">${escapeHtml(note)}</td>
        <td onclick="event.stopPropagation()">
          <div class="action-cell">
            <div class="icon-btn" title="Edit" onclick="openEditModal('${a.id}')"><i class="ph ph-pencil-simple"></i></div>
            <div class="icon-btn" title="Delete" onclick="deleteApp('${a.id}')" style="color:var(--red)"><i class="ph ph-trash"></i></div>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function setFilter(f, el) {
  currentFilter = f;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
  renderTable();
}

// ===================== MODAL =====================
function openAddModal() {
  editId = null;
  document.getElementById('modalTitle').textContent = 'Add Application';
  clearForm();
  document.getElementById('f-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('appModal').classList.add('open');
}

function openEditModal(id) {
  const a = applications.find(x => x.id === id);
  if (!a) return;
  editId = id;
  document.getElementById('modalTitle').textContent = 'Edit Application';
  document.getElementById('f-company').value = a.company;
  document.getElementById('f-role').value = a.role;
  document.getElementById('f-status').value = a.status;
  document.getElementById('f-date').value = a.date || '';
  document.getElementById('f-salary').value = a.salary || '';
  document.getElementById('f-location').value = a.location || '';
  document.getElementById('f-url').value = a.url || '';
  document.getElementById('f-contact').value = a.contact || '';
  document.getElementById('f-notes').value = a.notes || '';
  document.getElementById('f-interview-date').value = a.interview_date || '';
  document.getElementById('f-interview-time').value = a.interview_time || '';
  document.getElementById('appModal').classList.add('open');
}

function clearForm() {
  ['f-company','f-role','f-date','f-salary','f-location','f-url','f-contact','f-notes','f-interview-date','f-interview-time'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('f-status').value = 'applied';
}

function closeModal() { document.getElementById('appModal').classList.remove('open'); }
function closeModalOutside(e) { if (e.target.id === 'appModal') closeModal(); }

async function saveApplication() {
  const company = document.getElementById('f-company').value.trim();
  const role = document.getElementById('f-role').value.trim();
  if (!company || !role) { showToast('warning', 'Company and role are required.', 'error'); return; }

  const data = {
    company, role,
    status: document.getElementById('f-status').value,
    date: document.getElementById('f-date').value,
    salary: document.getElementById('f-salary').value.trim(),
    location: document.getElementById('f-location').value.trim(),
    url: document.getElementById('f-url').value.trim(),
    contact: document.getElementById('f-contact').value.trim(),
    notes: document.getElementById('f-notes').value.trim(),
    interview_date: document.getElementById('f-interview-date').value || '',
    interview_time: document.getElementById('f-interview-time').value || '',
  };

  if (editId) {
    const idx = applications.findIndex(a => a.id === editId);
    applications[idx] = { ...data, id: editId };
    await saveOne(applications[idx]);
    showToast('check', 'Application updated!', 'success');
  } else {
    data.id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString();
    applications.unshift(data);
    await saveOne(data);
    showToast('check', 'Application added!', 'success');
  }
  closeModal();
  renderTable();
  renderInterviews();
  checkNotifications();
}

async function deleteApp(id) {
  if (!confirm('Remove this application?')) return;
  applications = applications.filter(a => a.id !== id);
  await deleteOne(id);
  renderTable();
  renderInterviews();
  showToast('trash', 'Application removed.', 'success');
  checkNotifications();
}

// ===================== INTERVIEWS =====================
function getUpcomingInterviews() {
  const now = new Date(); now.setHours(0,0,0,0);
  return applications
    .filter(a => a.status === 'interviewing' && a.interview_date)
    .map(a => {
      const interviewDate = new Date(a.interview_date + 'T' + (a.interview_time || '00:00'));
      return { ...a, interviewDate };
    })
    .sort((a, b) => a.interviewDate - b.interviewDate);
}

function renderInterviews() {
  const container = document.getElementById('interviews-list');
  if (!container) return;
  const upcoming = getUpcomingInterviews();
  const now = new Date(); now.setHours(0,0,0,0);

  if (upcoming.length === 0) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-icon"><i class="ph ph-calendar-blank" style="font-size:48px"></i></div>
      <p>No upcoming interviews</p>
      <div class="empty-hint">Set an interview date when editing an application</div>
    </div>`;
    return;
  }

  container.innerHTML = upcoming.map(a => {
    const isToday = a.interviewDate.toDateString() === now.toDateString();
    const isPast = a.interviewDate < now;
    const daysDiff = Math.ceil((a.interviewDate - now) / (1000 * 60 * 60 * 24));
    const timeStr = a.interview_time || 'Time not set';
    const dateStr = a.interviewDate.toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short' });
    let statusClass = 'upcoming';
    let statusText = daysDiff === 0 ? 'Today!' : daysDiff === 1 ? 'Tomorrow' : `In ${daysDiff} days`;
    if (isToday) statusClass = 'today';
    if (isPast) { statusClass = 'past'; statusText = 'Past'; }
    const reminderText = isPast ? '' : daysDiff <= 1 ? '⏰ Prepare your notes and test your setup' : daysDiff <= 3 ? '📅 Research the company and prepare questions' : '';
    return `
      <div class="interview-card ${isPast ? 'past' : ''}">
        <div class="interview-icon"><i class="ph ph-video-camera"></i></div>
        <div class="interview-details">
          <div class="interview-company">${escapeHtml(a.company)}</div>
          <div class="interview-role">${escapeHtml(a.role)}</div>
          <div class="interview-meta">
            <span><i class="ph ph-calendar"></i> ${dateStr}</span>
            <span><i class="ph ph-clock"></i> ${timeStr}</span>
            <span><i class="ph ph-map-pin"></i> ${escapeHtml(a.location || 'Remote')}</span>
          </div>
          ${reminderText ? `<div class="interview-reminder"><i class="ph ph-bell"></i> ${reminderText}</div>` : ''}
        </div>
        <div class="interview-status ${statusClass}">${statusText}</div>
      </div>`;
  }).join('');
}

// ===================== NOTIFICATIONS =====================
function checkNotifications() {
  const now = new Date();
  const newNotifs = [];
  getUpcomingInterviews().forEach(a => {
    const interviewDate = new Date(a.interview_date + 'T' + (a.interview_time || '09:00'));
    const hoursUntil = (interviewDate - now) / (1000 * 60 * 60);
    const daysUntil = Math.ceil((interviewDate - new Date(now.toDateString())) / (1000 * 60 * 60 * 24));
    if (daysUntil === 0 && reminderSettings.interviewDay) {
      newNotifs.push({ id: `day-${a.id}`, type: 'interview', title: `Interview Today: ${a.company}`, text: `Your ${a.role} interview is at ${a.interview_time || 'today'}.`, time: 'Just now', unread: true });
    }
    if (hoursUntil > 0 && hoursUntil <= 1 && reminderSettings.interview1Hour) {
      newNotifs.push({ id: `1hr-${a.id}`, type: 'reminder', title: `Starting Soon: ${a.company}`, text: `Your interview begins in less than an hour.`, time: 'Just now', unread: true });
    }
  });
  if (reminderSettings.followUp) {
    applications.filter(a => a.status === 'applied' && a.date).forEach(a => {
      const daysSince = Math.floor((now - new Date(a.date)) / (1000 * 60 * 60 * 24));
      if (daysSince === 7 || daysSince === 14) {
        newNotifs.push({ id: `followup-${a.id}-${daysSince}`, type: 'reminder', title: `Follow-up: ${a.company}`, text: `${daysSince} days since you applied. Consider following up.`, time: 'Just now', unread: true });
      }
    });
  }
  const existingIds = new Set(notifications.map(n => n.id));
  newNotifs.forEach(n => { if (!existingIds.has(n.id)) notifications.unshift(n); });
  renderNotifications();
}

function renderNotifications() {
  const list = document.getElementById('notifList');
  const count = document.getElementById('notifCount');
  const badge = document.getElementById('notifBadge');
  const unreadCount = notifications.filter(n => n.unread).length;
  if (count) count.textContent = unreadCount;
  if (badge) badge.style.display = unreadCount > 0 ? 'inline-flex' : 'none';
  if (!list) return;
  if (notifications.length === 0) {
    list.innerHTML = '<div class="notif-empty"><i class="ph ph-bell-slash" style="font-size:32px;margin-bottom:8px;display:block;opacity:0.4"></i>No notifications yet</div>';
    return;
  }
  list.innerHTML = notifications.map(n => `
    <div class="notif-item ${n.unread ? 'unread' : ''}" onclick="markRead('${n.id}')">
      <div class="notif-item-icon ${n.type}"><i class="ph ph-${n.type === 'interview' ? 'video-camera' : n.type === 'offer' ? 'trophy' : n.type === 'rejection' ? 'x-circle' : 'bell'}"></i></div>
      <div class="notif-item-content">
        <div class="notif-item-title">${escapeHtml(n.title)}</div>
        <div class="notif-item-text">${escapeHtml(n.text)}</div>
        <div class="notif-item-time">${n.time}</div>
      </div>
    </div>`).join('');
}

function markRead(id) { const n = notifications.find(x => x.id === id); if (n) n.unread = false; renderNotifications(); }
function markAllRead() { notifications.forEach(n => n.unread = false); renderNotifications(); }
function toggleNotifPanel() { document.getElementById('notifPanel').classList.toggle('open'); }
function closeNotifPanel() { document.getElementById('notifPanel').classList.remove('open'); }

function toggleReminder(key) {
  reminderSettings[key] = !reminderSettings[key];
  localStorage.setItem('careeros_reminders', JSON.stringify(reminderSettings));
  const toggle = document.getElementById(`toggle-${key}`);
  if (toggle) toggle.classList.toggle('on', reminderSettings[key]);
  checkNotifications();
}

function initReminders() {
  ['interviewDay', 'interview1Hour', 'followUp'].forEach(key => {
    const toggle = document.getElementById(`toggle-${key}`);
    if (toggle) toggle.classList.toggle('on', reminderSettings[key]);
  });
}

// ===================== SUMMARY =====================
function renderSummary() {
  const total = applications.length;
  const counts = { saved: 0, applied: 0, interviewing: 0, offer: 0, rejected: 0 };
  applications.forEach(a => { if (counts[a.status] !== undefined) counts[a.status]++; });

  const pipelineData = [
    { label: 'Saved', count: counts.saved, color: 'var(--orange)' },
    { label: 'Applied', count: counts.applied, color: 'var(--blue)' },
    { label: 'Interviewing', count: counts.interviewing, color: 'var(--yellow)' },
    { label: 'Offers', count: counts.offer, color: 'var(--green)' },
    { label: 'Rejected', count: counts.rejected, color: 'var(--red)' },
  ];
  document.getElementById('pipeline-bars').innerHTML = pipelineData.map(d => `
    <div class="progress-item">
      <div class="progress-label"><span>${d.label}</span><span>${d.count}</span></div>
      <div class="progress-bar"><div class="progress-fill" style="width:${total ? (d.count/total*100) : 0}%;background:${d.color}"></div></div>
    </div>`).join('');

  const recent = [...applications].sort((a,b) => (b.date||'').localeCompare(a.date||'')).slice(0, 5);
  const statusColors = { saved:'var(--orange)',applied:'var(--blue)',interviewing:'var(--yellow)',offer:'var(--green)',rejected:'var(--red)' };
  document.getElementById('recent-timeline').innerHTML = recent.length === 0 ? '<p style="color:var(--text3);font-size:13px">No applications yet.</p>' :
    recent.map(a => `
      <div class="timeline-item">
        <div class="timeline-dot" style="background:${statusColors[a.status]}"></div>
        <div class="timeline-content">
          <div class="timeline-company">${escapeHtml(a.company)} — ${escapeHtml(a.role)}</div>
          <div class="timeline-meta">${a.status.toUpperCase()} · ${a.date || 'No date'}</div>
        </div>
      </div>`).join('');
}

async function generateSummary() {
  const container = document.getElementById('ai-summary-content');
  container.innerHTML = `<div class="generating-indicator"><span class="spinner"></span> Generating AI analysis…</div>`;
  const counts = { saved: 0, applied: 0, interviewing: 0, offer: 0, rejected: 0 };
  applications.forEach(a => { if (counts[a.status] !== undefined) counts[a.status]++; });

  const prompt = `Analyse this job search data and return a structured career summary.

Job Applications:
- Total: ${applications.length}
- Saved: ${counts.saved}, Applied: ${counts.applied}, Interviewing: ${counts.interviewing}, Offers: ${counts.offer}, Rejected: ${counts.rejected}
- Companies: ${applications.map(a => a.company).join(', ')}

Return your analysis using EXACTLY this markdown format:

## 📊 Overall Assessment
2–3 sentences summarising the current state.

## ✅ What's Going Well
- First positive observation
- Second positive observation

## 🎯 Areas to Improve
- First improvement area
- Second improvement area (if relevant)

## 💡 Actionable Tip
One specific, concrete action the user can take today.

Rules:
- Use the exact section headers shown above (with emojis).
- Keep the Overall Assessment to 2–3 sentences.
- Use bullet points (- ) for the Well and Improve sections.
- The Actionable Tip must be a single paragraph, specific and actionable.
- Tone: practical, encouraging, honest.`;

  try {
    const text = await callClaude(prompt, 'You are a career coach AI. Give honest, practical advice in structured markdown format.');
    container.innerHTML = renderStructuredSummary(text);
  } catch(e) {
    container.innerHTML = `<p style="color:var(--red);font-size:13px">Could not generate summary: ${escapeHtml(e.message)}</p>`;
  }
}

function renderStructuredSummary(markdown) {
  if (!markdown) return '';

  // Parse markdown ## sections
  const sections = [];
  const regex = /##\s+(.+)\n([\s\S]*?)(?=\n##\s+|$)/g;
  let match;

  while ((match = regex.exec(markdown)) !== null) {
    sections.push({ header: match[1].trim(), body: match[2].trim() });
  }

  // Fallback to plain text if parsing fails
  if (sections.length === 0) {
    return `<div class="ai-result visible" style="display:block;margin:0">
      <div class="ai-result-header"><i class="ph ph-sparkle"></i> AI CAREER ANALYSIS</div>
      <div class="ai-result-text" style="white-space:pre-line">${escapeHtml(markdown)}</div>
    </div>`;
  }

  const sectionConfig = {
    '📊 Overall Assessment': { icon: 'ph-chart-bar', color: '#5b9bd5', bg: 'rgba(91,155,213,0.08)' },
    '✅ What\'s Going Well': { icon: 'ph-trend-up', color: '#4ecdc4', bg: 'rgba(78,205,196,0.10)' },
    '🎯 Areas to Improve': { icon: 'ph-target', color: '#f7c948', bg: 'rgba(247,201,72,0.10)' },
    '💡 Actionable Tip': { icon: 'ph-lightning', color: '#f4a261', bg: 'rgba(244,162,97,0.10)' }
  };

  let html = `<div class="summary-output">`;

  sections.forEach(sec => {
    const key = Object.keys(sectionConfig).find(k =>
      sec.header.toLowerCase().replace(/[^a-z]/g, '').includes(k.toLowerCase().replace(/[^a-z]/g, '').slice(1))
    );
    const config = sectionConfig[key] || { icon: 'ph-sparkle', color: 'var(--accent)', bg: 'rgba(91,155,213,0.08)' };

    // Convert bullet points to styled list, paragraphs otherwise
    const lines = sec.body.split('\n').map(l => l.trim()).filter(Boolean);
    let bodyHtml = '';
    let inList = false;

    lines.forEach(line => {
      if (line.startsWith('- ')) {
        if (!inList) { bodyHtml += '<ul class="summary-list">'; inList = true; }
        bodyHtml += `<li>${escapeHtml(line.slice(2))}</li>`;
      } else {
        if (inList) { bodyHtml += '</ul>'; inList = false; }
        bodyHtml += `<p>${escapeHtml(line)}</p>`;
      }
    });
    if (inList) bodyHtml += '</ul>';

    html += `
      <div class="summary-section" style="--section-color:${config.color};--section-bg:${config.bg}">
        <div class="summary-section-header">
          <div class="summary-section-icon" style="background:${config.bg};color:${config.color}">
            <i class="ph ${config.icon}"></i>
          </div>
          <h3 style="color:${config.color}">${escapeHtml(sec.header)}</h3>
        </div>
        <div class="summary-section-body">${bodyHtml}</div>
      </div>
    `;
  });

  html += `</div>`;
  return html;
}

// ===================== EMAIL ANALYSIS =====================
async function analyzeEmail() {
  const subject = document.getElementById('emailSubject').value.trim();
  const content = document.getElementById('emailContent').value.trim();
  if (!content) { showToast('warning', 'Please paste some email content first.', 'error'); return; }

  document.getElementById('email-loading').style.display = 'flex';
  document.getElementById('emailResult').classList.remove('visible');

  const prompt = `Analyse this recruiter/employer email:

Subject: ${subject || '(none)'}
Content: ${content}

Provide:
1. Email Type (interview invite/rejection/offer/follow-up/etc.)
2. Sentiment (positive/neutral/negative/mixed)
3. Key Action Required
4. Urgency (Low/Medium/High)
5. Summary (2–3 plain-language sentences)

Be direct and helpful.`;

  try {
    const text = await callClaude(prompt, 'You are an expert career assistant analyzing job search emails.');
    document.getElementById('emailResultText').style.whiteSpace = 'pre-line';
    document.getElementById('emailResultText').textContent = text;
    const lower = text.toLowerCase();
    const tags = [];
    if (lower.includes('interview')) tags.push('📅 Interview');
    if (lower.includes('rejection') || lower.includes('unfortunately') || lower.includes('not moving forward')) tags.push('❌ Rejection');
    if (lower.includes('offer')) tags.push('🎉 Offer');
    if (lower.includes('high') && lower.includes('urgency')) tags.push('⚡ Urgent');
    if (lower.includes('follow')) tags.push('📤 Follow-up needed');
    document.getElementById('emailResultTags').innerHTML = tags.map(t => `<span class="ai-tag">${t}</span>`).join('');
    document.getElementById('emailResult').classList.add('visible');

    const entry = { id: Date.now(), subject: subject || 'No subject', snippet: content.slice(0,80) + '…', analysis: text, date: new Date().toLocaleDateString() };
    emailHistory.unshift(entry);
    if (emailHistory.length > 10) emailHistory.pop();
    localStorage.setItem('careeros_emails', JSON.stringify(emailHistory));
    renderEmailHistory();
    showToast('sparkle', 'Email analysed!', 'success');
  } catch(e) {
    showToast('warning', 'Analysis failed: ' + e.message, 'error');
  }
  document.getElementById('email-loading').style.display = 'none';
}

function clearEmail() {
  document.getElementById('emailSubject').value = '';
  document.getElementById('emailContent').value = '';
  document.getElementById('emailResult').classList.remove('visible');
}

function renderEmailHistory() {
  const container = document.getElementById('emailHistory');
  if (emailHistory.length === 0) { container.innerHTML = '<p style="color:var(--text3);font-size:13px">No emails analysed yet.</p>'; return; }
  container.innerHTML = emailHistory.map(e => `
    <div class="table-wrap" style="margin-bottom:12px">
      <div style="padding:14px 18px;display:flex;justify-content:space-between;align-items:flex-start">
        <div>
          <div style="font-size:13px;font-weight:600;margin-bottom:4px">${escapeHtml(e.subject)}</div>
          <div style="font-size:11px;color:var(--text3);font-family:var(--mono)">${e.date} · ${escapeHtml(e.snippet)}</div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="expandHistory(${e.id})">View</button>
      </div>
      <div id="hist-${e.id}" style="display:none;padding:0 18px 14px">
        <div style="background:var(--surface2);border-radius:10px;padding:16px;font-size:13px;color:var(--text2);white-space:pre-line;line-height:1.7">${escapeHtml(e.analysis)}</div>
      </div>
    </div>`).join('');
}

function expandHistory(id) {
  const el = document.getElementById('hist-' + id);
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

// ===================== JOB APPLICATION ASSISTANT =====================
let currentOutputTab = 'cover';

function switchOutputTab(tab, el) {
  currentOutputTab = tab;
  document.querySelectorAll('.output-tab').forEach(t => t.classList.remove('active'));
  if (el) el.classList.add('active');
  ['cover', 'cv', 'questions'].forEach(t => {
    const el = document.getElementById('output-' + t);
    if (el) el.style.display = t === tab ? 'block' : 'none';
  });
}

function clearAssistant() {
  document.getElementById('asst-title').value = '';
  document.getElementById('asst-company').value = '';
  document.getElementById('asst-name').value = '';
  document.getElementById('asst-requirements').value = '';
  document.getElementById('asst-experience').value = '';
  // Reset outputs
  ['cover','cv','questions'].forEach(t => {
    const ph = document.getElementById(t === 'questions' ? 'iq-placeholder' : t + '-placeholder');
    const loading = document.getElementById(t === 'questions' ? 'iq-loading' : t + '-loading');
    const content = document.getElementById(t === 'questions' ? 'iq-content' : t + '-content');
    if (ph) ph.style.display = 'flex';
    if (loading) loading.style.display = 'none';
    if (content) content.style.display = 'none';
  });
  assistantGenerated = false;
}

async function generateAll() {
  const title = document.getElementById('asst-title').value.trim();
  const requirements = document.getElementById('asst-requirements').value.trim();
  if (!title || !requirements) { showToast('warning', 'Job title and requirements are required.', 'error'); return; }

  const company = document.getElementById('asst-company').value.trim() || 'the company';
  const name = document.getElementById('asst-name').value.trim() || 'the applicant';
  const experience = document.getElementById('asst-experience').value.trim() || '';

  const btn = document.getElementById('generateBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Generating…';

  // Show loading states on all three panels
  setOutputLoading('cover', true);
  setOutputLoading('cv', true);
  setOutputLoading('questions', true);

  // Generate all three in parallel
  await Promise.all([
    generateCoverLetter(title, company, name, requirements, experience),
    generateCVTips(title, requirements, experience),
    generateInterviewQuestions(title, company, requirements)
  ]);

  btn.disabled = false;
  btn.innerHTML = '<i class="ph ph-sparkle"></i> Regenerate Materials';
  assistantGenerated = true;
  showToast('sparkle', 'All materials generated!', 'success');
}

function setOutputLoading(tab, isLoading) {
  const idPrefix = tab === 'questions' ? 'iq' : tab;
  const ph = document.getElementById(idPrefix + '-placeholder');
  const loading = document.getElementById(idPrefix + '-loading');
  const content = document.getElementById(idPrefix + '-content');
  if (isLoading) {
    if (ph) ph.style.display = 'none';
    if (loading) loading.style.display = 'block';
    if (content) content.style.display = 'none';
  } else {
    if (loading) loading.style.display = 'none';
  }
}

async function generateCoverLetter(title, company, name, requirements, experience) {
  const prompt = `Write a professional, compelling cover letter for the following job application.

Applicant Name: ${name}
Job Title: ${title}
Company: ${company}
Job Requirements:
${requirements}

${experience ? `Applicant's Background:\n${experience}` : ''}

Write a 3–4 paragraph cover letter that:
- Opens with an engaging hook
- Highlights relevant skills matching the requirements
- Shows genuine interest in the company
- Closes with a confident call to action

Use formal but warm tone. Write the full letter starting from "Dear Hiring Manager," — do NOT include a preamble or explanation.`;

  try {
    const text = await callClaude(prompt, 'You are an expert career writer who crafts compelling cover letters.');
    document.getElementById('cover-letter-text').textContent = text;
    document.getElementById('cover-content').style.display = 'block';
    setOutputLoading('cover', false);
  } catch(e) {
    setOutputLoading('cover', false);
    document.getElementById('cover-content').style.display = 'block';
    document.getElementById('cover-letter-text').textContent = 'Error generating cover letter: ' + e.message;
  }
}

async function generateCVTips(title, requirements, experience) {
  const prompt = `Analyse these job requirements for a "${title}" role and provide specific CV optimisation tips.

Job Requirements:
${requirements}

${experience ? `Candidate's current background:\n${experience}` : ''}

Return EXACTLY a JSON array of 6–8 CV tips. No preamble, no markdown fences, just valid JSON like:
[
  {
    "priority": "must",
    "icon": "star",
    "label": "Must Have",
    "tip": "Specific tip text here"
  }
]

Priority levels: "must" (critical, without this you won't pass screening), "recommended" (strongly advised), "bonus" (nice to have).
Icon options: star, certificate, code, briefcase, users, chart-line, lightning, graduation-cap, tool, globe.`;

  try {
    const raw = await callClaude(prompt, 'You are a professional CV coach. Return ONLY valid JSON, no markdown, no explanation.');
    let tips;
    try {
      const clean = raw.replace(/```json|```/g, '').trim();
      tips = JSON.parse(clean);
    } catch {
      // Fallback: extract JSON from response
      const match = raw.match(/\[[\s\S]*\]/);
      tips = match ? JSON.parse(match[0]) : [];
    }
    renderCVTips(tips);
    setOutputLoading('cv', false);
    document.getElementById('cv-content').style.display = 'block';

    // GSAP stagger animation for cv tips
    setTimeout(() => {
      const tipEls = document.querySelectorAll('.cv-tip');
      if (typeof gsap !== 'undefined' && tipEls.length > 0) {
        gsap.fromTo('.cv-tip', { opacity: 0, x: -20 }, {
          opacity: 1, x: 0, duration: 0.4, stagger: 0.1, ease: 'power2.out',
          onStart: () => tipEls.forEach(t => t.classList.add('revealed'))
        });
      } else {
        tipEls.forEach(t => t.classList.add('revealed'));
      }
    }, 50);
  } catch(e) {
    setOutputLoading('cv', false);
    document.getElementById('cv-content').style.display = 'block';
    document.getElementById('cv-tips-list').innerHTML = `<p style="color:var(--red);font-size:13px">Error: ${e.message}</p>`;
  }
}

function renderCVTips(tips) {
  const iconMap = {
    'star': 'ph-star', 'certificate': 'ph-certificate', 'code': 'ph-code',
    'briefcase': 'ph-briefcase', 'users': 'ph-users', 'chart-line': 'ph-chart-line',
    'lightning': 'ph-lightning', 'graduation-cap': 'ph-graduation-cap', 'tool': 'ph-wrench', 'globe': 'ph-globe'
  };
  const container = document.getElementById('cv-tips-list');
  container.innerHTML = tips.map(tip => {
    const iconClass = iconMap[tip.icon] || 'ph-check';
    const priorityLabel = tip.priority === 'must' ? 'MUST HAVE' : tip.priority === 'recommended' ? 'RECOMMENDED' : 'BONUS';
    return `
      <div class="cv-tip ${tip.priority}">
        <div class="cv-tip-icon"><i class="ph ${iconClass}"></i></div>
        <div>
          <div class="cv-tip-label">${priorityLabel}</div>
          <div class="cv-tip-text">${escapeHtml(tip.tip)}</div>
        </div>
      </div>`;
  }).join('');
}

async function generateInterviewQuestions(title, company, requirements) {
  const prompt = `Generate 8 targeted interview questions for a "${title}" position at "${company}".

Job Requirements:
${requirements}

Return EXACTLY a JSON array of 8 interview questions. No preamble, no markdown fences, just valid JSON:
[
  {
    "question": "The interview question text",
    "type": "technical",
    "hint": "2–3 sentence guidance on how to answer this well, what to include, and what the interviewer is looking for",
    "sampleAnswer": "A concise, natural-sounding example answer an interviewee could actually say. 2–4 sentences, conversational but professional."
  }
]

Question types: "technical", "behavioural", "situational", "cultural", "roleplay".
Mix the types — include 3 technical, 2 behavioural, 1 situational, 1 cultural, 1 roleplay.`;

  try {
    const raw = await callClaude(prompt, 'You are an expert interview coach. Return ONLY valid JSON, no markdown.');
    let questions;
    try {
      const clean = raw.replace(/```json|```/g, '').trim();
      questions = JSON.parse(clean);
    } catch {
      const match = raw.match(/\[[\s\S]*\]/);
      questions = match ? JSON.parse(match[0]) : [];
    }
    renderInterviewQuestions(questions);
    setOutputLoading('questions', false);
    document.getElementById('iq-content').style.display = 'block';

    // GSAP stagger animation for interview question cards
    setTimeout(() => {
      const cards = document.querySelectorAll('.iq-card');
      if (typeof gsap !== 'undefined' && cards.length > 0) {
        gsap.fromTo('.iq-card',
          { opacity: 0, y: 30, scale: 0.95 },
          {
            opacity: 1, y: 0, scale: 1,
            duration: 0.45,
            stagger: { amount: 0.8, from: 'start' },
            ease: 'back.out(1.4)',
            onComplete: () => cards.forEach(c => c.classList.add('revealed'))
          }
        );
      } else {
        cards.forEach(c => c.classList.add('revealed'));
      }
    }, 50);
  } catch(e) {
    setOutputLoading('questions', false);
    document.getElementById('iq-content').style.display = 'block';
    document.getElementById('iq-grid').innerHTML = `<p style="color:var(--red);font-size:13px">Error: ${e.message}</p>`;
  }
}

function renderInterviewQuestions(questions) {
  const typeColors = {
    'technical': '#6fa8dc', 'behavioural': '#4ecdc4', 'situational': '#f7c948',
    'cultural': '#a78bfa', 'roleplay': '#f4a261'
  };
  const grid = document.getElementById('iq-grid');
  grid.innerHTML = questions.map((q, i) => {
    const color = typeColors[q.type] || '#5b9bd5';
    return `
      <div class="iq-card" onclick="flipCard(this)" data-index="${i}">
        <!-- FRONT -->
        <div class="iq-front">
          <div class="iq-type">
            <span class="iq-type-dot" style="background:${color}"></span>
            ${(q.type || 'general').toUpperCase()}
          </div>
          <div class="iq-question">${escapeHtml(q.question)}</div>
          <div class="iq-footer">
            <span class="iq-flip-hint">Click to reveal answer</span>
            <span class="iq-category-tag" style="background:${color}18;color:${color}">${q.type || 'general'}</span>
          </div>
        </div>
        <!-- BACK (hidden until flipped) -->
        <div class="iq-back">
          <div class="iq-back-header" style="color:${color}">
            <i class="ph ph-lightbulb"></i> Answer Guidance
          </div>
          <div class="iq-hint">${escapeHtml(q.hint || '')}</div>
          <div class="iq-sample-answer">
            <div class="iq-sample-label" style="color:${color}">
              <i class="ph ph-chat-circle-text"></i> Sample Answer
            </div>
            <div class="iq-sample-text">${escapeHtml(q.sampleAnswer || 'No sample answer provided.')}</div>
          </div>
          <div class="iq-footer" style="margin-top:14px">
            <span class="iq-flip-hint">Click to hide</span>
            <span class="iq-category-tag" style="background:${color}18;color:${color}">${q.type || 'general'}</span>
          </div>
        </div>
      </div>`;
  }).join('');
}

function flipCard(card) {
  const wasFlipped = card.classList.contains('flipped');
  card.classList.toggle('flipped');

  if (!wasFlipped && typeof gsap !== 'undefined') {
    // Subtle bounce animation when flipping
    gsap.fromTo(card,
      { scaleY: 0.95 },
      { scaleY: 1, duration: 0.25, ease: 'back.out(2)' }
    );
  }

  const hint = card.querySelector('.iq-flip-hint');
  if (hint) hint.textContent = card.classList.contains('flipped') ? 'Click to hide tips' : 'Click to reveal tips';
}

function copyToClipboard(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const text = el.textContent;
  navigator.clipboard.writeText(text).then(() => {
    showToast('copy', 'Copied to clipboard!', 'success');
  }).catch(() => {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('copy', 'Copied to clipboard!', 'success');
  });
}

// ===================== UTILS =====================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showToast(icon, msg, type = 'success') {
  const t = document.getElementById('toast');
  if (!t) return;
  t.className = 'toast ' + type;
  const iconEl = document.getElementById('toast-icon');
  if (iconEl) {
    const iconMap = {
      'warning': 'ph-warning-circle', 'check': 'ph-check-circle', 'sparkle': 'ph-sparkle',
      'trash': 'ph-trash', 'copy': 'ph-copy', 'info': 'ph-info'
    };
    const phIcon = iconMap[icon] || 'ph-check-circle';
    iconEl.innerHTML = `<i class="ph ${phIcon}"></i>`;
  }
  document.getElementById('toast-msg').textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

// ===================== MOBILE SIDEBAR =====================
let sidebarOpen = false;
let isMobile = false;

function checkMobile() {
  isMobile = window.innerWidth <= 768;
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('sidebarOverlay');

  if (!isMobile) {
    // Desktop: reset sidebar to visible
    gsap.set(sidebar, { x: 0, clearProps: 'transform' });
    sidebar.classList.remove('mobile-open');
    if (overlay) overlay.classList.remove('active');
    sidebarOpen = false;
    document.body.style.overflow = '';
    sidebar.style.visibility = '';
  } else {
    // Mobile: ensure sidebar is hidden initially
    if (!sidebarOpen) {
      gsap.set(sidebar, { x: '-100%' });
      sidebar.style.visibility = 'visible';
    }
  }
}

function toggleMobileSidebar() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  sidebarOpen = !sidebarOpen;

  if (sidebarOpen) {
    if (overlay) overlay.classList.add('active');
    gsap.to(sidebar, {
      x: '0%',
      duration: 0.4,
      ease: 'power3.out',
      onStart: () => { sidebar.style.visibility = 'visible'; }
    });
    sidebar.classList.add('mobile-open');
    document.body.style.overflow = 'hidden';

    // Animate nav items staggered
    if (typeof gsap !== 'undefined') {
      gsap.fromTo('.nav-item',
        { x: -20, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.3, stagger: 0.04, ease: 'power2.out', delay: 0.15 }
      );
      gsap.fromTo('.sidebar-bottom',
        { y: 20, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out', delay: 0.3 }
      );
    }
  } else {
    closeMobileSidebar();
  }
}

function closeMobileSidebar() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  sidebarOpen = false;

  gsap.to(sidebar, {
    x: '-100%',
    duration: 0.3,
    ease: 'power3.in',
    onComplete: () => {
      sidebar.classList.remove('mobile-open');
      if (overlay) overlay.classList.remove('active');
      document.body.style.overflow = '';
    }
  });
}

function initSwipeToClose() {
  const sidebar = document.querySelector('.sidebar');
  let touchStartX = 0;
  let touchCurrentX = 0;

  sidebar.addEventListener('touchstart', (e) => {
    if (!sidebarOpen) return;
    touchStartX = e.touches[0].clientX;
  }, { passive: true });

  sidebar.addEventListener('touchmove', (e) => {
    if (!sidebarOpen) return;
    touchCurrentX = e.touches[0].clientX;
    const diff = touchCurrentX - touchStartX;
    if (diff < -60) {
      closeMobileSidebar();
    }
  }, { passive: true });
}

function updateMobileNav(pageName) {
  document.querySelectorAll('.mobile-nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.page === pageName);
  });
}

function updateMobileNotifBadge() {
  const badge = document.getElementById('mobileNotifBadge');
  const unreadCount = notifications.filter(n => n.unread).length;
  if (badge) {
    badge.textContent = unreadCount;
    badge.style.display = unreadCount > 0 ? 'inline-flex' : 'none';
  }
}

// ===================== ENHANCED PAGE NAV =====================
const _originalShowPage = showPage;
showPage = function(name, el) {
  _originalShowPage(name, el);
  updateMobileNav(name);
  if (isMobile && sidebarOpen) {
    closeMobileSidebar();
  }
};

// ===================== ENHANCED NOTIFICATIONS =====================
const _originalRenderNotifications = renderNotifications;
renderNotifications = function() {
  _originalRenderNotifications();
  updateMobileNotifBadge();
};

// ===================== INIT =====================
document.addEventListener('DOMContentLoaded', () => {
  initApp().then(() => {
    restorePage();
    initReminders();
    checkMobile();
    initSwipeToClose();

    // GSAP entrance animations for mobile chrome
    if (window.innerWidth <= 768 && typeof gsap !== 'undefined') {
      gsap.from('.mobile-header', { y: -70, opacity: 0, duration: 0.5, ease: 'power3.out', delay: 0.1 });
      gsap.from('.mobile-bottom-nav', { y: 90, opacity: 0, duration: 0.5, ease: 'power3.out', delay: 0.25 });
    }
  });

  // Intercept all internal nav anchor clicks to prevent page reload
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault(); // prevent href navigation
    });
  });

  // Handle resize / orientation changes
  let resizeTimeout;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      checkMobile();
    }, 150);
  });

  // Handle orientation change specifically
  window.addEventListener('orientationchange', () => {
    setTimeout(checkMobile, 300);
  });

  setInterval(checkNotifications, 60000);
});