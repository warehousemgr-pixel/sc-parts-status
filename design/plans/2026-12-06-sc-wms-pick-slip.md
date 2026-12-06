# SC → WMS DC Pick Slip (ฝั่ง SC) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ติ๊ก Ticket ในหน้า SC (Apps Script) แล้วสร้างใบเบิก PK ใน WMS DC ด้วยชื่อ + PIN และแสดงเลข PK ของแต่ละ Ticket

**Architecture:** Code.gs เก็บรายการอะไหล่แบบมีโครงสร้าง (`parts_json`) ในชีต snapshot; ฟังก์ชัน server `createWmsPickSlip` อ่านอะไหล่จากชีตเองแล้ว POST ไป WMS ด้วย token ใน Script Property; refresh ทุก 15 นาทีดึงเลข PK จาก `/links`. Index.html เพิ่มช่องติ๊ก ปุ่ม และกล่องยืนยัน (เฉพาะโหมด Apps Script และโหมดข้อมูลตัวอย่าง)

**Tech Stack:** Google Apps Script V8 (ไม่มี module), HTML/JS ล้วน, Node (`vm` + `assert`) สำหรับเทสต์

**Spec:** `design/2026-12-06-sc-wms-pick-slip-design.md`

## Global Constraints
- ข้อความผู้ใช้เป็นภาษาไทย · commit message ภาษาอังกฤษ ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- ฐาน WMS: `const WMS_BASE_URL = 'https://wms-dc.vercel.app';` · token: Script Property `WMS_TOKEN` เท่านั้น ห้ามอยู่ในโค้ด/ชีต/response
- PIN: `/^\d{4,6}$/` · staff ≤100 ตัวอักษร · claim_ids ≤200 ตัว ตัวเลขล้วน ไม่ซ้ำ
- ห้าม `Logger.log` PIN หรือ token · ห้ามสร้างใบจากอะไหล่ที่ browser ส่งมา
- ฟังก์ชันภายในลงท้าย `_` · pure logic อยู่ในส่วน "pure logic" และเพิ่มชื่อในบรรทัด `this.api = {...}` ของ `tools/test_logic.js`
- หลังแก้ Code.gs/Index.html ต้อง `node tools/build.js` และ commit `docs/` ด้วย · `node tools/test_logic.js` ต้องผ่านก่อน commit
- ไม่แตะส่วน auth/http (`getIdToken_`, `emGet_`, `fetchAllPages_`)
- action GET ใน `jsonOut_` **ไม่เพิ่ม** (สร้างใบได้เฉพาะ google.script.run)

## Review Focus
1. refresh กำลังทำงานตอนกดสร้าง → รอล็อกได้ไม่เกิน 30 วิ ไม่ได้ล็อก = แจ้ง "ระบบกำลังอัปเดตข้อมูล ลองใหม่อีกครั้ง" และไม่ POST (Task 2 test `create: ล็อกไม่ได้`)
2. Ticket หลุดจาก snapshot ระหว่างเลือก (EM เปลี่ยนสถานะ) → ไม่ POST และบอก Ticket ที่หายใน `missing` (Task 2 test `create: ticket ไม่อยู่ใน snapshot`)
3. WMS ตอบ HTML/500/ยังไม่ deploy API → ข้อความไทยอ่านรู้เรื่อง ไม่โยน HTML ดิบ (Task 2 test `wmsResult_: ไม่ใช่ JSON`)
4. Ticket ไม่มีรายการอะไหล่ → ไม่ POST แจ้งใน `empty` (Task 1 test `buildPickRequest_: ไม่มีอะไหล่`)
5. กดปุ่มยืนยันซ้ำ / PIN ผิด → ปุ่มปิดระหว่างรอ, PIN ผิดแสดงข้อความ WMS ล้างช่อง PIN กล่องยังเปิด (Task 3 ตรวจใน preview)

---

### Task 1: Pure logic — parts_json, คำขอสร้างใบ, สรุป, เลข PK

**Files:**
- Modify: `apps-script/Code.gs` (ค่าคงที่ด้านบน, `SNAPSHOT_COLUMNS`, ส่วน pure logic, `buildSnapshotRows_`)
- Test: `tools/test_logic.js`

**Interfaces:**
- Produces:
  - `SNAPSHOT_COLUMNS` เพิ่มท้าย: `'parts_json', 'wms_pk', 'wms_slip_id'`
  - `partsJsonByClaim_(parts) → { [claim_id]: string }` — JSON ของ `[{code, name, qty}]` เรียงตาม seq; `code = trim(good_code)` (ว่างได้), `qty = Number(qty) || 0`
  - `buildSnapshotRows_(claims, parts, customerMap, toByClaim, linkByClaim)` — อาร์กิวเมนต์ที่ 5 ใหม่ (ไม่ส่ง = `{}`); แถวมี `parts_json` (ไม่มีอะไหล่ = `'[]'`), `wms_pk`, `wms_slip_id` (`''` ถ้าไม่มี)
  - `parseClaimIds_(input) → string[]` — รับ array; trim, ตัดซ้ำ คงลำดับ; throw `'เลข ticket ไม่ถูกต้อง'` ถ้ามีตัวที่ไม่ใช่ตัวเลข, throw `'เลือกได้ไม่เกิน 200 Ticket'` ถ้าเกิน, throw `'ยังไม่ได้เลือก Ticket'` ถ้าว่าง
  - `buildPickRequest_(claimIds, rows) → { tickets:[{ticket_id, lines:[{code, qty}]}], missing:string[], empty:string[], linked:[{ticket_id, doc_no}] }` — rows = แถว snapshot (object); `missing` = id ที่ไม่อยู่ใน rows; `empty` = parts_json ว่าง/อ่านไม่ได้; `linked` = แถวที่มี wms_pk แล้ว; tickets มีเฉพาะที่ผ่านทั้งหมด; lines ส่ง code ตามเดิม (ว่างก็ส่ง ให้ WMS ปฏิเสธ)
  - `pickSummary_(tickets) → { tickets, codes, pieces }` — codes = จำนวนรหัสไม่ซ้ำ (ไม่สนตัวพิมพ์, trim) · ใช้ทั้ง server และหน้าเว็บ (ห้ามพึ่งตัวแปรภายนอก)
  - `linksByTicket_(body) → { [ticket_id]: { doc_no, slip_id } }` — รับ array หรือ `{links:[...]}`; ข้าม `status === 'cancelled'` และแถวไม่มี doc_no

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (เพิ่มชื่อฟังก์ชันใหม่ใน `this.api`)

```js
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
```

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node tools/test_logic.js` → FAIL (`partsJsonByClaim_ is not defined`)
- [ ] **Step 3: เขียนฟังก์ชันตาม Interfaces** ใน `Code.gs` ส่วน pure logic และเพิ่ม `WMS_BASE_URL` ใกล้ `BASE_URL`; ใน `buildSnapshotRows_` ใช้ `partsJsonByClaim_(parts)` ควบคู่ `partsByClaim_` และ `String(link.slip_id)`
- [ ] **Step 4: รันให้ผ่าน** — `node tools/test_logic.js` → `ผ่านทั้งหมด 29 ข้อ`
- [ ] **Step 5: Commit** — `git add apps-script/Code.gs tools/test_logic.js && git commit -m "Store structured parts and WMS slip links in the snapshot"`

---

### Task 2: Server — เรียก WMS, สร้างใบ, ดึงเลข PK ตอน refresh

**Files:**
- Modify: `apps-script/Code.gs` (ส่วนใหม่ `// ==== WMS DC` ก่อน `// ==== web app`, `refreshSnapshotRun_`, `getData`, `sharedClientCode_`)
- Test: `tools/test_logic.js`

**Interfaces:**
- Consumes: Task 1 ทั้งหมด
- Produces:
  - `wmsResult_(code, text) → object` (pure) — แปลง HTTP code + body เป็นผล: body เป็น JSON → คืน object นั้น (ถ้า code ≠ 2xx และไม่มี `ok` ให้ `{ok:false, error}`); 401 → `error: 'token ของ WMS ไม่ถูกต้อง (ตรวจ WMS_TOKEN)'`; 503 → `'WMS ยังไม่ได้เปิดการเชื่อมต่อ SC'`; ไม่ใช่ JSON → `'WMS ตอบกลับผิดรูปแบบ (HTTP <code>) ลองใหม่ หรือแจ้งผู้ดูแล'`
  - `wmsFetch_(method, path, body) → object` — อ่าน `WMS_TOKEN` (ไม่มี → throw `'ยังไม่ได้ตั้ง Script Property ชื่อ WMS_TOKEN'`), `UrlFetchApp.fetch(WMS_BASE_URL + path, {method, contentType:'application/json', payload, headers:{Authorization:'Bearer '+token}, muteHttpExceptions:true})` → `wmsResult_`
  - `listWmsStaff() → string[]` (public) — GET `/api/integrations/sc/staff`; แปลง 3 รูปแบบในสเปกเป็นรายชื่อ เรียงตามภาษาไทย
  - `createWmsPickSlip(req) → { ok:true, id, doc_no, url } | { ok:false, error, unknown?, duplicates?, missing?, empty? }` (public) — `req = { claim_ids, staff, pin }`; ลำดับ: ตรวจ input (Global Constraints) → `tryLock(30000)` → อ่านชีต snapshot เป็น object (หาคอลัมน์จากหัวตาราง ไม่ใช้ตำแหน่งคงที่) → `buildPickRequest_` → ถ้ามี missing/empty/linked ตอบ `ok:false` (linked รวมใน `duplicates`) โดยไม่ POST → POST `/api/integrations/sc/pick-slips` → สำเร็จเขียน `wms_pk`/`wms_slip_id` ลงแถวของ ticket เหล่านั้น → `url = WMS_BASE_URL + '/picks/' + id` → ปล่อยล็อกใน `finally`; error ระหว่างทางคืน `{ok:false, error}` (ไม่ throw ให้หน้าเว็บ)
  - `refreshSnapshotRun_` : ถ้ามี `WMS_TOKEN` เรียก GET `/api/integrations/sc/links?ids=` ทีละ ≤200 id → `linksByTicket_` → ส่งเป็นอาร์กิวเมนต์ที่ 5 ของ `buildSnapshotRows_`; ล้มเหลว = log และไปต่อ; meta เพิ่ม `['with_wms_pk', n]` และ `['wms_links', 'ok' | 'ไม่ได้ตั้ง WMS_TOKEN' | 'error: <ข้อความ>']`
  - `getData` แถวมี `parts_json`, `wms_pk`, `wms_slip_id` อยู่แล้ว (มาจากหัวคอลัมน์) — ไม่ต้องแก้นอกจากตรวจว่าไม่มี token
  - `sharedClientCode_` เพิ่ม `pickSummary_.toString()` และ `'const WMS_BASE_URL = ' + JSON.stringify(WMS_BASE_URL) + ';'`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — สร้าง helper `wmsCtx(opts)` ในไฟล์เทสต์: vm context ที่มี stub `PropertiesService` (WMS_TOKEN), `LockService` (tryLock คืน `opts.lock !== false`, นับ release), `UrlFetchApp.fetch` (บันทึก url/options, คืน `opts.res`), `SpreadsheetApp` (ชีต snapshot จาก `opts.rows` รองรับ `getDataRange().getValues()` และ `getRange(r,c).setValue(v)` บันทึกการเขียน), `Logger.log` (เก็บข้อความ)

```js
t('wmsResult_: JSON / 401 / ไม่ใช่ JSON', () => {
  assert.strictEqual(A.wmsResult_(200, '{"ok":true,"id":3,"doc_no":"PK-1"}').doc_no, 'PK-1');
  assert.match(A.wmsResult_(401, '{"error":"x"}').error, /WMS_TOKEN/);
  assert.match(A.wmsResult_(500, '<html>').error, /ผิดรูปแบบ \(HTTP 500\)/);
  assert.strictEqual(A.wmsResult_(409, '{"ok":false,"error":"ซ้ำ","duplicates":[{"ticket_id":"1","doc_no":"PK-9"}]}').duplicates[0].doc_no, 'PK-9');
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
  assert.strictEqual(c.fetched.length, 0);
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
  assert.strictEqual(c.fetched.length, 0);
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
  assert.match(wmsCtx({ token: null, rows: [{ claim_id: '11', parts_json: '[{"code":"A1","qty":1}]', wms_pk: '' }])
    .createWmsPickSlip({ claim_ids: ['11'], staff: 'ก', pin: '1234' }).error, /WMS_TOKEN/);
});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node tools/test_logic.js` → FAIL (`wmsResult_ is not defined`)
- [ ] **Step 3: เขียนส่วน WMS DC ตาม Interfaces** และแก้ `refreshSnapshotRun_`, `sharedClientCode_`
- [ ] **Step 4: รันให้ผ่าน** — `node tools/test_logic.js` → `ผ่านทั้งหมด 37 ข้อ` (เทสต์ `sharedClientCode_ ได้โค้ดที่รันในเบราว์เซอร์ได้` ต้องยังผ่าน)
- [ ] **Step 5: Commit** — `git commit -am "Create WMS DC pick slips from selected tickets and pull slip numbers on refresh"`

---

### Task 3: หน้าเว็บ — คอลัมน์ใบเบิก, ช่องติ๊ก, ปุ่ม, กล่องยืนยัน

**Files:**
- Modify: `apps-script/Index.html` (CSS, `#ticketBlock` header, `TICKET_COLS`/`renderTickets`, `api()`, events, กล่องใหม่ต่อจาก `#drawer`)
- Modify: `tools/build.js` (ข้อมูลสมมติ: `parts_json`, `wms_pk`/`wms_slip_id` ให้ ~1 ใน 5 เคส, และ `window.__MOCK_WMS__`)
- Generated: `docs/index.html`, `docs/demo-data.js`, `preview/preview.html`

**Interfaces:**
- Consumes: `pickSummary_`, `WMS_BASE_URL` (จาก sharedClientCode_), server `listWmsStaff()`, `createWmsPickSlip(req)` (Task 2)
- Produces (ภายใน Index.html):
  - `api(name, arg)` โหมด DEMO รองรับ `listWmsStaff` / `createWmsPickSlip` ผ่าน `window.__MOCK_WMS__` (`staff(): string[]`, `create(req)`: PIN `'0000'` → `{ok:false,error:'PIN ไม่ถูกต้อง'}`, ticket ที่ parts มีรหัส `'LMP-H'` → `unknown`, อื่นๆ → `{ok:true,id,doc_no:'PK-2612-9xxx',url}`); โหมด GitHub Pages เรียกสองชื่อนี้ → reject `'สร้างใบเบิกได้เฉพาะหน้า Apps Script'`
  - `CAN_CREATE = IN_APPS_SCRIPT || DEMO`; `SELECTED: Set<string>` คงอยู่ข้ามตัวกรอง/หน้า; ตัดตัวที่ไม่อยู่ใน ROWS หรือมี wms_pk แล้วทุกครั้งที่ `onData`
  - คอลัมน์ `['wms_pk', 'ใบเบิก WMS', 'col-wms']` หลัง `to_no` (ทุกโหมด): มีเลข = `<a href="WMS_BASE_URL/picks/<wms_slip_id>" target="_blank" rel="noopener">PK…</a>` (คลิกลิงก์ต้องไม่เปิด drawer), ไม่มี = `-`; ค้นหาด้วยเลข PK ได้ (เพิ่ม `r.wms_pk` ใน `filtered`) และใส่ในหน้า drawer (`<dt>ใบเบิก WMS</dt>`) และ CSV
  - เมื่อ `CAN_CREATE`: คอลัมน์ช่องติ๊กแรกสุด (`<input type="checkbox" data-pick="<id>" aria-label="เลือก ticket <id>">`, แถวที่มี wms_pk ไม่มีช่องติ๊ก), หัวคอลัมน์ติ๊ก = เลือก/ยกเลิกทั้งหน้าที่แสดง; คลิกช่องติ๊กต้องไม่เปิด drawer
  - ปุ่ม `#btnWms` ข้าง `#btnCsv`: `สร้างใบเบิก WMS (n)` ซ่อนเมื่อ `!CAN_CREATE`, disabled เมื่อ n = 0
  - กล่อง `#wmsDlg` (`role="dialog" aria-modal="true"`, ใช้ scrim/รูปแบบเดียวกับ drawer): สรุป `pickSummary_` จาก parts_json ของที่เลือก (“n Ticket · m รหัส · k ชิ้น”), `<select id="wStaff">` (โหลด `listWmsStaff` ครั้งแรกที่เปิด แล้วจำไว้), `<input id="wPin" type="password" inputmode="numeric" autocomplete="off" maxlength="6">`, ปุ่ม `#wGo` “สร้างใบเบิก” + ยกเลิก; ระหว่างรอ `#wGo` disabled และข้อความ “กำลังสร้างใบเบิก”
  - ผลสำเร็จ: “สร้างใบ PK… แล้ว” + ลิงก์ `url`, ตั้ง `wms_pk`/`wms_slip_id` ใน ROWS ของ ticket ที่ส่ง, ล้าง SELECTED, `render()`
  - ผลไม่สำเร็จ: ข้อความ `error` + ตาราง `Ticket | รหัส/ใบเดิม | ปัญหา` จาก `unknown` (รหัสไม่พบ), `duplicates` (มีใบแล้ว: doc_no), `missing` (ไม่อยู่ในรายการแล้ว), `empty` (ไม่มีอะไหล่); ล้างช่อง PIN, กล่องยังเปิด
  - Esc / ยกเลิก / แตะพื้นหลัง ปิดกล่อง และคืนโฟกัสให้ `#btnWms`

- [ ] **Step 1: แก้ `tools/build.js`** ให้ข้อมูลสมมติมีฟิลด์ใหม่และ `__MOCK_WMS__` ตาม Interfaces แล้วรัน `node tools/build.js` → `สร้าง ... (33 เคสสมมติ)` และ `node tools/test_logic.js` ผ่าน
- [ ] **Step 2: แก้ Index.html ตาม Interfaces** แล้ว `node tools/build.js` (ต้องไม่ขึ้น `ยังมี scriptlet ที่ไม่ได้แทนค่า`)
- [ ] **Step 3: ตรวจใน browser pane** เปิด `preview/preview.html`:
  - ติ๊ก 2 Ticket ข้ามหน้า → ปุ่มขึ้น `(2)` · เปิดกล่อง → สรุปตรงกับอะไหล่ · PIN `0000` → ข้อความผิด ช่อง PIN ว่าง กล่องยังเปิด
  - PIN `1234` → ได้เลข PK, แถวนั้นมีลิงก์ใบเบิกและไม่มีช่องติ๊ก, ปุ่มกลับเป็น `(0)`
  - ticket ที่มี `LMP-H` → ตารางรหัสไม่พบ · กดยืนยันรัวๆ ส่งครั้งเดียว · กว้าง 375px ไม่มี scroll แนวนอน · console ไม่มี error
  - เปิด `node tools/serve.js` โหมด GitHub Pages (ตั้ง config ชี้ `http://localhost:8081/exec` ชั่วคราว ห้าม commit) → เห็นคอลัมน์ใบเบิก ไม่เห็นช่องติ๊ก/ปุ่ม
- [ ] **Step 4: Commit** — `git add apps-script/Index.html tools/build.js docs && git commit -m "Select tickets and create WMS DC pick slips from the dashboard"`

---

### Task 4: คู่มือ, CLAUDE.md, ส่งมอบ

**Files:**
- Modify: `ติดตั้ง.md` (ขั้นตั้ง `WMS_TOKEN`, วิธีใช้ปุ่ม, แก้ปัญหา: token ผิด / PIN ล็อก / รหัสไม่พบ), `README.md` (บรรทัดฟีเจอร์ใหม่), `CLAUDE.md` (แทนหัวข้อ "งานที่กำลังออกแบบ" ด้วย "เชื่อม WMS DC": สัญญา, Script Property, ฟังก์ชันหลัก, ชี้ `wms-dc/docs/integration-sc.md` และสเปกนี้)

- [ ] **Step 1: เทียบสัญญากับ `wms-dc/docs/integration-sc.md`** (ถ้ามีแล้ว) — ต่างตรงไหน แก้ `wmsResult_`/`linksByTicket_`/`listWmsStaff` + เทสต์ แล้ว `node tools/test_logic.js` ผ่าน
- [ ] **Step 2: แก้เอกสาร 3 ไฟล์** ตาม Files
- [ ] **Step 3: Commit** — `git add ติดตั้ง.md README.md CLAUDE.md design && git commit -m "Document the WMS DC pick slip integration"`
- [ ] **Step 4: ส่งมอบให้ผู้ใช้ทำเอง** (ห้ามทำแทน/ห้ามแสดง token): ตั้ง `WMS_TOKEN` · วาง Code.gs/Index.html ใน Apps Script · Deploy New version · Run `refreshSnapshot` ดู meta `wms_links = ok` · ทดสอบจริง 1 Ticket แล้วยกเลิกใบใน WMS ทันที และดูว่า Ticket กลับมาติ๊กได้หลัง refresh
