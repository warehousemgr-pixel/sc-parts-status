// ทดสอบฟังก์ชันล้วนใน apps-script/Code.gs ด้วยข้อมูลสมมติ:  node tools/test_logic.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src + '\n;this.api = { normName_, typeOf_, buildCustomerMap_, partsByClaim_, buildSnapshotRows_, daysSince_, summarize_, TYPE_ORDER, sharedClientCode_, ageBuckets_, AGE_BUCKETS, historyRows_ };', ctx);
const A = ctx.api;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

const sheet = [
  ['ลำดับ', 'ชื่อสาขา', 'ชื่อย่อ', 'จังหวัด', 'เซลล์'],
  [1, '  บริษัท ทดสอบ   หนึ่ง จำกัด', 'DEALER', null, null],
  [2, 'สยามชัยสาขา ทดสอบ*TST', 'siamchai', 'ขอนแก่น', 'ปอนด์'],
  [3, 'โฮมโปร ทดสอบ', 'HomePro', 'กรุงเทพมหานคร', 'กทม'],
  [4, '', 'DEALER', null, null],
];

t('normName_ ตัดช่องว่างนำหน้า/ซ้อน/อักขระล่องหน', () => {
  assert.strictEqual(A.normName_('  ก   ข​ '), 'ก ข');
  assert.strictEqual(A.normName_(null), '');
});

t('buildCustomerMap_ อ่านหัวคอลัมน์และข้ามแถวว่าง', () => {
  const m = A.buildCustomerMap_(sheet);
  assert.strictEqual(Object.keys(m).length, 3);
  assert.strictEqual(m['บริษัท ทดสอบ หนึ่ง จำกัด'].abbr, 'DEALER');
  assert.strictEqual(m['สยามชัยสาขา ทดสอบ*TST'].sales, 'ปอนด์');
});

t('buildCustomerMap_ แจ้ง error เมื่อไม่มีหัวคอลัมน์', () => {
  assert.throws(() => A.buildCustomerMap_([['a', 'b']]), /ชื่อสาขา/);
});

t('typeOf_ แปลง type เป็นชื่อไทย', () => {
  assert.strictEqual(A.typeOf_({ type: 'claim' }), 'เคลม');
  assert.strictEqual(A.typeOf_({ type: 'repair' }), 'ซ่อม');
  assert.strictEqual(A.typeOf_({ type: 'order' }), 'ส่งอะไหล่');
  assert.strictEqual(A.typeOf_({ type: 'xyz' }), 'xyz');
  assert.strictEqual(A.typeOf_({}), 'ไม่ระบุ');
});

t('partsByClaim_ เรียงตาม seq และรวมเป็นข้อความ', () => {
  const p = A.partsByClaim_([
    { claim_id: 1, seq: 1, good_code: 'B', good_name: 'สอง', qty: 1 },
    { claim_id: 1, seq: 0, good_code: 'A', good_name: 'หนึ่ง', qty: 2 },
  ]);
  assert.strictEqual(p[1], 'A หนึ่ง ×2\nB สอง ×1');
});

t('buildSnapshotRows_ จับคู่ branch/dealer, ตัดที่ไม่พบ, กรองสถานะ', () => {
  const m = A.buildCustomerMap_(sheet);
  const claims = [
    { claim_id: 10, type: 'claim', current_status: '3. ส่งเบิกอะไหล่แล้ว', branch_name: 'สยามชัยสาขา ทดสอบ*TST ', dealer_name: 'x', current_status_at: '2026-12-01T10:00:00+07:00' },
    { claim_id: 11, type: 'order', current_status: '3. ส่งเบิกอะไหล่แล้ว', branch_name: 'สาขาอื่น', dealer_name: 'บริษัท ทดสอบ หนึ่ง จำกัด', branch_province: 'ชลบุรี' },
    { claim_id: 12, type: 'repair', current_status: '3. ส่งเบิกอะไหล่แล้ว', branch_name: 'ไม่มีในไฟล์', dealer_name: 'ไม่มี' },
    { claim_id: 13, type: 'claim', current_status: '4. ได้รับอะไหล่แล้ว', branch_name: 'โฮมโปร ทดสอบ' },
  ];
  const r = A.buildSnapshotRows_(claims, [{ claim_id: 10, seq: 0, good_code: 'GC1', good_name: 'แบต', qty: 1 }], m);
  assert.strictEqual(r.rows.map((x) => x.claim_id).join(','), '10,11');
  assert.strictEqual(r.rows[0].abbr, 'siamchai');
  assert.strictEqual(r.rows[0].type, 'เคลม');
  assert.strictEqual(r.rows[0].parts, 'GC1 แบต ×1');
  assert.strictEqual(r.rows[1].abbr, 'DEALER');
  assert.strictEqual(r.rows[1].province, 'ชลบุรี');      // ไฟล์ไม่มีจังหวัด → ใช้ของ API
  assert.strictEqual(r.rows[1].sales, 'ไม่ระบุ');
  assert.strictEqual(r.unmatched.length, 1);
  assert.strictEqual(r.unmatched[0].branch_name, 'ไม่มีในไฟล์');
});

t('daysSince_ นับวันเต็ม', () => {
  const now = Date.parse('2026-12-06T12:00:00+07:00');
  assert.strictEqual(A.daysSince_('2026-12-01T10:00:00+07:00', now), 5);
  assert.strictEqual(A.daysSince_('2026-12-06T13:00:00+07:00', now), 0);
  assert.strictEqual(A.daysSince_('', now), null);
});

t('summarize_ รวมยอดตามประเภท/ลูกค้า/จังหวัด/เซลล์', () => {
  const rows = [
    { type: 'เคลม', abbr: 'siamchai', province: 'ขอนแก่น', sales: 'ปอนด์', days: 10 },
    { type: 'ซ่อม', abbr: 'siamchai', province: 'ขอนแก่น', sales: 'ปอนด์', days: 2 },
    { type: 'ส่งอะไหล่', abbr: 'HomePro', province: 'กทม', sales: '', days: 4 },
  ];
  const s = A.summarize_(rows, A.TYPE_ORDER);
  assert.strictEqual(s.all.total, 3);
  assert.strictEqual(s.all.maxDays, 10);
  assert.strictEqual(s.byAbbr[0].key, 'siamchai');
  assert.strictEqual(s.byAbbr[0].byType['เคลม'], 1);
  assert.strictEqual(s.byAbbr[0].byType['ส่งอะไหล่'], 0);
  assert.strictEqual(s.byAbbr[0].avgDays, 6);
  assert.strictEqual(s.bySales.find((g) => g.key === 'ไม่ระบุ').total, 1);
});

t('sharedClientCode_ ได้โค้ดที่รันในเบราว์เซอร์ได้', () => {
  const c2 = {};
  vm.createContext(c2);
  vm.runInContext(A.sharedClientCode_() + ';this.ok = typeof summarize_ === "function" && TYPE_ORDER.length === 3;', c2);
  assert.ok(c2.ok);
});

t('ageBuckets_ แบ่งช่วงวันถูกต้อง รวมขอบช่วงและไม่นับค่าว่าง', () => {
  const rows = [0, 3, 4, 7, 8, 14, 15, 30, 31, 400, null].map((d) => ({ days: d }));
  const b = A.ageBuckets_(rows, A.AGE_BUCKETS);
  assert.strictEqual(b.map((x) => x.count).join(','), '2,2,2,2,2');
});

t('sharedClientCode_ ให้ AGE_BUCKETS ที่ไม่มี Infinity (ส่งเป็น JSON ได้)', () => {
  const c2 = {};
  vm.createContext(c2);
  vm.runInContext(A.sharedClientCode_() + ';this.b = ageBuckets_([{days: 5000}], AGE_BUCKETS);', c2);
  assert.strictEqual(c2.b[4].count, 1);
});

t('historyRows_ เรียงตามเวลา และไม่ส่งช่อง comment', () => {
  const h = A.historyRows_([
    { status: 'B', changed_at: '2026-12-02T00:00:00+07:00', comment: 'เบอร์ลูกค้า 08x', changed_by_name: 'x' },
    { status: 'A', changed_at: '2026-12-01T00:00:00+07:00' },
  ]);
  assert.strictEqual(h.map((x) => x.status).join(''), 'AB');
  assert.ok(!('comment' in h[1]));
  assert.strictEqual(h[1].changed_by, 'x');
});

t('doGet ?action= ส่ง JSON และแปลง error เป็น {error}', () => {
  const c3 = {
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }) },
    HtmlService: { createTemplateFromFile: () => { throw new Error('ไม่ควรเรียกหน้า HTML'); } },
  };
  vm.createContext(c3);
  vm.runInContext(src + ';getData = () => ({ rows: [1], meta: {} });', c3);
  assert.strictEqual(JSON.parse(c3.doGet({ parameter: { action: 'getData' } }).text).rows.length, 1);
  assert.match(JSON.parse(c3.doGet({ parameter: { action: 'getTicketHistory', id: 'abc' } }).text).error, /ไม่ถูกต้อง/);
  assert.match(JSON.parse(c3.doGet({ parameter: { action: 'x' } }).text).error, /ไม่รู้จัก/);
});

console.log(`\nผ่านทั้งหมด ${n} ข้อ`);
