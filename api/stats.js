const { google } = require('googleapis');

const key = (s) =>
  String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

const LIKERT = {
  'hoan toan khong dong y': 1, 'rat khong dong y': 1, 'khong dong y': 2,
  'trung lap': 3, 'binh thuong': 3, 'phan van': 3,
  'dong y': 4, 'rat dong y': 5, 'hoan toan dong y': 5,
  'rat khong hai long': 1, 'khong hai long': 2, 'hai long': 4, 'rat hai long': 5,
  'rat thap': 1, 'thap': 2, 'trung binh': 3, 'cao': 4, 'rat cao': 5,
  'khong bao gio': 1, 'hiem khi': 2, 'thinh thoang': 3, 'thuong xuyen': 4, 'luon luon': 5,
};

const toNum = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  if (Number.isFinite(n)) return n;
  const k = key(t);
  if (k in LIKERT) return LIKERT[k];
  const m = t.match(/^(\d+)\s*[-–:.)]/);
  return m ? Number(m[1]) : null;
};

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = (a) => {
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const r = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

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
    const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' });
    title = meta.data.sheets[0].properties.title;
  }
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${title.replace(/'/g, "''")}'`,
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const v = res.data.values || [];
  return {
    headers: (v[0] || []).map((h) => String(h).trim()),
    rows: v.slice(1).filter((row) => row.some((c) => String(c).trim() !== '')),
  };
}

// Mã câu hỏi dạng "1.1", "2.3"... nằm trong tiêu đề, ví dụ "... [1.1. Tôi hiểu rõ ...]"
function itemCode(h) {
  const m = String(h).match(/\[\s*(\d+\.\d+)\s*[.)]/) || String(h).match(/(?:^|\s)(\d+\.\d+)\s*[.)]\s/);
  return m ? m[1] : null;
}
function itemText(h) {
  const m = String(h).match(/\[\s*\d+\.\d+\s*[.)]?\s*(.*)\]\s*$/);
  return (m ? m[1] : String(h)).trim();
}
function itemGroup(h) {
  const i = String(h).indexOf('[');
  return (i > 0 ? String(h).slice(0, i) : '').trim();
}

const ID_PATTERNS = [
  /(ma dinh danh|dinh danh)/,
  /(ma hoc sinh|ma hs|ma so|mssv|ma khao sat|ma ca nhan|ma cua ban|so bao danh|sbd)/,
  /(^| )(ma|id)( |$)/,
  /(email|dia chi email|so dien thoai|sdt)/,
  /(ho va ten|ho ten|ten cua ban|ten ban|biet danh|nickname)/,
];

function findIdCol(headers, scaleIdx) {
  const forced = process.env.ID_COLUMN ? key(process.env.ID_COLUMN) : null;
  const cand = headers.map((h, i) => ({ i, k: key(h) })).filter((c) => !scaleIdx.has(c.i) && c.k);
  if (forced) {
    const f = cand.find((c) => c.k.includes(forced));
    return f ? f.i : -1;
  }
  for (const re of ID_PATTERNS) {
    const f = cand.find((c) => !/(dau thoi gian|timestamp)/.test(c.k) && re.test(c.k));
    if (f) return f.i;
  }
  return -1;
}

function parseSheet(sheet, reverseSet) {
  const excluded = (process.env.STATS_EXCLUDE || '').split(',').map(key).filter(Boolean);
  const cols = {};
  const scaleIdx = new Set();

  sheet.headers.forEach((h, i) => {
    const k = key(h);
    if (!k || /(dau thoi gian|timestamp)/.test(k) || excluded.some((x) => k.includes(x))) return;
    const raw = sheet.rows.map((row) => toNum(row[i]));
    const nonEmpty = sheet.rows.filter((row) => String(row[i] ?? '').trim() !== '').length;
    const nums = raw.filter((x) => x !== null);
    if (!nonEmpty || nums.length / nonEmpty < 0.8) return;
    if (Math.min(...nums) < 0 || Math.max(...nums) > 10) return;

    const code = itemCode(h);
    const id = code || k;
    const top = Math.max(...nums) <= 5 ? 5 : 10;
    const vals = code && reverseSet.has(code) ? raw.map((x) => (x === null ? null : top + 1 - x)) : raw;
    scaleIdx.add(i);
    cols[id] = { code, label: itemText(h), group: itemGroup(h), vals };
  });

  const idIdx = findIdCol(sheet.headers, scaleIdx);
  const byId = new Map();
  if (idIdx >= 0) {
    sheet.rows.forEach((row, ri) => {
      const id = key(row[idIdx]).replace(/\s+/g, '');
      if (id) byId.set(id, ri); // trùng mã thì lấy lần nộp cuối
    });
  }
  const otherHeaders = sheet.headers.filter((_, i) => !scaleIdx.has(i));
  return { cols, byId, n: sheet.rows.length, idCol: idIdx >= 0 ? sheet.headers[idIdx] : null, otherHeaders };
}

module.exports = async (req, res) => {
  try {
    const preId = process.env.PRETEST_SHEET_ID;
    const postId = process.env.POSTTEST_SHEET_ID;
    if (!preId || !postId) return res.status(500).json({ error: 'Thiếu PRETEST_SHEET_ID hoặc POSTTEST_SHEET_ID' });

    // REVERSE_PRE=2.1,2.2,2.3 : đảo điểm các câu Pre mang nghĩa tiêu cực (lo âu...) để cùng chiều với Post
    const reverseSet = new Set((process.env.REVERSE_PRE || '').split(',').map((s) => s.trim()).filter(Boolean));

    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    const [preRaw, postRaw] = await Promise.all([
      readSheet(sheets, preId, process.env.PRETEST_TAB),
      readSheet(sheets, postId, process.env.POSTTEST_TAB),
    ]);
    const pre = parseSheet(preRaw, reverseSet);
    const post = parseSheet(postRaw, new Set());

    const shared = Object.keys(pre.cols).filter((k) => post.cols[k]).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const matched = [...pre.byId.keys()].filter((id) => post.byId.has(id));

    const items = shared.map((k) => {
      const a = pre.cols[k], b = post.cols[k];
      const pa = a.vals.filter((x) => x !== null);
      const pb = b.vals.filter((x) => x !== null);
      const diffs = [];
      matched.forEach((id) => {
        const x = a.vals[pre.byId.get(id)], y = b.vals[post.byId.get(id)];
        if (x !== null && y !== null) diffs.push(y - x);
      });
      return {
        code: a.code,
        label: a.label,
        labelPost: b.label,
        group: a.group,
        reversed: !!(a.code && reverseSet.has(a.code)),
        pre: r(mean(pa)), post: r(mean(pb)),
        delta: r(mean(pb) - mean(pa)),
        pairedN: diffs.length, pairedDelta: r(mean(diffs)),
      };
    });

    const stud = [];
    matched.forEach((id) => {
      const p = [], q = [];
      shared.forEach((k) => {
        const x = pre.cols[k].vals[pre.byId.get(id)], y = post.cols[k].vals[post.byId.get(id)];
        if (x !== null && y !== null) { p.push(x); q.push(y); }
      });
      if (p.length) stud.push(mean(q) - mean(p));
    });
    const dMean = mean(stud), dSd = sd(stud);

    const preAvg = mean(items.map((i) => i.pre).filter((x) => x != null));
    const postAvg = mean(items.map((i) => i.post).filter((x) => x != null));
    const maxVal = Math.max(0, ...shared.flatMap((k) => [...pre.cols[k].vals, ...post.cols[k].vals].filter((x) => x !== null)));

    const out = {
      updatedAt: new Date().toISOString(),
      counts: { pre: pre.n, post: post.n, matched: matched.length },
      scaleMax: maxVal <= 5 ? 5 : 10,
      idFound: !!(pre.idCol && post.idCol),
      overall: {
        pre: r(preAvg), post: r(postAvg),
        delta: preAvg == null ? null : r(postAvg - preAvg),
        pct: preAvg ? r(((postAvg - preAvg) / preAvg) * 100, 1) : null,
        n: stud.length,
        improved: stud.filter((x) => x > 0).length,
        improvedPct: stud.length ? Math.round((stud.filter((x) => x > 0).length / stud.length) * 100) : null,
        t: dSd ? r(dMean / (dSd / Math.sqrt(stud.length))) : null,
        d: dSd ? r(dMean / dSd) : null,
      },
      items,
    };

    if (req.query.debug) {
      out.meta = {
        idColPre: pre.idCol, idColPost: post.idCol,
        headersNotScalePre: pre.otherHeaders,
        headersNotScalePost: post.otherHeaders,
        reversePre: [...reverseSet],
      };
    }

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=600');
    return res.status(200).json(out);
  } catch (err) {
    const code = err.code || err.response?.status || 500;
    return res.status(typeof code === 'number' ? code : 500).json({
      error: err.message,
      hint: code === 403 ? 'Chưa share sheet cho service account hoặc chưa bật Sheets API'
        : code === 404 ? 'Sai Spreadsheet ID hoặc sai tên tab' : undefined,
    });
  }
};