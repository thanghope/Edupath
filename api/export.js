const { google } = require('googleapis');

function getAuth() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Thiếu biến GOOGLE_SERVICE_ACCOUNT_JSON');
  const creds = JSON.parse(raw);
  creds.private_key = String(creds.private_key).replace(/\\n/g, '\n');
  return new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
}

// Chống CSV injection (ô bắt đầu bằng = + - @ sẽ bị Excel hiểu là công thức)
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};

module.exports = async (req, res) => {
  try {
    // Bắt buộc có ADMIN_TOKEN: nếu chưa cấu hình thì từ chối, không mở công khai
    const token = process.env.ADMIN_TOKEN;
    if (!token) {
      return res.status(500).json({ error: 'Chưa cấu hình ADMIN_TOKEN trên Vercel', hint: 'Thêm biến ADMIN_TOKEN (Secret) rồi Redeploy' });
    }
    if (req.headers['x-admin-token'] !== token) {
      return res.status(401).json({ error: 'Sai mật khẩu quản trị', hint: 'Sai mật khẩu quản trị' });
    }

    const type = String(req.query.type || '').toLowerCase();
    const cfg = {
      pre: { id: process.env.PRETEST_SHEET_ID, tab: process.env.PRETEST_TAB },
      post: { id: process.env.POSTTEST_SHEET_ID, tab: process.env.POSTTEST_TAB },
    }[type];
    if (!cfg) return res.status(400).json({ error: 'type phải là pre hoặc post' });
    if (!cfg.id) return res.status(500).json({ error: 'Thiếu biến sheet ID cho "' + type + '"' });

    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    let title = cfg.tab;
    if (!title) {
      const meta = await sheets.spreadsheets.get({ spreadsheetId: cfg.id, fields: 'sheets.properties.title' });
      title = meta.data.sheets[0].properties.title;
    }
    const r = await sheets.spreadsheets.values.get({
      spreadsheetId: cfg.id,
      range: `'${title.replace(/'/g, "''")}'`,
      valueRenderOption: 'FORMATTED_VALUE',
    });
    const values = r.data.values || [];
    const width = Math.max(0, ...values.map((row) => row.length));
    const csv = values
      .map((row) => Array.from({ length: width }, (_, i) => cell(row[i])).join(','))
      .join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(csv);
  } catch (err) {
    const code = err.code || err.response?.status || 500;
    return res.status(typeof code === 'number' ? code : 500).json({
      error: err.message,
      hint: code === 403 ? 'Chưa share sheet cho service account' : code === 404 ? 'Sai Spreadsheet ID hoặc tên tab' : undefined,
    });
  }
};