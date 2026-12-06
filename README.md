# สถานะส่งเบิกอะไหล่ SC

Dashboard เคสที่สถานะปัจจุบันคือ **"ส่งเบิกอะไหล่แล้ว"** จาก EMTogether แยกตามประเภท (เคลม / ซ่อม / ส่งอะไหล่) ลูกค้า จังหวัด และเซลล์
พร้อมกราฟอายุเคสและหน้ารายละเอียดเคส (อะไหล่ที่ขอเบิก + ประวัติสถานะ)

หน้าเว็บ: https://warehousemgr-pixel.github.io/sc-parts-status/

## โครงสร้าง

| โฟลเดอร์ | ใช้ทำอะไร |
|---|---|
| `docs/` | หน้าเว็บบน GitHub Pages (`index.html`, `config.js`, `demo-data.js`, `logo.png`) |
| `apps-script/` | โค้ด Google Apps Script: ดึง API Data Center EM ทุกชั่วโมง → Google Sheet → ส่ง JSON ให้หน้าเว็บ |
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
