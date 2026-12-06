# CLAUDE.md — สถานะส่งเบิก SC

Dashboard เคส EMTogether ที่สถานะปัจจุบันคือ **"3. ส่งเบิกอะไหล่แล้ว"** (เคลม / ซ่อม / ส่งอะไหล่) สำหรับทีมคลัง/SC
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
       └─ ?action=getData | getTicketHistory&id= → JSON  ← docs/index.html บน GitHub Pages (fetch EM_API_URL)
```
- **ไม่มี backend อื่น** — Apps Script คือ server ตัวเดียว · ไม่มี npm/package.json ใช้ Node ล้วนแค่ทดสอบ/สร้างไฟล์
- ตาราง API ที่ใช้: `service.claims` (กรอง `current_status`), `service.claim_parts`, `service.status_list`, `service.claim_status_history`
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
- `api()` ฝั่ง GitHub Pages ตอนนี้ใช้ **GET** + `&id=` เท่านั้น
- ความเป็นส่วนตัว: ข้อมูลที่ส่งออกหน้าเว็บต้องไม่มีชื่อ/เบอร์/LINE ลูกค้า · ข้อความดีลเลอร์ผ่าน `maskContact_` · ไม่ส่ง `comment` ของประวัติ
- Web App Deploy เป็น **Anyone** (เพื่อ GitHub Pages) → endpoint ใดที่ **เขียน/สร้างข้อมูล** ต้องมีการยืนยันตัวตน ห้ามเปิดโล่ง

## Deploy
แก้ Code.gs/Index.html → วางใน Apps Script editor → Deploy → Manage deployments → ✏️ → **New version** (URL เดิม)
แล้ว `node tools/build.js` → commit/push → GitHub Pages อัปเดตเอง

## งานที่กำลังออกแบบ
- **เชื่อม WMS DC** (อนุมัติแล้ว 2026-12-06): ติ๊ก Ticket → ใส่ชื่อ + PIN ของ WMS → Apps Script POST ไป API ของ WMS DC
  (wms-dc.vercel.app, Next.js + Supabase, repo แยกที่ `Desktop\WMS DC\wms-dc`) → ได้ใบ PK แล้วแสดงเลข PK ในหน้า SC
  - สเปก: `design/2026-12-06-sc-wms-pick-slip-design.md` · แผนงาน: `design/plans/2026-12-06-sc-wms-pick-slip.md`
  - สัญญา API ฝั่ง WMS: `wms-dc/docs/integration-sc.md` (ทำโดย session ของ WMS) — **session นี้แก้เฉพาะ repo SC**
  - เอกสารออกแบบอยู่ใน `design/` ไม่ใช่ `docs/` เพราะ `docs/` คือหน้าเว็บสาธารณะ
