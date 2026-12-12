/* SVCT-Portal common backend — students, office staff, master admin
   Storage:
     - Upstash Redis (REST) when UPSTASH_REDIS_REST_URL/TOKEN env vars are set
       → used on Vercel serverless (persistent, shared across instances)
     - local db.json otherwise → used for LAN / local development */
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 4000;
const DB_FILE = path.join(__dirname, 'db.json');
const MEDIA_DIR = path.join(__dirname, 'uploads');
const app = express();

const KV_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_URL || '';
const KV_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_TOKEN || '';
const REMOTE = Boolean(KV_URL && KV_TOKEN);
const DB_KEY = 'svct-db';
const HOURS_24_MS = 24 * 60 * 60 * 1000;
const HOURS_48_MS = 48 * 60 * 60 * 1000;
const MEDIA_TTL_SEC = 48 * 60 * 60;
const MEDIA_CHUNK_BYTES = 256 * 1024;
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

/* ---------------------------------------------------------------- seed */

function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

const FIXED_PINS = {
  '412626148039': '3847',
  '412626106032': '4151',
  '412626148052': '1855',
  '412626148055': '1088',
  '412626106001': '5539',
  '412626104053': '9746',
};

const DRIVE_FOLDER_ID = '1JyML5ZFxYqMjOJk1ih2WAxJtfZXfxEuH';
const DRIVE_PHOTOS = {
  '412626148039': 'https://lh3.googleusercontent.com/d/1nSIHkYNusEiOkp89vlXi27qE3cIJ4Ems',
  '412626106001': 'https://lh3.googleusercontent.com/d/1J3c8ryBeCP-v1A7D3T5d9_J-7Fdp-Bzt',
  '412626104053': 'https://lh3.googleusercontent.com/d/1tMdPGunJnOd9b4RGpUI1c4L51VmsWp56',
};

function fmt12(hhmm) {
  const [hStr, mStr] = String(hhmm || '').split(':');
  const h = Number(hStr);
  if (!Number.isFinite(h)) return String(hhmm || '');
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${(mStr || '00').padStart(2, '0')} ${period}`;
}

function seed() {
  const students = [
    ['412626148039', 'Praveen S', 'Artificial Intelligence & Machine Learning', '1st Year', 'day_scholar', '22/11/2008', { phone: '8122699623', roomNumber: 'F-105', parentName: 'Seenu S', parentPhone: '9677875662', mentorName: 'Tamilselven', native: 'Eyyakunam, Villupuram', payment: { status: 'pending', note: '₹50 breakfast payment pending' } }],
    ['412626106032', 'Suresh M', 'Electronics & Communication', '1st Year', 'hostel', '21/05/2009', { phone: '6381194274', hostelName: 'Block G · Hostel', roomNumber: 'G-109', parentName: 'Manikandan S', parentPhone: '966293574', mentorName: 'J. Subha', native: 'Rajapalayam, Virudhunagar', payment: { status: 'paid', note: 'Hostel mess fees settled' } }],
    ['412626148052', 'Shree Santh', 'Artificial Intelligence & Machine Learning', '1st Year', 'hostel', '21/04/2009', { phone: '8667809906', hostelName: 'Block F · Hostel', roomNumber: 'F-110', parentName: 'Sasi Kumar', parentPhone: '6383265708', mentorName: 'Anbazhagan', native: 'Gudalur, Nilgiris', payment: { status: 'paid', note: 'Hostel mess fees settled' } }],
    ['412626148055', 'Sri Hari', 'Artificial Intelligence & Machine Learning', '1st Year', 'hostel', '06/08/2008', { phone: '8838843783', hostelName: 'Block G · Hostel', roomNumber: 'G-109', parentName: 'Shanmugam R', parentPhone: '7598643249', mentorName: 'Karnan', native: 'Chidambaram, Cuddalore', payment: { status: 'paid', note: 'Hostel mess fees settled' } }],
    ['412626106001', 'Abinav Sudhan', 'Electronics & Communication', '1st Year', 'hostel', '31/07/2008', { phone: '8778493423', hostelName: 'Block F · Hostel', roomNumber: 'F-105', parentName: 'Baskaran R', parentPhone: '9080193828', mentorName: 'Uma', native: 'Chidambaram, Cuddalore', payment: { status: 'failed', note: 'Last payment of ₹140 was declined' } }],
    ['412626104053', 'Raghavel', 'Computer Science & Engineering', '1st Year', 'hostel', '04/06/2009', { phone: '9361243064', hostelName: 'Block F · Hostel', roomNumber: 'F-105', parentName: 'Sasi Kumar', parentPhone: '9786156166', mentorName: 'Tamilselven', native: 'Melavaladi, Trichy', payment: { status: 'paid', note: 'Hostel mess fees settled' } }],
  ].map(([registrationNumber, name, department, year, category, dateOfBirth, extra]) => ({
    id: `stu-${registrationNumber}`,
    registrationNumber,
    name,
    department,
    year,
    category,
    dateOfBirth,
    email: `${registrationNumber}@svct.edu.in`,
    verified: true,
    photoInitials: name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
    pin: FIXED_PINS[registrationNumber] || randomPin(),
    photoUrl: DRIVE_PHOTOS[registrationNumber] || null,
    payment: { status: 'paid', note: 'No dues' },
    ...extra,
  }));

  const item = (name, description, isVeg) => ({ name, description, isVeg });

  const meals = {
    breakfast: { type: 'breakfast', name: 'Breakfast', start: '07:30', end: '09:30', cutoff: '09:00', bookFrom: '08:00', bookUntil: '08:30', price: 45, walkIn: false, menu: [item('Idli Sambar', 'Steamed rice cakes with lentil sambar', true), item('Masala Dosa', 'Crisp dosa with potato masala', true), item('Boiled Eggs', 'Two eggs, half boiled', false), item('Filter Coffee', 'Fresh brew, 150 ml', true)] },
    lunch: { type: 'lunch', name: 'Lunch', start: '12:30', end: '14:30', cutoff: '14:00', bookFrom: '08:00', bookUntil: '14:00', price: 70, walkIn: true, menu: [item('Jeera Rice', 'Basmati rice tempered with cumin', true), item('Dal Tadka', 'Yellow lentils with garlic tempering', true), item('Paneer Butter Masala', 'Cottage cheese in tomato gravy', true), item('Chicken Curry', 'Home style chicken gravy', false), item('Curd & Salad', 'Fresh curd with kachumber salad', true)] },
    tea: { type: 'tea', name: 'Tea Time', start: '17:00', end: '18:00', cutoff: '18:00', bookFrom: '17:00', bookUntil: '18:00', price: 0, walkIn: true, menu: [item('Tea', 'Fresh brewed, 150 ml', true), item('Coffee', 'Filter coffee, 150 ml', true), item('Samosa', 'Two pieces, potato filling', true), item('Biscuits', 'Assorted, one pack', true)] },
    dinner: { type: 'dinner', name: 'Dinner', start: '19:30', end: '21:30', cutoff: '21:00', bookFrom: '12:00', bookUntil: '21:00', price: 75, walkIn: true, menu: [item('Chapati (4 pc)', 'Soft whole wheat flat bread', true), item('Veg Kurma', 'Mixed vegetable coconut kurma', true), item('Egg Curry', 'Boiled egg in onion tomato gravy', false), item('Sweet Pongal', 'Jaggery rice with cashew', true)] },
  };

  const now = new Date();
  const iso = (h, m, dayOffset = 0) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, m);
    return d.toISOString();
  };

  const announcements = [
    { id: 'an-1', title: 'Lunch counter closes at 2:00 PM', body: 'Please collect your token before the cutoff. Walk-in requests are accepted while reserve food lasts.', severity: 'warning', createdAt: iso(8, 15) },
    { id: 'an-2', title: 'Menu change on Thursday', body: 'Paneer Butter Masala will be replaced with Malai Kofta due to supply schedule.', severity: 'info', createdAt: iso(17, 40, -1) },
    { id: 'an-3', title: 'Mess will close at 9:00 PM on Friday', body: 'Scheduled kitchen maintenance on Friday evening. Dinner service ends at 9:00 PM.', severity: 'info', createdAt: iso(9, 30, -2) },
  ];

  const problems = [];

  const marks = [
    { id: 'm-1', studentReg: '412626106032', mealType: 'breakfast', date: todayISO(), at: iso(8, 10), by: 'Office Staff', method: 'qr' },
    { id: 'm-2', studentReg: '412626148055', mealType: 'breakfast', date: todayISO(), at: iso(8, 25), by: 'Office Staff', method: 'qr' },
    { id: 'm-3', studentReg: '412626104053', mealType: 'breakfast', date: todayISO(), at: iso(8, 40), by: 'Office Staff', method: 'pin' },
  ];

  return {
    students,
    meals,
    announcements,
    problems,
    marks,
    settings: { saturdayWorking: false },
    events: [],
    pushTokens: [],
    attendanceBytes: {},
    attendanceToday: { date: todayISO(), timestamps: {} },
    leavePasses: [],
    nightOrders: [],
    counters: { problem: 0, mark: 3, leave: 0, nightOrder: 0 },
    fakeProblemsCleared: true,
    pinsStabilized: true,
    updatedAt: new Date().toISOString(),
  };
}

const BOOKING_WINDOWS = {
  breakfast: { bookFrom: '08:00', bookUntil: '08:30' },
  lunch: { bookFrom: '08:00', bookUntil: '14:00' },
  tea: { bookFrom: '17:00', bookUntil: '18:00' },
  dinner: { bookFrom: '12:00', bookUntil: '21:00' },
};

function migrate(db) {
  let changed = false;

  if (db.meals && db.meals.special) {
    db.meals.tea = {
      type: 'tea',
      name: 'Tea Time',
      start: '17:00',
      end: '18:00',
      cutoff: '18:00',
      price: 0,
      walkIn: true,
      bookFrom: '17:00',
      bookUntil: '18:00',
      menu: [
        { name: 'Tea', description: 'Fresh brewed, 150 ml', isVeg: true },
        { name: 'Coffee', description: 'Filter coffee, 150 ml', isVeg: true },
        { name: 'Samosa', description: 'Two pieces, potato filling', isVeg: true },
        { name: 'Biscuits', description: 'Assorted, one pack', isVeg: true },
      ],
    };
    delete db.meals.special;
    changed = true;
  }

  if (db.meals) {
    for (const key of Object.keys(db.meals)) {
      const m = db.meals[key];
      const win = BOOKING_WINDOWS[key];
      if (win && (typeof m.bookFrom !== 'string' || typeof m.bookUntil !== 'string')) {
        m.bookFrom = win.bookFrom;
        m.bookUntil = win.bookUntil;
        changed = true;
      }
    }
  }

  if (!db.settings || typeof db.settings.saturdayWorking !== 'boolean') {
    db.settings = { saturdayWorking: false, ...(db.settings || {}) };
    changed = true;
  }
  if (!Array.isArray(db.events)) { db.events = []; changed = true; }
  if (!Array.isArray(db.pushTokens)) { db.pushTokens = []; changed = true; }
  if (Array.isArray(db.students)) {
    for (const s of db.students) {
      if (!s.photoUrl && DRIVE_PHOTOS[s.registrationNumber]) {
        s.photoUrl = DRIVE_PHOTOS[s.registrationNumber];
        changed = true;
      }
      if (!db.pinsStabilized && FIXED_PINS[s.registrationNumber] && s.pin !== FIXED_PINS[s.registrationNumber]) {
        s.pin = FIXED_PINS[s.registrationNumber];
        changed = true;
      }
    }
    if (!db.pinsStabilized) {
      db.pinsStabilized = true;
      changed = true;
    }
  }
  if (!db.fakeProblemsCleared && Array.isArray(db.problems)) {
    const fakeIds = new Set(['p-1', 'p-2', 'p-3']);
    const before = db.problems.length;
    db.problems = db.problems.filter((p) => !fakeIds.has(p.id));
    if (db.problems.length !== before) changed = true;
    db.fakeProblemsCleared = true;
    changed = true;
  }
  if (!db.attendanceBytes || typeof db.attendanceBytes !== 'object') {
    db.attendanceBytes = {};
    changed = true;
  }
  if (!db.attendanceToday || typeof db.attendanceToday !== 'object') {
    db.attendanceToday = { date: todayISO(), timestamps: {} };
    changed = true;
  }
  if (!Array.isArray(db.leavePasses)) {
    db.leavePasses = [];
    changed = true;
  }
  if (!Array.isArray(db.nightOrders)) {
    db.nightOrders = [];
    changed = true;
  }
  if (!db.counters || typeof db.counters.leave !== 'number' || typeof db.counters.nightOrder !== 'number') {
    db.counters = { problem: 0, mark: 0, leave: 0, nightOrder: 0, ...(db.counters || {}) };
    changed = true;
  }

  return changed;
}

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const fresh = seed();
    fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2));
    return fresh;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (migrate(parsed)) {
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2));
      fs.renameSync(tmp, DB_FILE);
    }
    return parsed;
  } catch {
    const fresh = seed();
    fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2));
    return fresh;
  }
}

async function kvGet(key) {
  const r = await fetch(`${KV_URL}/get/${key}`, { headers: { Authorization: `Bearer ${KV_TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `KV GET failed (${r.status})`);
  return j.result; // string | null
}

async function kvSet(key, value) {
  const r = await fetch(`${KV_URL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['SET', key, value]),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `KV SET failed (${r.status})`);
}

async function kvSetEx(key, value, ttlSec) {
  const r = await fetch(`${KV_URL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['SET', key, value, 'EX', ttlSec]),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `KV SETEX failed (${r.status})`);
}

async function kvDel(key) {
  const r = await fetch(`${KV_URL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['DEL', key]),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `KV DEL failed (${r.status})`);
}

async function saveMediaBlob({ id, kind, name, mimeType, buffer }) {
  const createdAt = new Date().toISOString();
  const meta = { id, kind, name, mimeType, sizeBytes: buffer.length, createdAt };
  if (REMOTE) {
    const chunkCount = Math.max(1, Math.ceil(buffer.length / MEDIA_CHUNK_BYTES));
    for (let i = 0; i < chunkCount; i += 1) {
      const slice = buffer.subarray(i * MEDIA_CHUNK_BYTES, (i + 1) * MEDIA_CHUNK_BYTES);
      await kvSetEx(`svct-media:${id}:c${i}`, slice.toString('base64'), MEDIA_TTL_SEC);
    }
    await kvSetEx(`svct-media:${id}:meta`, JSON.stringify({ ...meta, chunks: chunkCount }), MEDIA_TTL_SEC);
    return meta;
  }
  if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.writeFileSync(path.join(MEDIA_DIR, `${id}.bin`), buffer);
  fs.writeFileSync(path.join(MEDIA_DIR, `${id}.json`), JSON.stringify(meta));
  return meta;
}

async function loadMediaBlob(id) {
  if (REMOTE) {
    const rawMeta = await kvGet(`svct-media:${id}:meta`);
    if (!rawMeta) return null;
    const meta = JSON.parse(rawMeta);
    const parts = [];
    const chunkCount = Number(meta.chunks || 0);
    for (let i = 0; i < chunkCount; i += 1) {
      const rawChunk = await kvGet(`svct-media:${id}:c${i}`);
      if (rawChunk == null) return null;
      parts.push(Buffer.from(rawChunk, 'base64'));
    }
    return { meta, buffer: Buffer.concat(parts) };
  }
  const metaPath = path.join(MEDIA_DIR, `${id}.json`);
  const binPath = path.join(MEDIA_DIR, `${id}.bin`);
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) return null;
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const buffer = fs.readFileSync(binPath);
  return { meta, buffer };
}

async function deleteMediaBlob(id) {
  try {
    if (REMOTE) {
      const rawMeta = await kvGet(`svct-media:${id}:meta`).catch(() => null);
      if (rawMeta) {
        const meta = JSON.parse(rawMeta);
        for (let i = 0; i < Number(meta.chunks || 0); i += 1) {
          await kvDel(`svct-media:${id}:c${i}`).catch(() => {});
        }
      }
      await kvDel(`svct-media:${id}:meta`).catch(() => {});
      return;
    }
    for (const ext of ['json', 'bin']) {
      const p = path.join(MEDIA_DIR, `${id}.${ext}`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  } catch { /* ignore cleanup errors */ }
}

/* Refresh from the shared store before every request in remote mode so
   writes made by other serverless instances are always visible. */
async function refreshDb() {
  if (!REMOTE) return;
  const raw = await kvGet(DB_KEY);
  let parsed;
  let dirty = false;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
      if (typeof parsed === 'string') {
        parsed = JSON.parse(parsed);
        dirty = true;
      }
    } catch {
      parsed = null;
    }
  }
  if (!parsed || !parsed.students) {
    parsed = seed();
    dirty = true;
  } else if (migrate(parsed)) {
    dirty = true;
  }
  db = parsed;
  if (dirty) await kvSet(DB_KEY, JSON.stringify(db));
}

let db = REMOTE ? null : loadDb();

async function saveDb() {
  db.updatedAt = new Date().toISOString();
  if (REMOTE) {
    await kvSet(DB_KEY, JSON.stringify(db));
    return;
  }
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

/* Wrap async handlers so rejections reach Express's error handler. */
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------- helpers */

function publicStudent(s) {
  const { pin, ...rest } = s;
  return rest;
}

function withStudentName(problem, viewer = 'student') {
  const s = db.students.find((x) => x.registrationNumber === problem.studentReg);
  const ageMs = Date.now() - new Date(problem.submittedAt).getTime();
  const staffMediaExpired = ageMs >= HOURS_24_MS;
  const mediaPurged = Boolean(problem.mediaPurged) || ageMs >= HOURS_48_MS;
  const forwardedToPrincipal =
    Boolean(problem.escalatedAt) || (problem.status !== 'resolved' && ageMs >= HOURS_24_MS);

  const rawEvidence = Array.isArray(problem.evidence) ? problem.evidence : [];
  const visibleEvidence =
    mediaPurged || (viewer === 'staff' && staffMediaExpired)
      ? []
      : rawEvidence.map((ev) => ({
          ...ev,
          url: `/api/media/${encodeURIComponent(ev.id)}?viewer=${encodeURIComponent(viewer)}`,
          viewUrl: `/api/media/${encodeURIComponent(ev.id)}/view?viewer=${encodeURIComponent(viewer)}`,
        }));

  return {
    ...problem,
    location: problem.location || '',
    evidence: visibleEvidence,
    evidenceCount: visibleEvidence.length,
    totalEvidenceCount: rawEvidence.length,
    staffMediaExpired,
    mediaPurged,
    escalatedToPrincipal: forwardedToPrincipal,
    forwardedToPrincipal,
    studentName: s ? s.name : 'Unknown student',
    studentPhoto: s ? s.photoUrl : null,
    studentInitials: s ? s.photoInitials : '?',
    studentDepartment: s ? s.department : null,
    studentYear: s ? s.year : null,
    studentCategory: s ? s.category : null,
    studentPhone: s ? s.phone : null,
    studentRoom: s ? s.roomNumber : null,
    studentHostel: s ? s.hostelName : null,
    ageHours: Math.max(0, Math.round(ageMs / 36e5)),
  };
}

async function sweepProblemLifecycle() {
  if (!db || !Array.isArray(db.problems)) return;
  let changed = false;
  const purgeIds = [];
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  for (const p of db.problems) {
    const ageMs = now - new Date(p.submittedAt).getTime();

    if (ageMs >= HOURS_24_MS && p.status !== 'resolved' && !p.escalatedAt) {
      p.escalatedAt = nowIso;
      p.lastUpdate = nowIso;
      p.updates = Array.isArray(p.updates) ? p.updates : [];
      p.updates.push({
        status: p.status,
        message: 'Unresolved after 24 hours — escalated to Principal. Staff evidence removed.',
        at: nowIso,
      });
      changed = true;
    }

    if (ageMs >= HOURS_48_MS && !p.mediaPurged) {
      for (const ev of Array.isArray(p.evidence) ? p.evidence : []) {
        if (ev && ev.id) purgeIds.push(ev.id);
      }
      p.evidence = [];
      p.mediaPurged = true;
      p.mediaPurgedAt = nowIso;
      changed = true;
    }
  }

  for (const id of purgeIds) {
    await deleteMediaBlob(id);
  }
  if (changed) await saveDb();
}

function findStudent(reg) {
  return db.students.find((s) => s.registrationNumber === String(reg || '').trim());
}

/* ------------------------------------------------------ events & push */

async function logEvent(type, title, body, targetCategories = null) {
  const ev = {
    id: `ev-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    type,
    title,
    body,
    targetCategories: Array.isArray(targetCategories) ? targetCategories : null,
    at: new Date().toISOString(),
  };
  db.events.unshift(ev);
  if (db.events.length > 300) db.events.length = 300;
  await saveDb();
  await fanOutPush(ev).catch(() => {});
  return ev;
}

async function fanOutPush(ev) {
  const allowed = Array.isArray(ev.targetCategories) ? ev.targetCategories : null;
  const tokens = [
    ...new Set(
      db.pushTokens
        .filter((t) => {
          if (!allowed) return true;
          if (!t || typeof t !== 'object' || !t.category) return true;
          return allowed.includes(t.category);
        })
        .map((t) => (typeof t === 'string' ? t : t.token))
        .filter(Boolean),
    ),
  ];
  if (!tokens.length) return;
  const messages = tokens.map((to) => ({
    to,
    sound: 'default',
    channelId: 'svct-updates',
    priority: 'high',
    title: ev.title,
    body: ev.body || '',
    data: { type: ev.type, eventId: ev.id },
  }));
  try {
    const r = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) console.error('Expo push failed:', r.status, JSON.stringify(j));
  } catch (e) { console.error('Expo push error:', e.message); }
}

/* ------------------------------------------------------- health & auth */

app.use(async (_req, res, next) => {
  if (!REMOTE) return next();
  try {
    await refreshDb();
  } catch (e) {
    console.error('refreshDb failed:', e.message);
    if (!db) return res.status(503).json({ ok: false, error: 'Data store is unreachable. Please try again.' });
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'svct-backend',
    storage: REMOTE ? 'remote' : 'file',
    students: db.students.length,
    pushTokens: db.pushTokens.length,
    updatedAt: db.updatedAt,
  });
});

app.post('/api/auth/verify', (req, res) => {
  const { registrationNumber, dateOfBirth } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'No student found for that registration number.' });
  const norm = (v) => String(v || '').replace(/[^\d]/g, '');
  const dobOk =
    norm(s.dateOfBirth) === norm(dateOfBirth) ||
    (() => {
      const [d, m, y] = s.dateOfBirth.split('/');
      return norm(dateOfBirth) === `${y}${m}${d}`;
    })();
  if (!dobOk) return res.status(401).json({ ok: false, error: 'Date of birth does not match the college record.' });
  res.json({ ok: true, student: publicStudent(s) });
});

app.post('/api/auth/pin', (req, res) => {
  const { registrationNumber, dateOfBirth } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'No student found.' });
  const norm = (v) => String(v || '').replace(/[^\d]/g, '');
  if (norm(s.dateOfBirth) !== norm(dateOfBirth)) {
    const [d, m, y] = s.dateOfBirth.split('/');
    if (norm(dateOfBirth) !== `${y}${m}${d}`) {
      return res.status(401).json({ ok: false, error: 'Date of birth does not match the college record.' });
    }
  }
  res.json({ ok: true, pin: s.pin });
});

/* ------------------------------------------------------------ students */

app.get('/api/students', h(async (_req, res) => {
  await maybeSyncDrivePhotos();
  res.json({ ok: true, students: db.students.map(publicStudent) });
}));

app.get('/api/students/:reg', (req, res) => {
  const s = findStudent(req.params.reg);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  res.json({ ok: true, student: publicStudent(s) });
});

app.patch('/api/students/:reg', h(async (req, res) => {
  const s = findStudent(req.params.reg);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  const { photoUrl, payment } = req.body || {};
  if (typeof photoUrl === 'string') s.photoUrl = photoUrl.trim() || null;
  if (payment && typeof payment === 'object') s.payment = { ...s.payment, ...payment };
  await saveDb();
  res.json({ ok: true, student: publicStudent(s) });
}));

app.post('/api/students/:reg/pin/regenerate', h(async (req, res) => {
  const s = findStudent(req.params.reg);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  s.pin = randomPin();
  await saveDb();
  res.json({ ok: true, pin: s.pin });
}));

/* -------------------------------------------------------- staff verify */

app.post('/api/verify/pin', (req, res) => {
  const { registrationNumber, pin } = req.body || {};
  const cleanPin = String(pin || '').trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    return res.status(400).json({ ok: false, error: 'Enter a valid 4-digit PIN.' });
  }
  const reg = String(registrationNumber || '').trim();
  let s = null;
  if (reg) {
    s = findStudent(reg);
    if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
    if (cleanPin !== s.pin) {
      return res.status(401).json({ ok: false, error: 'Incorrect PIN for this student.' });
    }
  } else {
    s = db.students.find((x) => x.pin === cleanPin) || null;
    if (!s) {
      return res.status(401).json({ ok: false, error: 'No student found for this 4-digit PIN.' });
    }
  }
  res.json({ ok: true, student: publicStudent(s) });
});

/* ------------------------------------------------------- meals & menu */

app.get('/api/meals', (_req, res) => {
  res.json({ ok: true, date: todayISO(), meals: db.meals });
});

app.put('/api/meals', h(async (req, res) => {
  const incoming = req.body || {};
  const updatedKeys = [];
  for (const key of Object.keys(db.meals)) {
    if (incoming[key] && typeof incoming[key] === 'object') {
      const m = db.meals[key];
      const u = incoming[key];
      if (typeof u.start === 'string') m.start = u.start;
      if (typeof u.end === 'string') m.end = u.end;
      if (typeof u.cutoff === 'string') m.cutoff = u.cutoff;
      if (typeof u.bookFrom === 'string') m.bookFrom = u.bookFrom;
      if (typeof u.bookUntil === 'string') m.bookUntil = u.bookUntil;
      if (typeof u.price === 'number') m.price = u.price;
      if (typeof u.walkIn === 'boolean') m.walkIn = u.walkIn;
      if (Array.isArray(u.menu)) m.menu = u.menu;
      if (typeof u.name === 'string') m.name = u.name;
      updatedKeys.push(key);
    }
  }
  await saveDb();
  const keysForSummary = updatedKeys.length ? updatedKeys : Object.keys(db.meals);
  const summary = keysForSummary
    .map((k) => {
      const m = db.meals[k];
      return `${m.name}: ${fmt12(m.start)}–${fmt12(m.end)} (cutoff ${fmt12(m.cutoff)}, book ${fmt12(m.bookFrom)}–${fmt12(m.bookUntil)}, ${m.price ? `Cost for Day Scholars: ₹${m.price} (Free for Hostlers)` : 'Free for all'})`;
    })
    .join(' · ');
  const title =
    keysForSummary.length === 1
      ? `${db.meals[keysForSummary[0]].name} timings updated`
      : 'Meal timings updated';
  const hostelOnly =
    keysForSummary.length > 0 && keysForSummary.every((k) => k === 'tea' || k === 'dinner');
  await logEvent('meals', title, summary, hostelOnly ? ['hostel'] : null);
  res.json({ ok: true, meals: db.meals });
}));

app.put('/api/menu', h(async (req, res) => {
  const incoming = req.body || {};
  const updatedKeys = [];
  for (const key of Object.keys(db.meals)) {
    if (Array.isArray(incoming[key])) {
      db.meals[key].menu = incoming[key];
      updatedKeys.push(key);
    }
  }
  await saveDb();
  const keysForSummary = updatedKeys.length ? updatedKeys : Object.keys(db.meals);
  const summary = keysForSummary
    .map((k) => {
      const m = db.meals[k];
      const items = (m.menu || []).map((i) => i.name).filter(Boolean).join(', ');
      return `${m.name}: ${items || 'No items'}`;
    })
    .join(' · ');
  const title =
    keysForSummary.length === 1
      ? `Today’s ${db.meals[keysForSummary[0]].name.toLowerCase()} menu updated`
      : 'Today’s mess menu updated';
  const hostelOnly =
    keysForSummary.length > 0 && keysForSummary.every((k) => k === 'tea' || k === 'dinner');
  await logEvent('menu', title, summary, hostelOnly ? ['hostel'] : null);
  res.json({ ok: true, meals: db.meals });
}));

/* -------------------------------------------------------- settings */

app.get('/api/settings', (_req, res) => {
  res.json({ ok: true, settings: db.settings });
});

app.put('/api/settings', h(async (req, res) => {
  const { saturdayWorking } = req.body || {};
  if (typeof saturdayWorking === 'boolean') db.settings.saturdayWorking = saturdayWorking;
  await saveDb();
  await logEvent(
    'settings',
    saturdayWorking ? 'Saturday declared a working day' : 'Saturday is not a working day',
    saturdayWorking
      ? 'Day scholars can book breakfast and lunch this Saturday.'
      : 'The mess is closed for day scholars this Saturday.'
  );
  res.json({ ok: true, settings: db.settings });
}));

/* ------------------------------------------------------ push tokens */

app.post('/api/push-tokens', h(async (req, res) => {
  const { token, registrationNumber, category } = req.body || {};
  if (!token || typeof token !== 'string') return res.status(400).json({ ok: false, error: 'Push token is required.' });
  const reg = registrationNumber ? String(registrationNumber).trim() : null;
  const student = reg ? findStudent(reg) : null;
  const resolvedCategory = category || (student ? student.category : null);
  db.pushTokens = db.pushTokens.filter((t) => {
    const tStr = typeof t === 'string' ? t : t.token;
    const tReg = typeof t === 'object' && t ? t.registrationNumber : null;
    if (tStr === token) return false;
    if (reg && tReg === reg) return false;
    return true;
  });
  db.pushTokens.push({ token, registrationNumber: reg, category: resolvedCategory, at: new Date().toISOString() });
  await saveDb();
  res.json({ ok: true, count: db.pushTokens.length });
}));

/* ------------------------------------------------------------ events */

app.get('/api/events', (req, res) => {
  const since = req.query.since ? new Date(String(req.query.since)).getTime() : 0;
  const category = req.query.category ? String(req.query.category) : null;
  const list = db.events.filter((e) => {
    if (new Date(e.at).getTime() <= since) return false;
    if (category && Array.isArray(e.targetCategories) && !e.targetCategories.includes(category)) return false;
    return true;
  });
  res.json({ ok: true, events: list, now: new Date().toISOString() });
});

/* ------------------------------------------------------- photo sync */

let lastDriveSyncAt = 0;

async function scrapeDrivePhotos() {
  const html = await fetch(`https://drive.google.com/drive/folders/${DRIVE_FOLDER_ID}?usp=sharing`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  }).then((r) => r.text());
  const out = {};
  const patterns = [
    /data-id="([A-Za-z0-9_-]{20,})"[^>]*data-tooltip="(\d{10,14})\.(jpe?g|png|webp)/gi,
    /aria-label="(\d{10,14})\.(jpe?g|png|webp)[^"]*"[\s\S]{0,600}?data-id="([A-Za-z0-9_-]{20,})"/gi,
    /aria-label="(\d{10,14})\.(jpe?g|png|webp)[^"]*"[\s\S]{0,300}?ssk='[^']*?:([A-Za-z0-9_-]{20,})-/gi,
  ];
  patterns.forEach((re, i) => {
    let m;
    while ((m = re.exec(html)) !== null) {
      const reg = i === 0 ? m[2] : m[1];
      const id = i === 0 ? m[1] : m[3];
      if (reg && id && !out[reg]) out[reg] = `https://lh3.googleusercontent.com/d/${id}`;
    }
  });
  return out;
}

async function syncDrivePhotos(force = false) {
  const now = Date.now();
  if (!force && now - lastDriveSyncAt < 5 * 60 * 1000) return { scraped: false, updated: [] };
  lastDriveSyncAt = now;
  let found = {};
  let scraped = false;
  try {
    found = await scrapeDrivePhotos();
    scraped = Object.keys(found).length > 0;
  } catch { /* fall back to known map */ }
  const map = scraped ? { ...DRIVE_PHOTOS, ...found } : DRIVE_PHOTOS;
  const updated = [];
  for (const s of db.students) {
    const url = map[s.registrationNumber];
    if (url && s.photoUrl !== url) {
      s.photoUrl = url;
      updated.push(s.registrationNumber);
    }
  }
  if (updated.length) await saveDb();
  return { scraped, updated };
}

async function maybeSyncDrivePhotos() {
  try {
    await syncDrivePhotos(false);
  } catch { /* non-fatal */ }
}

app.post('/api/photos/sync', h(async (_req, res) => {
  const { scraped, updated } = await syncDrivePhotos(true);
  res.json({ ok: true, scraped, updated, students: db.students.map((s) => ({ reg: s.registrationNumber, photoUrl: s.photoUrl })) });
}));

/* ------------------------------------------------------- announcements */

app.get('/api/announcements', (_req, res) => {
  const list = [...db.announcements].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ ok: true, announcements: list });
});

app.post('/api/announcements', h(async (req, res) => {
  const { title, body, severity } = req.body || {};
  if (!title || !body) return res.status(400).json({ ok: false, error: 'Title and message are required.' });
  const an = {
    id: `an-${Date.now()}`,
    title: String(title).slice(0, 120),
    body: String(body).slice(0, 600),
    severity: ['info', 'warning', 'urgent'].includes(severity) ? severity : 'info',
    createdAt: new Date().toISOString(),
  };
  db.announcements.unshift(an);
  await saveDb();
  await logEvent('announcement', an.title, an.body);
  res.json({ ok: true, announcement: an });
}));

app.delete('/api/announcements/:id', h(async (req, res) => {
  db.announcements = db.announcements.filter((a) => a.id !== req.params.id);
  await saveDb();
  res.json({ ok: true });
}));

/* ---------------------------------------------------- problem evidence */

function resolveMediaAccess(id, viewer) {
  const owner = db.problems.find(
    (p) => Array.isArray(p.evidence) && p.evidence.some((e) => e && e.id === id),
  );
  if (!owner) return { owner: null, ageMs: 0 };
  const ageMs = Date.now() - new Date(owner.submittedAt).getTime();
  return { owner, ageMs };
}

app.post(
  '/api/media/upload',
  express.raw({ type: '*/*', limit: '22mb' }),
  h(async (req, res) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ ok: false, error: 'Uploaded file is empty.' });
    }
    if (buffer.length > MAX_MEDIA_BYTES) {
      return res.status(413).json({ ok: false, error: 'File exceeds the 20 MB limit.' });
    }
    const rawMime = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const kindHeader = String(req.headers['x-media-kind'] || '').toLowerCase();
    const kind = kindHeader === 'video' || rawMime.startsWith('video/') ? 'video' : 'photo';
    const rawName = String(req.headers['x-media-name'] || `${kind}-${Date.now()}`);
    let name = rawName;
    try {
      name = decodeURIComponent(rawName);
    } catch { /* keep raw */ }
    name = name.slice(0, 120) || `${kind}-${Date.now()}`;
    const mimeType =
      rawMime && rawMime !== 'application/octet-stream'
        ? rawMime
        : kind === 'video'
          ? 'video/mp4'
          : 'image/jpeg';
    const id = `med-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const meta = await saveMediaBlob({ id, kind, name, mimeType, buffer });
    res.json({
      ok: true,
      media: {
        ...meta,
        url: `/api/media/${encodeURIComponent(id)}`,
        viewUrl: `/api/media/${encodeURIComponent(id)}/view`,
      },
    });
  }),
);

app.get('/api/media/:id', h(async (req, res) => {
  await sweepProblemLifecycle();
  const id = String(req.params.id || '');
  const viewer = String(req.query.viewer || 'student');
  const { owner, ageMs } = resolveMediaAccess(id, viewer);
  if (owner && (owner.mediaPurged || ageMs >= HOURS_48_MS)) {
    return res.status(410).json({ ok: false, error: 'Evidence automatically deleted after 48 hours.' });
  }
  if (owner && viewer === 'staff' && ageMs >= HOURS_24_MS) {
    return res.status(403).json({
      ok: false,
      error: 'Evidence removed from staff view after 24 hours and escalated to Principal.',
    });
  }
  const found = await loadMediaBlob(id);
  if (!found) {
    return res.status(404).json({ ok: false, error: 'Evidence not found or expired after 48 hours.' });
  }
  const { meta, buffer } = found;
  const metaAge = meta.createdAt ? Date.now() - new Date(meta.createdAt).getTime() : 0;
  if (metaAge >= HOURS_48_MS) {
    await deleteMediaBlob(id);
    return res.status(410).json({ ok: false, error: 'Evidence automatically deleted after 48 hours.' });
  }
  if (viewer === 'staff' && metaAge >= HOURS_24_MS) {
    return res.status(403).json({
      ok: false,
      error: 'Evidence removed from staff view after 24 hours and escalated to Principal.',
    });
  }

  const total = buffer.length;
  const contentType = meta.mimeType || (meta.kind === 'video' ? 'video/mp4' : 'image/jpeg');
  const range = req.headers.range;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(String(range));
    const start = match ? Number(match[1]) : 0;
    const end = match && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    if (start >= total || start > end) {
      return res.status(416).set('Content-Range', `bytes */${total}`).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    res.setHeader('Content-Type', contentType);
    return res.end(buffer.subarray(start, end + 1));
  }
  res.setHeader('Content-Length', String(total));
  res.setHeader('Content-Type', contentType);
  res.end(buffer);
}));

app.get('/api/media/:id/view', h(async (req, res) => {
  await sweepProblemLifecycle();
  const id = String(req.params.id || '');
  const viewer = String(req.query.viewer || 'student');
  const { owner, ageMs } = resolveMediaAccess(id, viewer);
  if (owner && (owner.mediaPurged || ageMs >= HOURS_48_MS)) {
    return res.status(410).send('<html><body style="font-family:sans-serif;padding:32px;background:#111;color:#fff"><h3>Evidence expired</h3><p>Photos and videos are automatically deleted after 48 hours.</p></body></html>');
  }
  if (owner && viewer === 'staff' && ageMs >= HOURS_24_MS) {
    return res.status(403).send('<html><body style="font-family:sans-serif;padding:32px;background:#111;color:#fff"><h3>Escalated to Principal</h3><p>Staff access to problem evidence expires after 24 hours.</p></body></html>');
  }
  const found = await loadMediaBlob(id);
  if (!found) {
    return res.status(404).send('<html><body style="font-family:sans-serif;padding:32px;background:#111;color:#fff"><h3>Not found</h3><p>This media file has been deleted or expired.</p></body></html>');
  }
  const mediaSrc = `/api/media/${encodeURIComponent(id)}?viewer=${encodeURIComponent(viewer)}`;
  const isVideo = found.meta.kind === 'video' || String(found.meta.mimeType || '').startsWith('video/');
  const safeName = String(found.meta.name || 'Evidence').replace(/[<>&"]/g, '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeName}</title></head><body style="margin:0;background:#0d0b16;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh"><div style="padding:14px 16px;font-size:14px;background:#17132b;border-bottom:1px solid #2b244d">${safeName}</div><div style="flex:1;display:flex;align-items:center;justify-content:center;padding:12px">${isVideo ? `<video src="${mediaSrc}" controls autoplay playsinline style="max-width:100%;max-height:85vh;border-radius:10px;background:#000"></video>` : `<img src="${mediaSrc}" alt="${safeName}" style="max-width:100%;max-height:85vh;object-fit:contain;border-radius:10px" />`}</div></body></html>`);
}));

/* ------------------------------------------------------------ problems */

app.get('/api/problems', h(async (req, res) => {
  await sweepProblemLifecycle();
  const viewer = String(req.query.viewer || (req.query.reg ? 'student' : 'admin'));
  let list = db.problems.map((p) => withStudentName(p, viewer));
  if (req.query.reg) list = list.filter((p) => p.studentReg === String(req.query.reg));
  list.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  res.json({ ok: true, problems: list });
}));

app.get('/api/problems/:id', h(async (req, res) => {
  await sweepProblemLifecycle();
  const viewer = String(req.query.viewer || 'student');
  const p = db.problems.find((x) => x.id === req.params.id || x.reference === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'Problem not found.' });
  res.json({ ok: true, problem: withStudentName(p, viewer) });
}));

app.post('/api/problems', h(async (req, res) => {
  const { registrationNumber, category, description, location, evidence } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  const cleanCategory = String(category || '').trim().slice(0, 120);
  if (!cleanCategory) {
    return res.status(400).json({ ok: false, error: 'Please enter the problem topic.' });
  }
  if (!description || String(description).trim().length < 8) {
    return res.status(400).json({ ok: false, error: 'Please describe the problem in at least a few words.' });
  }
  const cleanEvidence = Array.isArray(evidence)
    ? evidence
        .slice(0, 4)
        .filter((ev) => ev && typeof ev.id === 'string' && ev.id.trim())
        .map((ev) => ({
          id: String(ev.id).trim().slice(0, 80),
          kind: ev.kind === 'video' ? 'video' : 'photo',
          name: String(ev.name || 'attachment').slice(0, 120),
          mimeType: String(ev.mimeType || (ev.kind === 'video' ? 'video/mp4' : 'image/jpeg')).slice(0, 80),
          sizeBytes: Number(ev.sizeBytes || 0),
          uploadedAt: new Date().toISOString(),
        }))
    : [];
  db.counters.problem += 1;
  const nowIso = new Date().toISOString();
  const problem = {
    id: `p-${Date.now()}`,
    reference: `CMP-${2044 + db.counters.problem}`,
    studentReg: s.registrationNumber,
    category: cleanCategory,
    description: String(description).trim().slice(0, 800),
    location: location ? String(location).trim().slice(0, 120) : '',
    evidence: cleanEvidence,
    status: 'submitted',
    submittedAt: nowIso,
    lastUpdate: nowIso,
    updates: [{ status: 'submitted', message: 'Complaint received by the portal.', at: nowIso }],
  };
  db.problems.unshift(problem);
  await saveDb();
  res.json({ ok: true, problem: withStudentName(problem, 'student') });
}));

app.patch('/api/problems/:id', h(async (req, res) => {
  await sweepProblemLifecycle();
  const p = db.problems.find((x) => x.id === req.params.id || x.reference === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'Problem not found.' });
  const { status, message } = req.body || {};
  const allowed = ['submitted', 'assigned', 'in_progress', 'resolved', 'reopened'];
  const statusOk = status && allowed.includes(status);
  if (!statusOk && !message) {
    return res.status(400).json({ ok: false, error: 'Provide a status or a message.' });
  }
  if (statusOk) p.status = status;
  const at = new Date().toISOString();
  p.lastUpdate = at;
  const updMessage = message || `Marked as ${String(p.status).replace('_', ' ')} by staff.`;
  p.updates.push({ status: p.status, message: updMessage, at });
  await saveDb();
  await logEvent('problem', `Complaint ${p.reference} · ${String(p.status).replace('_', ' ')}`, updMessage);
  res.json({ ok: true, problem: withStudentName(p, String(req.query.viewer || 'admin')) });
}));

/* --------------------------------------------------------- meal marks */

app.post('/api/marks', h(async (req, res) => {
  const { registrationNumber, mealType, method, by } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  const date = todayISO();
  const existing = db.marks.find((m) => m.studentReg === s.registrationNumber && m.mealType === mealType && m.date === date);
  if (existing) return res.json({ ok: true, duplicate: true, mark: existing });
  db.counters.mark += 1;
  const mark = {
    id: `m-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    studentReg: s.registrationNumber,
    mealType: mealType || 'lunch',
    date,
    at: new Date().toISOString(),
    by: by || 'Office Staff',
    method: method || 'qr',
  };
  db.marks.push(mark);
  await saveDb();
  res.json({ ok: true, mark });
}));

app.get('/api/marks', (req, res) => {
  const date = req.query.date || todayISO();
  const list = db.marks
    .filter((m) => m.date === date)
    .map((m) => {
      const s = findStudent(m.studentReg);
      return { ...m, studentName: s ? s.name : 'Unknown', studentPhoto: s ? s.photoUrl : null, category: s ? s.category : null, photoInitials: s ? s.photoInitials : '?' };
    })
    .sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json({ ok: true, date, marks: list });
});

app.get('/api/stats', h(async (req, res) => {
  await sweepProblemLifecycle();
  const date = req.query.date ? String(req.query.date) : todayIST();
  const todays = db.marks.filter((m) => m.date === date || m.date === todayISO());
  const byMeal = {};
  for (const m of todays) byMeal[m.mealType] = (byMeal[m.mealType] || 0) + 1;
  const hostler = todays.filter((m) => {
    const s = findStudent(m.studentReg);
    return s && s.category === 'hostel';
  }).length;
  const uniqueRegs = new Set(todays.map((m) => m.studentReg));

  const nightSummary = summarizeNightOrders(date);
  res.json({
    ok: true,
    date,
    totalMeals: todays.length,
    uniqueStudentsAte: uniqueRegs.size,
    hostlerMeals: hostler,
    dayScholarMeals: todays.length - hostler,
    byMeal,
    students: db.students.length,
    totalProblems: db.problems.length,
    openProblems: db.problems.filter((p) => p.status !== 'resolved').length,
    nightOrderCount: nightSummary.totalOrders,
    nightOrderStudentsCount: nightSummary.distinctStudents,
    nightOrderRevenue: nightSummary.totalRevenue,
    nightOrderDishTotals: nightSummary.byDish,
  });
}));

/* ------------------------------------------- night food ordering */

const NIGHT_MENU = [
  {
    id: 'nf-parota',
    name: 'Parota (2 pcs)',
    description: 'Flaky South Indian layered parota served hot with salna gravy',
    price: 50,
    isVeg: true,
    imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0b/Parotta.jpg/960px-Parotta.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  {
    id: 'nf-biriyani',
    name: 'Chicken Biriyani',
    description: 'Spiced basmati biriyani served with onion raita & salna',
    price: 120,
    isVeg: false,
    imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7c/Hyderabadi_Chicken_Biryani.jpg/960px-Hyderabadi_Chicken_Biryani.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  {
    id: 'nf-chapati',
    name: 'Chapati (3 pcs)',
    description: 'Soft whole-wheat chapatis with mixed vegetable kurma',
    price: 45,
    isVeg: true,
    imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5b/Chapati.jpg/960px-Chapati.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  {
    id: 'nf-dosa',
    name: 'Masala Dosa',
    description: 'Crisp golden roast dosa with potato masala, chutney & sambar',
    price: 55,
    isVeg: true,
    imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f4/Masala_Dosa.jpg/960px-Masala_Dosa.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  {
    id: 'nf-chicken-rice',
    name: 'Chicken Fried Rice',
    description: 'Wok-tossed chicken rice with egg, pepper & chili sauce',
    price: 110,
    isVeg: false,
    imageUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/34/Chicken_Fried_Rice.JPG/960px-Chicken_Fried_Rice.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
];

function nowIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000);
}

function todayIST() {
  return nowIST().toISOString().slice(0, 10);
}

function nightOrderAvailability() {
  const ist = nowIST();
  const day = ist.getUTCDay(); // 0=Sun, 6=Sat
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const saturdayWorking = db.settings?.saturdayWorking === true;

  if (day === 0 || (day === 6 && !saturdayWorking)) {
    return {
      open: true,
      mode: 'weekend_full_day',
      opensAt: '00:00',
      saturdayWorking,
      reason:
        day === 0
          ? 'Sunday full-day night food ordering is open.'
          : 'Saturday holiday — full-day night food ordering is open.',
    };
  }
  if (minutes >= 15 * 60 + 15) {
    return {
      open: true,
      mode: 'evening_window',
      opensAt: '15:15',
      saturdayWorking,
      reason: 'Open now (opens daily at 3:15 PM).',
    };
  }
  return {
    open: false,
    mode: 'before_open',
    opensAt: '15:15',
    saturdayWorking,
    reason: saturdayWorking
      ? 'Saturday is declared a working day — opens automatically at 3:15 PM.'
      : 'Ordering opens automatically at 3:15 PM today.',
  };
}

function summarizeNightOrders(dateStr = todayIST()) {
  const todays = (db.nightOrders || []).filter((o) => o.date === dateStr);
  const byDish = {};
  let totalQuantity = 0;
  let totalRevenue = 0;
  const studentSet = new Set();
  for (const o of todays) {
    studentSet.add(o.studentReg);
    totalQuantity += Number(o.totalQuantity || 0);
    totalRevenue += Number(o.totalAmount || 0);
    for (const item of o.items || []) {
      byDish[item.name] = (byDish[item.name] || 0) + Number(item.quantity || 0);
    }
  }
  return {
    date: dateStr,
    totalOrders: todays.length,
    distinctStudents: studentSet.size,
    orderedStudentRegs: [...studentSet],
    totalQuantity,
    totalRevenue,
    byDish,
  };
}

function enrichNightOrder(order) {
  const s = findStudent(order.studentReg);
  return {
    ...order,
    studentName: s ? s.name : order.studentReg,
    studentPhoto: s ? s.photoUrl : null,
    photoInitials: s ? s.photoInitials : '?',
    hostelName: s ? s.hostelName : null,
    roomNumber: s ? s.roomNumber : null,
    phone: s ? s.phone : null,
    department: s ? s.department : null,
    year: s ? s.year : null,
  };
}

app.get('/api/night-menu', (_req, res) => {
  res.json({
    ok: true,
    date: todayIST(),
    schedule: nightOrderAvailability(),
    saturdayWorking: Boolean(db.settings?.saturdayWorking),
    items: NIGHT_MENU,
  });
});

app.get('/api/night-orders', (req, res) => {
  const dateStr = req.query.date ? String(req.query.date) : todayIST();
  const reg = req.query.reg ? String(req.query.reg).trim() : null;
  let list = (db.nightOrders || [])
    .filter((o) => o.date === dateStr)
    .map(enrichNightOrder)
    .sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
  if (reg) list = list.filter((o) => o.studentReg === reg);
  res.json({
    ok: true,
    date: dateStr,
    summary: summarizeNightOrders(dateStr),
    orders: list,
  });
});

app.post('/api/night-orders', h(async (req, res) => {
  const { registrationNumber, items, note } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  if (s.category !== 'hostel') {
    return res.status(403).json({
      ok: false,
      error: 'Night food ordering is available for hostel students only.',
    });
  }
  const avail = nightOrderAvailability();
  if (!avail.open) {
    return res.status(400).json({ ok: false, error: avail.reason });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ ok: false, error: 'Select at least one food item to order.' });
  }

  const lineItems = [];
  let totalQuantity = 0;
  let totalAmount = 0;
  for (const entry of items) {
    const qty = Math.floor(Number(entry?.quantity || 0));
    const dish = NIGHT_MENU.find((m) => m.id === entry?.id);
    if (!dish || qty <= 0 || qty > 10) continue;
    const lineTotal = dish.price * qty;
    lineItems.push({
      id: dish.id,
      name: dish.name,
      quantity: qty,
      unitPrice: dish.price,
      lineTotal,
      imageUrl: dish.imageUrl,
    });
    totalQuantity += qty;
    totalAmount += lineTotal;
  }

  if (lineItems.length === 0 || totalQuantity === 0) {
    return res.status(400).json({ ok: false, error: 'Select valid quantities (1–10 per dish).' });
  }

  db.counters.nightOrder = (db.counters.nightOrder || 0) + 1;
  const order = {
    id: `no-${Date.now()}`,
    receiptNumber: `NF-${1000 + db.counters.nightOrder}`,
    studentReg: s.registrationNumber,
    date: todayIST(),
    items: lineItems,
    totalQuantity,
    totalAmount,
    note: String(note || '').trim().slice(0, 160),
    markedFoodOrdered: true,
    status: 'confirmed',
    orderedAt: new Date().toISOString(),
  };

  db.nightOrders.unshift(order);
  await saveDb();
  res.json({ ok: true, order: enrichNightOrder(order) });
}));

/* ------------------------------------------- hostel attendance & leave */

// 2 bits per day * 366 days = 732 bits = 92 bytes per student per full year.
const ATT_YEAR_BYTES = 92;
const ATT_CODE_TO_STATUS = ['unanswered', 'present', 'absent', 'on_leave'];
const ATT_STATUS_TO_CODE = { unanswered: 0, present: 1, absent: 2, on_leave: 3 };

const HOSTEL_BLOCKS = [
  { block: 'Block F · Hostel', prefix: 'F', rooms: Array.from({ length: 10 }, (_, i) => `F-${101 + i}`) },
  { block: 'Block G · Hostel', prefix: 'G', rooms: Array.from({ length: 10 }, (_, i) => `G-${101 + i}`) },
];

function parseDateParts(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || todayISO()));
  if (!m) return parseDateParts(todayISO());
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function dayOfYearIndex(dateStr) {
  const { year, month, day } = parseDateParts(dateStr);
  const start = Date.UTC(year, 0, 1);
  const target = Date.UTC(year, month - 1, day);
  return Math.max(0, Math.min(365, Math.floor((target - start) / 86400000)));
}

function daysInYearCount(year) {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return isLeap ? 366 : 365;
}

function readYearBuf(yearStr, reg) {
  const b64 = db.attendanceBytes?.[yearStr]?.[reg];
  if (typeof b64 === 'string' && b64.length > 0) {
    const decoded = Buffer.from(b64, 'base64');
    if (decoded.length >= ATT_YEAR_BYTES) return Buffer.from(decoded.subarray(0, ATT_YEAR_BYTES));
    const padded = Buffer.alloc(ATT_YEAR_BYTES);
    decoded.copy(padded);
    return padded;
  }
  return Buffer.alloc(ATT_YEAR_BYTES);
}

function getAttendanceCode(yearStr, reg, dayIdx) {
  const buf = readYearBuf(yearStr, reg);
  const byteIdx = Math.floor(dayIdx / 4);
  const shift = (dayIdx % 4) * 2;
  return (buf[byteIdx] >> shift) & 0x03;
}

function setAttendanceCode(yearStr, reg, dayIdx, code) {
  if (!db.attendanceBytes[yearStr]) db.attendanceBytes[yearStr] = {};
  const buf = readYearBuf(yearStr, reg);
  const byteIdx = Math.floor(dayIdx / 4);
  const shift = (dayIdx % 4) * 2;
  buf[byteIdx] = (buf[byteIdx] & ~(0x03 << shift)) | ((code & 0x03) << shift);
  db.attendanceBytes[yearStr][reg] = buf.toString('base64');
}

function getYearSummary(yearStr, reg) {
  const buf = readYearBuf(yearStr, reg);
  const yearNum = Number(yearStr);
  const nowParts = parseDateParts(todayISO());
  const maxDayIdx =
    yearNum === nowParts.year
      ? dayOfYearIndex(todayISO())
      : daysInYearCount(yearNum) - 1;
  let present = 0;
  let absent = 0;
  let onLeave = 0;
  let unanswered = 0;
  for (let d = 0; d <= maxDayIdx; d += 1) {
    const code = (buf[Math.floor(d / 4)] >> ((d % 4) * 2)) & 0x03;
    if (code === 1) present += 1;
    else if (code === 2) absent += 1;
    else if (code === 3) onLeave += 1;
    else unanswered += 1;
  }
  return {
    year: yearStr,
    present,
    absent,
    onLeave,
    unanswered,
    trackedDays: maxDayIdx + 1,
    storageBytes: ATT_YEAR_BYTES,
  };
}

function sweepLeavePasses() {
  if (!Array.isArray(db.leavePasses)) return false;
  const now = Date.now();
  let changed = false;
  for (const pass of db.leavePasses) {
    if (pass.status === 'active' && now >= new Date(pass.returnAt).getTime()) {
      pass.status = 'expired';
      changed = true;
    }
  }
  return changed;
}

function activeLeaveForStudent(reg) {
  const now = Date.now();
  return (
    db.leavePasses.find(
      (p) =>
        p.studentReg === reg &&
        p.status === 'active' &&
        now < new Date(p.returnAt).getTime(),
    ) || null
  );
}

function ensureTodayTimestamps(dateStr) {
  if (!db.attendanceToday || db.attendanceToday.date !== dateStr) {
    db.attendanceToday = { date: dateStr, timestamps: {} };
  }
  return db.attendanceToday.timestamps;
}

function buildAttendanceSnapshot(dateStr = todayISO()) {
  const yearStr = String(parseDateParts(dateStr).year);
  const dayIdx = dayOfYearIndex(dateStr);
  const tsMap = db.attendanceToday?.date === dateStr ? db.attendanceToday.timestamps : {};
  const hostlers = db.students.filter((s) => s.category === 'hostel');

  const students = hostlers.map((s) => {
    const activeLeave = activeLeaveForStudent(s.registrationNumber);
    let code = getAttendanceCode(yearStr, s.registrationNumber, dayIdx);
    if (activeLeave && code === 0) code = 3;
    const status = ATT_CODE_TO_STATUS[code] || 'unanswered';
    return {
      registrationNumber: s.registrationNumber,
      name: s.name,
      department: s.department,
      year: s.year,
      phone: s.phone || '',
      parentName: s.parentName || '',
      parentPhone: s.parentPhone || '',
      mentorName: s.mentorName || '',
      hostelName: s.hostelName || 'Main Hostel',
      roomNumber: (s.roomNumber || 'Unassigned').toUpperCase(),
      photoInitials: s.photoInitials,
      photoUrl: s.photoUrl || null,
      status,
      markedAt: tsMap[s.registrationNumber] || null,
      activeLeave,
      yearSummary: getYearSummary(yearStr, s.registrationNumber),
    };
  });

  const blockMap = new Map();
  for (const b of HOSTEL_BLOCKS) {
    const roomMap = new Map();
    for (const r of b.rooms) {
      roomMap.set(r.toUpperCase(), []);
    }
    blockMap.set(b.block, roomMap);
  }

  for (const st of students) {
    const blockName = st.hostelName || 'Main Hostel';
    if (!blockMap.has(blockName)) blockMap.set(blockName, new Map());
    const rMap = blockMap.get(blockName);
    const rNo = st.roomNumber || 'Unassigned';
    if (!rMap.has(rNo)) rMap.set(rNo, []);
    rMap.get(rNo).push(st);
  }

  const blocks = [];
  for (const [blockName, rMap] of blockMap.entries()) {
    const rooms = [...rMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([roomNumber, members]) => ({
        block: blockName,
        roomNumber,
        memberCount: members.length,
        presentCount: members.filter((m) => m.status === 'present').length,
        absentCount: members.filter((m) => m.status === 'absent').length,
        unansweredCount: members.filter((m) => m.status === 'unanswered').length,
        leaveCount: members.filter((m) => m.status === 'on_leave').length,
        members,
      }));
    blocks.push({ block: blockName, roomCount: rooms.length, rooms });
  }

  const counts = {
    totalHostlers: students.length,
    present: students.filter((s) => s.status === 'present').length,
    absent: students.filter((s) => s.status === 'absent').length,
    unanswered: students.filter((s) => s.status === 'unanswered').length,
    onLeave: students.filter((s) => s.status === 'on_leave').length,
  };

  const absentOrUnanswered = students.filter(
    (s) => s.status === 'absent' || s.status === 'unanswered',
  );

  const storageBytesTotal = students.length * ATT_YEAR_BYTES;

  return {
    date: dateStr,
    year: yearStr,
    counts,
    storageBytesTotal,
    bytesPerStudentYear: ATT_YEAR_BYTES,
    blocks,
    students,
    absentOrUnanswered,
  };
}

app.get('/api/attendance', h(async (req, res) => {
  if (sweepLeavePasses()) await saveDb();
  const dateStr = req.query.date ? String(req.query.date) : todayISO();
  res.json({ ok: true, ...buildAttendanceSnapshot(dateStr) });
}));

app.get('/api/attendance/student/:reg', h(async (req, res) => {
  if (sweepLeavePasses()) await saveDb();
  const s = findStudent(req.params.reg);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  const dateStr = req.query.date ? String(req.query.date) : todayISO();
  const yearStr = String(parseDateParts(dateStr).year);
  const dayIdx = dayOfYearIndex(dateStr);
  const activeLeave = activeLeaveForStudent(s.registrationNumber);
  let code = getAttendanceCode(yearStr, s.registrationNumber, dayIdx);
  if (activeLeave && code === 0) code = 3;
  const tsMap = db.attendanceToday?.date === dateStr ? db.attendanceToday.timestamps : {};

  // Decode last 14 days from compact 92-byte bitset
  const recent = [];
  for (let offset = 0; offset < 14; offset += 1) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - offset);
    const iso = d.toISOString().slice(0, 10);
    const yStr = iso.slice(0, 4);
    const idx = dayOfYearIndex(iso);
    const c = getAttendanceCode(yStr, s.registrationNumber, idx);
    recent.push({ date: iso, status: ATT_CODE_TO_STATUS[c] || 'unanswered' });
  }

  res.json({
    ok: true,
    date: dateStr,
    registrationNumber: s.registrationNumber,
    category: s.category,
    hostelName: s.hostelName || null,
    roomNumber: s.roomNumber || null,
    status: ATT_CODE_TO_STATUS[code] || 'unanswered',
    markedAt: tsMap[s.registrationNumber] || null,
    activeLeave,
    yearSummary: getYearSummary(yearStr, s.registrationNumber),
    recent,
  });
}));

app.post('/api/attendance/mark', h(async (req, res) => {
  const { registrationNumber, status, date, by } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  if (s.category !== 'hostel') {
    return res.status(400).json({ ok: false, error: 'Attendance applies to hostel students only.' });
  }
  const cleanStatus = String(status || '').trim();
  if (!['present', 'absent', 'unanswered', 'on_leave'].includes(cleanStatus)) {
    return res.status(400).json({ ok: false, error: 'Invalid attendance status.' });
  }
  const dateStr = date ? String(date) : todayISO();
  const yearStr = String(parseDateParts(dateStr).year);
  const dayIdx = dayOfYearIndex(dateStr);
  setAttendanceCode(yearStr, s.registrationNumber, dayIdx, ATT_STATUS_TO_CODE[cleanStatus]);
  const tsMap = ensureTodayTimestamps(dateStr);
  const nowIso = new Date().toISOString();
  if (cleanStatus === 'unanswered') delete tsMap[s.registrationNumber];
  else tsMap[s.registrationNumber] = nowIso;
  await saveDb();
  res.json({
    ok: true,
    date: dateStr,
    registrationNumber: s.registrationNumber,
    status: cleanStatus,
    markedAt: tsMap[s.registrationNumber] || null,
    by: by || 'student',
    yearSummary: getYearSummary(yearStr, s.registrationNumber),
  });
}));

app.get('/api/attendance/year', h(async (req, res) => {
  if (sweepLeavePasses()) await saveDb();
  const yearStr = req.query.year ? String(req.query.year) : String(parseDateParts(todayISO()).year);
  const hostlers = db.students.filter((s) => s.category === 'hostel');
  const records = hostlers.map((s) => ({
    registrationNumber: s.registrationNumber,
    name: s.name,
    hostelName: s.hostelName || 'Main Hostel',
    roomNumber: (s.roomNumber || 'Unassigned').toUpperCase(),
    phone: s.phone || '',
    parentName: s.parentName || '',
    parentPhone: s.parentPhone || '',
    summary: getYearSummary(yearStr, s.registrationNumber),
  }));
  res.json({
    ok: true,
    year: yearStr,
    bytesPerStudentYear: ATT_YEAR_BYTES,
    totalBytes: records.length * ATT_YEAR_BYTES,
    records,
  });
}));

app.get('/api/leave-passes', h(async (req, res) => {
  if (sweepLeavePasses()) await saveDb();
  const reg = req.query.reg ? String(req.query.reg).trim() : null;
  let list = [...db.leavePasses].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (reg) list = list.filter((p) => p.studentReg === reg);
  const enriched = list.map((p) => {
    const s = findStudent(p.studentReg);
    return {
      ...p,
      studentName: s ? s.name : p.studentReg,
      hostelName: s ? s.hostelName : null,
      roomNumber: s ? s.roomNumber : null,
      phone: s ? s.phone : null,
    };
  });
  const activeLeave = reg ? enriched.find((p) => p.status === 'active') || null : null;
  res.json({ ok: true, activeLeave, passes: enriched });
}));

app.post('/api/leave-passes', h(async (req, res) => {
  if (sweepLeavePasses()) await saveDb();
  const { registrationNumber, leaveAt, returnAt, reason } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  if (s.category !== 'hostel') {
    return res.status(400).json({ ok: false, error: 'Leave tokens are for hostel students only.' });
  }
  const leaveMs = new Date(leaveAt || Date.now()).getTime();
  const returnMs = new Date(returnAt || '').getTime();
  if (!Number.isFinite(leaveMs) || !Number.isFinite(returnMs) || returnMs <= leaveMs) {
    return res.status(400).json({ ok: false, error: 'Return date & time must be after leaving date & time.' });
  }
  for (const existing of db.leavePasses) {
    if (existing.studentReg === s.registrationNumber && existing.status === 'active') {
      existing.status = 'expired';
    }
  }
  db.counters.leave = (db.counters.leave || 0) + 1;
  const pass = {
    id: `lv-${Date.now()}`,
    token: `LV-${1000 + db.counters.leave}`,
    studentReg: s.registrationNumber,
    studentName: s.name,
    hostelName: s.hostelName || 'Hostel',
    roomNumber: s.roomNumber || '',
    leaveAt: new Date(leaveMs).toISOString(),
    returnAt: new Date(returnMs).toISOString(),
    reason: String(reason || 'Hostel leave').trim().slice(0, 200),
    status: 'active',
    createdAt: new Date().toISOString(),
    returnedAt: null,
  };
  db.leavePasses.unshift(pass);

  // Mark overlapping dates in byte-packed attendance store as on_leave (code 3)
  const startDay = new Date(leaveMs);
  startDay.setUTCHours(0, 0, 0, 0);
  const endDay = new Date(returnMs);
  endDay.setUTCHours(0, 0, 0, 0);
  for (let ms = startDay.getTime(); ms <= endDay.getTime() && ms <= startDay.getTime() + 60 * 86400000; ms += 86400000) {
    const iso = new Date(ms).toISOString().slice(0, 10);
    setAttendanceCode(iso.slice(0, 4), s.registrationNumber, dayOfYearIndex(iso), 3);
  }
  await saveDb();
  res.json({ ok: true, pass });
}));

app.post('/api/leave-passes/:id/return', h(async (req, res) => {
  const pass = db.leavePasses.find((p) => p.id === req.params.id || p.token === req.params.id);
  if (!pass) return res.status(404).json({ ok: false, error: 'Leave ticket not found.' });
  pass.status = 'returned';
  pass.returnedAt = new Date().toISOString();
  await saveDb();
  res.json({ ok: true, pass });
}));

/* --------------------------------------------------------------- misc */

app.use((req, res) => {
  res.status(404).json({ ok: false, error: `Unknown endpoint: ${req.method} ${req.path}` });
});

/* eslint-disable no-unused-vars */
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ ok: false, error: 'Internal server error.' });
});

function lanIP() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const i of ifaces[name] || []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return '127.0.0.1';
}

/* Export the Express app for Vercel (@vercel/node); only listen when run directly. */
module.exports = app;

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    const ip = lanIP();
    console.log('--------------------------------------------------');
    console.log(' SVCT backend running');
    console.log(`  local:   http://localhost:${PORT}`);
    console.log(`  network: http://${ip}:${PORT}`);
    console.log(`  storage: ${REMOTE ? 'Upstash Redis (remote)' : `local file (${DB_FILE})`}`);
    console.log('--------------------------------------------------');
  });
}
