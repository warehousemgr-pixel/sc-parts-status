# สถานะส่งเบิก SC

Dashboard เคสจาก EMTogether แยกเป็น 3 แท็บตามสถานะปัจจุบัน: **3. ส่งเบิกอะไหล่แล้ว** · **3.1 ไม่มีอะไหล่** · **3.3 รอพ่นสี** (รวมสถานะ 3.4 รอพ่นสี)
แต่ละแท็บแยกตามประเภท (เคลม / ซ่อม / ส่งอะไหล่) ลูกค้า จังหวัด และเซลล์
พร้อมกราฟอายุเคสและหน้ารายละเอียดเคส (อะไหล่ที่ขอเบิก + ประวัติสถานะ)

สร้างใบเบิก (PK) ใน WMS DC ได้จากแท็บ 3 เท่านั้น (แท็บ 3.1 / 3.3 ดูอย่างเดียว): ติ๊ก Ticket → ใส่ชื่อ + PIN → ได้ใบเดียวสำหรับทุก Ticket และแสดงเลข PK ในรายการ (ตั้งค่าตาม `ติดตั้ง.md` หัวข้อ "เชื่อม WMS DC")

หน้าเว็บ: https://warehousemgr-pixel.github.io/sc-parts-status/

## โครงสร้าง

| โฟลเดอร์ | ใช้ทำอะไร |
|---|---|
| `docs/` | หน้าเว็บบน GitHub Pages (`index.html`, `config.js`, `demo-data.js`, `logo.png`) |
| `apps-script/` | โค้ด Google Apps Script: ดึง API Data Center EM ทุก 15 นาที → Google Sheet → ส่ง JSON ให้หน้าเว็บ |
| `tools/` | `test_logic.js` (ทดสอบ), `build.js` (สร้าง `docs/` จาก `apps-script/Index.html`), `serve.js` (ทดสอบในเครื่อง) |

## เชื่อมข้อมูลจริง

ตอนนี้หน้าเว็บแสดง **ข้อมูลตัวอย่าง** จนกว่าจะใส่ URL ของ Apps Script

1. ติดตั้ง Apps Script ตาม `ติดตั้ง.md`
2. Deploy → Web app → Execute as: **Me**, Who has access: **Anyone** → คัดลอก URL ที่ลงท้าย `/exec`
3. แก้ `docs/config.js` เป็น `window.EM_API_URL = 'https://script.google.com/macros/s/.../exec';` แล้ว commit/push
   (แก้บนเว็บ GitHub ได้: เปิดไฟล์ → ✏️ → Commit changes) หน้าเว็บจะอัปเดตภายในไม่กี่นาที

> เมื่อ Deploy เป็น Anyone ใครมีลิงก์ก็เห็นรายการเคส (ชื่อสาขา เลข ticket อะไหล่ ชื่อเซลล์) — ไม่มีชื่อ เบอร์ หรือ LINE ของลูกค้า
> ไฟล์รายชื่อลูกค้า (.xlsx) และ JSON key ไม่อยู่ใน repo นี้

## พัฒนา

```
node tools/test_logic.js   # ทดสอบตรรกะ
node tools/build.js        # สร้าง docs/ ใหม่หลังแก้ apps-script/Index.html
node tools/serve.js        # http://localhost:8080 (หน้าเว็บ) + http://localhost:8081/exec (API จำลอง)
```
