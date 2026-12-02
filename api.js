const API_ERROR_MESSAGES = {
  CLOSED: '目前已停止報名，請留意活動公告。',
  DUPLICATE: '這個 Email 已有有效報名。',
  INVALID: '資料格式不正確，請檢查欄位後再試。',
  NOT_FOUND: '查無資料，請確認查詢碼與 Email。',
  UNAUTHORIZED: '管理密碼錯誤。',
  ADMIN_PASSWORD_NOT_SET: '後端尚未設定管理密碼，請聯絡管理員。',
  SERVER: '伺服器暫時無法處理，請稍後再試。'
};

async function apiCall(data) {
  let response;
  try {
    response = await fetch(API_URL, { method: 'POST', body: JSON.stringify(data) });
  } catch (error) {
    const networkError = new Error('連線失敗，請檢查網路或稍後再試。');
    networkError.code = 'NETWORK';
    throw networkError;
  }
  let result;
  try {
    result = await response.json();
  } catch (error) {
    const responseError = new Error('伺服器回應格式無法辨識，請稍後再試。');
    responseError.code = 'BAD_RESPONSE';
    throw responseError;
  }
  if (!result || result.ok !== true) {
    const code = result && result.error ? result.error : 'SERVER';
    const apiError = new Error(API_ERROR_MESSAGES[code] || `發生錯誤（${code}）。`);
    apiError.code = code;
    apiError.field = result && result.field;
    throw apiError;
  }
  return result;
}
