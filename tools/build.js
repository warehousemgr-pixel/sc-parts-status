// node tools/build.js
//  1) สร้าง apps-script/Logo.html จาก em-logo.png (data URI สำหรับวางใน Apps Script)
//  2) สร้าง preview/preview.html — หน้าเว็บพร้อมข้อมูลสมมติ ไว้ดูหน้าตาในเครื่อง (ไม่ใช้ข้อมูลจริง)
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'em-logo.png')).toString('base64');
fs.writeFileSync(path.join(root, 'apps-script', 'Logo.html'), logo);

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'apps-script', 'Code.gs'), 'utf8') + ';this.shared = sharedClientCode_();', ctx);

// ข้อมูลสมมติ
const abbrs = [['siamchai', 14], ['HomePro', 7], ['DEALER', 6], ['Em-Onsite', 2], ['เทพศิริ', 2], ['EM-รามอินทรา', 1], ['Grab', 1]];
const provinces = ['กรุงเทพมหานคร', 'ขอนแก่น', 'ชลบุรี', 'เชียงใหม่', 'บุรีรัมย์', 'ระยอง'];
const sales = ['กทม', 'ปอนด์', 'เอ', 'ปลั๊ก', 'หลิว', 'ไม่ระบุ'];
const types = ['เคลม', 'ซ่อม', 'ส่งอะไหล่'];
const cats = ['แบตเตอรี่', 'มอเตอร์', 'ระบบไฟ', 'ตัวถัง', 'เบรก'];
const partsPool = ['BAT-7220 แบตเตอรี่ 72V20Ah', 'CTL-01 กล่องควบคุม', 'MTR-1500 มอเตอร์ 1500W', 'BRK-F ผ้าเบรกหน้า', 'LMP-H ไฟหน้า LED'];
let seed = 7;
const rnd = (n) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); };
const rows = [];
let id = 11800;
abbrs.forEach(([abbr, count]) => {
  for (let i = 0; i < count; i++) {
    const days = rnd(30);
    const p = rnd(6);
    const partLines = [partsPool[rnd(5)] + ' ×1'].concat(rnd(2) ? [partsPool[rnd(5)] + ' ×2'] : []);
    if (rows.length % 7 === 3) partLines.push('XR300 ค่าซ่อม ×1');   // ตัวอย่างรหัส X (ค่าใช้จ่าย ตัดออกตอนเบิก)
    if (rows.length === 22) partLines.splice(0, partLines.length, 'XR300 ค่าซ่อม ×1');   // Ticket ที่มีแต่รหัส X
    const partsJson = partLines.map((line) => {
      const i = line.lastIndexOf(' ×'), head = line.slice(0, i), sp = head.indexOf(' ');
      return { code: head.slice(0, sp), name: head.slice(sp + 1), qty: Number(line.slice(i + 2)) };
    });
    // แท็บสถานะ: ~1 ใน 6 เคส = 3.1 ไม่มีอะไหล่ · ~1 ใน 9 = 3.3 ส่งพ่นสี · ที่เหลือ = 3 ส่งเบิกอะไหล่แล้ว
    const stage = rows.length % 6 === 5 ? '3.1' : rows.length % 9 === 7 ? '3.3' : '3';
    const status = { '3': '3. ส่งเบิกอะไหล่แล้ว', '3.1': '3.1 ไม่มีอะไหล่', '3.3': '3.3 ส่งพ่นสี' }[stage];
    const hasSlip = stage === '3' && rows.length % 5 === 4;   // ~1 ใน 5 เคส (แท็บ 3) มีใบเบิก WMS แล้ว
    rows.push({
      claim_id: String(id += 7 + rnd(40)),
      type: types[rnd(3)],
      abbr,
      branch_name: abbr + ' สาขาตัวอย่าง ' + (i + 1),
      dealer_name: 'บริษัท ตัวอย่าง จำกัด',
      province: provinces[p],
      sales: sales[p],
      problem_category: cats[rnd(cats.length)],
      problem_subcategory: '',
      current_status: status,
      current_status_at: new Date(Date.now() - days * 86400000).toISOString(),
      created_at: new Date(Date.now() - (days + 2 + rnd(10)) * 86400000).toISOString(),
      parts_count: '1',
      parts: partLines.join('\n'),
      parts_json: JSON.stringify(partsJson),
      wms_pk: hasSlip ? 'PK-2612-' + (8000 + rows.length) : '',
      wms_slip_id: hasSlip ? 'mock-slip-' + (8000 + rows.length) : '',
      to_no: rnd(8) ? 'TO0000' + String(id).slice(-4) : '',
      stage,
      days,
    });
  }
});
const mock = { rows, meta: { updated_at: new Date().toISOString() } };

// ประวัติสถานะสมมติ (หน้าเว็บจริงเรียก getTicketHistory)
const mockHistory = `window.__MOCK_HISTORY__ = function (id) {
  const r = window.__MOCK_DATA__.rows.find((x) => String(x.claim_id) === String(id));
  const t1 = Date.parse(r.created_at), t2 = Date.parse(r.current_status_at), mid = t1 + (t2 - t1) / 2;
  return { rows: [
    { status: '1. รอตรวจสอบ', changed_at: new Date(t1).toISOString(), changed_by: 'ผู้ใช้ตัวอย่าง A', responsible: 'ทีมบริการตัวอย่าง', svo_no: '', tracking_no: '' },
    { status: '2. อนุมัติ', changed_at: new Date(mid).toISOString(), changed_by: 'ผู้ใช้ตัวอย่าง B', responsible: 'ทีมบริการตัวอย่าง', svo_no: 'SVO-0000' + (id % 97), tracking_no: '' },
    { status: r.current_status, changed_at: r.current_status_at, changed_by: 'ผู้ใช้ตัวอย่าง C', responsible: 'คลังตัวอย่าง', svo_no: '', tracking_no: '', to_no: r.to_no },
  ] };
};`;

// WMS สมมติ (หน้าเว็บเรียก listWmsStaff / createWmsPickSlip): PIN 0000 = ผิด · รหัสขึ้นต้น X = ค่าใช้จ่าย ตัดออก (มีแต่ X = blocked) · ticket ที่มีรหัส LMP-H = รหัสไม่พบ · อื่นๆ สำเร็จ
const mockWms = `window.__MOCK_WMS__ = {
  staff: function () { return ['สมชาย คลังตัวอย่าง', 'สมหญิง คลังตัวอย่าง', 'ทดสอบ ระบบตัวอย่าง']; },
  create: function (req) {
    if (String(req.pin) === '0000') return { ok: false, error: 'PIN ไม่ถูกต้อง' };
    const unknown = [], blocked = [];
    (req.claim_ids || []).forEach(function (id) {
      const r = window.__MOCK_DATA__.rows.find(function (x) { return String(x.claim_id) === String(id); });
      let lines = [];
      try { lines = JSON.parse((r && r.parts_json) || '[]'); } catch (e) { lines = []; }
      const isX = function (l) { return /^x/i.test(String(l.code).trim()); };
      const rest = lines.filter(function (l) { return !isX(l); });
      if (lines.length && !rest.length) lines.forEach(function (l) { blocked.push({ ticket_id: String(id), code: l.code }); });
      rest.forEach(function (l) { if (String(l.code).toUpperCase() === 'LMP-H') unknown.push({ ticket_id: String(id), code: l.code }); });
    });
    if (blocked.length) return { ok: false, error: 'มี Ticket ที่สร้างใบไม่ได้ กรุณาตรวจรายการ', blocked: blocked };
    if (unknown.length) return { ok: false, error: 'WMS ไม่รู้จักรหัสอะไหล่บางรายการ', unknown: unknown };
    const n = 9000 + Math.floor(Math.random() * 999);
    return { ok: true, id: 'mock-slip-' + n, doc_no: 'PK-2612-' + n, url: 'https://wms-dc.vercel.app/picks/mock-slip-' + n };
  },
};`;

const demoJs = 'window.__MOCK_DATA__ = ' + JSON.stringify(mock) + ';\n' + mockHistory + '\n' + mockWms + '\n';
const index = fs.readFileSync(path.join(root, 'apps-script', 'Index.html'), 'utf8');
const SHARED_BLOCK = '<script>\n<?!= sharedClientCode_() ?>\n</script>';
if (index.indexOf(SHARED_BLOCK) < 0) throw new Error('ไม่พบบล็อก sharedClientCode_ ใน Index.html');
const check = (html, name) => { if (html.indexOf('<?') >= 0) throw new Error(name + ': ยังมี scriptlet ที่ไม่ได้แทนค่า'); return html; };

// 2) preview ไฟล์เดียว (ดับเบิลคลิกเปิดได้)
fs.mkdirSync(path.join(root, 'preview'), { recursive: true });
fs.writeFileSync(path.join(root, 'preview', 'preview.html'), check(index
  .replace("<?!= include_('Logo') ?>", logo)
  .replace(SHARED_BLOCK, '<script>\n' + ctx.shared + '\n' + demoJs + '</script>'), 'preview'));

// 3) docs/ สำหรับ GitHub Pages — ข้อมูลมาจาก EM_API_URL ใน docs/config.js (ว่าง = ข้อมูลตัวอย่าง)
const docs = path.join(root, 'docs');
fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(path.join(docs, 'index.html'), check(index
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n<title>สถานะส่งเบิก SC</title>')
  .replace("<?!= include_('Logo') ?>", 'logo.png')
  .replace(SHARED_BLOCK, '<script>\n' + ctx.shared + '\n</script>\n<script src="config.js"></script>\n<script src="demo-data.js"></script>'), 'docs'));
fs.writeFileSync(path.join(docs, 'demo-data.js'), '// ข้อมูลสมมติ ใช้เมื่อยังไม่ได้ตั้ง EM_API_URL ใน config.js\n' + demoJs);
fs.copyFileSync(path.join(root, 'em-logo.png'), path.join(docs, 'logo.png'));
fs.writeFileSync(path.join(docs, '.nojekyll'), '');
const cfg = path.join(docs, 'config.js');
if (!fs.existsSync(cfg)) {   // ไม่เขียนทับ เพราะผู้ใช้ใส่ URL เอง
  fs.writeFileSync(cfg, [
    '// URL ของ Apps Script Web App (ลงท้าย /exec) ที่ Deploy แบบ Who has access: Anyone',
    "// เว้นว่าง = แสดงข้อมูลตัวอย่าง",
    "window.EM_API_URL = '';", '',
  ].join('\n'));
}
console.log('สร้าง apps-script/Logo.html, preview/preview.html และ docs/ (' + rows.length + ' เคสสมมติ)');
