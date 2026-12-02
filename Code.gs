const API_VERSION = 1;

const REG_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const REG_HEADERS = [
  '時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '身分', '服務單位',
  '原價', '早鳥折扣', '實收金額'
];
const SETTING_DEFAULTS = [
  ['capacity', '5'],
  ['deadline', '2027-02-28T23:59:00+08:00'],
  ['open', 'true'],
  ['earlyBird', '']
];
const STATUS_CONFIRMED = '正取';
const STATUS_WAITLIST = '候補';
const STATUS_CANCELLED = '已取消';
const FEE_BY_IDENTITY = { '學生': 500, '教師': 1000, '業界': 2000 };

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('請在綁定試算表的 Apps Script 中執行 setup()。');

  let registrations = ss.getSheetByName(REG_SHEET);
  if (!registrations) registrations = ss.insertSheet(REG_SHEET);
  if (registrations.getLastRow() === 0) {
    registrations.getRange(1, 1, 1, REG_HEADERS.length).setValues([REG_HEADERS]);
    registrations.setFrozenRows(1);
  }

  let settings = ss.getSheetByName(SETTINGS_SHEET);
  if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() === 0) {
    settings.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    settings.setFrozenRows(1);
  }
  const existing = readSettings_(settings);
  SETTING_DEFAULTS.forEach(function (entry) {
    if (!Object.prototype.hasOwnProperty.call(existing, entry[0])) {
      settings.appendRow(entry);
    }
  });
  return { ok: true, message: 'setup 完成', sheets: [REG_SHEET, SETTINGS_SHEET] };
}

function doGet() {
  try {
    return jsonOutput_(info_());
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return jsonOutput_({ ok: false, error: 'SERVER' });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string') {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    if (!body || Array.isArray(body) || typeof body !== 'object') {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    switch (body.action) {
      case 'info': return jsonOutput_(info_());
      case 'register': return jsonOutput_(withScriptLock_(function () { return register_(body); }));
      case 'lookup': return jsonOutput_(lookup_(body));
      case 'cancel': return jsonOutput_(withScriptLock_(function () { return cancel_(body); }));
      case 'adminList': return jsonOutput_(adminList_(body));
      case 'adminSet': return jsonOutput_(withScriptLock_(function () { return adminSet_(body); }));
      default: return jsonOutput_({ ok: false, error: 'INVALID', field: 'action' });
    }
  } catch (err) {
    if (err && err.apiError) return jsonOutput_(err.apiError);
    console.error(err && err.stack ? err.stack : err);
    return jsonOutput_({ ok: false, error: 'SERVER' });
  }
}

function info_() {
  const settings = getSettings_();
  const records = getRecords_();
  const now = new Date();
  const cap = parseCapacity_(settings.capacity);
  const earlyBirdDate = parseOptionalDate_(settings.earlyBird);
  const deadlineDate = parseOptionalDate_(settings.deadline);
  const confirmed = records.filter(function (r) { return r.status === STATUS_CONFIRMED; }).length;
  const waitlisted = records.filter(function (r) { return r.status === STATUS_WAITLIST; }).length;
  return {
    ok: true,
    apiVersion: API_VERSION,
    capacity: cap,
    confirmedCount: confirmed,
    waitlistCount: waitlisted,
    deadline: deadlineDate ? deadlineDate.toISOString() : String(settings.deadline || ''),
    isOpen: isOpen_(settings, now),
    earlyBirdDeadline: earlyBirdDate ? earlyBirdDate.toISOString() : String(settings.earlyBird || ''),
    isEarlyBird: !!earlyBirdDate && now.getTime() < earlyBirdDate.getTime()
  };
}

function register_(body) {
  const name = requiredText_(body.name, 'name', 100);
  const email = requiredText_(body.email, 'email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('INVALID', 'email');
  const phone = requiredText_(body.phone, 'phone', 30);
  if (!/^[0-9+()\-\s.]{6,30}$/.test(phone)) fail_('INVALID', 'phone');
  if (body.consent !== true) fail_('INVALID', 'consent');
  const identity = requiredText_(body.identity, 'identity', 20);
  if (!Object.prototype.hasOwnProperty.call(FEE_BY_IDENTITY, identity)) fail_('INVALID', 'identity');
  const organization = requiredText_(body.organization, 'organization', 120);

  const settings = getSettings_();
  const now = new Date();
  if (!isOpen_(settings, now)) fail_('CLOSED');

  const records = getRecords_();
  const emailKey = email.trim().toLowerCase();
  if (records.some(function (r) {
    return r.status !== STATUS_CANCELLED && String(r.email).trim().toLowerCase() === emailKey;
  })) fail_('DUPLICATE');

  const capacity = parseCapacity_(settings.capacity);
  const confirmedCount = records.filter(function (r) { return r.status === STATUS_CONFIRMED; }).length;
  const waitlistCount = records.filter(function (r) { return r.status === STATUS_WAITLIST; }).length;
  const isEarly = isEarlyBird_(settings, now);
  const originalPrice = FEE_BY_IDENTITY[identity];
  const fee = isEarly ? Math.round(originalPrice * 0.8) : originalPrice;
  const status = confirmedCount < capacity ? STATUS_CONFIRMED : STATUS_WAITLIST;
  const code = newQueryCode_(records);
  getSheet_(REG_SHEET).appendRow([
    now, code, status, name, email, "'" + phone, identity, organization,
    originalPrice, isEarly ? '20%' : '無', fee
  ]);
  return {
    ok: true,
    queryCode: code,
    status: status,
    waitlistPosition: status === STATUS_WAITLIST ? waitlistCount + 1 : null,
    originalPrice: originalPrice,
    discount: isEarly ? 0.2 : 0,
    amount: fee
  };
}

function lookup_(body) {
  const match = findRegistration_(body);
  if (!match || match.status === STATUS_CANCELLED) fail_('NOT_FOUND');
  const r = match;
  const records = getRecords_();
  return {
    ok: true,
    queryCode: r.code,
    status: r.status,
    name: maskName_(r.name),
    identity: r.identity,
    organization: r.organization,
    amount: r.amount,
    waitlistPosition: r.status === STATUS_WAITLIST
      ? records.filter(function (x) { return x.status === STATUS_WAITLIST && x.row <= r.row; }).length
      : null
  };
}

function cancel_(body) {
  const match = findRegistration_(body);
  if (!match || match.status === STATUS_CANCELLED) fail_('NOT_FOUND');
  const wasConfirmed = match.status === STATUS_CONFIRMED;
  const nextWaitlisted = wasConfirmed
    ? getRecords_().filter(function (r) { return r.status === STATUS_WAITLIST; }).sort(function (a, b) { return a.row - b.row; })[0]
    : null;
  getSheet_(REG_SHEET).getRange(match.row, 3).setValue(STATUS_CANCELLED);
  if (wasConfirmed) promoteFirstWaitlist_();
  return { ok: true, status: STATUS_CANCELLED, promotedQueryCode: nextWaitlisted ? nextWaitlisted.code : null };
}

function adminList_(body) {
  requireAdmin_(body.password);
  return {
    ok: true,
    registrations: getRecords_().map(function (r) {
      return {
        time: r.time instanceof Date ? r.time.toISOString() : r.time,
        queryCode: r.code, status: r.status, name: r.name, email: r.email,
        phone: String(r.phone).replace(/^'/, ''), identity: r.identity,
        organization: r.organization, originalPrice: r.originalPrice,
        discount: r.discount, amount: r.amount
      };
    })
  };
}

function adminSet_(body) {
  requireAdmin_(body.password);
  const key = String(body.key || '');
  if (key === 'open') {
    if (typeof body.value !== 'boolean') fail_('INVALID', 'value');
    setSetting_('open', String(body.value));
    return { ok: true, key: 'open', value: body.value };
  }
  if (key === 'earlyBird') {
    const date = parseOptionalDate_(body.value);
    if (!date) fail_('INVALID', 'value');
    setSetting_('earlyBird', date.toISOString());
    return { ok: true, key: 'earlyBird', value: date.toISOString() };
  }
  fail_('INVALID', 'key');
}

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function findRegistration_(body) {
  const code = requiredText_(body.queryCode, 'queryCode', 8).toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) fail_('INVALID', 'queryCode');
  const email = requiredText_(body.email, 'email', 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('INVALID', 'email');
  return getRecords_().find(function (r) {
    return String(r.code).toUpperCase() === code && String(r.email).trim().toLowerCase() === email;
  }) || null;
}

function promoteFirstWaitlist_() {
  const first = getRecords_().filter(function (r) { return r.status === STATUS_WAITLIST; })
    .sort(function (a, b) { return a.row - b.row; })[0];
  if (first) getSheet_(REG_SHEET).getRange(first.row, 3).setValue(STATUS_CONFIRMED);
}

function getRecords_() {
  const sheet = getSheet_(REG_SHEET);
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, REG_HEADERS.length).getValues().map(function (v, i) {
    return {
      row: i + 2, time: v[0], code: v[1], status: v[2], name: v[3], email: v[4],
      phone: v[5], identity: v[6], organization: v[7], originalPrice: v[8], discount: v[9], amount: v[10]
    };
  }).filter(function (r) { return r.code !== '' && r.code !== null; });
}

function getSettings_() { return readSettings_(getSheet_(SETTINGS_SHEET)); }

function readSettings_(sheet) {
  const out = {};
  if (sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0] !== '') out[String(r[0])] = r[1];
  });
  return out;
}

function setSetting_(key, value) {
  const sheet = getSheet_(SETTINGS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === key) { sheet.getRange(i + 2, 2).setValue(value); return; }
    }
  }
  sheet.appendRow([key, value]);
}

function isOpen_(settings, now) {
  const open = String(settings.open).toLowerCase() === 'true';
  const deadline = parseOptionalDate_(settings.deadline);
  return open && !!deadline && now.getTime() <= deadline.getTime();
}

function isEarlyBird_(settings, now) {
  const date = parseOptionalDate_(settings.earlyBird);
  return !!date && now.getTime() < date.getTime();
}

function parseCapacity_(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error('settings.capacity 必須是非負整數');
  return n;
}

function parseOptionalDate_(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return isNaN(date.getTime()) ? null : date;
}

function newQueryCode_(records) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const known = {};
  records.forEach(function (r) { known[String(r.code)] = true; });
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 8; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
    if (!known[code]) return code;
  }
  throw new Error('無法產生唯一查詢碼');
}

function maskName_(name) {
  const chars = Array.from(String(name || ''));
  if (chars.length <= 1) return chars.length ? 'Ｏ' : '';
  if (chars.length === 2) return chars[0] + 'Ｏ';
  return chars[0] + 'Ｏ'.repeat(chars.length - 2) + chars[chars.length - 1];
}

function requiredText_(value, field, maxLength) {
  if (typeof value !== 'string') fail_('INVALID', field);
  const text = value.trim();
  if (!text || text.length > maxLength) fail_('INVALID', field);
  return text;
}

function requireAdmin_(password) {
  const configured = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!configured) fail_('ADMIN_PASSWORD_NOT_SET');
  if (typeof password !== 'string' || password !== configured) fail_('UNAUTHORIZED');
}

function fail_(error, field) {
  const response = { ok: false, error: error };
  if (field) response.field = field;
  const ex = new Error(error);
  ex.apiError = response;
  throw ex;
}

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('找不到工作表：' + name + '；請先執行 setup()。');
  return sheet;
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
