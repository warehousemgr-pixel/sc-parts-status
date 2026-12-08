# สเปก: ติ๊ก Ticket ในหน้า SC → สร้างใบเบิก PK ใน WMS DC (ฝั่ง SC)

สถานะ: อนุมัติแล้ว 2026-12-06 · ฝั่ง WMS ทำใน repo `wms-dc` (สัญญาเต็มจะอยู่ที่ `wms-dc/docs/integration-sc.md`)

## ทำไม
ทีมคลังต้องเอารายการอะไหล่ของ Ticket สถานะ "ส่งเบิกอะไหล่แล้ว" ไป pivot แล้วคีย์ใบเบิกใน WMS DC เอง
เป้าหมาย: ติ๊ก Ticket ในหน้า SC แล้วกดสร้างใบเบิก PK ได้เลย และหน้า SC แสดงเลข PK ของ Ticket ที่สร้างแล้ว

## สิ่งที่ผู้ใช้ตัดสินแล้ว
- ปุ่มอยู่ในระบบ SC · หลาย Ticket รวมเป็น 1 ใบ รหัสซ้ำบวกจำนวนรวม (WMS เป็นคนรวม)
- `good_code` ของ EM = รหัสสินค้า WMS
- ผู้สร้างยืนยันตัวด้วยชื่อ + PIN ของ WMS (PIN 4–6 หลัก)
- รหัสไม่พบหรือรหัสว่าง: ไม่สร้างใบ แจ้งว่า Ticket ไหนมีรหัสอะไรที่ไม่พบ
- หน้า SC แสดงเลข PK

## ไม่ทำ (non-goals)
- ~~ไม่สร้างใบจากหน้า GitHub Pages~~ — **เปลี่ยนแล้ว 2026-12-06:** ผู้ใช้ขอให้ GitHub Pages ติ๊กได้ (แบบ A) → เพิ่ม `doPost` (body text/plain JSON) + GET `?action=listWmsStaff` · token ยังอยู่ฝั่ง Apps Script · ความปลอดภัยเท่าเดิมเพราะหน้า Apps Script ก็ Deploy เป็น Anyone อยู่แล้ว การยืนยันตัวตนคือชื่อ + PIN ของ WMS · PIN ห้ามอยู่ใน URL
- ไม่ยกเลิก/แก้ใบจากหน้า SC — ทำใน WMS
- ไม่แก้ปัญหาเดิมที่ฟังก์ชันดูแลระบบ (`refreshSnapshot`, `probeTO`…) ถูกเรียกผ่าน google.script.run ได้ (แยกงาน)

## Anti-goals (ถือว่าล้มเหลวแม้ใช้งานได้)
- PIN หรือ token หลุดไปใน log, หน้าเว็บ, ชีต หรือ response ของ `getData`
- สร้างใบจากรายการอะไหล่ที่ browser ส่งมา (ต้องอ่านจากชีต snapshot ฝั่ง server เท่านั้น)
- dashboard ใช้ไม่ได้เพราะ WMS ล่ม (การดึงเลข PK ล้มเหลวต้องไม่ทำให้ refresh พัง)

## การไหลของข้อมูล
```
Index.html (Apps Script เท่านั้น)  ติ๊ก Ticket → [สร้างใบเบิก WMS (n)] → เลือกชื่อ + PIN
   │ google.script.run.createWmsPickSlip({ claim_ids, staff, pin })
Code.gs  ล็อกร่วมกับ refresh → อ่าน parts_json จากชีต snapshot → POST WMS (Bearer WMS_TOKEN)
   │ สำเร็จ: เขียน wms_pk / wms_slip_id ลงแถวทันที
refreshSnapshot ทุก 15 นาที → GET /links → เติม wms_pk / wms_slip_id ใหม่ทั้งหมด
```

## สัญญากับ WMS (ตามแผนที่ตกลง — ถ้า integration-sc.md ต่าง ให้แก้ที่ `wmsResult_`/`linksByTicket_` ที่เดียว)
ฐาน: `https://wms-dc.vercel.app` · ทุก request: `Authorization: Bearer <WMS_TOKEN>`
| | request | response |
|---|---|---|
| `GET /api/integrations/sc/staff` | — | รายชื่อพนักงาน active ที่มี PIN (รับได้ทั้ง `["ชื่อ"]`, `[{name}]`, `{staff:[...]}`) |
| `POST /api/integrations/sc/pick-slips` | `{ staff, pin, tickets:[{ ticket_id, lines:[{code, qty}] }] }` (≤200 Ticket / ≤2000 บรรทัด) | `{ok:true, id, doc_no}` หรือ `{ok:false, error, unknown:[{ticket_id, code}], duplicates:[{ticket_id, doc_no}]}` |
| `GET /api/integrations/sc/links?ids=1,2` | — | `[{ticket_id, slip_id, doc_no, status}]` (รับ `{links:[...]}` ด้วย) · ข้าม status `cancelled` |
token ผิด → 401 · env ไม่ตั้ง → 503 · ลิงก์ไปใบ: `https://wms-dc.vercel.app/picks/<slip_id>`

## เพิ่ม 2026-12-06 (ผู้ใช้อนุมัติ)
- รหัสขึ้นต้น X/x = ค่าใช้จ่าย (เช่น XR300 ค่าซ่อม): **ตัดบรรทัดนั้นออก** เบิกรหัสอื่นของ Ticket ตามปกติ (แก้ 2026-12-08 — เดิมกันทั้งใบ ทำให้ Ticket ที่มีค่าซ่อมเบิกไม่ได้) · Ticket ที่มีแต่รหัส X → `blocked` ไม่สร้างใบทั้งใบ · qty ของบรรทัด X ไม่ถูกตรวจ
- ส่ง `tickets[].to_no` (เลข TO จากคอลัมน์ `to_no`, trim, ≤200, ว่าง = ไม่ส่ง) · WMS ตั้ง "อ้างอิง (เลขใบต้นทาง)" = เลข TO อย่างเดียว · ไม่มี TO ยังสร้างได้ · งานฝั่ง WMS: `2026-12-06-wms-to-ref-handoff.md`

## เพิ่ม 2026-12-08 (ผู้ใช้เลือกแบบ A)
- ปัญหา: ยกเลิกใบใน WMS แล้ว Ticket ยังติ๊กไม่ได้จนกว่า refresh 15 นาที (เลข PK ค้างในชีต)
- ปุ่ม "อัปเดตเลขใบจาก WMS" → `syncWmsLinks()` ถาม `/links` ของทุก Ticket ในชีต แล้วเขียนเฉพาะ wms_pk/wms_slip_id ที่ต่างจาก WMS (ล้างใบที่ยกเลิก เติมใบที่สร้างจากที่อื่น)
- เปิดให้ทุกคนกด (ไม่ต้อง PIN) เพราะผลลัพธ์มาจาก WMS เท่านั้น คนกดปลดใบที่ยังใช้งานไม่ได้ · จำกัด 1 ครั้ง/30 วิ · ล็อกร่วมกับ refresh · WMS ล่ม = ไม่แตะชีต
- ทางเลือกที่ไม่เลือก: B ทำทุกครั้งที่กด "โหลดใหม่" (หน้าช้า/ผูกกับ WMS) · C refresh ทุก 5 นาที (ยังต้องรอ, เรียก EM ถี่ขึ้น)

## ข้อเพิ่มจากการรีวิว (ตกลงแล้ว)
1. `createWmsPickSlip` ตรวจ input เข้ม: claim_id เป็นตัวเลข ไม่ซ้ำ ≤200 และต้องอยู่ใน snapshot · staff ≤100 ตัวอักษร · PIN `^\d{4,6}$` · ห้าม log PIN
2. PIN ผิดซ้ำล็อกบัญชีพนักงานได้ (ตัวนับเดียวกับหน้าเข้าระบบ WMS) — ยอมรับ แสดงข้อความ WMS ตามที่ได้
3. `createWmsPickSlip` ใช้ `LockService.getScriptLock()` ตัวเดียวกับ refresh (รอได้ไม่เกิน 30 วิ)
4. `wms_pk` ออกทาง `getData` จึงเห็นบน GitHub Pages ด้วย — ยอมรับ (ไม่ใช่ข้อมูลลูกค้า)
5. ลิงก์ไปใบเมื่อยังไม่ล็อกอิน WMS จะไปหน้าแรกหลังเข้าระบบ — ยอมรับในรอบนี้

## ตั้งค่า
Script Property ใหม่ `WMS_TOKEN` (ผู้ใช้ตั้งเอง ค่าเดียวกับ `SC_INTEGRATION_TOKEN` ใน Vercel) · ไม่ตั้ง = ปุ่มสร้างแจ้ง "ยังไม่ได้ตั้ง WMS_TOKEN" และ refresh ข้ามการดึงเลข PK

## ทางเลือกที่พิจารณา
- A ลิงก์เปิดฟอร์ม WMS พร้อมข้อมูล — ไม่ต้องมี API แต่ผู้ใช้เลือกให้กดจบในหน้า SC และต้องเห็นเลข PK กลับมา
- B ให้ WMS ดึงรายการจาก SC — เลือกใน WMS ไม่ใช่หน้า SC
- **C (เลือก)** API ใน WMS + ยืนยันชื่อ/PIN ทุกครั้ง + token อยู่ฝั่ง server — กดจบในหน้า SC และได้เลข PK กลับ
