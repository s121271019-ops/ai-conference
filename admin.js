const $ = (selector) => document.querySelector(selector);
const ADMIN_FIELDS = ['time', 'queryCode', 'status', 'name', 'email', 'phone', 'identity', 'organization', 'originalPrice', 'discount', 'amount'];
const ADMIN_LABELS = ['報名時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '身分', '服務單位', '原價', '早鳥折扣', '實收金額'];
let adminPassword = sessionStorage.getItem('aiForumAdminPassword') || '';
let allRegistrations = [];
let adminInfo = null;

function formatDate(value) {
  if (!value) return '未設定';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' }).format(date);
}

function safeCell(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function setLoggedIn(yes) {
  $('#loginPanel').hidden = yes;
  $('#dashboard').hidden = !yes;
}

async function refreshDashboard() {
  try {
    const [list, info] = await Promise.all([
      apiCall({ action: 'adminList', password: adminPassword }),
      apiCall({ action: 'info' })
    ]);
    allRegistrations = list.registrations;
    adminInfo = info;
    const confirmed = allRegistrations.filter((r) => r.status === '正取').length;
    const waitlisted = allRegistrations.filter((r) => r.status === '候補').length;
    const cancelled = allRegistrations.filter((r) => r.status === '已取消').length;
    $('#confirmedCount').textContent = confirmed;
    $('#waitlistCount').textContent = waitlisted;
    $('#cancelledCount').textContent = cancelled;
    $('#totalCount').textContent = allRegistrations.length;
    const active = allRegistrations.filter((r) => r.status !== '已取消');
    $('#studentCount').textContent = active.filter((r) => r.identity === '學生').length;
    $('#teacherCount').textContent = active.filter((r) => r.identity === '教師').length;
    $('#industryCount').textContent = active.filter((r) => r.identity === '業界').length;
    $('#earlyBirdConfirmed').textContent = allRegistrations.filter((r) => r.status === '正取' && String(r.discount) === '20%').length;
    const confirmedRevenue = allRegistrations.filter((r) => r.status === '正取').reduce((sum, r) => sum + Number(r.amount || 0), 0);
    $('#confirmedRevenue').textContent = `NT$ ${confirmedRevenue.toLocaleString()}`;
    $('#adminDeadline').textContent = formatDate(info.deadline);
    $('#adminEarly').textContent = info.earlyBirdDeadline ? `${formatDate(info.earlyBirdDeadline)}${info.isEarlyBird ? '（進行中）' : '（原價期間）'}` : '未設定';
    $('#adminApiVersion').textContent = `API v${info.apiVersion}`;
    $('#footerApiVersion').textContent = `v${info.apiVersion}`;
    const toggle = $('#openToggle');
    toggle.setAttribute('aria-checked', String(!!info.isOpen));
    toggle.classList.toggle('toggle-on', !!info.isOpen);
    toggle.querySelector('b').textContent = info.isOpen ? '報名開放中' : '報名已關閉';
    $('#adminMessage').textContent = '';
    renderRoster();
  } catch (error) {
    if (error.code === 'UNAUTHORIZED' || error.code === 'ADMIN_PASSWORD_NOT_SET') {
      sessionStorage.removeItem('aiForumAdminPassword');
      adminPassword = '';
      setLoggedIn(false);
      $('#loginMessage').textContent = error.message;
    } else {
      $('#adminMessage').textContent = error.message;
    }
  }
}

function renderRoster() {
  const query = $('#searchInput').value.trim().toLowerCase();
  const visible = allRegistrations.filter((row) => ADMIN_FIELDS.some((field) => String(row[field] == null ? '' : row[field]).toLowerCase().includes(query)));
  $('#rowCount').textContent = `${visible.length} / ${allRegistrations.length} 筆`;
  $('#emptyRoster').hidden = visible.length > 0;
  $('#rosterBody').innerHTML = visible.map((row) => `<tr>${ADMIN_FIELDS.map((field) => {
    let value = row[field];
    if (field === 'time') value = formatDate(value);
    if (['originalPrice', 'amount'].includes(field) && value !== '') value = `NT$ ${Number(value).toLocaleString()}`;
    if (field === 'status') return `<td><span class="status-tag ${value === '正取' ? 'tag-confirmed' : value === '候補' ? 'tag-waitlist' : 'tag-cancelled'}">${safeCell(value)}</span></td>`;
    return `<td>${safeCell(value)}</td>`;
  }).join('')}</tr>`).join('');
}

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = $('#passwordInput').value;
  if (!password) return;
  adminPassword = password;
  $('#loginMessage').textContent = '正在驗證…';
  try {
    const result = await apiCall({ action: 'adminList', password: adminPassword });
    sessionStorage.setItem('aiForumAdminPassword', adminPassword);
    allRegistrations = result.registrations;
    setLoggedIn(true);
    $('#passwordInput').value = '';
    await refreshDashboard();
  } catch (error) {
    adminPassword = '';
    $('#loginMessage').textContent = error.message;
  }
});

$('#logoutButton').addEventListener('click', () => {
  sessionStorage.removeItem('aiForumAdminPassword');
  adminPassword = '';
  allRegistrations = [];
  setLoggedIn(false);
  $('#loginMessage').textContent = '已登出。';
});

$('#searchInput').addEventListener('input', renderRoster);

$('#openToggle').addEventListener('click', async () => {
  if (!adminInfo) return;
  const nextValue = !adminInfo.isOpen;
  const button = $('#openToggle');
  button.disabled = true;
  try {
    const result = await apiCall({ action: 'adminSet', password: adminPassword, key: 'open', value: nextValue });
    $('#adminMessage').textContent = result.value ? '報名已開放。' : '報名已關閉。';
    await refreshDashboard();
  } catch (error) {
    $('#adminMessage').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function csvEscape(value) { return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`; }
$('#exportCsv').addEventListener('click', () => {
  const rows = [ADMIN_LABELS, ...allRegistrations.map((row) => ADMIN_FIELDS.map((field) => row[field]))];
  const csv = '\uFEFF' + rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `AI應用研討會_報名名單_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
});

if (adminPassword) {
  setLoggedIn(true);
  refreshDashboard();
} else {
  setLoggedIn(false);
}
