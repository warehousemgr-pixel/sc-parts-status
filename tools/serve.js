// ทดสอบในเครื่อง:  node tools/serve.js
//   http://localhost:8080/          → เปิด docs/ แบบเดียวกับ GitHub Pages
//   http://localhost:8081/exec      → API จำลองของ Apps Script (GET ?action=getData | getTicketHistory&id= | listWmsStaff | syncWmsLinks · POST createWmsPickSlip)
// ใช้ข้อมูลสมมติจาก docs/demo-data.js เท่านั้น
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const docs = path.join(__dirname, '..', 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };

http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(docs, p.endsWith('/') ? p + 'index.html' : p);
  if (!file.startsWith(docs) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(8080, () => console.log('docs  → http://localhost:8080/'));

const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(docs, 'demo-data.js'), 'utf8'), sandbox);
const W = sandbox.window;

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(body));
  };
  if (u.pathname !== '/exec') return send(404, { error: 'not found' });
  if (req.method === 'POST') {   // เลียนแบบ doPost: {action:'createWmsPickSlip', claim_ids, staff, pin}
    let text = '';
    req.on('data', (c) => { text += c; });
    req.on('end', () => {
      let b;
      try { b = JSON.parse(text); } catch (e) { return send(200, { ok: false, error: 'คำขอไม่ถูกต้อง' }); }
      if (!b || b.action !== 'createWmsPickSlip') return send(200, { ok: false, error: 'ไม่รู้จัก action' });
      const r = W.__MOCK_WMS__.create(b);
      if (r && r.ok) (b.claim_ids || []).forEach((id) => {
        const row = W.__MOCK_DATA__.rows.find((x) => String(x.claim_id) === String(id));
        if (row) { row.wms_pk = r.doc_no; row.wms_slip_id = r.id; }
      });
      send(200, r);
    });
    return;
  }
  const action = u.searchParams.get('action');
  if (action === 'listWmsStaff') return send(200, W.__MOCK_WMS__.staff());
  if (action === 'syncWmsLinks') {   // จำลอง: ใบ mock-slip-* ถือว่ายกเลิกแล้ว → ปลด
    let released = 0;
    W.__MOCK_DATA__.rows.forEach((r) => { if (/^mock-slip-/.test(String(r.wms_slip_id))) { r.wms_pk = ''; r.wms_slip_id = ''; released++; } });
    return send(200, { ok: true, released, added: 0 });
  }
  if (action === 'getData') return send(200, W.__MOCK_DATA__);
  if (action === 'getTicketHistory') {
    const id = u.searchParams.get('id');
    if (!W.__MOCK_DATA__.rows.some((r) => String(r.claim_id) === id)) return send(200, { error: 'ไม่พบ ticket ' + id + ' ในรายการปัจจุบัน' });
    return send(200, W.__MOCK_HISTORY__(id));
  }
  send(200, { error: 'ไม่รู้จัก action: ' + action });
}).listen(8081, () => console.log('API   → http://localhost:8081/exec'));
