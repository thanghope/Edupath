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

async function readSheet(sheets, spreadsheetId, tab) {
  let title = tab;
  if (!title) {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties.title',
    });
    title = meta.data.sheets[0].properties.title;
  }
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${title.replace(/'/g, "''")}'`,
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const values = res.data.values || [];
  if (values.length === 0) return { tab: title, headers: [], rows: [] };

  const headers = values[0].map((h) => String(h).trim());
  const rows = values.slice(1)
    .filter((r) => r.some((c) => String(c).trim() !== ''))
    .map((r) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = r[i] !== undefined ? r[i] : ''; });
      return obj;
    });
  return { tab: title, headers, rows };
}

module.exports = async (req, res) => {
  try {
    // Bảo vệ dữ liệu thật: nếu có ADMIN_TOKEN thì bắt buộc phải gửi đúng
    const token = process.env.ADMIN_TOKEN;
    if (token) {
      const sent = req.headers['x-admin-token'] || req.query.token;
      if (sent !== token) return res.status(401).json({ error: 'Unauthorized' });
    }

    const type = (req.query.type || 'all').toLowerCase();
    const targets = {
      pre: { id: process.env.PRETEST_SHEET_ID, tab: process.env.PRETEST_TAB },
      post: { id: process.env.POSTTEST_SHEET_ID, tab: process.env.POSTTEST_TAB },
    };
    const wanted = type === 'all' ? ['pre', 'post'] : [type];
    for (const t of wanted) {
      if (!targets[t]) return res.status(400).json({ error: 'type phải là pre, post hoặc all' });
      if (!targets[t].id) return res.status(500).json({ error: `Thiếu biến sheet ID cho "${t}"` });
    }

    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    const out = {};
    for (const t of wanted) {
      out[t] = await readSheet(sheets, targets[t].id, targets[t].tab);
    }

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json(out);
  } catch (err) {
    const code = err.code || err.response?.status || 500;
    const hint =
      code === 403 ? 'Chưa share sheet cho service account hoặc chưa bật Sheets API'
      : code === 404 ? 'Sai Spreadsheet ID hoặc sai tên tab'
      : undefined;
    return res.status(typeof code === 'number' ? code : 500).json({
      error: err.message,
      hint,
    });
  }
};