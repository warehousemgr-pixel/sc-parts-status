# ส่งต่อให้ session WMS DC: เลข TO ในช่อง "อ้างอิง (เลขใบต้นทาง)" + รหัส X

วันที่ 2026-12-06 · จาก repo SC (`sc-parts-status`) · ไฟล์นี้ให้ผู้ใช้คัดลอกไปให้ session ที่ดูแล `wms-dc`
(session SC ไม่แก้โฟลเดอร์ WMS DC)

## ผู้ใช้ต้องการ
1. ใบเบิก PK ที่สร้างจาก SC ต้องเห็นทั้ง **เลข Ticket** และ **เลข TO**
2. ช่อง "อ้างอิง (เลขใบต้นทาง)" (`pick_slips.ref_text`) = **เลข TO อย่างเดียว** เช่น `TO00002642, TO00002650` (ไม่ต้องจับคู่กับ Ticket)
3. Ticket ที่ไม่มีเลข TO ยังสร้างใบได้
4. อะไหล่รหัสขึ้นต้น **X หรือ x** ห้ามเบิก — ถ้ามีในคำขอ ไม่สร้างใบทั้งใบ

## SC เปลี่ยนอะไรแล้ว (deploy ก่อน WMS ได้ — zod `z.object` ทิ้งช่องที่ไม่รู้จัก)
`POST /api/integrations/sc/pick-slips` แต่ละ ticket มีช่องใหม่ (ไม่บังคับ):
```json
{ "ticket_id": "11811", "to_no": "TO00002642", "lines": [{ "code": "EC211018", "qty": 2 }] }
```
- `to_no`: string ≤ 200 ตัวอักษร · อาจเป็นหลายเลขคั่น `, ` (`"TO00002642, TO00002650"`) · ไม่มีเลข TO = ไม่ส่งช่องนี้
- SC กันรหัส X ก่อนส่งแล้ว (ไม่ POST เลย แจ้งผู้ใช้ว่า Ticket ไหนติดรหัสอะไร)

## ขอให้ WMS ทำ
1. `lib/integrations/sc.ts` `createSchema` ต่อ ticket: `to_no: z.string().max(200).optional()`
2. `ref` (บรรทัด `const ref = \`SC: ${ids.join(", ")}\``):
   - รวมเลข TO ทุก ticket: แยกด้วย `,` → trim → ตัดค่าว่าง → ไม่ซ้ำ → ตามลำดับ ticket → คั่น `", "` → `.slice(0, 2000)`
   - ถ้าไม่มีเลข TO เลย → ใช้แบบเดิม `SC: <tickets>`
3. แสดง **ทั้งสองบรรทัด** (ตอนนี้ใช้ `? :` ทำให้มี Ticket แล้ว ref_text ไม่ขึ้น):
   - `components/picks/slip-view.tsx:106` → "จาก SC: Ticket …" และ "อ้างอิง …"
   - `app/print/picks/[id]/page.tsx:35` → เช่นเดียวกัน
   - ระวังกรณีใบไม่มี TO (ref_text = `SC: …`) อย่าแสดงเลข Ticket ซ้ำสองบรรทัด
4. (แนะนำ ให้ WMS ตัดสิน) กันรหัสขึ้นต้น X ฝั่ง WMS ด้วยเป็นชั้นที่สอง — เช่น 422 `error: "BLOCKED_CODES"`, `message` ภาษาไทย, `unknown: [{ticket_id, code}]`
   SC แสดง `message` ของ WMS และตาราง `unknown` ได้อยู่แล้ว ไม่ต้องแก้ SC
5. อัปเดต `docs/integration-sc.md` (ช่อง `to_no`, รูปแบบ ref) และ `tests/sc-integration.test.ts:90` (ตอนนี้คาด `SC: 11811, 11812`) + เทสต์ใหม่: มี TO / หลาย TO ซ้ำกัน / ไม่มี TO

## ที่ได้เพิ่มเองเมื่อ ref_text = เลข TO
- หน้า `/picks` ค้นด้วยเลข TO ได้ (ค้นจาก `ref_text` อยู่แล้ว)
- ไฟล์ export ใบค้าง คอลัมน์ "อ้างอิง" = เลข TO

## ใบเก่า
ไม่ย้อนแก้ ใบที่สร้างแล้วยังเป็น `SC: …`
