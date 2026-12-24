// Remi Joker Banting — server mode online
// Menjalankan aturan permainan di server, tiap pemain hanya menerima kartunya sendiri.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8080;
const PUB = path.join(__dirname, 'public');
const GAME_FILE = path.join(PUB, 'index.html');
const TURN_MS = +process.env.TURN_MS || 45000;      // batas waktu giliran pemain manusia
const NEXT_MS = +process.env.NEXT_MS || 25000;
const ARR_MS = +process.env.ARR_MS || 30000;       // waktu menyusun kartu saat lawan tutup      // batas waktu menunggu "putaran berikutnya"
const DEAL_MS = +process.env.DEAL_MS || 9000;       // waktu animasi bagi kartu di layar pemain
const ROOM_IDLE_MS = 10 * 60 * 1000;
const AI_NAMES = ['Dewi', 'Budi', 'Sari', 'Ujang'];

let gameHtml = '', engineSrc = '';
function loadGame() {
  gameHtml = fs.readFileSync(GAME_FILE, 'utf8');
  engineSrc = gameHtml.split('<script>')[1].split('</script>')[0];
}
loadGame();

const HOOK = `
;globalThis.__server=true;
var __EV=[],__onR=null,__dealUntil=0;
render=function(){if(__onR)__onR();};
save=function(){};
{const f=drawCard;drawCard=function(p){const c=f.apply(this,arguments);__EV.push({t:'draw',p});return c;};}
{const f=takeWithPair;takeWithPair=function(p,idx,pair){const n=S.discard.length-idx;const r=f.apply(this,arguments);if(r===true)__EV.push({t:'take',p,idx,n});return r;};}
{const f=discardCard;discardCard=function(p,id,w){const r=f.apply(this,arguments);if(r===true)__EV.splice(__EV.length,0,{t:'disc',p,id});return r;};}
{const f=layMeld;layMeld=function(p,ids,x){const r=f.apply(this,arguments);if(r===true)__EV.push({t:'lay',p});return r;};}
{const f=declareCekih;declareCekih=function(p,ct){f.apply(this,arguments);__EV.push({t:'cekih',p,ct:(S.cekihType||[])[p]||ct});};}
{const f=schedule;schedule=function(){if(Date.now()<__dealUntil){clearTimeout(timer);timer=setTimeout(schedule,__dealUntil-Date.now()+50);return;}f();};}
{const f=newRound;newRound=function(){__dealUntil=Date.now()+(globalThis.__DEALMS||9000);__EV.push({t:'deal'});return f.apply(this,arguments);};}
function __wouldClose(p,id){const P=S.players[p],h=P.hand;if(!h.includes(id))return false;P.hand=h.filter(x=>x!==id);let r=false;try{r=canClose(p);}finally{P.hand=h;}return r;}
function __extend(p,ids){const P=S.players[p],tk=S.taken||[];const mi=S.takeMeld!=null&&P.melds[S.takeMeld]?S.takeMeld:(S.tookNow?P.melds.findIndex(m=>m.ids.includes(S.tookNow.id)):-1);
  if(mi<0||!ids.length||!ids.every(i=>tk.includes(i)))return null;const m=P.melds[mi],ext=m.ids.concat(ids),a2=analyze(ext);
  if(!a2||!a2.types.includes(m.type))return null;if(P.hand.length-ids.length<1)return'Sisakan 1 kartu untuk dibuang.';
  m.ids=arrange(ext,m.type);m.val=m.type==='run'?a2.runVal:a2.setVal;P.hand=P.hand.filter(i=>!ids.includes(i));S.taken=tk.filter(i=>!ids.includes(i));
  log(NAMES[p]+' menyambung '+m.ids.map(nm).join(' ')+'.');__EV.push({t:'lay',p});return true;}
module.exports={get S(){return S},HUM,NAMES,setSET:v=>{SET=v},newGame:c=>newGame(c),newRound:()=>newRound(),
 drawCard:p=>drawCard(p),takeWithPair:(p,i,pr)=>takeWithPair(p,i,pr),discardCard:(p,id,w)=>discardCard(p,id,w),layMeld:(p,ids)=>layMeld(p,ids),
 declareCekih:(p,ct)=>declareCekih(p,ct),cekihReady:(p,n)=>cekihReady(p,n),schedule:()=>schedule(),aiTurn:()=>aiTurn(),aiDiscard:p=>aiDiscard(p),
 firstRound:p=>firstRound(p),finishArrange:()=>finishArrange(),wouldClose:(p,id)=>__wouldClose(p,id),extend:(p,ids)=>__extend(p,ids),stop:()=>clearTimeout(timer),
 setOnR:f=>{__onR=f},takeEv:()=>{const e=__EV;__EV=[];return e;}};
`;

function makeEngine() {
  const m = new Module('remi-room');
  globalThis.__DEALMS = DEAL_MS;
  m._compile(engineSrc + HOOK, 'remi-engine.js');
  return m.exports;
}

/* ---------- ruang ---------- */
const rooms = new Map();
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; if (!rooms.has(c)) return c; }
}
const JOIN_ORDER = [0, 2, 3, 1]; // tuan rumah di kursi 0, teman pertama di seberang

function roomInfo(room, seat) {
  return {
    t: 'room', code: room.code, seat, host: room.host, started: room.started, level: room.level, target: room.target,
    seats: rotate(room.seats.map((s, i) => s ? { name: s.name, av: s.av, human: true, online: !!(s.ws && s.ws.readyState === 1) } : { name: AI_NAMES[i], av: i, human: false, online: true }), seat),
  };
}
function rotate(arr, seat) { const o = []; for (let i = 0; i < 4; i++) o[(i - seat + 4) % 4] = arr[i]; return o; }

const BAD = ['anjing','anjir','bangsat','babi','kontol','memek','ngentot','entot','goblok','goblog','tolol','bego','asu','jancok','jancuk','kampret','bajingan','brengsek','pantek','perek','lonte','pelacur','keparat','tai','taik','idiot','fuck','shit','bitch'];
const BAD_RE = new RegExp('\\b(' + BAD.join('|') + ')(nya|lah|mu|lu|an)?\\b', 'gi');
function filterWords(t) { return t.replace(BAD_RE, w => w[0] + '*'.repeat(Math.max(2, w.length - 1))); }
function send(ws, m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendRoom(room) { room.seats.forEach((s, i) => { if (s) send(s.ws, roomInfo(room, i)); }); }

/* ---------- tampilan per pemain ---------- */
function viewFor(room, seat) {
  const S = room.eng.S, r = i => (i == null || i < 0 ? i : (i - seat + 4) % 4);
  const v = JSON.parse(JSON.stringify(S));
  v.players = rotate(v.players, seat).map((P, vi) => vi === 0 ? P : { ...P, hand: P.hand.map(() => -1) });
  v.scores = rotate(v.scores, seat);
  for (const k of ['cekih', 'cekihType', 'cekihAt']) if (Array.isArray(v[k])) { const a = v[k].slice(); while (a.length < 4) a.push(null); v[k] = rotate(a, seat); }
  for (const k of ['turn', 'starter', 'rondeWinner', 'rondeLoser']) if (typeof v[k] === 'number') v[k] = r(v[k]);
  if (v.over) v.over.winner = r(v.over.winner);
  if (v.tookNow) v.tookNow.by = r(v.tookNow.by);
  v.discard = v.discard.map(d => ({ ...d, by: r(d.by) }));
  if (v.takenFrom) { const o = {}; for (const k in v.takenFrom) o[k] = r(v.takenFrom[k]); v.takenFrom = o; }
  if (v.seen) { const o = {}; for (const k in v.seen) o[r(+k)] = v.seen[k]; v.seen = o; }
  if (v.summary && v.summary.rows) {
    v.summary.rows = rotate(v.summary.rows, seat);
    if (v.summary.info) { v.summary.info.closer = r(v.summary.info.closer); if (v.summary.info.tutupan) v.summary.info.tutupan.by = r(v.summary.info.tutupan.by); }
  }
  if (Array.isArray(v.history)) v.history = v.history.map(h => ({ ...h, tot: h.tot ? rotate(h.tot, seat) : h.tot, scores: h.scores ? rotate(h.scores, seat) : h.scores, resets: h.resets ? rotate(h.resets, seat) : h.resets, closer: h.closer == null ? h.closer : r(h.closer) }));
  v.stock = v.stock.map(() => -1);
  if (!v.revealed) { v.indicator = -1; v.jokerRank = null; }
  if (S.turn !== seat) { v.taken = null; v.takeMeld = null; }
  delete v.tieSafe;
  if (v.pendingClose) v.pendingClose = { info: v.pendingClose.info ? { ...v.pendingClose.info, closer: r(v.pendingClose.info.closer) } : null };
  v.sel = []; v.target = null;
  return v;
}

function broadcast(room) {
  if (room.bcast) return;
  room.bcast = setImmediate(() => {
    room.bcast = null;
    const ev = room.eng.takeEv();
    room.seats.forEach((s, i) => {
      if (!s || !s.ws) return;
      const r = p => (p - i + 4) % 4;
      send(s.ws, { t: 'view', S: viewFor(room, i), ev: ev.map(e => ({ ...e, p: e.p == null ? e.p : r(e.p) })), names: rotate(namesOf(room), i), avs: rotate(avsOf(room), i), ready: rotate(room.ready.slice(), i) });
    });
    armTurnTimer(room);
  });
}
function namesOf(room) { return room.seats.map((s, i) => s ? s.name : AI_NAMES[i]); }
function avsOf(room) { return room.seats.map((s, i) => s ? s.av : i); }

function syncHumans(room) {
  const eng = room.eng; if (!eng) return;
  room.seats.forEach((s, i) => { eng.HUM[i] = !!(s && s.ws && s.ws.readyState === 1); });
  namesOf(room).forEach((n, i) => { eng.NAMES[i] = n; });
}

function armTurnTimer(room) {
  clearTimeout(room.turnT);
  const S = room.eng && room.eng.S; if (!S || !room.started) return;
  if ((S.phase === 'roundEnd') && !room.nextT) room.nextT = setTimeout(() => startNext(room), NEXT_MS);
  if (S.phase === 'arrange' && !room.arrT) { room.hit = [false, false, false, false]; room.arrT = setTimeout(() => finishArr(room), ARR_MS); }
  if (S.phase !== 'draw' && S.phase !== 'play') return;
  if (!room.eng.HUM[S.turn]) return;
  const key = S.turn + '|' + S.phase + '|' + S.stock.length + '|' + S.discard.length;
  if (room.turnKey === key && room.turnAt) { room.turnT = setTimeout(() => autoMove(room, key), Math.max(500, room.turnAt + TURN_MS - Date.now())); return; }
  room.turnKey = key; room.turnAt = Date.now();
  room.turnT = setTimeout(() => autoMove(room, key), TURN_MS);
}
function autoMove(room, key) {
  const S = room.eng.S;
  if (room.turnKey !== key) return;
  const p = S.turn;
  if (S.phase === 'draw') room.eng.aiTurn();
  else if (S.phase === 'play') room.eng.aiDiscard(p);
  broadcast(room);
}
function finishArr(room) {
  clearTimeout(room.arrT); room.arrT = null; room.hit = [false, false, false, false];
  if (room.eng.S.phase === 'arrange') { room.eng.finishArrange(); broadcast(room); }
}
function startNext(room) {
  clearTimeout(room.nextT); room.nextT = null;
  const S = room.eng.S; room.ready = [false, false, false, false];
  if (S.phase === 'gameOver') room.eng.newGame(true);
  else if (S.phase === 'roundEnd') room.eng.newRound();
  broadcast(room);
}

function startGame(room) {
  room.eng = makeEngine();
  room.eng.setSET({ av: [0, 1, 2, 3], level: room.level, speed: process.env.SPEED || room.speed || 'normal', sound: false, target: room.target });
  room.eng.setOnR(() => broadcast(room));
  syncHumans(room);
  room.started = true; room.ready = [false, false, false, false];
  room.eng.newGame();
  sendRoom(room); broadcast(room);
}

/* ---------- aksi pemain ---------- */
function handle(ws, m) {
  if (m.t === 'create') {
    const code = newCode(), token = crypto.randomBytes(12).toString('hex');
    const room = { code, host: 0, seats: [null, null, null, null], started: false, level: LEVELS.includes(m.level) ? m.level : 'hard', target: [300, 500, 700].includes(+m.target) ? +m.target : 700, ready: [false, false, false, false], touched: Date.now(), speed: ['pelan', 'normal', 'cepat'].includes(m.speed) ? m.speed : 'normal' };
    room.seats[0] = { name: clean(m.name), av: (m.av | 0) % 6, ws, token };
    rooms.set(code, room); ws.room = room; ws.seat = 0;
    send(ws, { t: 'token', code, token, seat: 0 });
    return sendRoom(room);
  }
  if (m.t === 'join') {
    const room = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!room) return send(ws, { t: 'err', msg: 'Kode meja tidak ditemukan.' });
    if (room.started) return send(ws, { t: 'err', msg: 'Permainan di meja ini sudah dimulai.' });
    const seat = JOIN_ORDER.find(i => !room.seats[i]);
    if (seat == null) return send(ws, { t: 'err', msg: 'Meja sudah penuh.' });
    const token = crypto.randomBytes(12).toString('hex');
    room.seats[seat] = { name: clean(m.name), av: (m.av | 0) % 6, ws, token };
    ws.room = room; ws.seat = seat; room.touched = Date.now();
    send(ws, { t: 'token', code: room.code, token, seat });
    return sendRoom(room);
  }
  if (m.t === 'rejoin') {
    const room = rooms.get(String(m.code || '').toUpperCase());
    const seat = room ? room.seats.findIndex(s => s && s.token === m.token) : -1;
    if (seat < 0) return send(ws, { t: 'gone' });
    const s = room.seats[seat]; if (s.ws && s.ws !== ws) { try { s.ws.close(); } catch (e) {} }
    s.ws = ws; ws.room = room; ws.seat = seat; room.touched = Date.now();
    send(ws, { t: 'token', code: room.code, token: s.token, seat });
    send(ws, { t: 'chatlog', list: (room.chat || []).map(c => ({ from: (c.seat - seat + 4) % 4, name: c.name, text: c.text, ts: c.ts })) });
    syncHumans(room); sendRoom(room);
    if (room.started) { broadcast(room); room.eng.schedule(); }
    return;
  }
  const room = ws.room, seat = ws.seat;
  if (!room) return;
  room.touched = Date.now();
  if (m.t === 'leave') {
    room.seats[seat] = null; ws.room = null;
    if (room.seats.every(s => !s)) return closeRoom(room);
    if (seat === room.host) room.host = room.seats.findIndex(s => s);
    syncHumans(room); sendRoom(room);
    if (room.started) { room.eng.schedule(); broadcast(room); }
    return;
  }
  if (m.t === 'chat') {
    const s = room.seats[seat], now = Date.now(); if (!s) return;
    if (s.lastChat && now - s.lastChat < 700) return; s.lastChat = now;
    let text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 100); if (!text) return;
    text = filterWords(text);
    room.chat = (room.chat || []).concat({ seat, name: s.name, text, ts: now }).slice(-30);
    room.seats.forEach((x, i) => { if (x) send(x.ws, { t: 'chat', from: (seat - i + 4) % 4, name: s.name, text, ts: now }); });
    return;
  }
  if (m.t === 'start') {
    if (seat !== room.host || room.started) return;
    return startGame(room);
  }
  if (!room.started) return;
  if (m.t === 'restart') { if (seat !== room.host) return; clearTimeout(room.nextT); room.nextT = null; clearTimeout(room.arrT); room.arrT = null; room.ready = [false, false, false, false]; room.eng.stop(); room.eng.newGame(); return broadcast(room); }
  const E = room.eng, S = E.S, my = S.turn === seat;
  const fail = msg => { send(ws, { t: 'err', msg }); broadcast(room); };
  switch (m.t) {
    case 'order': {
      const h = S.players[seat].hand, n = Array.isArray(m.hand) ? m.hand.map(x => x | 0) : [];
      if (n.length === h.length && n.every(x => h.includes(x)) && new Set(n).size === n.length) { S.players[seat].hand = n; }
      return; // tidak perlu disiarkan
    }
    case 'draw':
      if (!my || S.phase !== 'draw') return fail('Bukan giliran Anda mengambil kartu.');
      E.drawCard(seat); break;
    case 'take': {
      if (!my || S.phase !== 'draw') return fail('Bukan giliran Anda mengambil kartu.');
      if (E.firstRound(seat)) return fail('Giliran pertama hanya boleh ambil dari tumpukan.');
      const r = E.takeWithPair(seat, m.idx | 0, (m.pair || []).map(x => x | 0));
      if (r !== true) { broadcast(room); return fail(r); }
      if (Array.isArray(m.extra) && m.extra.length && E.S.phase === 'play') { const ex = m.extra.map(x => x | 0).filter(i => E.S.players[seat].hand.includes(i)); if (ex.length >= 3) { const r2 = E.layMeld(seat, ex); if (r2 !== true) fail(r2); } }
      break;
    }
    case 'lay': {
      if (!my || S.phase !== 'play') return fail('Bukan giliran Anda.');
      const ids = (m.ids || []).map(x => x | 0);
      const ex = E.extend(seat, ids);
      if (ex === true) break;
      if (typeof ex === 'string') return fail(ex);
      const r = E.layMeld(seat, ids); if (r !== true) return fail(r);
      break;
    }
    case 'disc': {
      if (!my || S.phase !== 'play') return fail('Bukan giliran Anda membuang.');
      const id = m.id | 0;
      if (m.close && !E.wouldClose(seat, id)) return fail('Belum bisa tutup dengan kartu itu.');
      const r = E.discardCard(seat, id, !!m.close); if (r !== true) return fail(r);
      break;
    }
    case 'cekih': {
      if ((my && S.phase === 'play') || S.phase === 'roundEnd' || S.phase === 'gameOver' || !S.players[seat].firstDone || !S.cekih || S.cekih[seat]) return;
      const ct = E.cekihReady(seat, 1);
      if (!ct) return fail('Belum bisa cekih: masih butuh lebih dari satu kartu untuk tutup.');
      const own = [...S.discard].reverse().find(d => d.by === seat), fast = S.turn === (seat + 3) % 4 && S.discard.length && S.discard[S.discard.length - 1].by === seat;
      E.declareCekih(seat, ct); if (fast && own && own.q != null) S.cekihAt[seat] = own.q;
      break;
    }
    case 'hitung': {
      if (S.phase !== 'arrange') return;
      room.hit = room.hit || [false, false, false, false]; room.hit[seat] = true;
      const need = ((S.pendingClose && S.pendingClose.need) || []).filter(q => room.seats[q] && room.seats[q].ws && room.seats[q].ws.readyState === 1);
      if (need.every(q => room.hit[q])) return finishArr(room);
      return;
    }
    case 'next': {
      if (S.phase !== 'roundEnd' && S.phase !== 'gameOver') return;
      room.ready[seat] = true;
      const waiting = room.seats.some((s, i) => s && s.ws && s.ws.readyState === 1 && !room.ready[i]);
      if (!waiting) return startNext(room);
      break;
    }
    default: return;
  }
  broadcast(room);
}
const LEVELS = ['easy', 'medium', 'hard', 'vhard', 'legend'];
function clean(n) { return String(n || 'Pemain').replace(/[<>&"']/g, '').trim().slice(0, 12) || 'Pemain'; }
function closeRoom(room) { if (room.eng) room.eng.stop(); clearTimeout(room.turnT); clearTimeout(room.nextT); clearTimeout(room.arrT); rooms.delete(room.code); }

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const anyOn = room.seats.some(s => s && s.ws && s.ws.readyState === 1);
    if (!anyOn && now - room.touched > ROOM_IDLE_MS) closeRoom(room);
  }
}, 60000);

/* ---------- http + websocket ---------- */
const GZ = new Map();
function sendHtml(req, res, html, extra) {
  const h = Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding' }, extra);
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    let z = GZ.get(html); if (!z) { GZ.clear(); z = require('zlib').gzipSync(html, { level: 9 }); GZ.set(html, z); }
    h['Content-Encoding'] = 'gzip'; res.writeHead(200, h); return res.end(z);
  }
  res.writeHead(200, h); return res.end(html);
}
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/' || u === '/index.html') {
    const html = gameHtml.replace('<script>', '<script>window.REMI_ONLINE=true;</script><script>');
    return sendHtml(req, res, html, {});
  }
  if (u === '/app.html') {
    return sendHtml(req, res, gameHtml, { 'Access-Control-Allow-Origin': '*' });
  }
  if (u === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.size })); }
  const f = path.join(PUB, path.normalize(u).replace(/^(\.\.[\/\\])+/, ''));
  if (f.startsWith(PUB) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end('Tidak ditemukan');
});
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  ws.on('message', d => { let m; try { m = JSON.parse(d); } catch (e) { return; } try { handle(ws, m); } catch (e) { console.error('handle', e); send(ws, { t: 'err', msg: 'Terjadi kesalahan di server.' }); } });
  ws.on('close', () => { const room = ws.room; if (!room) return; syncHumans(room); sendRoom(room); if (room.started) { room.eng.schedule(); broadcast(room); } });
});
fs.watch(GAME_FILE, () => { try { loadGame(); console.log('index.html dimuat ulang'); } catch (e) {} });
server.listen(PORT, () => console.log(`Remi Joker Banting online di port ${PORT}`));
