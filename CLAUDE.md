# CLAUDE.md — สถานะส่งเบิก SC

Dashboard เคส EMTogether ที่สถานะปัจจุบันคือ **"3. ส่งเบิกอะไหล่แล้ว" / "3.1 ไม่มีอะไหล่" / "3.3) / 3.4) รอพ่นสี" (รวมในแท็บ 3.3)** (แยกแท็บ · เคลม / ซ่อม / ส่งอะไหล่) สำหรับทีมคลัง/SC
หน้าเว็บสาธารณะ: https://warehousemgr-pixel.github.io/sc-parts-status/ · repo: `warehousemgr-pixel/sc-parts-status`

## กติกาการทำงานกับเจ้าของโปรเจกต์
- ตอบ/เขียนเอกสารเป็น **ภาษาไทย** · commit message เป็นภาษาอังกฤษสั้นๆ (ดู `git log`)
- **ถามก่อนแก้โค้ด** ทุกครั้ง: วิเคราะห์ → เสนอแนวทาง → รออนุมัติ แล้วค่อยลงมือ
- ห้าม commit ข้อมูลลูกค้า/key: `*.xlsx`, `*.json` (SA key), `preview/` ถูก `.gitignore` ไว้แล้ว อย่าแก้ให้หลุด
- เจ้าของโปรเจกต์ไม่ใช่นักพัฒนาเต็มตัว: ขั้นตอนที่เขาต้องทำเอง (วางโค้ดใน Apps Script, Deploy) ให้เขียนเป็นข้อๆ ใน `ติดตั้ง.md`

## สถาปัตยกรรม
```
API Data Center EM (api.emmotor.co.th, service account → ID token)
   │  ทุก 15 นาที (trigger refreshSnapshot)
   ▼
Google Apps Script (apps-script/Code.gs) ผูกกับ Google Sheet
   │  เขียนชีต: snapshot / meta / ไม่พบในไฟล์   (อ่าน: Data ลูกค้า)
   ▼
doGet  ├─ ไม่มี action → หน้า Index.html (google.script.run)
doPost └─ {action:createWmsPickSlip,…} (text/plain JSON) ← GitHub Pages สร้างใบเบิก WMS
       └─ ?action=getData | getTicketHistory&id= → JSON  ← docs/index.html บน GitHub Pages (fetch EM_API_URL)
```
- **ไม่มี backend อื่น** — Apps Script คือ server ตัวเดียว · ไม่มี npm/package.json ใช้ Node ล้วนแค่ทดสอบ/สร้างไฟล์
- ตาราง API ที่ใช้: `service.claims` (กรอง `current_status`), `service.claim_parts`, `service.status_list`, `service.claim_status_history`
- สถานะที่ดึง = `STAGES` ใน Code.gs (key/label/keyword/fallback) · `stageOf_` จับคู่ชื่อสถานะ→key ด้วย keyword (ตัวแรกที่ตรงชนะ) · `statusesForStages_` เลือกชื่อจาก `status_list` + fallback ของ stage ที่ไม่เจอ · snapshot มีคอลัมน์ `stage` (แถวไม่มี stage = '3') · หน้าเว็บกรอง ROWS ตามแท็บ (`#3.1` ใน URL) · meta `shown_by_stage` · แท็บ 3 มีปุ่มกรอง `wmsSeg` (`wmsFilter`: '' / 'none' / 'has' ตาม `wms_pk`) อยู่ใน `filtered()` (`skip==='wms'` ใช้นับตัวเลขบนปุ่ม) · แท็บ 3.1 (`MISSING_STAGE`) ใช้คอลัมน์ `TICKET_COLS_MISSING`: ไม่มีสาขา/จังหวัด/จำนวนอะไหล่ แต่มี "รหัสที่ไม่มีอะไหล่" จาก `partCodes()` (ทุกรหัสของเคส ตัดรหัส X — API ไม่มีช่องบอกว่ารหัสไหนขาด) · สร้างใบเบิก WMS ได้เฉพาะ `PICK_STAGE` ('3') ทั้งหน้าเว็บ (`canPick()`) และฝั่งเซิร์ฟเวอร์ (`createWmsPickSlip` กรองแถวก่อน `buildPickRequest_` → สถานะอื่นเป็น `missing`) — สเปก: `design/2026-12-14-stage-tabs-design.md`
- เลข TO มาจากช่อง `quotation_no` ใน `claim_status_history` (regex `\bTO\d{4,}\b`) — ดู `toNumbersByClaim_`
- จับคู่สาขา: `branch_name` ก่อน ไม่พบใช้ `dealer_name` กับชีต `Data ลูกค้า` (`ชื่อสาขา|ชื่อย่อ|จังหวัด|เซลล์`) — ไม่พบ = ไม่แสดง แต่ลงชีต `ไม่พบในไฟล์`

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `apps-script/Code.gs` | auth/http (ส่วน `getIdToken_`/`emGet_` คัดลอกจาก skill em-api-dms **อย่าแก้**), pure logic, sheets, run functions, web app |
| `apps-script/Index.html` | หน้า dashboard ต้นฉบับ (แก้ที่นี่ที่เดียว) |
| `apps-script/Logo.html` | data URI ของ `em-logo.png` (สร้างโดย build.js) |
| `docs/` | **ไฟล์ที่ build สร้าง** สำหรับ GitHub Pages — อย่าแก้ `docs/index.html`/`demo-data.js` ด้วยมือ ยกเว้น `docs/config.js` (URL `/exec`) |
| `tools/test_logic.js` | ทดสอบฟังก์ชันล้วนใน Code.gs ผ่าน `vm` (ต้องเพิ่มชื่อฟังก์ชันใหม่ในบรรทัด `this.api = {...}`) |
| `tools/build.js` | สร้าง Logo.html, preview/preview.html, docs/ จาก Index.html + `sharedClientCode_()` + ข้อมูลสมมติ |
| `tools/serve.js` | `:8080` เสิร์ฟ docs/ · `:8081/exec` API จำลองจาก demo-data.js |
| `README.md`, `ติดตั้ง.md` | คู่มือผู้ใช้/ติดตั้ง — อัปเดตเมื่อเพิ่มขั้นตอนหรือ Script Property ใหม่ |

## คำสั่ง
```
node tools/test_logic.js   # ต้องผ่านก่อน commit
node tools/build.js        # หลังแก้ Code.gs หรือ Index.html ทุกครั้ง แล้ว commit docs/ ด้วย
node tools/serve.js        # ดูในเครื่อง (launch.json: docs-local)
```

## แนวเขียนโค้ด
- Apps Script V8: ใช้ `const`/arrow ได้ แต่ไม่มี module/import · ฟังก์ชันภายในลงท้าย `_` (ซ่อนจากเมนู Run)
- แยก **pure logic** (ไม่เรียก SpreadsheetApp/UrlFetchApp) ไว้ในส่วน "pure logic" เพื่อให้ test_logic.js ทดสอบได้
- โค้ดที่ใช้ทั้งเซิร์ฟเวอร์และหน้าเว็บ ส่งผ่าน `sharedClientCode_()` (ใช้ `fn.toString()`) — ฟังก์ชันนั้นต้องไม่พึ่งตัวแปรภายนอก
- action ใหม่ของ Web App ต้องเพิ่มทั้ง `jsonOut_` (GitHub Pages), ฟังก์ชัน global (google.script.run), `api()` ใน Index.html และ mock ใน `serve.js`/demo-data
- `api()` ฝั่ง GitHub Pages: อ่านข้อมูลใช้ **GET** + `&id=` · `createWmsPickSlip` ใช้ **POST** ไป `doPost` (body text/plain JSON ไม่มี preflight) — ห้ามใส่ PIN/ข้อมูลลับใน URL
- ความเป็นส่วนตัว: ข้อมูลที่ส่งออกหน้าเว็บต้องไม่มีชื่อ/เบอร์/LINE ลูกค้า · ข้อความดีลเลอร์ผ่าน `maskContact_` · ไม่ส่ง `comment` ของประวัติ
- Web App Deploy เป็น **Anyone** (เพื่อ GitHub Pages) → endpoint ใดที่ **เขียน/สร้างข้อมูล** ต้องมีการยืนยันตัวตน ห้ามเปิดโล่ง

## Deploy
แก้ Code.gs/Index.html → วางใน Apps Script editor → Deploy → Manage deployments → ✏️ → **New version** (URL เดิม)
แล้ว `node tools/build.js` → commit/push → GitHub Pages อัปเดตเอง

## เชื่อม WMS DC
ติ๊ก Ticket (ได้ทั้งหน้า Apps Script และ GitHub Pages) → เลือกชื่อ + ใส่ PIN ของ WMS → `createWmsPickSlip` POST ไป WMS DC (wms-dc.vercel.app, repo แยกที่ `Desktop\WMS DC\wms-dc`)
→ ได้ใบ PK **หนึ่งใบ** สำหรับทุก Ticket แล้วเขียนเลข PK ลงชีต · หน้า Apps Script ใช้ google.script.run · GitHub Pages ใช้ GET `?action=listWmsStaff` + POST `doPost` · โหมดตัวอย่างใช้ `__MOCK_WMS__` · การยืนยันตัวตนคือชื่อ + PIN ของ WMS (token อยู่ใน Script Properties เท่านั้น)
- **Script Property `WMS_TOKEN`** = ค่าเดียวกับ `SC_INTEGRATION_TOKEN` ที่ผู้ใช้ตั้งใน Vercel (ห้ามใส่ใน git/log/แชท) · `WMS_BASE_URL` เป็นค่าคงที่ใน Code.gs
- ฟังก์ชัน public (google.script.run): `createWmsPickSlip({claim_ids, staff, pin})`, `listWmsStaff()`, `syncWmsLinks()` (ปุ่ม "อัปเดตเลขใบจาก WMS": ถาม `/links` แล้วเขียนเฉพาะ wms_pk/wms_slip_id ตามที่ WMS ตอบ — ไม่ต้องยืนยันตัวตนเพราะ WMS คือความจริง แต่จำกัด 1 ครั้ง/30 วิ ด้วย CacheService `wms_sync_at`; GitHub Pages เรียก GET `?action=syncWmsLinks`) · ภายใน: `fetchWmsLinks_` (ทีละ 200 ใช้ร่วมกับ refresh), `wmsFetch_`, `wmsResult_` (ข้อความไทยจาก `message` ของ WMS, `code` เก็บรหัส), `buildPickRequest_` (แยก missing/empty/linked/invalid_qty/blocked · ใส่ `to_no` และ `customer` = ชื่อย่อ `abbr` ต่อ ticket), `pushWmsCustomers_` + `customerItems_` (ทุกรอบ refresh เมื่อ `wms_links` = ok ส่งชื่อย่อลูกค้าของ Ticket ที่มีใบแล้วไป `POST /customers` ให้ WMS แสดงข้าง Ticket รวมใบเก่า), `fillMissingWmsCustomers_` + `customerItemsFromClaims_` (ถาม `GET /customers` ว่า Ticket ไหนในใบยังไม่มีชื่อ เช่นสถานะเปลี่ยนไปแล้วจึงไม่อยู่ใน snapshot → ดึง `service.claims?claim_id=` มาจับคู่ชื่อย่อแล้วส่ง) · meta `wms_customers_updated` (จาก snapshot) และ `wms_customers_missing` ("ถาม · พบเคส · จับคู่ได้ · เปลี่ยน" ไว้ดูว่าติดขั้นไหน), `partsJsonByClaim_`
- คอลัมน์ snapshot: `parts_json` (อะไหล่แบบมีโครงสร้าง) · `wms_pk` · `wms_slip_id` · refresh ทุก 15 นาทีดึงเลขใบจาก `/links` (meta `wms_links` = ok หรือข้อความผิดพลาด; ถ้าดึงไม่สำเร็จจะคงเลข PK เดิม)
- กติกา: qty ต้องเป็นจำนวนเต็ม 1–100000 (ไม่ผ่าน → `invalid_qty` ไม่ POST) · รหัสขึ้นต้น X/x = ค่าใช้จ่าย (เช่น XR300 ค่าซ่อม) ตัดบรรทัดออก เบิกรหัสอื่นตามปกติ · Ticket ที่มีแต่รหัส X → `blocked` ไม่สร้างใบทั้งใบ · ส่ง `tickets[].to_no` (เลข TO, ≤200) ให้ WMS ใช้เป็น "อ้างอิง (เลขใบต้นทาง)" — งานฝั่ง WMS: `design/2026-12-06-wms-to-ref-handoff.md` · ใช้ `LockService` ตัวเดียวกับ refresh · ห้าม log PIN/token
- สัญญา API ฝั่ง WMS: `wms-dc/docs/integration-sc.md` (**session นี้แก้เฉพาะ repo SC** ห้ามแก้โฟลเดอร์ WMS DC)
- สเปก: `design/2026-12-06-sc-wms-pick-slip-design.md` · แผน: `design/plans/2026-12-06-sc-wms-pick-slip.md` (อยู่ใน `design/` ไม่ใช่ `docs/` เพราะ `docs/` คือหน้าเว็บสาธารณะ)
