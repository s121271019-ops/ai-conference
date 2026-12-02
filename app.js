const $ = (selector) => document.querySelector(selector);
let currentRegistration = null;
let infoReady = false;

const fieldLabels = { name: '姓名', email: 'Email', phone: '電話', identity: '身分', organization: '服務單位', consent: '個資告知同意' };

function setError(field, message) {
  const input = document.querySelector(`[name="${field}"]`);
  const error = document.querySelector(`[data-error-for="${field}"]`);
  if (error) error.textContent = message || '';
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function validateField(name, value) {
  const text = String(value || '').trim();
  let message = '';
  if (name === 'name' && (!text || text.length > 100)) message = '請輸入姓名（最多 100 字）。';
  if (name === 'email' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) || text.length > 254)) message = '請輸入有效的 Email。';
  if (name === 'phone' && !/^09\d{8}$/.test(text)) message = '請輸入 09 開頭的 10 碼電話。';
  if (name === 'identity' && !['學生', '教師', '業界'].includes(text)) message = '請選擇身分。';
  if (name === 'organization' && (!text || text.length > 120)) message = '請填寫服務單位（最多 120 字）。';
  if (name === 'consent' && value !== true) message = '請先閱讀並勾選個資告知同意。';
  setError(name, message);
  return !message;
}

function showApiError(error, formKind) {
  if (error.code === 'INVALID' && error.field && fieldLabels[error.field]) {
    const field = error.field;
    setError(field, `請檢查${fieldLabels[field]}欄位。`);
    const el = document.querySelector(`[name="${field}"]`);
    if (el) el.focus();
    return;
  }
  if (formKind === 'lookup') $('#lookupMessage').textContent = error.message;
  else {
    const box = $('#registrationResult');
    box.hidden = false;
    box.className = 'result-card result-error';
    box.textContent = error.message;
  }
}

function formatDate(value) {
  if (!value) return '未設定';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '未設定';
  return new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' }).format(d);
}

async function loadInfo() {
  try {
    const data = await apiCall({ action: 'info' });
    $('#openStatus').textContent = data.isOpen ? '開放報名' : '已截止 / 關閉';
    $('#openStatus').classList.toggle('is-closed', !data.isOpen);
    $('#capacityStatus').textContent = `${data.confirmedCount}/${data.capacity} 正取・${data.waitlistCount} 候補`;
    $('#deadlineStatus').textContent = formatDate(data.deadline);
    $('#earlyStatus').textContent = data.isEarlyBird ? '早鳥進行中・8 折' : '原價期間';
    $('#earlyStatus').classList.toggle('is-early', data.isEarlyBird);
    $('#earlyDeadlineText').textContent = data.earlyBirdDeadline ? `早鳥至 ${formatDate(data.earlyBirdDeadline)}` : '早鳥截止時間尚未設定';
    $('#apiVersion').textContent = `v${data.apiVersion}`;
    const notice = $('#closedNotice');
    const button = $('#registerButton');
    if (!data.isOpen) {
      notice.hidden = false;
      notice.textContent = '目前未開放報名。報名已關閉或已超過截止時間；你仍可使用下方的查詢與取消功能。';
      button.disabled = true;
      button.innerHTML = '目前未開放報名 <span aria-hidden="true">—</span>';
    } else {
      notice.hidden = true;
      button.disabled = false;
      button.innerHTML = '送出報名 <span aria-hidden="true">→</span>';
    }
    infoReady = true;
    return data;
  } catch (error) {
    $('#openStatus').textContent = '暫時無法讀取';
    $('#earlyStatus').textContent = '無法確認';
    $('#closedNotice').hidden = false;
    $('#closedNotice').textContent = `無法取得報名狀態：${error.message} 請稍後重新整理。`;
    $('#registerButton').disabled = true;
    $('#registerButton').textContent = '無法確認報名狀態';
    return null;
  }
}

const registrationForm = $('#registrationForm');
['name', 'email', 'phone', 'identity', 'organization'].forEach((name) => {
  const input = registrationForm.elements[name];
  input.addEventListener('input', () => validateField(name, input.value));
  input.addEventListener('change', () => validateField(name, input.value));
});
registrationForm.elements.consent.addEventListener('change', () => validateField('consent', registrationForm.elements.consent.checked));

registrationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!infoReady) return;
  const form = registrationForm.elements;
  const values = {
    name: form.name.value, email: form.email.value, phone: form.phone.value,
    identity: form.identity.value, organization: form.organization.value, consent: form.consent.checked
  };
  let valid = true;
  Object.entries(values).forEach(([name, value]) => { if (!validateField(name, value)) valid = false; });
  if (!valid) {
    const first = registrationForm.querySelector('[aria-invalid="true"]');
    if (first) first.focus();
    return;
  }
  const button = $('#registerButton');
  if (button.disabled) return;
  button.disabled = true;
  button.innerHTML = '<span class="spinner" aria-hidden="true"></span> 處理中…';
  try {
    const result = await apiCall({ action: 'register', ...values });
    const statusText = result.status === '候補' ? `候補第 ${result.waitlistPosition} 位` : '正取';
    const resultBox = $('#registrationResult');
    resultBox.hidden = false;
    resultBox.className = 'result-card result-success';
    resultBox.innerHTML = `<p class="eyebrow">REGISTRATION COMPLETE</p><h3>報名已送出</h3><div class="result-status">${statusText}</div><div class="result-code-row"><span>查詢碼</span><strong id="newQueryCode"></strong><button id="copyCode" class="copy-button" type="button">複製</button></div><p>身分：${escapeHtml(result.identity || values.identity)}<br>原價：NT$ ${Number(result.originalPrice).toLocaleString()}<br>優惠：${result.discount ? '早鳥 8 折' : '原價'}<br><strong>應繳金額：NT$ ${Number(result.amount).toLocaleString()}</strong><br>活動當日請於現場繳費。</p>`;
    $('#newQueryCode').textContent = result.queryCode;
    $('#copyCode').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(result.queryCode); $('#copyCode').textContent = '已複製'; }
      catch { $('#copyCode').textContent = result.queryCode; }
    });
    registrationForm.reset();
    Object.keys(fieldLabels).forEach((field) => setError(field, ''));
    await loadInfo();
  } catch (error) {
    showApiError(error, 'register');
    button.disabled = false;
    button.innerHTML = '送出報名 <span aria-hidden="true">→</span>';
    await loadInfo();
  }
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

const lookupForm = $('#lookupForm');
lookupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const queryCode = $('#lookupCode').value.trim().toUpperCase();
  const email = $('#lookupEmail').value.trim();
  $('#lookupMessage').textContent = '';
  $('#lookupResult').hidden = true;
  $('#cancelConfirm').hidden = true;
  setError('queryCode', /^[A-Z0-9]{8}$/.test(queryCode) ? '' : '請輸入 8 碼英數字查詢碼。');
  setError('lookupEmail', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : '請輸入有效的 Email。');
  if (!/^[A-Z0-9]{8}$/.test(queryCode) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  currentRegistration = { queryCode, email };
  const submit = lookupForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = '查詢中…';
  try {
    const result = await apiCall({ action: 'lookup', queryCode, email });
    const box = $('#lookupResult');
    box.hidden = false;
    box.innerHTML = `<div><span>報名者</span><strong>${escapeHtml(result.name)}</strong></div><div><span>狀態</span><strong>${escapeHtml(result.status)}${result.status === '候補' ? `・第 ${result.waitlistPosition} 位` : ''}</strong></div><div><span>身分</span><strong>${escapeHtml(result.identity)}</strong></div><div><span>服務單位</span><strong>${escapeHtml(result.organization)}</strong></div><div><span>應繳金額</span><strong>NT$ ${Number(result.amount).toLocaleString()}（現場繳費）</strong></div><button id="startCancel" class="button button-danger" type="button">取消這筆報名</button>`;
    $('#startCancel').addEventListener('click', () => { $('#cancelConfirm').hidden = false; });
  } catch (error) {
    $('#lookupMessage').textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.innerHTML = '查詢 <span aria-hidden="true">→</span>';
  }
});

$('#cancelNo').addEventListener('click', () => { $('#cancelConfirm').hidden = true; });
$('#cancelYes').addEventListener('click', async () => {
  if (!currentRegistration) return;
  const button = $('#cancelYes');
  button.disabled = true;
  button.textContent = '處理中…';
  try {
    const result = await apiCall({ action: 'cancel', ...currentRegistration });
    $('#cancelConfirm').hidden = true;
    $('#lookupMessage').textContent = result.promotedQueryCode ? `取消完成，候補第一位（查詢碼 ${result.promotedQueryCode}）已遞補。` : '取消完成。';
    $('#lookupResult').hidden = true;
    currentRegistration = null;
    await loadInfo();
  } catch (error) {
    $('#lookupMessage').textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = '確認取消';
  }
});

loadInfo();
