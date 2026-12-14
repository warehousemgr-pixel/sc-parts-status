// ทดสอบฟังก์ชันล้วนใน apps-script/Code.gs ด้วยข้อมูลสมมติ:  node tools/test_logic.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src + '\n;this.api = { normName_, typeOf_, buildCustomerMap_, partsByClaim_, buildSnapshotRows_, daysSince_, summarize_, TYPE_ORDER, sharedClientCode_, ageBuckets_, AGE_BUCKETS, historyRows_, maskContact_, docShapes_, toNumbersByClaim_, partsJsonByClaim_, parseClaimIds_, buildPickRequest_, customerItems_, customerItemsFromClaims_, pickSummary_, linksByTicket_, wmsResult_, stageOf_, statusesForStages_, STAGES, PICK_STAGE };', ctx);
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

t('stageOf_ แยก 3 / 3.1 / 3.3 ไม่ชนกัน', () => {
  assert.strictEqual(A.stageOf_('3. ส่งเบิกอะไหล่แล้ว'), '3');
  assert.strictEqual(A.stageOf_('3.1) ไม่มีอะไหล่'), '3.1');
  assert.strictEqual(A.stageOf_('3.3) รอพ่นสี'), '3.3');
  assert.strictEqual(A.stageOf_('3.4) รอพ่นสี'), '3.3');   // 3.4 รวมในแท็บ 3.3
  assert.strictEqual(A.stageOf_('3.2 รออะไหล่จากโรงงาน'), '');
  assert.strictEqual(A.stageOf_('4. ได้รับอะไหล่แล้ว'), '');
  assert.strictEqual(A.stageOf_(null), '');
  assert.strictEqual(A.PICK_STAGE, '3');
});
t('statusesForStages_ ใช้ชื่อจาก status_list และ fallback เฉพาะ stage ที่ไม่เจอ', () => {
  const s = A.statusesForStages_(['1. รอตรวจสอบ', '3. ส่งเบิกอะไหล่แล้ว', '3.1 ไม่มีอะไหล่ในคลัง', '3. ส่งเบิกอะไหล่แล้ว']);
  assert.deepStrictEqual(Array.from(s), ['3. ส่งเบิกอะไหล่แล้ว', '3.1 ไม่มีอะไหล่ในคลัง', '3.3) รอพ่นสี']);
  assert.deepStrictEqual(Array.from(A.statusesForStages_([])), Array.from(A.STAGES.map((x) => x.fallback)));
});
t('buildSnapshotRows_ เก็บเคส 3.1 / 3.3 พร้อม stage', () => {
  const m = A.buildCustomerMap_(sheet);
  const mk = (id, st) => ({ claim_id: id, type: 'claim', current_status: st, branch_name: 'โฮมโปร ทดสอบ' });
  const r = A.buildSnapshotRows_([mk(1, '3. ส่งเบิกอะไหล่แล้ว'), mk(2, '3.1) ไม่มีอะไหล่'), mk(3, '3.3) รอพ่นสี'), mk(4, '4. ได้รับอะไหล่แล้ว')], [], m);
  assert.deepStrictEqual(Array.from(r.rows.map((x) => x.claim_id + ':' + x.stage)), ['1:3', '2:3.1', '3:3.3']);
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

t('maskContact_ ตัดเบอร์โทรไทยทุกรูปแบบ', () => {
  const m = A.maskContact_;
  assert.strictEqual(m('เบอร์สาย 065 5242609'), 'เบอร์สาย [ตัดเบอร์โทร]');
  assert.strictEqual(m('โทร0812345678ด่วน'), 'โทร[ตัดเบอร์โทร]ด่วน');
  assert.strictEqual(m('081-234-5678 / 02-123-4567'), '[ตัดเบอร์โทร] / [ตัดเบอร์โทร]');
  assert.strictEqual(m('+66 81 234 5678'), '[ตัดเบอร์โทร]');
  assert.strictEqual(m('081.234.5678'), '[ตัดเบอร์โทร]');
});

t('maskContact_ ไม่แตะรหัสไปรษณีย์ บ้านเลขที่ รหัสอะไหล่', () => {
  const m = A.maskContact_;
  const s = 'ที่อยู่ 592/17-19 ม.7 ต.ท่าตูม จ.ปราจีนบุรี 25140 รหัส 93031649028 ขับได้ 1-3 กิโล';
  assert.strictEqual(m(s), s);
  assert.strictEqual(m('ร้อยเอ็ด 45000 เบอร์ 065 5242609'), 'ร้อยเอ็ด 45000 เบอร์ [ตัดเบอร์โทร]');
  assert.strictEqual(m(null), '');
});

t('maskContact_ ตัดลิงก์แผนที่และพิกัด', () => {
  const m = A.maskContact_;
  assert.strictEqual(m('พิกัด : google.com/maps/place/16°42\'33.0"N+102°41\'01.1"E/@1,2 จบ'), 'พิกัด : [ตัดลิงก์] จบ');
  assert.strictEqual(m('https://maps.app.goo.gl/abc123 ครับ'), '[ตัดลิงก์] ครับ');
  assert.strictEqual(m('อยู่ที่ 16.709123, 102.683611'), 'อยู่ที่ [ตัดพิกัด]');
});

t('buildSnapshotRows_ และหน้าเว็บได้ข้อความที่ตัดเบอร์แล้ว', () => {
  const map = A.buildCustomerMap_(sheet);
  const res = A.buildSnapshotRows_([{ claim_id: 1, type: 'claim', branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว', problem_subcategory: 'ลูกค้าโทร 0891112222' }], [], map);
  assert.strictEqual(res.rows[0].problem_subcategory, 'ลูกค้าโทร [ตัดเบอร์โทร]');
  const c2 = {};
  vm.createContext(c2);
  vm.runInContext(A.sharedClientCode_() + ';this.out = maskContact_("โทร 0891112222");', c2);
  assert.strictEqual(c2.out, 'โทร [ตัดเบอร์โทร]');
});

t('docShapes_ หาเลข TO และคืนแค่รูปร่าง', () => {
  const d = (v) => A.docShapes_(v, true).join(',');
  assert.strictEqual(d('เลขที่ TO-2611001234'), 'TO-##########');
  assert.strictEqual(d('TO2611001234 ส่งแล้ว'), 'TO##########');
  assert.strictEqual(d('T.O. 12345'), 'T.O. #####');
  assert.strictEqual(d('ทีโอ 778899'), 'ทีโอ ######');
  assert.strictEqual(d('(TO:55555)'), 'TO:#####');
});

t('docShapes_ ไม่จับคำทั่วไป', () => {
  const d = (v) => A.docShapes_(v, true).length;
  ['TOTAL 5 ชิ้น', 'TOYOTA 2020', 'Battery To 5', 'AUTO 123', 'PHOTO1234', '', null].forEach((v) => assert.strictEqual(d(v), 0, String(v)));
});

t('docShapes_ โหมดเลขเอกสารทุกแบบ', () => {
  assert.strictEqual(A.docShapes_('SVO-26110624 / DO-12345-000001', false).join(','), 'SVO-########,DO-#####-######');
  assert.strictEqual(A.docShapes_('โทร 0812345678', false).length, 0);
});

t('toNumbersByClaim_ เอาเลข TO จาก quotation_no ไม่ซ้ำ ใหม่สุดก่อน', () => {
  const by = A.toNumbersByClaim_([
    { claim_id: 1, changed_at: '2026-11-01T10:00:00+07:00', quotation_no: 'TO26110001' },
    { claim_id: 1, changed_at: '2026-11-03T10:00:00+07:00', quotation_no: 'TO26110002' },
    { claim_id: 1, changed_at: '2026-11-04T10:00:00+07:00', quotation_no: 'TO26110002' },
    { claim_id: 2, changed_at: '2026-11-02T10:00:00+07:00', quotation_no: 'QT-123456' },
    { claim_id: 3, changed_at: '2026-11-02T10:00:00+07:00', quotation_no: null },
    { claim_id: 4, changed_at: '2026-11-02T10:00:00+07:00', quotation_no: 'to26119999' },
  ]);
  assert.strictEqual(by[1], 'TO26110002, TO26110001');
  assert.strictEqual(by[2], undefined);
  assert.strictEqual(by[3], undefined);
  assert.strictEqual(by[4], 'TO26119999');
});

t('buildSnapshotRows_ ใส่ to_no และ historyRows_ ส่ง to_no', () => {
  const map = A.buildCustomerMap_(sheet);
  const res = A.buildSnapshotRows_([{ claim_id: 7, type: 'claim', branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว' },
    { claim_id: 8, type: 'claim', branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว' }], [], map, { 7: 'TO26110007' });
  assert.strictEqual(res.rows[0].to_no, 'TO26110007');
  assert.strictEqual(res.rows[1].to_no, '');
  assert.strictEqual(A.buildSnapshotRows_([{ claim_id: 9, branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว' }], [], map).rows[0].to_no, '');
  const h = A.historyRows_([{ status: 'x', changed_at: '1', quotation_no: 'TO26110007', comment: 'ลับ' }, { status: 'y', changed_at: '2', quotation_no: 'QT-1' }]);
  assert.strictEqual(h[0].to_no, 'TO26110007');
  assert.strictEqual(h[1].to_no, '');
  assert.strictEqual(h[0].comment, undefined);
});

t('installTrigger ลบตัวเดิมแล้วตั้ง refreshSnapshot ทุก 15 นาที', () => {
  const calls = [];
  const c4 = { Logger: { log: () => {} }, ScriptApp: {
    getProjectTriggers: () => [{ getHandlerFunction: () => 'refreshSnapshot' }, { getHandlerFunction: () => 'other' }],
    deleteTrigger: () => calls.push('delete'),
    newTrigger: (fn) => { calls.push('new ' + fn); const b = { timeBased: () => b, everyMinutes: (m) => { calls.push('minutes ' + m); return b; },
      everyHours: (h) => { calls.push('hours ' + h); return b; }, create: () => calls.push('create') }; return b; },
  } };
  vm.createContext(c4);
  vm.runInContext(src + ';installTrigger();', c4);
  assert.strictEqual(calls.join(','), 'delete,new refreshSnapshot,minutes 15,create');
});

t('partsJsonByClaim_ เรียง seq, trim รหัส, qty เป็นตัวเลข', () => {
  const by = A.partsJsonByClaim_([
    { claim_id: 5, seq: 2, good_code: ' B2 ', good_name: 'สอง', qty: '2' },
    { claim_id: 5, seq: 1, good_code: 'A1', good_name: 'หนึ่ง', qty: 1 },
    { claim_id: 6, seq: 1, good_code: null, good_name: 'ไม่มีรหัส', qty: 1 }]);
  assert.deepStrictEqual(JSON.parse(by[5]), [{ code: 'A1', name: 'หนึ่ง', qty: 1 }, { code: 'B2', name: 'สอง', qty: 2 }]);
  assert.strictEqual(JSON.parse(by[6])[0].code, '');
});
t('buildSnapshotRows_ ใส่ parts_json และเลข PK', () => {
  const map = A.buildCustomerMap_(sheet);
  const res = A.buildSnapshotRows_([{ claim_id: 7, branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว' },
    { claim_id: 8, branch_name: 'โฮมโปร ทดสอบ', current_status: '3. ส่งเบิกอะไหล่แล้ว' }],
    [{ claim_id: 7, seq: 1, good_code: 'A1', good_name: 'x', qty: 1 }], map, {}, { 7: { doc_no: 'PK-2612-0001', slip_id: 12 } });
  assert.strictEqual(res.rows[0].wms_pk, 'PK-2612-0001');
  assert.strictEqual(res.rows[0].wms_slip_id, '12');
  assert.strictEqual(res.rows[1].parts_json, '[]');
  assert.strictEqual(res.rows[1].wms_pk, '');
});
t('parseClaimIds_ ตัดซ้ำและปฏิเสธค่าผิด', () => {
  assert.deepStrictEqual(Array.from(A.parseClaimIds_([' 11 ', '12', '11'])), ['11', '12']);
  assert.throws(() => A.parseClaimIds_(['11', '1;2']), /ไม่ถูกต้อง/);
  assert.throws(() => A.parseClaimIds_([]), /ยังไม่ได้เลือก/);
  assert.throws(() => A.parseClaimIds_(Array.from({ length: 201 }, (_, i) => String(i + 1))), /200/);
});
t('buildPickRequest_: แยก missing / empty / linked', () => {
  const rows = [
    { claim_id: '1', parts_json: '[{"code":"A1","name":"x","qty":2}]', wms_pk: '' },
    { claim_id: '2', parts_json: '[]', wms_pk: '' },
    { claim_id: '3', parts_json: '[{"code":"A1","qty":1}]', wms_pk: 'PK-2612-0009' }];
  const r = A.buildPickRequest_(['1', '2', '3', '4'], rows);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.tickets)), [{ ticket_id: '1', lines: [{ code: 'A1', qty: 2 }] }]);
  assert.deepStrictEqual(Array.from(r.missing), ['4']);
  assert.deepStrictEqual(Array.from(r.empty), ['2']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.linked)), [{ ticket_id: '3', doc_no: 'PK-2612-0009' }]);
});
t('pickSummary_ นับรหัสไม่ซ้ำและรวมชิ้น', () => {
  const s = A.pickSummary_([{ ticket_id: '1', lines: [{ code: 'a1', qty: 2 }, { code: 'B', qty: 1 }] }, { ticket_id: '2', lines: [{ code: ' A1', qty: 3 }] }]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s)), { tickets: 2, codes: 2, pieces: 6 });
});
t('linksByTicket_ รับ array หรือ {links} และข้ามใบที่ยกเลิก', () => {
  const l = [{ ticket_id: '1', slip_id: 5, doc_no: 'PK-1', status: 'open' }, { ticket_id: '2', slip_id: 6, doc_no: 'PK-2', status: 'cancelled' }];
  assert.deepStrictEqual(JSON.parse(JSON.stringify(A.linksByTicket_(l))), { 1: { doc_no: 'PK-1', slip_id: 5 } });
  assert.deepStrictEqual(Object.keys(A.linksByTicket_({ links: l })), ['1']);
});

function wmsCtx(opts) {
  opts = opts || {};
  const head = ['claim_id', 'parts_json', 'wms_pk', 'wms_slip_id', 'stage'];
  const rows = opts.rows || [];
  const values = [head].concat(rows.map((r) => head.map((h) => (r[h] === undefined ? '' : r[h]))));
  const c = { fetched: [], written: [], logs: [], released: 0, locks: 0 };
  c.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'WMS_TOKEN' ? (opts.token === undefined ? 'test-token' : opts.token) : null) }) };
  c.LockService = { getScriptLock: () => ({ tryLock: () => { c.locks++; return opts.lock !== false; }, releaseLock: () => { c.released++; } }) };
  c.UrlFetchApp = { fetch: (url, options) => {
    c.fetched.push({ url, options });
    const res = typeof opts.res === 'function' ? opts.res(url, options) : (opts.res || { code: 200, text: '{}' });
    return { getResponseCode: () => res.code, getContentText: () => res.text };
  } };
  c.SpreadsheetApp = { getActive: () => ({ getSheetByName: () => ({
    getDataRange: () => ({ getValues: () => values }),
    getLastRow: () => values.length,
    getRange: (r, col) => ({ setValue: (v) => c.written.push({ row: r, col, value: v }) }),
  }) }) };
  c.Logger = { log: (m) => c.logs.push(String(m)) };
  c.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) };
  c.cache = Object.assign({}, opts.cache || {});
  c.CacheService = { getScriptCache: () => ({ get: (k) => (k in c.cache ? c.cache[k] : null), put: (k, v) => { c.cache[k] = v; }, remove: (k) => { delete c.cache[k]; } }) };
  vm.createContext(c);
  vm.runInContext(src, c);
  return c;
}

t('parseClaimIds_: ไม่ใช่ array → ข้อความไทย', () => {
  assert.throws(() => A.parseClaimIds_('11'), /เลข ticket ไม่ถูกต้อง/);
  assert.throws(() => A.parseClaimIds_({ length: 1 }), /เลข ticket ไม่ถูกต้อง/);
});
t('buildPickRequest_: บรรทัดอะไหล่ที่ไม่ใช่ object → empty ไม่ crash', () => {
  const r = A.buildPickRequest_(['1'], [{ claim_id: '1', parts_json: '[null]', wms_pk: '' }]);
  assert.deepStrictEqual(Array.from(r.empty), ['1']);
  assert.strictEqual(r.tickets.length, 0);
});
t('wmsResult_: JSON / 401 / ไม่ใช่ JSON', () => {
  assert.strictEqual(A.wmsResult_(200, '{"ok":true,"id":3,"doc_no":"PK-1"}').doc_no, 'PK-1');
  assert.match(A.wmsResult_(401, '{"error":"x"}').error, /WMS_TOKEN/);
  assert.match(A.wmsResult_(500, '<html>').error, /ผิดรูปแบบ \(HTTP 500\)/);
  assert.strictEqual(A.wmsResult_(500, '[]').ok, false);
  assert.strictEqual(A.wmsResult_(404, '{"ok":true}').ok, false);
  assert.strictEqual(A.wmsResult_(409, '{"ok":false,"error":"ซ้ำ","duplicates":[{"ticket_id":"1","doc_no":"PK-9"}]}').duplicates[0].doc_no, 'PK-9');
});
t('wmsResult_: แสดง message ภาษาไทย เก็บ code แยก', () => {
  const r = A.wmsResult_(403, '{"ok":false,"error":"PIN_WRONG","message":"PIN ไม่ถูกต้อง"}');
  assert.strictEqual(r.error, 'PIN ไม่ถูกต้อง'); assert.strictEqual(r.code, 'PIN_WRONG');
  const m = A.wmsResult_(403, '{"ok":false,"error":"PIN_LOCKED"}');
  assert.match(m.error, /ล็อก/); assert.strictEqual(m.code, 'PIN_LOCKED');
  assert.strictEqual(A.wmsResult_(401, '{"ok":false,"error":"UNAUTHORIZED","message":"ข้อความ"}').error, 'ข้อความ');
  assert.match(A.wmsResult_(503, '{"ok":false,"error":"NOT_CONFIGURED"}').error, /ยังไม่ได้เปิด/);
  assert.match(A.wmsResult_(409, '{"ok":false,"error":"TICKET_HAS_SLIP","duplicates":[]}').error, /ใบเบิก/);
  const u = A.wmsResult_(422, '{"ok":false,"error":"UNKNOWN_CODES","message":"รหัสไม่พบ","unknown":[{"ticket_id":"1","code":""}]}');
  assert.strictEqual(u.unknown[0].ticket_id, '1'); assert.strictEqual(u.error, 'รหัสไม่พบ');
});
t('buildPickRequest_: qty ไม่ใช่จำนวนเต็ม 1–100000 → invalid_qty ไม่ปัดทิ้ง', () => {
  const rows = [
    { claim_id: '1', parts_json: '[{"code":"A","qty":2},{"code":"B","qty":0},{"code":"C","qty":1.5}]', wms_pk: '' },
    { claim_id: '2', parts_json: '[{"code":"A","qty":100000}]', wms_pk: '' },
    { claim_id: '3', parts_json: '[{"code":"A","qty":100001}]', wms_pk: '' },
    { claim_id: '4', parts_json: '[{"code":"A","qty":-1},{"code":"D","qty":""}]', wms_pk: '' }];
  const r = A.buildPickRequest_(['1', '2', '3', '4'], rows);
  assert.deepStrictEqual(Array.from(r.tickets.map((x) => x.ticket_id)), ['2']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.invalid_qty)), [
    { ticket_id: '1', code: 'B', qty: 0 }, { ticket_id: '1', code: 'C', qty: 1.5 },
    { ticket_id: '3', code: 'A', qty: 100001 }, { ticket_id: '4', code: 'A', qty: -1 }, { ticket_id: '4', code: 'D', qty: '' }]);
});
t('create: qty ไม่ถูกต้อง → ไม่ POST คืน invalid_qty', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":0}]', wms_pk: '' }] });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.invalid_qty[0].ticket_id, '11');
  assert.strictEqual(c.fetched.length, 0);
});
t('create: สำเร็จ ส่งอะไหล่จากชีต เขียนเลข PK และไม่ log PIN', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","name":"x","qty":2}]', wms_pk: '', wms_slip_id: '' }],
    res: { code: 200, text: '{"ok":true,"id":42,"doc_no":"PK-2612-0042"}' } });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'สมชาย', pin: '1234' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.url, 'https://wms-dc.vercel.app/picks/42');
  const sent = JSON.parse(c.fetched[0].options.payload);
  assert.deepStrictEqual(sent, { staff: 'สมชาย', pin: '1234', tickets: [{ ticket_id: '11', lines: [{ code: 'A1', qty: 2 }] }] });
  assert.strictEqual(c.fetched[0].options.headers.Authorization, 'Bearer test-token');
  assert.ok(c.written.some((w) => w.value === 'PK-2612-0042') && c.written.some((w) => w.value === '42'));
  assert.ok(!c.logs.join('\n').includes('1234')); assert.strictEqual(c.released, 1);
});
t('create: ตรวจ input ก่อนเรียก WMS', () => {
  const c = wmsCtx({ rows: [] });
  assert.match(c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '12' }).error, /PIN/);
  assert.match(c.createWmsPickSlip({ claim_ids: ['x'], staff: 'ก', pin: '1234' }).error, /ไม่ถูกต้อง/);
  assert.match(c.createWmsPickSlip({ claim_ids: ['11'], staff: '', pin: '1234' }).error, /ชื่อ/);
  assert.strictEqual(c.fetched.length, 0); assert.strictEqual(c.locks, 0);
});
t('create: ticket ไม่อยู่ใน snapshot / มีใบแล้ว → ไม่ POST', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":1}]', wms_pk: 'PK-1', wms_slip_id: '1' }] });
  const r = c.createWmsPickSlip({ claim_ids: ['11', '99'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false); assert.deepStrictEqual(Array.from(r.missing), ['99']);
  assert.strictEqual(r.duplicates[0].doc_no, 'PK-1'); assert.strictEqual(c.fetched.length, 0);
});
t('create: ล็อกไม่ได้ → แจ้งลองใหม่ ไม่ POST', () => {
  const c = wmsCtx({ lock: false, rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '' }] });
  assert.match(c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' }).error, /กำลังอัปเดต/);
  assert.strictEqual(c.fetched.length, 0); assert.strictEqual(c.released, 0);
});
t('create: WMS ปฏิเสธรหัสไม่พบ → ส่ง unknown กลับ ไม่เขียนชีต', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"ZZ","qty":1}]', wms_pk: '' }],
    res: { code: 422, text: '{"ok":false,"error":"รหัสไม่พบ","unknown":[{"ticket_id":"11","code":"ZZ"}]}' } });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.unknown[0].code, 'ZZ'); assert.strictEqual(c.written.length, 0);
});
t('listWmsStaff รับได้ 3 รูปแบบ', () => {
  ['["ข","ก"]', '[{"name":"ข"},{"name":"ก"}]', '{"staff":[{"name":"ข"},{"name":"ก"}]}'].forEach((text) => {
    assert.deepStrictEqual(Array.from(wmsCtx({ res: { code: 200, text } }).listWmsStaff()), ['ก', 'ข']);
  });
});
t('ไม่มี WMS_TOKEN → แจ้งชัด', () => {
  assert.match(wmsCtx({ token: null, rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '' }] })
    .createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' }).error, /WMS_TOKEN/);
});
t('create: Ticket สถานะ 3.1/3.3 → missing ไม่ POST · แถวไม่มี stage = เบิกได้', () => {
  const c = wmsCtx({ rows: [
    { claim_id: '11', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '', stage: '3.1' },
    { claim_id: '12', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '', stage: '3.3' }] });
  const r = c.createWmsPickSlip({ claim_ids: ['11', '12'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false); assert.deepStrictEqual(Array.from(r.missing), ['11', '12']);
  assert.strictEqual(c.fetched.length, 0);
  const ok = wmsCtx({ rows: [{ claim_id: '13', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '', stage: '3' }],
    res: { code: 200, text: '{"ok":true,"id":1,"doc_no":"PK-1"}' } });
  assert.strictEqual(ok.createWmsPickSlip({ claim_ids: ['13'], staff: 'ก', pin: '1234' }).ok, true);
});

t('refresh: ดึงเลขใบจาก WMS ล้มเหลว → คงเลข PK เดิมในชีต', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[]', wms_pk: 'PK-OLD', wms_slip_id: '7' }], res: { code: 500, text: '<html>' } });
  const tables = {};
  c.datasetInfo_ = () => ({ info: { 'service.claims': { filters: ['current_status'] } } });
  c.readCustomerMap_ = () => ({});
  c.targetStatuses_ = () => ['S'];
  c.fetchAllPages_ = () => [{ claim_id: '11', current_status: 'S', branch_name: 'x' }];
  c.buildCustomerMap_ = A.buildCustomerMap_;
  c.buildSnapshotRows_ = (claims, parts, map, to, links) => ({ rows: claims.map((cl) => ({ claim_id: cl.claim_id,
    wms_pk: (links[cl.claim_id] || {}).doc_no || '', wms_slip_id: String((links[cl.claim_id] || {}).slip_id || '') })), unmatched: [] });
  c.writeTable_ = (name, cols, vals) => { tables[name] = { cols, vals }; };
  c.Utilities = { formatDate: () => 'now' };
  c.refreshSnapshotRun_();
  const snap = tables.snapshot;
  assert.strictEqual(snap.vals[0][snap.cols.indexOf('wms_pk')], 'PK-OLD');
  assert.strictEqual(snap.vals[0][snap.cols.indexOf('wms_slip_id')], '7');
  assert.ok(tables.meta.vals.some((r) => r[0] === 'wms_links' && /^error:/.test(r[1])));
});

function refreshCtx(opts) {
  const c = wmsCtx(opts);
  const tables = {};
  c.tables = tables;
  c.datasetInfo_ = () => ({ info: { 'service.claims': { filters: ['current_status'] } } });
  c.readCustomerMap_ = () => ({});
  c.targetStatuses_ = () => ['S'];
  c.fetchAllPages_ = () => (opts.claims || [{ claim_id: '11', current_status: 'S', branch_name: 'x' }]);
  c.buildSnapshotRows_ = (claims, parts, map, to, links) => ({ rows: claims.map((cl) => ({ claim_id: cl.claim_id,
    wms_pk: (links[cl.claim_id] || {}).doc_no || '', wms_slip_id: String((links[cl.claim_id] || {}).slip_id || '') })), unmatched: [] });
  c.writeTable_ = (name, cols, vals) => { tables[name] = { cols, vals }; };
  c.Utilities = { formatDate: () => 'now' };
  return c;
}
t('refresh: Ticket ใน WMS ที่ยังไม่มีชื่อ → ดึงเคสตาม claim_id จับคู่ชื่อย่อ ส่งกลับ และบอกขั้นใน meta', () => {
  const asked = [];
  const c = refreshCtx({ rows: [], res: (url, o) => {
    if (url.indexOf('/links?ids=') >= 0) return { code: 200, text: '[]' };
    if (/\/customers$/.test(url) && o.method === 'GET') return { code: 200, text: '{"ok":true,"missing":["501","502","503"]}' };
    if (/\/customers$/.test(url) && o.method === 'POST') return { code: 200, text: '{"ok":true,"updated":' + JSON.parse(o.payload).items.length + '}' };
    return { code: 200, text: '{}' };
  } });
  c.readCustomerMap_ = () => ({ 'สาขา ก': { abbr: 'siamchai' } });
  c.fetchAllPages_ = (ds, p) => {
    if (!p.claim_id) return [{ claim_id: '11', current_status: 'S', branch_name: 'x' }];
    asked.push(p.claim_id);
    return [{ claim_id: 501, branch_name: 'สาขา ก' }, { claim_id: 502, branch_name: 'ไม่รู้จัก' }];
  };
  c.refreshSnapshotRun_();
  assert.deepStrictEqual(asked, ['501,502,503']);
  const post = c.fetched.filter((f) => /\/customers$/.test(f.url) && f.options.method === 'POST').pop();
  assert.deepStrictEqual(JSON.parse(post.options.payload).items, [{ ticket_id: '501', customer: 'siamchai' }]);
  assert.ok(c.tables.meta.vals.some((r) => r[0] === 'wms_customers_missing' && r[1] === 'ถาม 3 · พบเคส 2 · จับคู่ได้ 1 · เปลี่ยน 1'));
});
t('create: รวมเกิน 2000 บรรทัด → ไม่ POST แจ้งให้เลือกน้อยลง', () => {
  const line = '{"code":"A1","qty":1}';
  const mk = (id) => ({ claim_id: id, parts_json: '[' + new Array(1001).fill(line).join(',') + ']', wms_pk: '' });
  const c = wmsCtx({ rows: [mk('11'), mk('12')] });
  const r = c.createWmsPickSlip({ claim_ids: ['11', '12'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false); assert.match(r.error, /เกิน 2000 บรรทัด/);
  assert.strictEqual(c.fetched.length, 0);
  const ok = wmsCtx({ rows: [mk('11')], res: { code: 200, text: '{"ok":true,"id":1,"doc_no":"PK-1"}' } });
  assert.strictEqual(ok.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' }).ok, true);
});
t('create: รหัสอะไหล่ยาวเกิน 100 ตัวอักษร → unknown ไม่ POST', () => {
  const long = new Array(102).join('A');
  assert.strictEqual(long.length, 101);
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: JSON.stringify([{ code: long, qty: 1 }]), wms_pk: '' }] });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false); assert.strictEqual(c.fetched.length, 0);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.unknown)), [{ ticket_id: '11', code: long }]);
});
t('refresh: ไม่ตั้ง WMS_TOKEN → คงเลข PK เดิม', () => {
  const c = refreshCtx({ token: null, rows: [{ claim_id: '11', parts_json: '[]', wms_pk: 'PK-OLD', wms_slip_id: '7' }] });
  c.refreshSnapshotRun_();
  const snap = c.tables.snapshot;
  assert.strictEqual(snap.vals[0][snap.cols.indexOf('wms_pk')], 'PK-OLD');
  assert.strictEqual(snap.vals[0][snap.cols.indexOf('wms_slip_id')], '7');
  assert.strictEqual(c.fetched.length, 0);
  assert.ok(c.tables.meta.vals.some((r) => r[0] === 'wms_links' && r[1] === 'ไม่ได้ตั้ง WMS_TOKEN'));
});
t('refresh: ตอบ 2xx แต่รูปแบบผิด ({ok:true}) → คงเลข PK เดิม', () => {
  const c = refreshCtx({ rows: [{ claim_id: '11', parts_json: '[]', wms_pk: 'PK-OLD', wms_slip_id: '7' }], res: { code: 200, text: '{"ok":true}' } });
  c.refreshSnapshotRun_();
  const snap = c.tables.snapshot;
  assert.strictEqual(snap.vals[0][snap.cols.indexOf('wms_pk')], 'PK-OLD');
  assert.ok(c.tables.meta.vals.some((r) => r[0] === 'wms_links' && /^error:/.test(r[1])));
});
t('refresh: ดึงเลขใบสำเร็จ → เขียน PK ลงแถว และส่ง ids ทีละไม่เกิน 200', () => {
  const claims = [];
  for (let i = 1; i <= 201; i++) claims.push({ claim_id: String(i), current_status: 'S', branch_name: 'x' });
  const c = refreshCtx({ claims, rows: [], res: (url) => {
    const ids = url.split('ids=')[1].split(',');
    return { code: 200, text: JSON.stringify(ids.filter((id) => id === '1' || id === '201').map((id) => ({ ticket_id: id, slip_id: Number(id) + 1000, doc_no: 'PK-' + id, status: 'open' }))) };
  } });
  c.refreshSnapshotRun_();
  const links = c.fetched.filter((f) => f.url.indexOf('/links?ids=') >= 0);
  assert.strictEqual(links.length, 2);
  assert.deepStrictEqual(links.map((f) => f.url.split('ids=')[1].split(',').length), [200, 1]);
  // หลังดึงเลขใบสำเร็จ ถาม WMS ต่อว่า Ticket ไหนยังไม่มีชื่อลูกค้า
  assert.ok(c.fetched.some((f) => /\/customers$/.test(f.url)));
  const snap = c.tables.snapshot;
  const pk = snap.cols.indexOf('wms_pk'); const slip = snap.cols.indexOf('wms_slip_id');
  assert.strictEqual(snap.vals[0][pk], 'PK-1'); assert.strictEqual(snap.vals[0][slip], '1001');
  assert.strictEqual(snap.vals[200][pk], 'PK-201'); assert.strictEqual(snap.vals[100][pk], '');
  assert.ok(c.tables.meta.vals.some((r) => r[0] === 'wms_links' && r[1] === 'ok'));
});

t('doPost: สร้างใบเบิกจาก GitHub Pages ผ่าน body ไม่ log PIN', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":2}]', wms_pk: '', wms_slip_id: '' }],
    res: { code: 200, text: '{"ok":true,"id":5,"doc_no":"PK-5"}' } });
  const out = JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ action: 'createWmsPickSlip', claim_ids: ['11'], staff: 'ก', pin: '4321' }) } }).text);
  assert.strictEqual(out.ok, true); assert.strictEqual(out.doc_no, 'PK-5');
  assert.strictEqual(JSON.parse(c.fetched[0].options.payload).pin, '4321');
  assert.ok(c.written.some((w) => w.value === 'PK-5'));
  assert.ok(!c.logs.some((l) => l.indexOf('4321') >= 0));
});
t('doPost: body เสีย / action ผิด / ไม่มี body → {ok:false} ไม่เรียก WMS', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":2}]', wms_pk: '' }] });
  const post = (contents) => JSON.parse(c.doPost(contents === undefined ? {} : { postData: { contents } }).text);
  assert.match(post('{').error, /คำขอไม่ถูกต้อง/);
  assert.match(post('[1]').error, /คำขอไม่ถูกต้อง/);
  assert.match(post(undefined).error, /คำขอไม่ถูกต้อง/);
  assert.match(post('x'.repeat(100001)).error, /คำขอไม่ถูกต้อง/);
  assert.match(post(JSON.stringify({ action: 'refreshSnapshot' })).error, /ไม่รู้จัก/);
  assert.match(post(JSON.stringify({ action: 'createWmsPickSlip', claim_ids: ['11'], staff: 'ก', pin: '12' })).error, /PIN/);
  assert.strictEqual(c.fetched.length, 0);
});
t('doGet ?action=listWmsStaff → รายชื่อ', () => {
  const c = wmsCtx({ res: { code: 200, text: '{"ok":true,"staff":["ข","ก"]}' } });
  assert.deepStrictEqual(JSON.parse(c.doGet({ parameter: { action: 'listWmsStaff' } }).text), ['ก', 'ข']);
});

t('buildPickRequest_: ตัดบรรทัดรหัส X/x ออก เบิกรหัสอื่นได้ · มีแต่ X → blocked', () => {
  const rows = [
    { claim_id: '1', parts_json: '[{"code":"CME10002","qty":1},{"code":"XR300","qty":1},{"code":"93031649028","qty":3}]', wms_pk: '' },
    { claim_id: '2', parts_json: '[{"code":"x12","qty":1},{"code":"  X7","qty":2}]', wms_pk: '' },
    { claim_id: '3', parts_json: '[{"code":"AX-1","qty":1},{"code":"BOX","qty":1}]', wms_pk: '' },
    { claim_id: '4', parts_json: '[{"code":"A","qty":1},{"code":"XR300","qty":0.5}]', wms_pk: '' }];
  const r = A.buildPickRequest_(['1', '2', '3', '4'], rows);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.tickets.map((x) => [x.ticket_id, x.lines.map((l) => l.code)]))),
    [['1', ['CME10002', '93031649028']], ['3', ['AX-1', 'BOX']], ['4', ['A']]]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.blocked)), [{ ticket_id: '2', code: 'x12' }, { ticket_id: '2', code: '  X7' }]);
  assert.strictEqual(r.invalid_qty.length, 0);
});
t('buildPickRequest_: ส่ง to_no ต่อ Ticket (trim · ตัด 200 · ว่าง = ไม่ใส่)', () => {
  const rows = [
    { claim_id: '1', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', to_no: ' TO00002642 ' },
    { claim_id: '2', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', to_no: 'TO00002642, TO00002650' },
    { claim_id: '3', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', to_no: '' },
    { claim_id: '4', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', to_no: 'T'.repeat(250) },
    { claim_id: '5', parts_json: '[{"code":"A","qty":1}]', wms_pk: '' }];
  const t5 = A.buildPickRequest_(['1', '2', '3', '4', '5'], rows).tickets;
  assert.strictEqual(t5[0].to_no, 'TO00002642');
  assert.strictEqual(t5[1].to_no, 'TO00002642, TO00002650');
  assert.ok(!('to_no' in t5[2])); assert.ok(!('to_no' in t5[4]));
  assert.strictEqual(t5[3].to_no.length, 200);
});
t('buildPickRequest_: ส่ง customer (ชื่อย่อ) ต่อ Ticket · ว่าง = ไม่ใส่', () => {
  const rows = [
    { claim_id: '1', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', abbr: ' siamchai ' },
    { claim_id: '2', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', abbr: '' },
    { claim_id: '3', parts_json: '[{"code":"A","qty":1}]', wms_pk: '', abbr: 'H'.repeat(150) }];
  const t3 = A.buildPickRequest_(['1', '2', '3'], rows).tickets;
  assert.strictEqual(t3[0].customer, 'siamchai');
  assert.ok(!('customer' in t3[1]));
  assert.strictEqual(t3[2].customer.length, 100);
});
t('customerItems_: เฉพาะแถวที่มีใบ WMS และชื่อย่อ · Ticket ตัวเลข · ไม่ซ้ำ', () => {
  const r = A.customerItems_([
    { claim_id: 16121, abbr: 'siamchai', wms_pk: 'PK-2612-0005' },
    { claim_id: '16122', abbr: 'HomePro', wms_pk: '' },
    { claim_id: '16123', abbr: '', wms_pk: 'PK-2612-0005' },
    { claim_id: 'abc', abbr: 'x', wms_pk: 'PK-1' },
    { claim_id: '16121', abbr: 'อื่น', wms_pk: 'PK-2612-0005' }]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), [{ ticket_id: '16121', customer: 'siamchai' }]);
});
t('customerItemsFromClaims_: จับคู่ branch_name ก่อน แล้ว dealer_name · ไม่พบ = ข้าม', () => {
  const map = { 'สยามชัย จอมบึง': { abbr: 'siamchai' }, 'โฮมโปร': { abbr: 'HomePro' } };
  const r = A.customerItemsFromClaims_([
    { claim_id: 14893, branch_name: ' สยามชัย  จอมบึง', dealer_name: 'x' },
    { claim_id: 15248, branch_name: 'ไม่มี', dealer_name: 'โฮมโปร' },
    { claim_id: 15634, branch_name: 'ไม่มี', dealer_name: 'ไม่มี' },
    { claim_id: 14893, branch_name: 'โฮมโปร' }], map);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)),
    [{ ticket_id: '14893', customer: 'siamchai' }, { ticket_id: '15248', customer: 'HomePro' }]);
});
t('create: มีแต่รหัส X → ไม่ POST คืน blocked', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"X-1","qty":1}]', wms_pk: '' }] });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.blocked[0].code, 'X-1');
  assert.strictEqual(c.fetched.length, 0);
});
t('create: รหัส X ปนรหัสอื่น → POST เฉพาะรหัสอื่น', () => {
  const c = wmsCtx({ rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":2},{"code":"XR300","qty":1}]', wms_pk: '', wms_slip_id: '' }],
    res: { code: 200, text: '{"ok":true,"id":9,"doc_no":"PK-9"}' } });
  const r = c.createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(JSON.parse(c.fetched[0].options.payload).tickets[0].lines, [{ code: 'A1', qty: 2 }]);
});

t('syncWmsLinks: ใบที่ยกเลิกใน WMS → ล้างเลข PK · ใบที่ยังใช้งานคงไว้', () => {
  const c = wmsCtx({ rows: [
    { claim_id: '11', parts_json: '[]', wms_pk: 'PK-1', wms_slip_id: '1' },
    { claim_id: '12', parts_json: '[]', wms_pk: 'PK-2', wms_slip_id: '2' },
    { claim_id: '13', parts_json: '[]', wms_pk: '', wms_slip_id: '' }],
  res: { code: 200, text: '{"ok":true,"links":[{"ticket_id":"12","slip_id":2,"doc_no":"PK-2","status":"open"}]}' } });
  const r = c.syncWmsLinks();
  assert.strictEqual(r.ok, true); assert.strictEqual(r.released, 1); assert.strictEqual(r.added, 0);
  assert.match(c.fetched[0].url, /links\?ids=11,12,13$/);
  assert.deepStrictEqual(c.written.map((w) => [w.row, w.col, w.value]), [[2, 3, ''], [2, 4, '']]);
  assert.strictEqual(c.released, 1);
});
t('syncWmsLinks: ใบที่สร้างจากที่อื่น → เติมเลข PK', () => {
  const c = wmsCtx({ rows: [{ claim_id: '13', parts_json: '[]', wms_pk: '', wms_slip_id: '' }],
    res: { code: 200, text: '[{"ticket_id":"13","slip_id":7,"doc_no":"PK-7","status":"picking"}]' } });
  const r = c.syncWmsLinks();
  assert.strictEqual(r.added, 1);
  assert.deepStrictEqual(c.written.map((w) => w.value), ['PK-7', '7']);
});
t('syncWmsLinks: กดซ้ำใน 30 วิ / ไม่มี token / WMS ล่ม → ไม่ล้างเลข PK', () => {
  const rows = [{ claim_id: '11', parts_json: '[]', wms_pk: 'PK-1', wms_slip_id: '1' }];
  const c1 = wmsCtx({ rows, cache: { wms_sync_at: '1' } });
  assert.match(c1.syncWmsLinks().error, /เพิ่งอัปเดต/); assert.strictEqual(c1.fetched.length, 0);
  const c2 = wmsCtx({ rows, token: null });
  assert.match(c2.syncWmsLinks().error, /WMS_TOKEN/);
  const c3 = wmsCtx({ rows, res: { code: 500, text: '<html>' } });
  const r3 = c3.syncWmsLinks();
  assert.strictEqual(r3.ok, false); assert.strictEqual(c3.written.length, 0); assert.strictEqual(c3.released, 1);
  const c4 = wmsCtx({ rows, lock: false });
  assert.match(c4.syncWmsLinks().error, /ลองใหม่/); assert.strictEqual(c4.fetched.length, 0);
});
t('doGet ?action=syncWmsLinks → JSON', () => {
  const c = wmsCtx({ rows: [], res: { code: 200, text: '[]' } });
  assert.strictEqual(JSON.parse(c.doGet({ parameter: { action: 'syncWmsLinks' } }).text).ok, true);
});

console.log(`\nผ่านทั้งหมด ${n} ข้อ`);
