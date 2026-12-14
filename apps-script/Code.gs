/**
 * Web App สถานะ "ส่งเบิกอะไหล่แล้ว" (SC) — ดึงจาก API Data Center EM
 *
 * ดึงเคสที่สถานะปัจจุบันคือ 3. ส่งเบิกอะไหล่แล้ว / 3.1) ไม่มีอะไหล่ / 3.3) และ 3.4) รอพ่นสี (ดู STAGES, ทุกประเภท) ทุก 15 นาที
 * จับคู่สาขากับชีต "Data ลูกค้า" (ชื่อย่อ / จังหวัด / เซลล์) แล้วเขียนทับชีต snapshot
 * หน้าเว็บ (Index.html) อ่านจากชีต snapshot
 *
 * ตั้งค่าครั้งเดียว (ดูไฟล์ ติดตั้ง.md):
 *   1) Script Properties → SA_KEY = เนื้อหาไฟล์ JSON key ของ service account ทั้งไฟล์
 *   2) Run testConnection → probeTypes → refreshSnapshot → installTrigger
 *   3) Deploy → New deployment → Web app
 *
 * ห้ามแปะ JSON key ลงในโค้ด — เก็บใน Script Properties เท่านั้น
 */

const BASE_URL = 'https://api.emmotor.co.th';
const WMS_BASE_URL = 'https://wms-dc.vercel.app';
// สถานะที่ดึงมาแสดง (แต่ละตัว = หนึ่งแท็บในหน้าเว็บ) — จับคู่ชื่อสถานะด้วย keyword (ตรวจชื่อจริงด้วย probeTypes)
// fallback = ชื่อสถานะที่ใช้เมื่อหาใน status_list ไม่เจอ · ลำดับสำคัญ: ตัวแรกที่ keyword ตรงชนะ
const STAGES = [
  { key: '3', label: 'ส่งเบิกอะไหล่แล้ว', keyword: 'ส่งเบิกอะไหล่แล้ว', fallback: '3. ส่งเบิกอะไหล่แล้ว' },
  { key: '3.1', label: 'ไม่มีอะไหล่', keyword: 'ไม่มีอะไหล่', fallback: '3.1) ไม่มีอะไหล่' },
  // EM มีทั้ง "3.3) รอพ่นสี" และ "3.4) รอพ่นสี" — keyword 'พ่นสี' รวมทั้งคู่ไว้ในแท็บ 3.3 โดยตั้งใจ (เจ้าของยืนยัน 2026-12-14)
  { key: '3.3', label: 'รอพ่นสี', keyword: 'พ่นสี', fallback: '3.3) รอพ่นสี' },
];
const PICK_STAGE = '3';   // สร้างใบเบิก WMS ได้เฉพาะเคสใน stage นี้ (แท็บอื่นดูอย่างเดียว)

// ค่า type จาก API → ชื่อที่แสดง (ถ้า probeTypes พบค่าอื่น ให้เพิ่มตรงนี้)
const TYPE_LABELS = { claim: 'เคลม', repair: 'ซ่อม', order: 'ส่งอะไหล่' };
const TYPE_ORDER = ['เคลม', 'ซ่อม', 'ส่งอะไหล่'];

const CUSTOMER_SHEET = 'Data ลูกค้า';
const SNAPSHOT_SHEET = 'snapshot';
const UNMATCHED_SHEET = 'ไม่พบในไฟล์';
const META_SHEET = 'meta';
const UPDATE_EVERY_MINUTES = 15;   // คลังข้อมูล EM รับข้อมูลใหม่ทุก 15 นาที ถี่กว่านี้ไม่ได้ข้อมูลเพิ่ม (Apps Script ตั้งได้ 1, 5, 10, 15, 30)
const OVERDUE_DAYS = 7;          // หน้าเว็บทำสีแดงเมื่อค้างเกินกี่วัน
const PAGE_SIZE = 1000;
const CLAIM_ID_CHUNK = 500;

// คอลัมน์ของชีต snapshot (ไม่มีข้อมูลส่วนบุคคลลูกค้า)
const SNAPSHOT_COLUMNS = [
  'claim_id', 'type', 'abbr', 'branch_name', 'dealer_name', 'province', 'sales',
  'problem_category', 'problem_subcategory', 'current_status', 'current_status_at',
  'created_at', 'parts_count', 'parts', 'to_no', 'parts_json', 'wms_pk', 'wms_slip_id', 'stage',
];

// ================================================================ auth / http
// (คัดลอกจาก em_apps_script.gs ของ skill em-api-dms — อย่าแก้ส่วนนี้)
function getIdToken_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('em_id_token');
  if (cached) return cached;

  const raw = PropertiesService.getScriptProperties().getProperty('SA_KEY');
  if (!raw) throw new Error('ยังไม่ได้ตั้ง Script Property ชื่อ SA_KEY (เนื้อหาไฟล์ JSON key)');
  const key = JSON.parse(raw);

  const b64 = (bytesOrString) => Utilities.base64EncodeWebSafe(bytesOrString).replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: key.client_email,
    sub: key.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    target_audience: BASE_URL,
    iat: now,
    exp: now + 3600,
  }));
  const signature = b64(Utilities.computeRsaSha256Signature(unsigned, key.private_key));

  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('ขอ token ไม่ได้ (' + res.getResponseCode() + '): ' + res.getContentText());
  }
  const token = JSON.parse(res.getContentText()).id_token;
  cache.put('em_id_token', token, 50 * 60);
  return token;
}

function buildUrl_(path, params) {
  const qs = Object.keys(params || {})
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
    .join('&');
  return BASE_URL + path + (qs ? '?' + qs : '');
}

function emGet_(path, params) {
  const url = buildUrl_(path, params);
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + getIdToken_() }, muteHttpExceptions: true });
    const code = res.getResponseCode();
    if (code === 200) return JSON.parse(res.getContentText());
    if (code === 401 && attempt === 0) { CacheService.getScriptCache().remove('em_id_token'); continue; }
    if (code >= 500) { Utilities.sleep(3000 * Math.pow(2, attempt)); continue; }
    const body = res.getContentText();
    throw new Error('HTTP ' + code + ' ที่ ' + path + ' — ' +
      (body.trim().startsWith('{') ? body.slice(0, 300) : 'หน้า HTML: บัญชีนี้ยังไม่ได้รับสิทธิ์ หรือ token ผิด'));
  }
  throw new Error('เรียก ' + path + ' ไม่สำเร็จหลังลองซ้ำ');
}

// ดึงทุกหน้าจนครบ
function fetchAllPages_(dataset, params) {
  const rows = [];
  for (let page = 1; ; page++) {
    const body = emGet_('/v1/' + dataset, Object.assign({}, params, { page: page, page_size: PAGE_SIZE }));
    rows.push.apply(rows, body.data || []);
    if (!body.pagination || !body.pagination.has_next_page) return rows;
  }
}

// ================================================================ pure logic (ทดสอบได้ด้วย Node)
// ตัดเบอร์โทร ลิงก์ (เช่น Google Maps) และพิกัด ออกจากข้อความที่ดีลเลอร์พิมพ์ ก่อนส่งออกหน้าเว็บ
// เบอร์ไทย: ขึ้นต้น 0 หรือ +66 ตามด้วยตัวเลข 8–9 หลัก คั่นด้วยช่องว่าง . หรือ - ได้ (ไม่ตัดรหัสไปรษณีย์/บ้านเลขที่)
function maskContact_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)*(?:google\.[a-z.]+\/maps|goo\.gl|maps\.app\.goo\.gl)\S*/gi, '[ตัดลิงก์]')
    .replace(/(^|[^\d])(?:\+66|0)(?:[\s.\-]?\d){8,9}(?![\d])/g, '$1[ตัดเบอร์โทร]')
    .replace(/-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/g, '[ตัดพิกัด]');
}

// ชื่อสาขาเทียบกันแบบไม่สนช่องว่างเกิน/ช่องว่างนำหน้า/อักขระล่องหน
function normName_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[​-‍﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function typeOf_(claim) {
  const t = String(claim.type || '').trim();
  return TYPE_LABELS[t] || t || 'ไม่ระบุ';
}

// values = ข้อมูลชีต Data ลูกค้า (แถวแรกเป็นหัวตาราง) → { ชื่อสาขาที่ normalize: {abbr, province, sales} }
function buildCustomerMap_(values) {
  if (!values || !values.length) return {};
  const head = values[0].map(normName_);
  const col = (name) => head.indexOf(name);
  const iName = col('ชื่อสาขา'), iAbbr = col('ชื่อย่อ'), iProv = col('จังหวัด'), iSales = col('เซลล์');
  if (iName < 0 || iAbbr < 0) throw new Error('ชีต "' + CUSTOMER_SHEET + '" ต้องมีหัวคอลัมน์ "ชื่อสาขา" และ "ชื่อย่อ"');
  const map = {};
  for (let r = 1; r < values.length; r++) {
    const name = normName_(values[r][iName]);
    const abbr = normName_(values[r][iAbbr]);
    if (!name || !abbr) continue;
    map[name] = {
      abbr: abbr,
      province: iProv >= 0 ? normName_(values[r][iProv]) : '',
      sales: iSales >= 0 ? normName_(values[r][iSales]) : '',
    };
  }
  return map;
}

// parts → { claim_id: "รหัส ชื่อ ×จำนวน\n..." }
function partsByClaim_(parts) {
  const by = {};
  (parts || []).slice()
    .sort((a, b) => (a.claim_id - b.claim_id) || ((a.seq || 0) - (b.seq || 0)))
    .forEach((p) => {
      const line = [p.good_code, p.good_name].filter((x) => x).join(' ') + ' ×' + (p.qty === null || p.qty === undefined ? '' : p.qty);
      (by[p.claim_id] = by[p.claim_id] || []).push(line);
    });
  Object.keys(by).forEach((k) => { by[k] = by[k].join('\n'); });
  return by;
}

// parts → { claim_id: JSON ของ [{code, name, qty}] } เรียงตาม seq (ใช้สร้างใบหยิบใน WMS)
function partsJsonByClaim_(parts) {
  const by = {};
  (parts || []).slice()
    .sort((a, b) => (a.claim_id - b.claim_id) || ((a.seq || 0) - (b.seq || 0)))
    .forEach((p) => {
      (by[p.claim_id] = by[p.claim_id] || []).push({
        code: String(p.good_code === null || p.good_code === undefined ? '' : p.good_code).trim(),
        name: p.good_name || '',
        qty: Number(p.qty) || 0,
      });
    });
  Object.keys(by).forEach((k) => { by[k] = JSON.stringify(by[k]); });
  return by;
}

// รับรายการ claim_id จากหน้าเว็บ → string[] ไม่ซ้ำ คงลำดับ; ผิดรูปแบบ/เกินจำนวน = throw
function parseClaimIds_(input) {
  if (!Array.isArray(input)) throw new Error('เลข ticket ไม่ถูกต้อง');
  const seen = {};
  const ids = [];
  input.forEach((x) => {
    const id = String(x === null || x === undefined ? '' : x).trim();
    if (!/^[0-9]+$/.test(id)) throw new Error('เลข ticket ไม่ถูกต้อง');
    if (!seen[id]) { seen[id] = true; ids.push(id); }
  });
  if (!ids.length) throw new Error('ยังไม่ได้เลือก Ticket');
  if (ids.length > 200) throw new Error('เลือกได้ไม่เกิน 200 Ticket');
  return ids;
}

// rows = แถว snapshot → คำขอสร้างใบหยิบ + รายการที่ถูกคัดออก
function buildPickRequest_(claimIds, rows) {
  const byId = {};
  (rows || []).forEach((r) => { byId[String(r.claim_id)] = r; });
  const out = { tickets: [], missing: [], empty: [], linked: [], invalid_qty: [], blocked: [] };
  (claimIds || []).forEach((id) => {
    const r = byId[String(id)];
    if (!r) { out.missing.push(String(id)); return; }
    if (r.wms_pk) { out.linked.push({ ticket_id: String(id), doc_no: r.wms_pk }); return; }
    let lines = [];
    try { lines = JSON.parse(r.parts_json || '[]'); } catch (e) { lines = []; }
    if (!Array.isArray(lines) || !lines.length || lines.some((l) => !l || typeof l !== 'object')) { out.empty.push(String(id)); return; }
    // รหัสขึ้นต้นด้วย X/x = ค่าใช้จ่าย (เช่น ค่าซ่อม) ไม่ใช่อะไหล่ → ตัดบรรทัดนั้นออก เบิกรหัสอื่นตามปกติ
    // ถ้าเหลือแต่รหัส X → blocked (ไม่มีอะไหล่ให้เบิก) ไม่สร้างใบทั้งใบ
    const xLines = lines.filter((l) => /^x/i.test(String(l.code === null || l.code === undefined ? '' : l.code).trim()));
    lines = lines.filter((l) => xLines.indexOf(l) < 0);
    if (!lines.length) {
      xLines.forEach((l) => out.blocked.push({ ticket_id: String(id), code: l.code }));
      return;
    }
    // qty ต้องเป็นจำนวนเต็ม 1–100000 (WMS ปฏิเสธทั้งคำขอ) — ไม่ปัด/ไม่ทิ้งเงียบๆ
    let bad = false;
    lines.forEach((l) => {
      if (!(typeof l.qty === 'number' && Number.isInteger(l.qty) && l.qty >= 1 && l.qty <= 100000)) {
        bad = true;
        out.invalid_qty.push({ ticket_id: String(id), code: l.code, qty: l.qty });
      }
    });
    if (bad) return;
    const t = { ticket_id: String(id), lines: lines.map((l) => ({ code: l.code, qty: l.qty })) };
    const to = String(r.to_no === null || r.to_no === undefined ? '' : r.to_no).trim().slice(0, 200);
    if (to) t.to_no = to;   // WMS ใช้เป็น "อ้างอิง (เลขใบต้นทาง)"
    const cust = String(r.abbr === null || r.abbr === undefined ? '' : r.abbr).trim().slice(0, 100);
    if (cust) t.customer = cust;   // WMS แสดงชื่อลูกค้า (ชื่อย่อ) ข้างเลข Ticket
    out.tickets.push(t);
  });
  return out;
}

// แถว snapshot ที่มีใบใน WMS แล้ว → [{ticket_id, customer}] (ชื่อย่อลูกค้า ≤100) ส่งให้ WMS เติมชื่อลูกค้าข้าง Ticket
function customerItems_(rows) {
  const out = [];
  const seen = {};
  (rows || []).forEach((r) => {
    const id = String(r.claim_id === null || r.claim_id === undefined ? '' : r.claim_id).trim();
    const cust = String(r.abbr === null || r.abbr === undefined ? '' : r.abbr).trim().slice(0, 100);
    if (!/^\d{1,20}$/.test(id) || !cust || !r.wms_pk || seen[id]) return;
    seen[id] = true;
    out.push({ ticket_id: id, customer: cust });
  });
  return out;
}

// เคสจาก service.claims (ดึงตาม claim_id) → [{ticket_id, customer}] จับคู่สาขาแบบเดียวกับ snapshot (branch_name ก่อน แล้ว dealer_name)
// ใช้กับ Ticket ที่มีใบใน WMS แต่ไม่อยู่ใน snapshot แล้ว (สถานะเปลี่ยนไป) · ไม่พบสาขา = ข้าม
function customerItemsFromClaims_(claims, customerMap) {
  const out = [];
  const seen = {};
  (claims || []).forEach((c) => {
    const id = String(c && c.claim_id !== null && c.claim_id !== undefined ? c.claim_id : '').trim();
    const cust = customerMap[normName_(c && c.branch_name)] || customerMap[normName_(c && c.dealer_name)];
    const abbr = String(cust && cust.abbr ? cust.abbr : '').trim().slice(0, 100);
    if (!/^\d{1,20}$/.test(id) || !abbr || seen[id]) return;
    seen[id] = true;
    out.push({ ticket_id: id, customer: abbr });
  });
  return out;
}

// สรุปก่อนยืนยัน — ใช้ทั้ง server และหน้าเว็บ (ส่งไปหน้าเว็บด้วย toString จึงห้ามพึ่งตัวแปรภายนอก)
function pickSummary_(tickets) {
  const codes = {};
  let pieces = 0;
  (tickets || []).forEach((t) => {
    (t.lines || []).forEach((l) => {
      codes[String(l.code).trim().toUpperCase()] = true;
      pieces += Number(l.qty) || 0;
    });
  });
  return { tickets: (tickets || []).length, codes: Object.keys(codes).length, pieces: pieces };
}

// คำตอบจาก WMS (array หรือ {links:[...]}) → { ticket_id: { doc_no, slip_id } } ข้ามใบที่ยกเลิก
function linksByTicket_(body) {
  const list = Array.isArray(body) ? body : ((body && body.links) || []);
  const by = {};
  list.forEach((l) => {
    if (!l || l.status === 'cancelled' || !l.doc_no) return;
    by[String(l.ticket_id)] = { doc_no: l.doc_no, slip_id: l.slip_id };
  });
  return by;
}

// เลขที่ TO อยู่ในช่อง quotation_no ของประวัติสถานะ (ตรวจด้วย probeTO: ขั้น "3. ส่งเบิกอะไหล่แล้ว" มี 29/30 เคส)
// คืน { claim_id: 'TO… , TO…' } ไม่ซ้ำ เรียงใหม่สุดก่อน
function toNumbersByClaim_(history) {
  const by = {};
  (history || [])
    .filter((h) => h && h.quotation_no)
    .slice()
    .sort((a, b) => (a.changed_at < b.changed_at ? 1 : a.changed_at > b.changed_at ? -1 : 0))
    .forEach((h) => {
      (String(h.quotation_no).toUpperCase().match(/\bTO\d{4,}\b/g) || []).forEach((no) => {
        const list = by[h.claim_id] = by[h.claim_id] || [];
        if (list.indexOf(no) < 0) list.push(no);
      });
    });
  Object.keys(by).forEach((k) => { by[k] = by[k].join(', '); });
  return by;
}

// ชื่อสถานะ → key ของ STAGES ตัวแรกที่ keyword ตรง · ไม่ตรงเลย = ''
function stageOf_(status) {
  const s = String(status === null || status === undefined ? '' : status);
  for (let i = 0; i < STAGES.length; i++) if (s.indexOf(STAGES[i].keyword) >= 0) return STAGES[i].key;
  return '';
}

// รวม claims + parts + ไฟล์ชื่อย่อ → { rows: แถวของ snapshot, unmatched: [{branch_name, dealer_name, count}] }
// จับคู่ด้วย branch_name ก่อน ถ้าไม่พบลอง dealer_name; ไม่พบทั้งคู่ = ไม่แสดงในหน้าเว็บ
function buildSnapshotRows_(claims, parts, customerMap, toByClaim, linkByClaim) {
  toByClaim = toByClaim || {};
  linkByClaim = linkByClaim || {};
  const partText = partsByClaim_(parts);
  const partJson = partsJsonByClaim_(parts);
  const rows = [];
  const unmatched = {};
  (claims || []).forEach((c) => {
    const stage = stageOf_(c.current_status);
    if (!stage) return;
    const cust = customerMap[normName_(c.branch_name)] || customerMap[normName_(c.dealer_name)];
    if (!cust) {
      const k = normName_(c.branch_name) + '|' + normName_(c.dealer_name);
      unmatched[k] = unmatched[k] || { branch_name: normName_(c.branch_name), dealer_name: normName_(c.dealer_name), count: 0 };
      unmatched[k].count++;
      return;
    }
    rows.push({
      claim_id: c.claim_id,
      type: typeOf_(c),
      abbr: cust.abbr,
      branch_name: normName_(c.branch_name),
      dealer_name: normName_(c.dealer_name),
      province: cust.province || normName_(c.branch_province) || 'ไม่ระบุ',
      sales: cust.sales || 'ไม่ระบุ',
      problem_category: c.problem_category || '',
      problem_subcategory: maskContact_(c.problem_subcategory),
      current_status: c.current_status || '',
      current_status_at: c.current_status_at || '',
      created_at: c.created_at || '',
      parts_count: c.parts_count === null || c.parts_count === undefined ? '' : c.parts_count,
      parts: partText[c.claim_id] || '',
      to_no: toByClaim[c.claim_id] || '',
      parts_json: partJson[c.claim_id] || '[]',
      wms_pk: (linkByClaim[c.claim_id] || {}).doc_no || '',
      wms_slip_id: linkByClaim[c.claim_id] && linkByClaim[c.claim_id].slip_id != null ? String(linkByClaim[c.claim_id].slip_id) : '',
      stage: stage,
    });
  });
  const list = Object.keys(unmatched).map((k) => unmatched[k]).sort((a, b) => b.count - a.count);
  return { rows: rows, unmatched: list };
}

// จำนวนวันเต็มตั้งแต่ iso จนถึง now (ms)
function daysSince_(iso, now) {
  const t = Date.parse(iso);
  if (isNaN(t)) return null;
  return Math.max(0, Math.floor((now - t) / 86400000));
}

// สรุปยอด (ใช้ทั้งฝั่งเซิร์ฟเวอร์ทดสอบ และฝั่งหน้าเว็บผ่าน toString) — rows ต้องมี type, abbr, province, sales, days
function summarize_(rows, typeOrder) {
  const blank = () => { const o = { total: 0, maxDays: 0, sumDays: 0, byType: {} }; typeOrder.forEach((t) => { o.byType[t] = 0; }); return o; };
  const add = (o, r) => {
    o.total++;
    o.byType[r.type] = (o.byType[r.type] || 0) + 1;
    if (r.days !== null && r.days !== undefined) { o.sumDays += r.days; if (r.days > o.maxDays) o.maxDays = r.days; }
  };
  const group = (field) => {
    const g = {};
    rows.forEach((r) => { const k = r[field] || 'ไม่ระบุ'; add(g[k] = g[k] || blank(), r); });
    return Object.keys(g).map((k) => Object.assign({ key: k, avgDays: g[k].total ? g[k].sumDays / g[k].total : 0 }, g[k]))
      .sort((a, b) => b.total - a.total || (a.key < b.key ? -1 : 1));
  };
  const all = blank();
  rows.forEach((r) => add(all, r));
  all.avgDays = all.total ? all.sumDays / all.total : 0;
  return { all: all, byAbbr: group('abbr'), byProvince: group('province'), bySales: group('sales') };
}

// ช่วงอายุเคส (วันที่ค้างสถานะ) สำหรับกราฟ — [ชื่อ, ต่ำสุด, สูงสุด]
const AGE_BUCKETS = [['0–3 วัน', 0, 3], ['4–7 วัน', 4, 7], ['8–14 วัน', 8, 14], ['15–30 วัน', 15, 30], ['มากกว่า 30 วัน', 31, Infinity]];

function ageBuckets_(rows, buckets) {
  return buckets.map((b) => ({
    label: b[0], min: b[1], max: b[2],
    count: rows.filter((r) => r.days !== null && r.days !== undefined && r.days >= b[1] && r.days <= b[2]).length,
  }));
}

// ================================================================ sheets
function writeTable_(name, columns, values) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 1, columns.length).setValues([columns]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (values.length) {
    const range = sh.getRange(2, 1, values.length, columns.length);
    range.setNumberFormat('@');     // เก็บเป็นข้อความ (กันเวลา ISO/รหัสถูกแปลง)
    range.setValues(values);
  }
}

function readCustomerMap_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(CUSTOMER_SHEET);
  if (!sh) throw new Error('ไม่พบชีต "' + CUSTOMER_SHEET + '" — นำเข้าจากไฟล์ สถานะการส่งเบิก sc.xlsx ก่อน');
  return buildCustomerMap_(sh.getDataRange().getValues());
}

function datasetInfo_() {
  const me = emGet_('/v1/me', {});
  const info = {};
  (me.datasets || []).forEach((d) => { info[d.name] = d; });
  return { me: me, info: info };
}

// ชื่อสถานะทั้งหมดที่ต้องดึง (ทุก stage) · stage ที่หาใน status_list ไม่เจอ ใช้ fallback ของมัน
function targetStatuses_(info) {
  const all = info['service.status_list'] ? fetchAllPages_('service.status_list', {}).map((s) => String(s.status || '')) : [];
  return statusesForStages_(all);
}

// pure: รายชื่อสถานะจาก status_list → ชื่อที่ตรงกับ STAGES (ไม่ซ้ำ) + fallback ของ stage ที่ไม่เจอ
function statusesForStages_(allStatuses) {
  const names = [];
  const found = {};
  (allStatuses || []).forEach((s) => {
    const k = stageOf_(s);
    if (!k || names.indexOf(s) >= 0) return;
    names.push(s);
    found[k] = true;
  });
  STAGES.forEach((st) => { if (!found[st.key]) names.push(st.fallback); });
  return names;
}

// หาเลขเอกสารในค่าหนึ่งช่อง แล้วคืน "รูปร่าง" (ตัวเลขเป็น #) เช่น TO-12345 → TO-##### — ไม่คืนข้อความจริง
// toOnly=true: เฉพาะเลขที่ขึ้นต้น TO / T.O / ทีโอ · false: เลขเอกสารทุกแบบ (SVO-, SO-, DO-, TO- ...)
function docShapes_(value, toOnly) {
  const s = String(value === null || value === undefined ? '' : value);
  const re = toOnly
    ? /(?:^|[^A-Za-z])(T\.?O[\s\-.:#]*\d[\w\-\/]*)|(ทีโอ[\s\-.:#]*\d[\w\-\/]*)/g
    : /(?:^|[^A-Za-z])([A-Z]{2,4}[\-\s]?\d{5,}[\w\-]*)/g;
  const out = [];
  let m;
  while ((m = re.exec(s))) out.push((m[1] || m[2]).replace(/\d/g, '#'));
  return out;
}

// ================================================================ run these
function testConnection() {
  const me = emGet_('/v1/me', {});
  Logger.log('แผนก: ' + me.department + '  ผู้เรียก: ' + me.caller);
  (me.datasets || []).forEach((d) => Logger.log(d.name + '  ตัวกรอง: ' + d.filters.join(', ')));
}

// ดูว่า "เคลม / ซ่อม / ส่งอะไหล่" แยกด้วยค่าอะไรใน API (ไม่แสดงข้อมูลลูกค้า)
function probeTypes() {
  const x = datasetInfo_();
  if (x.info['service.status_list']) {
    Logger.log('--- status_list ---');
    fetchAllPages_('service.status_list', {}).forEach((s) => Logger.log(s.type + ' | ' + s.status));
  }
  const statuses = targetStatuses_(x.info);
  Logger.log('--- สถานะที่จับคู่ได้ต่อแท็บ (ถ้าเป็นชื่อ fallback แปลว่าหาใน status_list ไม่เจอ → แก้ keyword ใน STAGES) ---');
  STAGES.forEach((st) => {
    const names = statuses.filter((s) => stageOf_(s) === st.key);
    Logger.log(st.key + ' ' + st.label + ' (keyword "' + st.keyword + '"): ' + (names.join(' , ') || '-') +
      (names.length === 1 && names[0] === st.fallback ? '  ← fallback' : ''));
  });
  const claims = fetchAllPages_('service.claims', { current_status: statuses.join(',') });
  const count = {};
  const perStage = {};
  claims.forEach((c) => {
    const k = 'type=' + c.type + ' | claim_type=' + c.claim_type + ' | status=' + c.current_status;
    count[k] = (count[k] || 0) + 1;
    const sk = stageOf_(c.current_status) || '?';
    perStage[sk] = (perStage[sk] || 0) + 1;
  });
  Logger.log('--- เคสสถานะเป้าหมาย ' + claims.length + ' ใบ · ต่อแท็บ: ' +
    STAGES.map((st) => st.key + ' = ' + (perStage[st.key] || 0)).join(' · ') + ' ---');
  Object.keys(count).sort().forEach((k) => Logger.log(count[k] + '  ' + k));
}

// ตรวจว่า API มี "เลขที่ TO" ไหม และอยู่ช่องไหน — อ่านอย่างเดียว ไม่เขียนชีต
// log แค่ชื่อตาราง/คอลัมน์ และรูปร่างของเลข (ตัวเลขเป็น #) ไม่มีข้อมูลลูกค้า
function probeTO() {
  const SAMPLE = 30;
  const SKIP = /^(vin_no|chassis_number|motor_number|battery_number|enduser_|dealer_technician_)/;
  const x = datasetInfo_();

  Logger.log('=== 1) คอลัมน์ที่แผนกนี้เห็น ===');
  (x.me.datasets || []).forEach((d) => {
    const cols = d.columns || [];
    Logger.log(d.name + ' (' + cols.length + '): ' + cols.join(', '));
    const hint = cols.filter((c) => /(^|_)(to|transfer|doc|ref|dms)(_|$)|order_no|to_no/i.test(c));
    if (hint.length) Logger.log('   ↳ ชื่อน่าสนใจ: ' + hint.join(', '));
  });

  const statuses = targetStatuses_(x.info).filter((s) => stageOf_(s) === PICK_STAGE);
  const claims = fetchAllPages_('service.claims', { current_status: statuses.join(',') }).slice(0, SAMPLE);
  const ids = claims.map((c) => c.claim_id);
  Logger.log('=== 2) สแกน ' + ids.length + ' เคสสถานะ "' + statuses.join(' , ') + '" ===');

  const toHits = {}, docHits = {};
  const add = (bag, key, shape, id) => {
    const b = bag[key] = bag[key] || { shapes: {}, ids: {} };
    b.shapes[shape] = (b.shapes[shape] || 0) + 1;
    b.ids[id] = true;
  };
  const scan = (dataset, rows, stepOf) => rows.forEach((r) => Object.keys(r).forEach((col) => {
    if (SKIP.test(col)) return;
    const key = dataset + '.' + col + (stepOf ? '  [ขั้น ' + stepOf(r) + ']' : '');
    docShapes_(r[col], true).forEach((sh) => add(toHits, key, sh, r.claim_id));
    docShapes_(r[col], false).forEach((sh) => add(docHits, dataset + '.' + col, sh, r.claim_id));
  }));

  scan('claims', claims);
  const tryScan = (dataset, stepOf) => {
    if (!x.info[dataset]) { Logger.log(dataset + ': แผนกนี้ไม่มีสิทธิ์ — ข้าม'); return; }
    const rows = [];
    for (let i = 0; i < ids.length; i += 500) rows.push.apply(rows, fetchAllPages_(dataset, { claim_id: ids.slice(i, i + 500).join(',') }));
    Logger.log(dataset + ': ' + rows.length + ' แถว');
    scan(dataset.replace('service.', ''), rows, stepOf);
  };
  tryScan('service.claim_status_history', (r) => r.status);
  tryScan('service.claim_comments', null);
  tryScan('service.claim_parts', null);

  const show = (bag) => Object.keys(bag).sort().forEach((k) => {
    const b = bag[k];
    Logger.log('  ' + k + '  พบใน ' + Object.keys(b.ids).length + '/' + ids.length + ' เคส  รูปแบบ: ' +
      Object.keys(b.shapes).map((s) => s + ' ×' + b.shapes[s]).join(', '));
  });
  Logger.log('=== 3) เลขเอกสารทุกแบบที่เจอ (ดูว่ามีแบบไหนบ้าง) ===');
  show(docHits);
  Logger.log('=== 4) สรุป: เลขที่ TO ===');
  if (Object.keys(toHits).length) show(toHits);
  else Logger.log('  ไม่พบเลขที่ขึ้นต้น TO ในข้อมูลที่แผนกนี้เห็น — เลข TO น่าจะอยู่แค่ในระบบ DMS ต้องขอผู้ดูแลคลังข้อมูลเพิ่มคอลัมน์');
}

function refreshSnapshot() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('มีการดึงข้อมูลอื่นทำงานอยู่ — ข้ามรอบนี้'); return; }
  try { refreshSnapshotRun_(); } finally { lock.releaseLock(); }
}

function refreshSnapshotRun_() {
  const started = Date.now();
  const x = datasetInfo_();
  const claimsInfo = x.info['service.claims'];
  if (!claimsInfo) throw new Error('แผนกนี้ไม่มีสิทธิ์ตาราง service.claims — ขอสิทธิ์จากผู้ดูแลคลังข้อมูล');
  if (claimsInfo.filters.indexOf('current_status') < 0) {
    throw new Error('service.claims ของแผนกนี้ยังกรอง current_status ไม่ได้ — ขอสิทธิ์ตัวกรองจากผู้ดูแลคลังข้อมูล');
  }

  const customerMap = readCustomerMap_();
  const statuses = targetStatuses_(x.info);
  const claims = fetchAllPages_('service.claims', { current_status: statuses.join(',') });

  const ids = claims.map((c) => c.claim_id);
  const byIds = (dataset) => {
    let rows = [];
    for (let i = 0; i < ids.length; i += CLAIM_ID_CHUNK) {
      rows = rows.concat(fetchAllPages_(dataset, { claim_id: ids.slice(i, i + CLAIM_ID_CHUNK).join(',') }));
    }
    return rows;
  };

  let parts = [];
  if (x.info['service.claim_parts']) parts = byIds('service.claim_parts');
  else Logger.log('ไม่มีสิทธิ์ service.claim_parts — ข้ามรายการอะไหล่');

  let toByClaim = {};
  if (x.info['service.claim_status_history']) toByClaim = toNumbersByClaim_(byIds('service.claim_status_history'));
  else Logger.log('ไม่มีสิทธิ์ service.claim_status_history — ข้ามเลขที่ TO');

  let linkByClaim = {};
  let wmsLinks = 'ไม่ได้ตั้ง WMS_TOKEN';
  if (!wmsToken_()) {
    linkByClaim = existingLinks_();   // ไม่ได้ตั้ง token = คงเลขใบเดิมในชีตไว้ ไม่ให้หาย
  } else {
    try {
      linkByClaim = fetchWmsLinks_(ids);
      wmsLinks = 'ok';
    } catch (err) {
      wmsLinks = 'error: ' + String(err && err.message ? err.message : err);
      linkByClaim = existingLinks_();   // ดึงไม่สำเร็จ = คงเลขใบเดิมในชีตไว้ ไม่ให้หาย
      Logger.log('ดึงเลขใบหยิบจาก WMS ไม่สำเร็จ (ข้ามไป): ' + wmsLinks);
    }
  }

  const result = buildSnapshotRows_(claims, parts, customerMap, toByClaim, linkByClaim);
  let wmsCustomers = '';
  let wmsMissing = '';
  if (wmsLinks === 'ok') {
    try {
      wmsCustomers = String(pushWmsCustomers_(result.rows));
    } catch (err) {
      wmsCustomers = 'error: ' + String(err && err.message ? err.message : err);
      Logger.log('ส่งชื่อลูกค้าให้ WMS ไม่สำเร็จ (ข้ามไป): ' + wmsCustomers);
    }
    try {
      const m = fillMissingWmsCustomers_(customerMap);
      wmsMissing = 'ถาม ' + m.asked + ' · พบเคส ' + m.found + ' · จับคู่ได้ ' + m.matched + ' · เปลี่ยน ' + m.updated;
    } catch (err) {
      wmsMissing = 'error: ' + String(err && err.message ? err.message : err);
      Logger.log('เติมชื่อลูกค้า Ticket เก่าใน WMS ไม่สำเร็จ (ข้ามไป): ' + wmsMissing);
    }
  }
  writeTable_(SNAPSHOT_SHEET, SNAPSHOT_COLUMNS, result.rows.map((r) => SNAPSHOT_COLUMNS.map((c) => String(r[c]))));
  writeTable_(UNMATCHED_SHEET, ['branch_name', 'dealer_name', 'จำนวนเคส'],
    result.unmatched.map((u) => [u.branch_name, u.dealer_name, String(u.count)]));

  const now = Utilities.formatDate(new Date(), 'Asia/Bangkok', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
  writeTable_(META_SHEET, ['key', 'value'], [
    ['updated_at', now],
    ['statuses', statuses.join(' , ')],
    ['claims_from_api', String(claims.length)],
    ['shown', String(result.rows.length)],
    ['shown_by_stage', STAGES.map((st) => st.key + ': ' + result.rows.filter((r) => r.stage === st.key).length).join(' · ')],
    ['with_to_no', String(result.rows.filter((r) => r.to_no).length)],
    ['with_wms_pk', String(result.rows.filter((r) => r.wms_pk).length)],
    ['wms_links', wmsLinks],
    ['wms_customers_updated', wmsCustomers],
    ['wms_customers_missing', wmsMissing],
    ['unmatched_claims', String(claims.length - result.rows.length)],
  ]);
  Logger.log('ดึงจาก API ' + claims.length + ' เคส · แสดง ' + result.rows.length + ' · ไม่พบในไฟล์ชื่อย่อ ' +
    (claims.length - result.rows.length) + ' (' + Math.round((Date.now() - started) / 1000) + ' วิ)');
}

function installTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'refreshSnapshot')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refreshSnapshot').timeBased().everyMinutes(UPDATE_EVERY_MINUTES).create();
  Logger.log('ตั้งแล้ว: refreshSnapshot ทุก ' + UPDATE_EVERY_MINUTES + ' นาที');
}

// ================================================================ WMS DC
// สร้างใบหยิบ (pick slip) ในระบบ WMS DC จาก ticket ที่เลือก — เรียกจากหน้าเว็บด้วย google.script.run เท่านั้น (ไม่ผ่าน doGet)
// ห้าม log pin / token / payload

// เลขใบหยิบที่มีอยู่ในชีต snapshot ตอนนี้ → { claim_id: { doc_no, slip_id } } (หาคอลัมน์จากหัวตาราง)
// ถาม WMS ว่า ticket เหล่านี้มีใบที่ยังใช้งานอยู่ไหม (ทีละ 200) → { claim_id: {doc_no, slip_id} } · ผิดพลาด = throw
function fetchWmsLinks_(ids) {
  const by = {};
  for (let i = 0; i < ids.length; i += 200) {
    const body = wmsFetch_('GET', '/api/integrations/sc/links?ids=' + ids.slice(i, i + 200).join(','));
    if (body && !Array.isArray(body) && body.ok === false) throw new Error(body.error || 'WMS ตอบกลับผิดพลาด');
    if (!Array.isArray(body) && !(body && Array.isArray(body.links))) throw new Error('WMS ตอบกลับผิดรูปแบบ');
    Object.assign(by, linksByTicket_(body));
  }
  return by;
}

// ส่งชื่อลูกค้าของ Ticket ที่มีใบแล้วให้ WMS (ทีละ 1000) — WMS แก้เฉพาะชื่อ ไม่แตะสต็อก/ใบ · คืนจำนวนที่เปลี่ยน · ผิดพลาด = throw
// ใบเก่าที่สร้างก่อนมีชื่อลูกค้าจะได้ชื่อในรอบ refresh ถัดไป และชื่อที่แก้ในชีต Data ลูกค้า ก็ตามไปด้วย
function pushWmsCustomers_(rows) {
  const items = customerItems_(rows);
  let updated = 0;
  for (let i = 0; i < items.length; i += 1000) {
    const body = wmsFetch_('POST', '/api/integrations/sc/customers', { items: items.slice(i, i + 1000) });
    if (!body || body.ok !== true) throw new Error((body && body.error) || 'WMS ตอบกลับผิดพลาด');
    updated += Number(body.updated) || 0;
  }
  return updated;
}

// Ticket ที่มีใบใน WMS แต่ยังไม่มีชื่อลูกค้า (ส่วนใหญ่สถานะเปลี่ยนไปแล้ว จึงไม่อยู่ใน snapshot) → ถาม WMS ว่ามีเลขไหนบ้าง
// แล้วดึงเคสจาก service.claims ตาม claim_id (ทีละ CLAIM_ID_CHUNK) มาจับคู่ชื่อย่อ แล้วส่งให้ WMS
// คืน {asked, found, matched, updated} (ลง meta wms_customers_missing ให้รู้ว่าติดขั้นไหน) · ผิดพลาด = throw
function fillMissingWmsCustomers_(customerMap) {
  const body = wmsFetch_('GET', '/api/integrations/sc/customers');
  if (!body || body.ok !== true || !Array.isArray(body.missing)) throw new Error((body && body.error) || 'WMS ตอบกลับผิดรูปแบบ');
  const ids = body.missing.map((x) => String(x)).filter((x) => /^\d{1,20}$/.test(x));
  const out = { asked: ids.length, found: 0, matched: 0, updated: 0 };
  if (!ids.length) return out;
  let claims = [];
  for (let i = 0; i < ids.length; i += CLAIM_ID_CHUNK) {
    claims = claims.concat(fetchAllPages_('service.claims', { claim_id: ids.slice(i, i + CLAIM_ID_CHUNK).join(',') }));
  }
  out.found = claims.length;
  const items = customerItemsFromClaims_(claims, customerMap);
  out.matched = items.length;
  if (!items.length) return out;
  const res = wmsFetch_('POST', '/api/integrations/sc/customers', { items: items });
  if (!res || res.ok !== true) throw new Error((res && res.error) || 'WMS ตอบกลับผิดพลาด');
  out.updated = Number(res.updated) || 0;
  return out;
}

// ปุ่ม "อัปเดตเลขใบจาก WMS": ยกเลิกใบใน WMS แล้วกดปุ่มนี้ Ticket กลับมาติ๊กได้ทันที ไม่ต้องรอ refresh 15 นาที
// เขียนเฉพาะ wms_pk / wms_slip_id ตามที่ WMS ตอบ (WMS คือความจริง คนกดจึงปลดใบที่ยังใช้งานอยู่ไม่ได้)
// เปิดให้ทุกคนกดได้ จึงจำกัด 1 ครั้งต่อ 30 วินาที · ไม่ throw คืน {ok, released, added} หรือ {ok:false, error}
function syncWmsLinks() {
  const cache = CacheService.getScriptCache();
  if (cache.get('wms_sync_at')) return { ok: false, error: 'เพิ่งอัปเดตไปเมื่อสักครู่ ลองใหม่ในอีก 30 วินาที' };
  if (!wmsToken_()) return { ok: false, error: 'ยังไม่ได้ตั้ง Script Property ชื่อ WMS_TOKEN' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'ระบบกำลังอัปเดตข้อมูล กรุณาลองใหม่อีกครั้งในอีกสักครู่' };
  try {
    cache.put('wms_sync_at', '1', 30);
    const sh = SpreadsheetApp.getActive().getSheetByName(SNAPSHOT_SHEET);
    const values = sh && sh.getLastRow() >= 2 ? sh.getDataRange().getValues() : [];
    if (values.length < 2) return { ok: true, released: 0, added: 0 };
    const head = values[0].map((h) => String(h));
    const iId = head.indexOf('claim_id'), iPk = head.indexOf('wms_pk'), iSlip = head.indexOf('wms_slip_id');
    if (iId < 0 || iPk < 0) return { ok: false, error: 'ชีต snapshot ยังไม่มีคอลัมน์ wms_pk — Run refreshSnapshot ก่อน' };
    const rows = values.slice(1);
    const links = fetchWmsLinks_(rows.map((v) => String(v[iId])).filter((x) => /^\d+$/.test(x)));
    let released = 0, added = 0;
    rows.forEach((v, i) => {
      const link = links[String(v[iId])];
      const pk = link ? String(link.doc_no) : '';
      const slip = link && link.slip_id !== null && link.slip_id !== undefined ? String(link.slip_id) : '';
      if (String(v[iPk]) === pk && (iSlip < 0 || String(v[iSlip]) === slip)) return;
      if (v[iPk] && !pk) released++;
      if (!v[iPk] && pk) added++;
      sh.getRange(i + 2, iPk + 1).setValue(pk);
      if (iSlip >= 0) sh.getRange(i + 2, iSlip + 1).setValue(slip);
    });
    return { ok: true, released: released, added: added };
  } catch (err) {
    return { ok: false, error: 'อัปเดตเลขใบจาก WMS ไม่สำเร็จ: ' + String(err && err.message ? err.message : err) };
  } finally {
    lock.releaseLock();
  }
}

function existingLinks_() {
  const by = {};
  const sh = SpreadsheetApp.getActive().getSheetByName(SNAPSHOT_SHEET);
  const values = sh && sh.getLastRow() >= 2 ? sh.getDataRange().getValues() : [];
  if (values.length < 2) return by;
  const head = values[0].map((h) => String(h));
  const iId = head.indexOf('claim_id');
  const iPk = head.indexOf('wms_pk');
  const iSlip = head.indexOf('wms_slip_id');
  if (iId < 0 || iPk < 0) return by;
  values.slice(1).forEach((v) => {
    if (v[iPk]) by[String(v[iId])] = { doc_no: String(v[iPk]), slip_id: iSlip >= 0 && v[iSlip] !== '' ? v[iSlip] : null };
  });
  return by;
}

function wmsToken_() {
  return PropertiesService.getScriptProperties().getProperty('WMS_TOKEN');
}

// ข้อความไทยสำรอง เมื่อ WMS ไม่ส่ง message มา (key = รหัส error ของ WMS)
const WMS_ERROR_TEXT_ = {
  INVALID_INPUT: 'ข้อมูลที่ส่งไป WMS ไม่ถูกต้อง',
  STAFF_NOT_FOUND: 'ไม่พบชื่อพนักงานใน WMS',
  PIN_WRONG: 'PIN ไม่ถูกต้อง',
  PIN_LOCKED: 'PIN ถูกล็อกชั่วคราว (ใส่ผิดหลายครั้ง) กรุณารอ 5 นาที',
  TICKET_HAS_SLIP: 'มี Ticket ที่มีใบเบิกอยู่แล้ว',
  UNKNOWN_CODES: 'มีรหัสอะไหล่ที่ไม่พบใน WMS',
  TOO_LARGE: 'ข้อมูลที่ส่งใหญ่เกินไป',
  SERVER_ERROR: 'WMS ขัดข้อง ลองใหม่อีกครั้ง',
  NOT_CONFIGURED: 'WMS ยังไม่ได้เปิดการเชื่อมต่อ SC'
};

// HTTP code + body → object ผลลัพธ์ (pure)
// error = ข้อความไทยที่โชว์พนักงานได้ (body.message ก่อน) · code = รหัส error ของ WMS
function wmsResult_(code, text) {
  let body = null;
  try { body = JSON.parse(text); } catch (e) { body = null; }
  const obj = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : null;
  const msg = obj && typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : '';
  if (code === 401) return { ok: false, code: obj && obj.error ? String(obj.error) : 'UNAUTHORIZED', error: msg || 'token ของ WMS ไม่ถูกต้อง (ตรวจ WMS_TOKEN)' };
  if (code === 503) return { ok: false, code: obj && obj.error ? String(obj.error) : 'NOT_CONFIGURED', error: msg || 'WMS ยังไม่ได้เปิดการเชื่อมต่อ SC' };
  if (body === null || typeof body !== 'object') {
    return { ok: false, error: 'WMS ตอบกลับผิดรูปแบบ (HTTP ' + code + ') ลองใหม่ หรือแจ้งผู้ดูแล' };
  }
  const failed = (code < 200 || code >= 300) || (obj && obj.ok === false);
  if (!failed) return body;
  if (!obj) return { ok: false, error: 'WMS ตอบกลับผิดพลาด (HTTP ' + code + ')' };
  const out = {};
  Object.keys(obj).forEach((k) => { out[k] = obj[k]; });
  out.ok = false;
  const wc = obj.error === undefined || obj.error === null ? '' : String(obj.error);
  if (wc) out.code = wc;
  out.error = msg || WMS_ERROR_TEXT_[wc] || ('WMS ตอบกลับผิดพลาด (HTTP ' + code + (wc ? ' ' + wc : '') + ')');
  return out;
}

function wmsFetch_(method, path, body) {
  const token = wmsToken_();
  if (!token) throw new Error('ยังไม่ได้ตั้ง Script Property ชื่อ WMS_TOKEN');
  const options = { method: method, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  if (body !== undefined) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  const res = UrlFetchApp.fetch(WMS_BASE_URL + path, options);
  return wmsResult_(res.getResponseCode(), res.getContentText());
}

// รายชื่อพนักงานคลังจาก WMS (รับได้ ["ก"], [{name}], {staff:[{name}]}) เรียงตามภาษาไทย
function listWmsStaff() {
  const body = wmsFetch_('GET', '/api/integrations/sc/staff');
  if (body && !Array.isArray(body) && body.ok === false) throw new Error(body.error || 'ดึงรายชื่อพนักงานไม่สำเร็จ');
  const list = Array.isArray(body) ? body : ((body && body.staff) || []);
  const names = list
    .map((x) => String(x && typeof x === 'object' ? x.name : x === null || x === undefined ? '' : x).trim())
    .filter((x) => x);
  return names.filter((x, i) => names.indexOf(x) === i).sort((a, b) => a.localeCompare(b, 'th'));
}

// req = { claim_ids, staff, pin } → { ok:true, id, doc_no, url } | { ok:false, error, ... }
function createWmsPickSlip(req) {
  let ids, staff, pin;
  try {
    req = req || {};
    ids = parseClaimIds_(req.claim_ids);
    staff = String(req.staff === null || req.staff === undefined ? '' : req.staff).trim();
    if (!staff) throw new Error('กรุณาเลือกชื่อพนักงาน');
    if (staff.length > 100) throw new Error('ชื่อพนักงานยาวเกินไป');
    pin = String(req.pin === null || req.pin === undefined ? '' : req.pin);
    if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN ต้องเป็นตัวเลข 4–6 หลัก');
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: 'ระบบกำลังอัปเดตข้อมูล กรุณาลองใหม่อีกครั้งในอีกสักครู่' };
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(SNAPSHOT_SHEET);
    const values = sh ? sh.getDataRange().getValues() : [];
    if (values.length < 2) return { ok: false, error: 'ยังไม่มีข้อมูลใน snapshot' };
    const head = values[0].map((h) => String(h));
    const rows = values.slice(1).map((v) => {
      const r = {};
      head.forEach((h, i) => { r[h] = v[i] === null || v[i] === undefined ? '' : String(v[i]); });
      return r;
    });
    const rowNo = {};   // claim_id → เลขแถวในชีต (1-based)
    rows.forEach((r, i) => { rowNo[r.claim_id] = i + 2; });

    // เบิกได้เฉพาะเคสใน PICK_STAGE (แถวเก่าที่ยังไม่มีคอลัมน์ stage = stage 3) · สถานะอื่นตกเป็น missing
    const pick = buildPickRequest_(ids, rows.filter((r) => !r.stage || r.stage === PICK_STAGE));
    if (pick.missing.length || pick.empty.length || pick.linked.length || pick.invalid_qty.length || pick.blocked.length) {
      return { ok: false, error: 'มี Ticket ที่สร้างใบไม่ได้ กรุณาตรวจรายการ',
        missing: pick.missing, empty: pick.empty, duplicates: pick.linked, invalid_qty: pick.invalid_qty, blocked: pick.blocked };
    }

    // ข้อจำกัดของ WMS (sc.ts): รหัสอะไหล่ ≤ 100 ตัวอักษร · รวมไม่เกิน 2000 บรรทัด — ตรวจก่อนส่งเพื่อไม่ให้ทั้งคำขอถูกปฏิเสธ
    const longCodes = [];
    let totalLines = 0;
    pick.tickets.forEach((t) => {
      totalLines += t.lines.length;
      t.lines.forEach((l) => { if (String(l.code).length > 100) longCodes.push({ ticket_id: t.ticket_id, code: l.code }); });
    });
    if (longCodes.length) return { ok: false, error: 'มีรหัสอะไหล่ที่ยาวเกิน 100 ตัวอักษร ส่งเข้า WMS ไม่ได้', unknown: longCodes };
    if (totalLines > 2000) return { ok: false, error: 'รายการอะไหล่รวมเกิน 2000 บรรทัด กรุณาเลือก Ticket น้อยลง' };

    const res = wmsFetch_('POST', '/api/integrations/sc/pick-slips', { staff: staff, pin: pin, tickets: pick.tickets });
    if (!res || res.ok !== true || res.id === undefined || !res.doc_no) {
      const out = (res && typeof res === 'object') ? res : {};
      out.ok = false;
      out.error = String(out.error || 'WMS สร้างใบหยิบไม่สำเร็จ');
      return out;
    }

    const cPk = head.indexOf('wms_pk') + 1;
    const cSlip = head.indexOf('wms_slip_id') + 1;
    try {
      pick.tickets.forEach((t) => {
        const r = rowNo[t.ticket_id];
        if (!r) return;
        if (cPk) sh.getRange(r, cPk).setValue(String(res.doc_no));
        if (cSlip) sh.getRange(r, cSlip).setValue(String(res.id));
      });
    } catch (e) {
      Logger.log('สร้างใบแล้วแต่เขียนเลขลงชีตไม่สำเร็จ (จะอัปเดตรอบ refresh ถัดไป): ' + String(e && e.message ? e.message : e));
    }
    return { ok: true, id: res.id, doc_no: res.doc_no, url: WMS_BASE_URL + '/picks/' + res.id };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  } finally {
    lock.releaseLock();
  }
}

// ================================================================ web app
// ?action=getData | getTicketHistory&id=... | listWmsStaff → JSON (ให้หน้าเว็บบน GitHub Pages เรียก) · สร้างใบเบิกใช้ doPost
// ไม่มี action → หน้าเว็บของ Apps Script เอง
function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  if (action) return jsonOut_(action, e.parameter);
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('สถานะส่งเบิก SC')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function jsonOut_(action, params) {
  let body;
  try {
    if (action === 'getData') body = getData();
    else if (action === 'getTicketHistory') body = getTicketHistory(params.id);
    else if (action === 'listWmsStaff') body = listWmsStaff();
    else if (action === 'syncWmsLinks') body = syncWmsLinks();
    else throw new Error('ไม่รู้จัก action: ' + action);
  } catch (err) {
    body = { error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// POST จากหน้า GitHub Pages (body เป็น text/plain JSON เพื่อไม่ติด CORS preflight)
// {action:'createWmsPickSlip', claim_ids, staff, pin} → ผลเดียวกับ google.script.run · การยืนยันตัวตน = ชื่อ + PIN ของ WMS
// ห้าม log body (มี PIN)
function doPost(e) {
  let body;
  try {
    const text = e && e.postData ? String(e.postData.contents || '') : '';
    if (!text || text.length > 100000) throw new Error('คำขอไม่ถูกต้อง');
    let req;
    try { req = JSON.parse(text); } catch (err) { throw new Error('คำขอไม่ถูกต้อง'); }
    if (!req || typeof req !== 'object' || Array.isArray(req)) throw new Error('คำขอไม่ถูกต้อง');
    if (req.action !== 'createWmsPickSlip') throw new Error('ไม่รู้จัก action');
    body = createWmsPickSlip({ claim_ids: req.claim_ids, staff: req.staff, pin: req.pin });
  } catch (err) {
    body = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// ฝังไฟล์ HTML อื่น (เช่น Logo) ลงในหน้า
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// โค้ดฟังก์ชันสรุปยอด ส่งให้หน้าเว็บใช้ตัวเดียวกัน
function sharedClientCode_() {
  return [summarize_.toString(), ageBuckets_.toString(), maskContact_.toString(),
    'const AGE_BUCKETS = ' + JSON.stringify(AGE_BUCKETS.map((b) => [b[0], b[1], b[2] === Infinity ? 1e9 : b[2]])) + ';',
    'const TYPE_ORDER = ' + JSON.stringify(TYPE_ORDER) + ';',
    'const OVERDUE_DAYS = ' + OVERDUE_DAYS + ';',
    'const STAGES = ' + JSON.stringify(STAGES.map((s) => ({ key: s.key, label: s.label }))) + ';',
    'const PICK_STAGE = ' + JSON.stringify(PICK_STAGE) + ';',
    pickSummary_.toString(),
    'const WMS_BASE_URL = ' + JSON.stringify(WMS_BASE_URL) + ';'].join('\n');
}

// ประวัติสถานะของ ticket เดียว (เรียกตอนเปิดรายละเอียด) — ไม่ส่งช่อง comment เพราะอาจมีข้อมูลลูกค้า
function historyRows_(rows) {
  return (rows || [])
    .map((h) => ({
      status: h.status || '', changed_at: h.changed_at || '',
      changed_by: h.changed_by_name || '', responsible: h.responsible_name || '',
      svo_no: h.svo_no || '', tracking_no: h.tracking_no || '',
      to_no: (String(h.quotation_no || '').toUpperCase().match(/\bTO\d{4,}\b/g) || []).join(', '),
    }))
    .sort((a, b) => (a.changed_at < b.changed_at ? -1 : a.changed_at > b.changed_at ? 1 : 0));
}

// เรียกจากหน้าเว็บ (google.script.run.getTicketHistory) — เปิดได้เฉพาะ ticket ที่อยู่ใน snapshot
function getTicketHistory(claimId) {
  const id = String(claimId || '').trim();
  if (!/^\d+$/.test(id)) throw new Error('เลข ticket ไม่ถูกต้อง');
  const sh = SpreadsheetApp.getActive().getSheetByName(SNAPSHOT_SHEET);
  const last = sh ? sh.getLastRow() : 0;
  const ids = last >= 2 ? sh.getRange(2, SNAPSHOT_COLUMNS.indexOf('claim_id') + 1, last - 1, 1).getValues().map((r) => String(r[0])) : [];
  if (ids.indexOf(id) < 0) throw new Error('ไม่พบ ticket ' + id + ' ในรายการปัจจุบัน');

  const cache = CacheService.getScriptCache();
  const cached = cache.get('hist_' + id);
  if (cached) return JSON.parse(cached);
  let result;
  try {
    result = { rows: historyRows_(fetchAllPages_('service.claim_status_history', { claim_id: id })) };
  } catch (e) {
    if (/HTTP 404/.test(String(e.message))) result = { unavailable: true, rows: [] };   // แผนกไม่มีสิทธิ์ตารางนี้
    else throw e;
  }
  cache.put('hist_' + id, JSON.stringify(result), 10 * 60);
  return result;
}

// เรียกจากหน้าเว็บ (google.script.run.getData)
function getData() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SNAPSHOT_SHEET);
  const meta = {};
  const msh = ss.getSheetByName(META_SHEET);
  if (msh) msh.getDataRange().getValues().slice(1).forEach((r) => { meta[r[0]] = r[1]; });
  if (!sh || sh.getLastRow() < 2) return { rows: [], meta: meta };
  const values = sh.getDataRange().getValues();
  const head = values[0];
  const now = Date.now();
  const rows = values.slice(1).map((v) => {
    const r = {};
    head.forEach((h, i) => { r[h] = v[i] === null || v[i] === undefined ? '' : String(v[i]); });
    r.days = daysSince_(r.current_status_at, now);
    r.problem_subcategory = maskContact_(r.problem_subcategory);   // กันข้อมูลที่อยู่ในชีตก่อนอัปเดตรอบใหม่
    return r;
  });
  return { rows: rows, meta: meta };
}
