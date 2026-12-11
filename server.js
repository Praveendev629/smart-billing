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
const app = express();

const KV_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_URL || '';
const KV_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_TOKEN || '';
const REMOTE = Boolean(KV_URL && KV_TOKEN);
const DB_KEY = 'svct-db';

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
    counters: { problem: 0, mark: 3 },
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

function withStudentName(problem) {
  const s = db.students.find((x) => x.registrationNumber === problem.studentReg);
  const ageMs = Date.now() - new Date(problem.submittedAt).getTime();
  return {
    ...problem,
    studentName: s ? s.name : 'Unknown student',
    studentPhoto: s ? s.photoUrl : null,
    studentInitials: s ? s.photoInitials : '?',
    studentDepartment: s ? s.department : null,
    studentYear: s ? s.year : null,
    studentCategory: s ? s.category : null,
    studentPhone: s ? s.phone : null,
    studentRoom: s ? s.roomNumber : null,
    studentHostel: s ? s.hostelName : null,
    ageHours: Math.round(ageMs / 36e5),
    forwardedToPrincipal: problem.status !== 'resolved' && ageMs > 24 * 36e5,
  };
}

function findStudent(reg) {
  return db.students.find((s) => s.registrationNumber === String(reg || '').trim());
}

/* ------------------------------------------------------ events & push */

async function logEvent(type, title, body) {
  const ev = { id: `ev-${Date.now()}-${Math.floor(Math.random() * 999)}`, type, title, body, at: new Date().toISOString() };
  db.events.unshift(ev);
  if (db.events.length > 300) db.events.length = 300;
  await saveDb();
  await fanOutPush(ev).catch(() => {});
  return ev;
}

async function fanOutPush(ev) {
  const tokens = [...new Set(db.pushTokens.map((t) => (typeof t === 'string' ? t : t.token)).filter(Boolean))];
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
      return `${m.name}: ${fmt12(m.start)}–${fmt12(m.end)} (cutoff ${fmt12(m.cutoff)}, book ${fmt12(m.bookFrom)}–${fmt12(m.bookUntil)}${m.price ? `, ₹${m.price}` : ', Free'})`;
    })
    .join(' · ');
  const title =
    keysForSummary.length === 1
      ? `${db.meals[keysForSummary[0]].name} timings updated`
      : 'Meal timings updated';
  await logEvent('meals', title, summary);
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
  await logEvent('menu', title, summary);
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
  const { token, registrationNumber } = req.body || {};
  if (!token || typeof token !== 'string') return res.status(400).json({ ok: false, error: 'Push token is required.' });
  const reg = registrationNumber ? String(registrationNumber).trim() : null;
  db.pushTokens = db.pushTokens.filter((t) => {
    const tStr = typeof t === 'string' ? t : t.token;
    const tReg = typeof t === 'object' && t ? t.registrationNumber : null;
    if (tStr === token) return false;
    if (reg && tReg === reg) return false;
    return true;
  });
  db.pushTokens.push({ token, registrationNumber: reg, at: new Date().toISOString() });
  await saveDb();
  res.json({ ok: true, count: db.pushTokens.length });
}));

/* ------------------------------------------------------------ events */

app.get('/api/events', (req, res) => {
  const since = req.query.since ? new Date(String(req.query.since)).getTime() : 0;
  const list = db.events.filter((e) => new Date(e.at).getTime() > since);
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

/* ------------------------------------------------------------ problems */

app.get('/api/problems', (req, res) => {
  let list = db.problems.map(withStudentName);
  if (req.query.reg) list = list.filter((p) => p.studentReg === String(req.query.reg));
  list.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  res.json({ ok: true, problems: list });
});

app.get('/api/problems/:id', (req, res) => {
  const p = db.problems.find((x) => x.id === req.params.id || x.reference === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'Problem not found.' });
  res.json({ ok: true, problem: withStudentName(p) });
});

app.post('/api/problems', h(async (req, res) => {
  const { registrationNumber, category, description, location } = req.body || {};
  const s = findStudent(registrationNumber);
  if (!s) return res.status(404).json({ ok: false, error: 'Student not found.' });
  if (!description || String(description).trim().length < 8) {
    return res.status(400).json({ ok: false, error: 'Please describe the problem in at least a few words.' });
  }
  db.counters.problem += 1;
  const nowIso = new Date().toISOString();
  const problem = {
    id: `p-${Date.now()}`,
    reference: `CMP-${2044 + db.counters.problem}`,
    studentReg: s.registrationNumber,
    category: category || 'other',
    description: String(description).slice(0, 800),
    location: location || 'Main Mess',
    status: 'submitted',
    submittedAt: nowIso,
    lastUpdate: nowIso,
    updates: [{ status: 'submitted', message: 'Complaint received by the portal.', at: nowIso }],
  };
  db.problems.unshift(problem);
  await saveDb();
  res.json({ ok: true, problem: withStudentName(problem) });
}));

app.patch('/api/problems/:id', h(async (req, res) => {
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
  res.json({ ok: true, problem: withStudentName(p) });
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

app.get('/api/stats', (req, res) => {
  const date = req.query.date || todayISO();
  const todays = db.marks.filter((m) => m.date === date);
  const byMeal = {};
  for (const m of todays) byMeal[m.mealType] = (byMeal[m.mealType] || 0) + 1;
  const hostler = todays.filter((m) => {
    const s = findStudent(m.studentReg);
    return s && s.category === 'hostel';
  }).length;
  res.json({
    ok: true,
    date,
    totalMeals: todays.length,
    hostlerMeals: hostler,
    dayScholarMeals: todays.length - hostler,
    byMeal,
    students: db.students.length,
    openProblems: db.problems.filter((p) => p.status !== 'resolved').length,
  });
});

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
