'use strict';
/* ============================================================
 * ГОЛДА РАН — single-file game server
 * Версия: этап 1 (безопасность, серверные проверки, новые команды)
 * ============================================================ */
const path = require('node:path');
const __nativeRequire = require;
const FEATURES = __nativeRequire('./features-server.js');
const __modules = Object.create(null);
const __cache = Object.create(null);
function __define(id, factory) {
  __modules[id] = factory;
}
function __require(id) {
  if (!id.startsWith('./')) return __nativeRequire(id);
  if (__cache[id]) return __cache[id].exports;
  const factory = __modules[id];
  if (!factory) throw new Error('[bundle] module not found: ' + id);
  const module = { exports: {} };
  __cache[id] = module;
  const dir = id === './server' ? __dirname : path.join(__dirname, 'src');
  factory(module, module.exports, __require, dir);
  return module.exports;
}
__define('./src/util', function (module, exports, require, __dirname) {
'use strict';
const crypto = require('node:crypto');
class ApiError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}
function randomId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}
function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}
function weekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function parseDuration(raw) {
  if (!raw) return null;
  const value = String(raw).trim().toLowerCase();
  if (value === 'perm' || value === 'permanent' || value === 'forever') return 100 * 365 * 86400000;
  if (/^\d+$/.test(value)) return Number(value) * 60000; // bare number = minutes
  const match = /^(\d+)\s*(s|sec|m|min|h|hour|d|day|w|week)$/.exec(value);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2];
  const table = {
    s: 1000, sec: 1000,
    m: 60000, min: 60000,
    h: 3600000, hour: 3600000,
    d: 86400000, day: 86400000,
    w: 604800000, week: 604800000,
  };
  return n * table[unit];
}
function formatGold(n) {
  return String(Math.trunc(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function sanitizeText(raw, max = 200) {
  return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}
function tokenize(line) {
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(line || '')))) {
    tokens.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  }
  return tokens;
}
function clampInt(value, min, max, fallback = 0) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
/** Weighted pick. entries: [{weight, ...}] */
function weightedPick(entries, rng = Math.random) {
  const total = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
  if (total <= 0) return entries[0];
  let roll = rng() * total;
  for (const entry of entries) {
    roll -= Math.max(0, entry.weight);
    if (roll <= 0) return entry;
  }
  return entries[entries.length - 1];
}
module.exports = {
  ApiError,
  randomId,
  todayKey,
  weekKey,
  parseDuration,
  formatGold,
  sanitizeText,
  tokenize,
  clampInt,
  weightedPick,
};
});
__define('./src/config', function (module, exports, require, __dirname) {
'use strict';
/**
 * Server-side game configuration. Single source of truth for
 * skins, gold packs, event definitions and casino odds: the client downloads
 * it from /api/config at boot.
 */
const SKINS = [
  { id: 'default', name: 'Кобельджон', price: 0, preview: '🧑‍🎓', desc: 'Обычный пацан с рюкзаком' },
  { id: 'default_gold', name: 'Золотой Кобельджон', price: 1000, preview: '👑', desc: 'Кобельджон, но из золота' },
  { id: 'golda', name: 'Голдаджон', price: 750, preview: '👨🏿', desc: 'Тёмная кожа, цепь, без рубашки' },
  { id: 'golda_gold', name: 'Золотой Голдаджон', price: 1500, preview: '🏆', desc: 'Голдаджон из чистого золота' },
  { id: 'man', name: 'Джорш Флоид', price: 2000, preview: '🧔🏿', desc: 'Чёрное худи с серым узором' },
  { id: 'man_gold', name: 'Золотой Джорш Флоид', price: 3500, preview: '🌟', desc: 'Тот же мужик, но золотой' },
  { id: 'putin', name: 'Путин', price: 2430, preview: '🕴️', desc: 'Чёрный костюм, белая рубашка, красный галстук' },
  { id: 'putin_gold', name: 'Золотой Путин', price: 5000, preview: '👑', desc: 'Тот же костюм, но из золота' },
  { id: 'tomperl', name: 'Том Перл', price: 2500, preview: '🍽️', desc: 'Без рубашки, с тарелкой' },
  { id: 'tomperl_gold', name: 'Золотой Том Перл', price: 5500, preview: '🌟', desc: 'Том Перл из чистого золота' },
];
const PACKS = [
  { amount: 100, label: '100' },
  { amount: 1000, label: '1.000' },
  { amount: 10000, label: '10.000' },
  { amount: 100000, label: '100.000' },
  { amount: 1000000, label: '1.000.000' },
];
// Moderator can only use the two first packs, and only within these limits.
const MODERATOR_PACK_LIMITS = {
  100: { per: 'day', count: 5 },
  1000: { per: 'week', count: 1 },
};
const EVENTS = [
  { id: 'gold2', kind: 'gold', mult: 2, name: 'x2 голда', emoji: '🪙', aliases: ['x2gold', 'goldx2', '2gold', 'gold2'] },
  { id: 'luck2', kind: 'luck', mult: 2, name: 'x2 удача', emoji: '🍀', aliases: ['x2luck', 'luckx2', '2luck', 'luck2'] },
  { id: 'snow', kind: 'snow', mult: 1, name: 'Снег', emoji: '❄️', aliases: ['snow', 'sneg', 'снег'] },
  { id: 'gold5', kind: 'gold', mult: 5, name: 'x5 голда', emoji: '🪙', aliases: ['x5gold', 'goldx5', '5gold', 'gold5'] },
  { id: 'luck5', kind: 'luck', mult: 5, name: 'x5 удача', emoji: '🍀', aliases: ['x5luck', 'luckx5', '5luck', 'luck5'] },
  { id: 'gold10', kind: 'gold', mult: 10, name: 'x10 голда', emoji: '🪙', aliases: ['x10gold', 'goldx10', '10gold', 'gold10'] },
  { id: 'luck10', kind: 'luck', mult: 10, name: 'x10 удача', emoji: '🍀', aliases: ['x10luck', 'luckx10', '10luck', 'luck10'] },
  { id: 'gold20', kind: 'gold', mult: 20, name: 'x20 голда', emoji: '🪙', aliases: ['x20gold', 'goldx20', '20gold', 'gold20'] },
  { id: 'luck20', kind: 'luck', mult: 20, name: 'x20 удача', emoji: '🍀', aliases: ['x20luck', 'luckx20', '20luck', 'luck20'] },
  { id: 'luck9999', kind: 'luck', mult: 9999, name: 'x9999 удача', emoji: '🍀', aliases: ['x9999luck', 'luckx9999', '9999luck', 'luck9999'] },
  { id: 'gold9999', kind: 'gold', mult: 9999, name: 'x9999 голда', emoji: '🪙', aliases: ['x9999gold', 'goldx9999', '9999gold', 'gold9999'] },
  { id: 'immunity', kind: 'immunity', mult: 1, name: 'Иммунитет', emoji: '🛡️', aliases: ['immunity', 'immune', 'иммунитет'] },
  { id: 'dist2', kind: 'distance', mult: 2, name: 'x2 метры', emoji: '📏', aliases: ['x2dist', 'distx2', '2dist', 'dist2', 'x2distance', 'x2meters', 'x2метры', 'метры'] },
];
const CASINO = {
  minBet: 1,
  maxBet: 50,
  roulette: {
    symbols: [
      { id: 'cherry', emoji: '🍒', weight: 30 },
      { id: 'lemon', emoji: '🍋', weight: 25 },
      { id: 'bell', emoji: '🔔', weight: 18 },
      { id: 'star', emoji: '⭐', weight: 12 },
      { id: 'diamond', emoji: '💎', weight: 9 },
      { id: 'seven', emoji: '7️⃣', weight: 6 },
    ],
    // Почти всегда выигрыш, но максимум x3.
    winChance: 0.88,
    tripleChance: 0.2,
    twoOfKind: 2,
    threeOfKind: 3,
  },
  wheel: {
    // Минимум x0 — полноценный проигрыш. Шанс проигрыша не маленький.
    sectors: [
      { label: '-1', mult: -3, weight: 10 },
      { label: 'x0', mult: 0, weight: 30 },
      { label: 'x1', mult: 1, weight: 15 },
      { label: 'x1.5', mult: 1.5, weight: 15 },
      { label: 'x2', mult: 2, weight: 15 },
      { label: 'x3', mult: 3, weight: 15 },
    ],
  },
};
const RANKS = {
  player: { label: 'Игрок', level: 0 },
  moderator: { label: 'Модератор', level: 1 },
  admin: { label: 'Админ', level: 2 },
};
const LIMITS = {
  moderatorEventMinutes: 10,
  moderatorEventsPerDay: 1,
  moderatorBanDays: 7,
  adminEventMaxMinutes: 525600,
  minBet: CASINO.minBet,
  maxBet: CASINO.maxBet,
};
const EVENT_BY_ALIAS = new Map();
for (const ev of EVENTS) {
  for (const alias of ev.aliases) EVENT_BY_ALIAS.set(alias.toLowerCase(), ev);
  EVENT_BY_ALIAS.set(ev.id.toLowerCase(), ev);
}
function normalizeEventName(raw) {
  if (!raw) return null;
  const key = String(raw).toLowerCase().replace(/[_\-\s]/g, '');
  return EVENT_BY_ALIAS.get(key) || null;
}
function findSkin(id) {
  return SKINS.find((s) => s.id === id) || null;
}
module.exports = {
  SKINS,
  PACKS,
  MODERATOR_PACK_LIMITS,
  EVENTS,
  CASINO,
  RANKS,
  LIMITS,
  normalizeEventName,
  findSkin,
};
});
__define('./src/db', function (module, exports, require, __dirname) {
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const APP_DATA_DIR = path.join(__dirname, '..', 'data');
function resolveDataDir() {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR);
  if (process.env.RAILWAY_VOLUME_MOUNT_PATH) return path.resolve(process.env.RAILWAY_VOLUME_MOUNT_PATH);
  try {
    // Railway volumes are usually mounted at /data. Use it automatically even
    // if DATA_DIR was forgotten in the dashboard.
    if (process.platform !== 'win32' && fs.existsSync('/data') && fs.statSync('/data').isDirectory()) {
      return '/data';
    }
  } catch { /* ignore */ }
  return APP_DATA_DIR;
}
const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
let lastArchiveAt = 0;
function defaultDb() {
  return {
    version: 1,
    createdAt: Date.now(),
    users: {},
    sessions: {},
    events: [],
    announcements: [],
    promos: {},
    deleted: {},
    ipBans: {},
    audit: [],
    meta: { version: '1.0.0', bootAt: Date.now() },
  };
}
function migrate(db) {
  const base = defaultDb();
  for (const key of Object.keys(base)) {
    if (db[key] === undefined) db[key] = base[key];
  }
  if (!db.promos || typeof db.promos !== 'object') db.promos = {};
  for (const user of Object.values(db.users || {})) {
    if (!Array.isArray(user.skins)) user.skins = ['default', 'golda'];
    if (!user.skin) user.skin = 'default';
    if (!Number.isFinite(user.gold)) user.gold = 0;
    if (!Number.isFinite(user.best)) user.best = 0;
    if (!Number.isFinite(user.kickSeq)) user.kickSeq = 0;
    if (!user.packs) user.packs = { day: '', daily: {}, week: '', weekly: {} };
    if (!user.casinoStreak || typeof user.casinoStreak !== 'object') user.casinoStreak = { roulette: 0, wheel: 0 };
    if (typeof user.banCount !== 'number') user.banCount = 0;
    if (!Array.isArray(user.banHistory)) user.banHistory = [];
    if (typeof user.lastIp !== 'string') user.lastIp = '';
    if (typeof user.country !== 'string') user.country = '';
    if (typeof user.passwordChangedAt !== 'number') user.passwordChangedAt = 0;
    if (!Number.isFinite(user.bannedUntil)) user.bannedUntil = 0;
    if (typeof user.banReason !== 'string') user.banReason = '';
    if (!user.rank) user.rank = 'player';
    if (typeof user.regCountry !== 'string') user.regCountry = user.country || '';
    if (!Array.isArray(user.loginLog)) user.loginLog = [];
    if (!Number.isFinite(user.lastPing)) user.lastPing = 0;
    if (!Number.isFinite(user.pingAt)) user.pingAt = 0;
    if (!Number.isFinite(user.lastLoginAt)) user.lastLoginAt = 0;
    if (typeof user.lbHidden !== 'boolean') user.lbHidden = false;
    if (!Number.isFinite(user.suspicion)) user.suspicion = 0;
  }
  if (!db.meta.lbSalt) db.meta.lbSalt = require('node:crypto').randomBytes(12).toString('hex');
  return db;
}
function readJson(file) {
  return migrate(JSON.parse(fs.readFileSync(file, 'utf8')));
}
function writeAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
function backupFiles() {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    return fs.readdirSync(BACKUP_DIR)
      .filter((name) => /^db-\d{8}-\d{4}\.json$/.test(name))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}
function latestBackupFile() {
  const latest = path.join(BACKUP_DIR, 'latest.json');
  if (fs.existsSync(latest)) return latest;
  const archives = backupFiles();
  return archives.length ? path.join(BACKUP_DIR, archives[0]) : '';
}
function writeBackup(db, force = false) {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    writeAtomic(path.join(BACKUP_DIR, 'latest.json'), db);
    const now = Date.now();
    if (force || now - lastArchiveAt > 10 * 60000) {
      const date = new Date(now);
      const pad = (value) => String(value).padStart(2, '0');
      const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
      writeAtomic(path.join(BACKUP_DIR, `db-${stamp}.json`), db);
      lastArchiveAt = now;
      for (const old of backupFiles().slice(40)) {
        try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch { /* ignore */ }
      }
    }
  } catch (error) {
    console.error('[db] backup failed:', error.message);
  }
}
function restoreFromLatest(force = false) {
  const latest = latestBackupFile();
  if (!latest) return null;
  try {
    const db = readJson(latest);
    writeAtomic(DB_FILE, db);
    console.log(`[db] restored from backup: ${latest}`);
    lastArchiveAt = Date.now();
    if (!force) return db;
    writeBackup(db, true);
    return db;
  } catch (error) {
    console.error('[db] backup restore failed:', error.message);
    return null;
  }
}
function importLegacyDb() {
  const candidates = [
    process.env.DB_IMPORT_PATH,
    path.join(__dirname, '..', 'data', 'db.json'),
    path.join(__dirname, 'data', 'db.json'),
    path.join(process.cwd(), 'data', 'db.json'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const file = path.resolve(candidate);
    if (file === path.resolve(DB_FILE) || !fs.existsSync(file)) continue;
    try {
      const db = readJson(file);
      if (!db.users || !Object.keys(db.users).length) continue;
      writeAtomic(DB_FILE, db);
      console.log(`[db] imported legacy database: ${file}`);
      return db;
    } catch (error) {
      console.error(`[db] legacy import failed (${file}):`, error.message);
    }
  }
  return null;
}
function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const restored = restoreFromLatest();
    if (restored) return restored;
    const imported = importLegacyDb();
    if (imported) return imported;
    const db = defaultDb();
    saveDb(db);
    return db;
  }
  try {
    return readJson(DB_FILE);
  } catch (error) {
    const broken = `${DB_FILE}.broken-${Date.now()}`;
    try { fs.copyFileSync(DB_FILE, broken); } catch { /* ignore */ }
    console.error('[db] cannot read db.json. Old file:', broken, error.message);
    const restored = restoreFromLatest();
    if (restored) return restored;
    const db = defaultDb();
    saveDb(db);
    return db;
  }
}
function saveDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeAtomic(DB_FILE, db);
  writeBackup(db);
}
function storageInfo() {
  let dbSize = 0;
  try { dbSize = fs.statSync(DB_FILE).size; } catch { /* ignore */ }
  const backups = backupFiles();
  const persistent = Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH) || DATA_DIR === '/data';
  return {
    dataDir: DATA_DIR,
    dbFile: DB_FILE,
    persistent,
    volumeMounted: Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH) || DATA_DIR === '/data',
    dbExists: fs.existsSync(DB_FILE),
    dbSize,
    backupCount: backups.length,
    latestBackup: latestBackupFile(),
    backups: backups.slice(0, 5),
  };
}
module.exports = {
  loadDb,
  saveDb,
  storageInfo,
  backupNow: (db) => writeBackup(db, true),
  DB_FILE,
  DATA_DIR,
  BACKUP_DIR,
};
});
__define('./src/accounts', function (module, exports, require, __dirname) {
'use strict';
const crypto = require('node:crypto');
const { ApiError, randomId } = require('./src/util');
const DEFAULT_SKINS = ['default'];
const SCRYPT_KEYLEN = 64;
const SESSION_TTL = 60 * 86400000;
function validatePassword(password) {
  const value = String(password == null ? '' : password);
  if (value.length < 6) throw new ApiError(400, 'bad_password', 'Пароль должен быть не короче 6 символов');
  if (value.length > 128) throw new ApiError(400, 'bad_password', 'Слишком длинный пароль');
  return value;
}
function setPassword(user, password) {
  const value = validatePassword(password);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(value, salt, SCRYPT_KEYLEN).toString('hex');
  user.passwordSalt = salt;
  user.passwordHash = hash;
  user.passwordChangedAt = Date.now();
}
function verifyPassword(user, password) {
  if (!user || !user.passwordHash || !user.passwordSalt) return false;
  const value = String(password == null ? '' : password);
  if (!value) return false;
  const hash = crypto.scryptSync(value, user.passwordSalt, SCRYPT_KEYLEN);
  const expected = Buffer.from(user.passwordHash, 'hex');
  if (hash.length !== expected.length) return false;
  return crypto.timingSafeEqual(hash, expected);
}
function generateHvid(db) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const hvid = String(100000 + Math.floor(Math.random() * 900000));
    if (!db.users[hvid] && !(db.deleted && db.deleted[hvid])) return hvid;
  }
  throw new ApiError(500, 'hvid_exhausted', 'Не удалось создать HVID');
}
function createUser(db, deviceId) {
  const hvid = generateHvid(db);
  const now = Date.now();
  const user = {
    hvid,
    deviceId: deviceId || null,
    rank: 'player',
    gold: 0,
    best: 0,
    runs: 0,
    skins: [...DEFAULT_SKINS],
    skin: 'default',
    createdAt: now,
    lastSeen: now,
    lastIp: '',
    country: '',
    regCountry: '',
    loginLog: [],
    lastPing: 0,
    pingAt: 0,
    lastLoginAt: 0,
    lbHidden: false,
    suspicion: 0,
    run: null,
    banCount: 0,
    banHistory: [],
    passwordChangedAt: 0,
    bannedUntil: 0,
    banReason: '',
    kickSeq: 0,
    packs: { day: '', daily: {}, week: '', weekly: {} },
    eventDay: '',
    promoUsed: [],
    casinoStreak: { roulette: 0, wheel: 0 },
  };
  db.users[hvid] = user;
  return user;
}
function createSession(db, user) {
  const token = randomId(24);
  db.sessions[token] = {
    hvid: user.hvid,
    kickSeq: user.kickSeq,
    createdAt: Date.now(),
  };
  // Не больше 8 живых сессий на аккаунт: самые старые закрываются.
  const mine = Object.entries(db.sessions)
    .filter(([, session]) => session.hvid === user.hvid)
    .sort((a, b) => a[1].createdAt - b[1].createdAt);
  while (mine.length > 8) delete db.sessions[mine.shift()[0]];
  return token;
}
function publicProfile(user) {
  return {
    nick: user.nick || '',
    hvid: user.hvid,
    rank: user.rank,
    gold: Math.trunc(user.gold),
    best: Math.trunc(user.best),
    runs: user.runs | 0,
    skins: user.skins,
    skin: user.skin,
    createdAt: user.createdAt,
    bannedUntil: user.bannedUntil || 0,
    kickSeq: user.kickSeq | 0,
    hasPassword: Boolean(user.passwordHash),
  };
}
function getToken(req) {
  const header = req.headers.authorization || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return null;
}
/** Реальный IP клиента. Берём адрес, добавленный доверенным прокси (TRUST_PROXY_HOPS, по умолчанию 1). */
function clientIp(req) {
  const hops = process.env.TRUST_PROXY_HOPS === undefined ? 1 : Math.max(0, Number(process.env.TRUST_PROXY_HOPS) || 0);
  const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  let ip = '';
  if (hops > 0 && parts.length) ip = parts[Math.max(0, parts.length - hops)];
  if (!ip) ip = String(req.socket?.remoteAddress || '');
  return ip.replace(/^::ffff:/, '').slice(0, 64);
}
function socketIp(req) {
  return String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64);
}
function clientCountry(req) {
  const header = req.headers['cf-ipcountry'] || req.headers['x-country-code'] || req.headers['x-vercel-ip-country'] || req.headers['x-geo-country'] || '';
  return String(header).trim().toUpperCase().slice(0, 2);
}
function touchClient(user, req) {
  if (!user) return;
  const ip = clientIp(req);
  if (ip) user.lastIp = ip;
  else if (!user.lastIp) user.lastIp = socketIp(req);
  const country = clientCountry(req);
  if (country) user.country = country;
}
function randomPassword(length = 10) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}
function resolveSession(db, req) {
  const token = getToken(req);
  if (!token) throw new ApiError(401, 'unauthorized', 'Нужен вход в аккаунт');
  const session = db.sessions[token];
  if (!session) throw new ApiError(401, 'unauthorized', 'Сессия истекла');
  if (Date.now() - (session.createdAt || 0) > SESSION_TTL) {
    delete db.sessions[token];
    throw new ApiError(401, 'unauthorized', 'Сессия истекла');
  }
  const user = db.users[session.hvid];
  if (!user) {
    const gone = db.deleted && db.deleted[session.hvid];
    delete db.sessions[token];
    if (gone) {
      gone.noticed = true;
      throw new ApiError(403, 'account_deleted', 'Ваш аккаунт удалён', { deletedAt: gone.at, reason: gone.reason, hvid: gone.hvid });
    }
    throw new ApiError(401, 'unauthorized', 'Аккаунт не найден');
  }
  return { token, session, user };
}
function checkBan(user) {
  if (user.bannedUntil && user.bannedUntil > Date.now()) {
    throw new ApiError(403, 'banned', 'Вы забанены', {
      until: user.bannedUntil,
      reason: user.banReason || 'без причины',
    });
  }
}
/** Auth for normal player endpoints. */
function auth(db, req) {
  const result = resolveSession(db, req);
  checkBan(result.user);
  result.user.lastSeen = Date.now();
  touchClient(result.user, req);
  return result;
}
/** Auth for admin/command endpoints. */
function authStaff(db, req, minRank = 'moderator') {
  const result = auth(db, req);
  const levels = { player: 0, moderator: 1, admin: 2 };
  if ((levels[result.user.rank] || 0) < levels[minRank]) {
    throw new ApiError(403, 'forbidden', 'Недостаточно прав');
  }
  return result;
}
module.exports = {
  DEFAULT_SKINS,
  generateHvid,
  createUser,
  createSession,
  publicProfile,
  touchClient,
  clientIp,
  randomPassword,
  resolveSession,
  auth,
  authStaff,
  checkBan,
  validatePassword,
  setPassword,
  verifyPassword,
};
});
__define('./src/http', function (module, exports, require, __dirname) {
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}
function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}
function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Слишком большое тело запроса'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Некорректный JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}
function safeJoin(root, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const normalized = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(root, normalized);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (full !== root && !full.startsWith(prefix)) return null;
  return full;
}
function serveFile(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const noCache = ['.html', '.js', '.css', '.webmanifest', '.json'].includes(ext);
  const headers = {
    'Content-Type': type,
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  // Range-запросы нужны для музыки (Safari и перемотка).
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range && (range[1] || range[2])) {
    let start;
    let end;
    if (range[1] === '') {
      start = Math.max(0, stat.size - Number(range[2]));
      end = stat.size - 1;
    } else {
      start = Number(range[1]);
      end = range[2] === '' ? stat.size - 1 : Math.min(Number(range[2]), stat.size - 1);
    }
    if (start >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return true;
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end(), true;
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(filePath).pipe(res);
  return true;
}
/** Serves public/ and falls back to index.html for SPA routes. */
function serveStatic(req, res, root, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const clean = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = safeJoin(root, clean);
  if (filePath && serveFile(req, res, filePath)) return true;
  // SPA fallback only for extension-less paths.
  if (!path.extname(clean)) {
    return serveFile(req, res, path.join(root, 'index.html'));
  }
  return false;
}
module.exports = { sendJson, sendText, readJson, serveStatic, serveFile, MIME };
});
__define('./src/events', function (module, exports, require, __dirname) {
'use strict';
const { ApiError, todayKey, randomId, clampInt } = require('./src/util');
const { LIMITS, normalizeEventName } = require('./src/config');
function pruneEvents(db, now = Date.now()) {
  const before = db.events.length;
  db.events = db.events.filter((event) => event.endsAt > now);
  return db.events.length !== before;
}
function visibleEvents(db, user, now = Date.now()) {
  pruneEvents(db, now);
  return db.events.filter((event) => {
    if (event.endsAt <= now) return false;
    if (event.scope === 'global') return true;
    return event.hvid === user.hvid;
  });
}
function modifiers(db, user, now = Date.now()) {
  const active = visibleEvents(db, user, now);
  let gold = 1;
  let luck = 1;
  let snow = false;
  let immunity = false;
  let distance = 1;
  for (const event of active) {
    if (event.kind === 'distance') distance = Math.max(distance, event.mult);
    if (event.kind === 'gold') gold = Math.max(gold, event.mult);
    if (event.kind === 'luck') luck = Math.max(luck, event.mult);
    if (event.kind === 'snow') snow = true;
    if (event.kind === 'immunity') immunity = true;
  }
  return { gold, luck, snow, immunity, distance, active };
}
function startEvent(db, actor, params) {
  const def = normalizeEventName(params.name);
  if (!def) throw new ApiError(400, 'bad_event', `Неизвестный эвент: ${params.name}`);
  const scope = params.scope === 'global' || params.scope === 'server' ? 'global' : 'local';
  let targetHvid = null;
  if (scope === 'local') {
    targetHvid = String(params.hvid || '').trim();
    if (!targetHvid) throw new ApiError(400, 'bad_hvid', 'Для локального эвента нужен HVID');
    if (!db.users[targetHvid]) throw new ApiError(404, 'no_user', 'Игрок с таким HVID не найден');
  }
  let minutes;
  if (actor.rank === 'admin') {
    minutes = clampInt(params.minutes, 1, LIMITS.adminEventMaxMinutes, 30);
  } else if (actor.rank === 'moderator') {
    if (scope !== 'local') throw new ApiError(403, 'forbidden', 'Модератор может запускать эвент только локально');
    if (targetHvid !== actor.hvid) throw new ApiError(403, 'forbidden', 'Модератор может запускать эвент только себе');
    minutes = LIMITS.moderatorEventMinutes;
    const day = todayKey();
    if (actor.eventDay === day) {
      throw new ApiError(429, 'event_daily_limit', 'Модератор может запускать эвент только 1 раз в день');
    }
    actor.eventDay = day;
  } else {
    throw new ApiError(403, 'forbidden', 'Недостаточно прав');
  }
  const now = Date.now();
  const endsAt = now + minutes * 60000;
  // Replace an already running event of the same kind/scope/target.
  db.events = db.events.filter((event) => {
    if (event.name !== def.id) return true;
    if (event.scope !== scope) return true;
    if (scope === 'local' && event.hvid !== targetHvid) return true;
    return false;
  });
  const event = {
    id: randomId(6),
    name: def.id,
    kind: def.kind,
    mult: def.mult,
    label: def.name,
    emoji: def.emoji,
    scope,
    hvid: targetHvid,
    startedAt: now,
    endsAt,
    minutes,
    startedBy: actor.hvid,
  };
  db.events.push(event);
  return event;
}
function stopEvent(db, actor, params) {
  const def = normalizeEventName(params.name);
  if (!def) throw new ApiError(400, 'bad_event', `Неизвестный эвент: ${params.name}`);
  const scope = params.scope === 'global' || params.scope === 'server' ? 'global' : 'local';
  const targetHvid = scope === 'local' ? String(params.hvid || '').trim() : null;
  if (actor.rank !== 'admin') {
    if (scope !== 'local' || targetHvid !== actor.hvid) {
      throw new ApiError(403, 'forbidden', 'Модератор может останавливать только свои локальные эвенты');
    }
  }
  const before = db.events.length;
  db.events = db.events.filter((event) => {
    if (event.name !== def.id) return true;
    if (event.scope !== scope) return true;
    if (scope === 'local' && event.hvid !== targetHvid) return true;
    return false;
  });
  return before - db.events.length;
}
module.exports = { pruneEvents, visibleEvents, modifiers, startEvent, stopEvent };
});
__define('./src/packs', function (module, exports, require, __dirname) {
'use strict';
const { ApiError, todayKey, weekKey } = require('./src/util');
const { PACKS, MODERATOR_PACK_LIMITS } = require('./src/config');
function packDef(amount) {
  return PACKS.find((pack) => pack.amount === Number(amount)) || null;
}
function normalizeCounters(user) {
  if (!user.packs) user.packs = { day: '', daily: {}, week: '', weekly: {} };
  const day = todayKey();
  const week = weekKey();
  if (user.packs.day !== day) {
    user.packs.day = day;
    user.packs.daily = {};
  }
  if (user.packs.week !== week) {
    user.packs.week = week;
    user.packs.weekly = {};
  }
}
function packState(user) {
  normalizeCounters(user);
  const isAdmin = user.rank === 'admin';
  return PACKS.map((pack) => {
    if (isAdmin) return { ...pack, allowed: true, remaining: null, limit: null };
    const rule = MODERATOR_PACK_LIMITS[pack.amount];
    if (!rule) return { ...pack, allowed: false, remaining: 0, limit: null, locked: true };
    const used = rule.per === 'day'
      ? (user.packs.daily[pack.amount] || 0)
      : (user.packs.weekly[pack.amount] || 0);
    const remaining = Math.max(0, rule.count - used);
    return { ...pack, allowed: remaining > 0, remaining, limit: rule.count, period: rule.per };
  });
}
function grantPack(db, user, amount) {
  const pack = packDef(amount);
  if (!pack) throw new ApiError(400, 'bad_pack', 'Неизвестный пак голды');
  normalizeCounters(user);
  if (user.rank === 'admin') {
    user.gold = Math.trunc(user.gold) + pack.amount;
    return { amount: pack.amount, balance: user.gold, remaining: null };
  }
  if (user.rank !== 'moderator') throw new ApiError(403, 'forbidden', 'Паки доступны модераторам и админам');
  const rule = MODERATOR_PACK_LIMITS[pack.amount];
  if (!rule) throw new ApiError(403, 'pack_locked', 'Этот пак заблокирован для модератора');
  const bucket = rule.per === 'day' ? user.packs.daily : user.packs.weekly;
  const used = bucket[pack.amount] || 0;
  if (used >= rule.count) {
    throw new ApiError(429, 'pack_limit', rule.per === 'day' ? 'Лимит на сегодня исчерпан' : 'Лимит на эту неделю исчерпан');
  }
  bucket[pack.amount] = used + 1;
  user.gold = Math.trunc(user.gold) + pack.amount;
  return {
    amount: pack.amount,
    balance: user.gold,
    remaining: rule.count - bucket[pack.amount],
    period: rule.per,
  };
}
module.exports = { packDef, packState, grantPack };
});
__define('./src/promo', function (module, exports, require, __dirname) {
'use strict';
const { ApiError } = require('./src/util');
const MAX_REWARD = 1e9;
function normalizeCode(raw) {
  return String(raw == null ? '' : raw).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}
function ensure(db) {
  if (!db.promos || typeof db.promos !== 'object') db.promos = {};
  return db.promos;
}
function findPromo(db, raw) {
  const code = normalizeCode(raw);
  if (!code) return null;
  return ensure(db)[code] || null;
}
function createPromo(db, actor, rawCode, rawReward, rawUses, rawDays) {
  const promos = ensure(db);
  const code = normalizeCode(rawCode);
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    throw new ApiError(400, 'bad_promo', 'Код: латиница, цифры, _ и -, от 3 до 32 символов');
  }
  if (promos[code]) throw new ApiError(409, 'promo_exists', 'Такой промокод уже есть');
  const reward = Math.trunc(Number(rawReward));
  if (!Number.isFinite(reward) || reward < 1 || reward > MAX_REWARD) {
    throw new ApiError(400, 'bad_promo', 'Награда должна быть от 1 до 1.000.000.000');
  }
  let uses = Math.trunc(Number(rawUses));
  if (!Number.isFinite(uses) || uses < 1) uses = 100;
  uses = Math.min(uses, 1000000);
  let days = Math.trunc(Number(rawDays));
  if (!Number.isFinite(days) || days < 1) days = 30;
  days = Math.min(days, 3650);
  const now = Date.now();
  const promo = {
    code,
    reward,
    usesLeft: uses,
    maxUses: uses,
    usedBy: [],
    createdAt: now,
    expiresAt: now + days * 86400000,
    createdBy: actor.hvid,
    active: true,
  };
  promos[code] = promo;
  return promo;
}
function deletePromo(db, rawCode) {
  const promos = ensure(db);
  const code = normalizeCode(rawCode);
  if (!code || !promos[code]) throw new ApiError(404, 'promo_not_found', 'Промокод не найден');
  delete promos[code];
  return code;
}
function listPromos(db) {
  return Object.values(ensure(db)).sort((a, b) => b.createdAt - a.createdAt);
}
function applyPromo(db, user, rawCode) {
  const promo = findPromo(db, rawCode);
  const code = normalizeCode(rawCode);
  if (!promo) throw new ApiError(404, 'promo_not_found', 'Промокод не найден');
  if (!promo.active) throw new ApiError(400, 'promo_inactive', 'Промокод отключён');
  if (promo.expiresAt && promo.expiresAt < Date.now()) throw new ApiError(400, 'promo_expired', 'Срок промокода истёк');
  if ((promo.usesLeft || 0) <= 0) throw new ApiError(409, 'promo_exhausted', 'Промокод больше не действует');
  if ((promo.usedBy || []).includes(user.hvid)) throw new ApiError(409, 'promo_used', 'Вы уже использовали этот промокод');
  const reward = Math.min(MAX_REWARD, Math.max(0, Math.trunc(promo.reward)));
  user.gold = Math.trunc(user.gold) + reward;
  promo.usesLeft -= 1;
  promo.usedBy.push(user.hvid);
  if (promo.usesLeft <= 0) promo.active = false;
  return {
    code: code || promo.code,
    reward,
    balance: Math.trunc(user.gold),
    usesLeft: promo.usesLeft,
  };
}
module.exports = {
  normalizeCode,
  findPromo,
  createPromo,
  deletePromo,
  listPromos,
  applyPromo,
};
});
__define('./src/casino', function (module, exports, require, __dirname) {
'use strict';
const { ApiError, weightedPick } = require('./src/util');
const { CASINO, LIMITS } = require('./src/config');
const { modifiers } = require('./src/events');
const MAX_BALANCE = 1e15;
const MAX_MULTIPLIER = 3; // жёсткий потолок: больше x3 не выплачиваем
function rollRoulette(luck, forceLoss) {
  const roulette = CASINO.roulette;
  const symbols = roulette.symbols;
  // Почти всегда выигрыш. Удача повышает шанс, но выплата всё равно не выше x3.
  const winChance = Math.min(0.98, roulette.winChance + Math.min(0.06, (Math.max(1, luck) - 1) * 0.01));
  const tripleChance = Math.min(0.75, roulette.tripleChance + Math.min(0.5, (Math.max(1, luck) - 1) * 0.02));
  let reels;
  if (forceLoss || Math.random() >= winChance) {
    // Проигрыш: три разных символа.
    const first = weightedPick(symbols);
    const second = weightedPick(symbols.filter((symbol) => symbol.id !== first.id));
    const third = weightedPick(symbols.filter((symbol) => symbol.id !== first.id && symbol.id !== second.id));
    reels = [first, second, third];
  } else if (Math.random() < tripleChance) {
    const symbol = weightedPick(symbols);
    reels = [symbol, symbol, symbol];
  } else {
    // Пара: два одинаковых в ряд.
    const symbol = weightedPick(symbols);
    const other = weightedPick(symbols.filter((item) => item.id !== symbol.id));
    reels = Math.random() < 0.5 ? [symbol, symbol, other] : [other, symbol, symbol];
  }
  const ids = reels.map((symbol) => symbol.id);
  let base = 0;
  if (ids[0] === ids[1] && ids[1] === ids[2]) base = roulette.threeOfKind;
  else if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) base = roulette.twoOfKind;
  return {
    symbols: reels.map((symbol) => symbol.emoji),
    symbolIds: ids,
    baseMult: base,
    payoutMult: Math.min(MAX_MULTIPLIER, base),
  };
}
function rollWheel(luck, forceLoss) {
  const sectors = CASINO.wheel.sectors.map((sector) => ({
    ...sector,
    weight: sector.weight * (1 + sector.mult * (luck - 1) * 0.15),
  }));
  const sector = forceLoss
    ? CASINO.wheel.sectors.find((item) => item.mult === 0) || CASINO.wheel.sectors[0]
    : weightedPick(sectors);
  const index = CASINO.wheel.sectors.findIndex((s) => s.label === sector.label);
  return {
    index,
    label: sector.label,
    payoutMult: Math.min(MAX_MULTIPLIER, sector.mult),
  };
}
function play(db, user, game, rawBet) {
  const bet = Math.trunc(Number(rawBet));
  if (!Number.isFinite(bet) || bet < LIMITS.minBet || bet > LIMITS.maxBet) {
    throw new ApiError(400, 'bad_bet', `Ставка должна быть от ${LIMITS.minBet} до ${LIMITS.maxBet}`);
  }
  if (bet > user.gold) throw new ApiError(400, 'not_enough_gold', 'Недостаточно голды');
  const { luck } = modifiers(db, user);
  const balanceAfterBet = Math.trunc(user.gold) - bet;
  if (!user.casinoStreak || typeof user.casinoStreak !== 'object') user.casinoStreak = {};
  const streak = Math.max(0, Math.trunc(user.casinoStreak[game] || 0));
  const forceLoss = streak >= 2;
  let result;
  if (game === 'roulette') result = rollRoulette(luck, forceLoss);
  else if (game === 'wheel') result = rollWheel(luck, forceLoss);
  else throw new ApiError(400, 'bad_game', 'Неизвестная игра');
  const mult = Math.min(MAX_MULTIPLIER, result.payoutMult);
  // Negative sector means total loss including the stake: -3 => bet + 2x penalty = -3x total.
  const payout = Math.min(MAX_BALANCE, Math.floor(bet * (mult < 0 ? mult + 1 : mult)));
  user.gold = Math.min(MAX_BALANCE, balanceAfterBet + payout);
  user.casinoStreak[game] = payout > 0 ? streak + 1 : 0;
  return {
    game,
    bet,
    luck,
    win: payout > bet,
    payout,
    profit: payout - bet,
    balance: Math.trunc(user.gold),
    ...result,
  };
}
module.exports = { play };
});
__define('./src/commands', function (module, exports, require, __dirname) {
'use strict';
const net = require('node:net');
const { ApiError, parseDuration, tokenize, clampInt, sanitizeText } = require('./src/util');
const { RANKS, LIMITS } = require('./src/config');
const { startEvent, stopEvent, visibleEvents, pruneEvents } = require('./src/events');
const { DEFAULT_SKINS, setPassword } = require('./src/accounts');
const { createPromo, deletePromo, listPromos, findPromo } = require('./src/promo');
const MODERATOR_COMMANDS = new Set(['help', 'whoami', 'online', 'kick', 'ban', 'announcement', 'event', 'event_list']);
function normIp(raw) {
  return String(raw || '').trim().replace(/^::ffff:/, '');
}
function isPrivateIp(ip) {
  return !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.')
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('100.64.');
}
function killSessions(db, hvid) {
  for (const [token, session] of Object.entries(db.sessions || {})) {
    if (session.hvid === hvid) delete db.sessions[token];
  }
}
function findUser(db, raw) {
  const hvid = String(raw || '').trim();
  if (!/^\d{6}$/.test(hvid)) throw new ApiError(400, 'bad_hvid', 'HVID — это 6 цифр');
  const user = db.users[hvid];
  if (!user) throw new ApiError(404, 'no_user', `Игрок ${hvid} не найден`);
  return user;
}
function rankLevel(rank) {
  return RANKS[rank] ? RANKS[rank].level : 0;
}
function parseCurrency(raw) {
  const value = String(raw || 'gold').toLowerCase();
  if (['gold', 'голда', 'голд', 'coins', 'coin'].includes(value)) return 'gold';
  throw new ApiError(400, 'bad_currency', 'Пока поддерживается только валюта gold');
}
/** Accepts 1000, 1.000 and 1 000 000. */
function parseAmount(raw) {
  const spaced = String(raw == null ? '' : raw).replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(spaced)) return Math.trunc(Number(spaced.replace(/\./g, '')));
  return Math.trunc(Number(spaced));
}
function helpText(actor) {
  const lines = [
    'Команды:',
    'help — этот список',
    'whoami — твой HVID и ранг',
    'online — сколько игроков онлайн',
    'kick <hvid> — выкинуть игрока (краш приложения)',
    'ban <hvid> <время> <причина> — бан (30m, 2h, 7d, perm)',
    'announcement "<текст>" — сообщение всем игрокам',
    'event start|stop <имя> <client|server> [hvid] [минуты]',
    'event list — активные эвенты',
  ];
  if (actor.rank === 'admin') {
    lines.push(
      'unban <hvid> — снять бан',
      'addvalue <hvid> <кол-во> gold — выдать голду',
      'removevalue <hvid> <кол-во> gold — забрать голду (можно в минус)',
      'cleanvalue <hvid> gold — обнулить валюту',
      'vipeaccount <hvid> — полный сброс аккаунта',
      'setrecord <hvid> <дистанция> — поставить рекорд',
      'cleanrecord <hvid> — обнулить рекорд',
      'setrank <hvid> <player|moderator|admin> — выдать ранг',
      'resetpassword <hvid> — сбросить пароль (задать заново на устройстве)',
      'setpassword <hvid> <пароль> — задать пароль вручную',
      'promo create <код> <голда> [uses] [дни] — создать промокод',
      'promo delete <код> — удалить промокод',
      'promo list — список промокодов',
      'deleteaccount <hvid> <причина> — удалить аккаунт из базы',
      'banip <ip|hvid> <время> <причина> — бан по IP',
      'unbanip <ip> — снять бан по IP',
      'iplist — список банов по IP',
      'hideboard <hvid> — скрыть игрока из лидербордов',
      'showboard <hvid> — вернуть игрока в лидерборды',
      'lbhidden — кто скрыт из лидербордов',
      'audit [кол-во] — журнал команд админов',
      'appupdate <версия> — пускать в игру только приложение этой версии (appupdate off — снять)',
    );
  } else {
    lines.push('', 'Модератор: kick/ban только игроков, бан до 7 дней; эвент только себе, локально, 10 минут, 1 раз в день.');
  }
  return lines.join('\n');
}
function cmdBan(db, actor, args) {
  const target = findUser(db, args[0]);
  if (target.hvid === actor.hvid) throw new ApiError(400, 'bad_target', 'Себя банить нельзя');
  if (rankLevel(target.rank) > rankLevel(actor.rank) || target.rank === actor.rank) {
    throw new ApiError(403, 'forbidden', 'Нельзя банить равного или старшего по рангу');
  }
  const ms = parseDuration(args[1]);
  if (!ms) throw new ApiError(400, 'bad_time', 'Время: 30m, 2h, 7d, perm');
  if (actor.rank !== 'admin' && ms > LIMITS.moderatorBanDays * 86400000) {
    throw new ApiError(403, 'forbidden', 'Модератор может банить максимум на 7 дней');
  }
  const reason = sanitizeText(args.slice(2).join(' ') || 'без причины', 160);
  target.bannedUntil = Date.now() + ms;
  target.banReason = reason;
  target.banCount = (target.banCount | 0) + 1;
  target.banHistory = (Array.isArray(target.banHistory) ? target.banHistory : []).slice(-19);
  target.banHistory.push({ at: Date.now(), until: target.bannedUntil, reason, by: actor.hvid });
  target.kickSeq = (target.kickSeq | 0) + 1;
  return `Забанен ${target.hvid} до ${new Date(target.bannedUntil).toISOString()} (${reason})`;
}
function cmdKick(db, actor, args) {
  const target = findUser(db, args[0]);
  if (target.hvid === actor.hvid) throw new ApiError(400, 'bad_target', 'Себя кикать нельзя');
  if (rankLevel(target.rank) >= rankLevel(actor.rank)) {
    throw new ApiError(403, 'forbidden', 'Нельзя кикать равного или старшего по рангу');
  }
  target.kickSeq = (target.kickSeq | 0) + 1;
  return `Игрок ${target.hvid} выкинут`;
}
function cmdValue(db, actor, args, mode) {
  const target = findUser(db, args[0]);
  if (mode === 'clean') {
    parseCurrency(args[1]);
    target.gold = 0;
    return `Голда ${target.hvid} обнулена`;
  }
  const amount = parseAmount(args[1]);
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'bad_amount', 'Количество должно быть больше 0');
  parseCurrency(args[2]);
  if (mode === 'add') target.gold = Math.trunc(target.gold) + amount;
  else target.gold = Math.trunc(target.gold) - amount;
  return `Голда ${target.hvid}: ${target.gold}`;
}
function cmdVipe(db, actor, args) {
  const target = findUser(db, args[0]);
  if (target.hvid === actor.hvid) throw new ApiError(400, 'bad_target', 'Свой аккаунт обнулять нельзя');
  if (target.rank === 'admin') {
    const admins = Object.values(db.users).filter((u) => u.rank === 'admin').length;
    if (admins <= 1) throw new ApiError(403, 'forbidden', 'Нельзя обнулить последнего админа');
  }
  target.gold = 0;
  target.best = 0;
  target.runs = 0;
  target.skins = [...DEFAULT_SKINS];
  target.skin = 'default';
  target.rank = 'player';
  target.passwordHash = '';
  target.passwordSalt = '';
  target.bannedUntil = 0;
  target.banReason = '';
  target.packs = { day: '', daily: {}, week: '', weekly: {} };
  target.casinoStreak = { roulette: 0, wheel: 0 };
  target.banCount = 0;
  target.banHistory = [];
  target.lastIp = '';
  target.passwordChangedAt = 0;
  target.kickSeq = (target.kickSeq | 0) + 1;
  killSessions(db, target.hvid);
  return `Аккаунт ${target.hvid} полностью сброшен`;
}
function cmdRecord(db, actor, args, clean) {
  const target = findUser(db, args[0]);
  if (clean) {
    target.best = 0;
    return `Рекорд ${target.hvid} обнулён`;
  }
  const value = parseAmount(args[1]);
  if (!Number.isFinite(value) || value < 0) throw new ApiError(400, 'bad_amount', 'Некорректная дистанция');
  target.best = value;
  return `Рекорд ${target.hvid}: ${value}`;
}
function cmdEvent(db, actor, args) {
  const action = String(args[0] || '').toLowerCase();
  if (action === 'list') {
    pruneEvents(db);
    const list = visibleEvents(db, actor);
    if (!list.length) return 'Активных эвентов нет';
    return list.map((e) => `${e.emoji} ${e.label} [${e.scope === 'global' ? 'весь сервер' : 'HVID ' + e.hvid}] до ${new Date(e.endsAt).toLocaleTimeString('ru-RU')}`).join('\n');
  }
  if (action !== 'start' && action !== 'stop') throw new ApiError(400, 'bad_event_action', 'event start|stop|list');
  const name = args[1];
  const rawScope = String(args[2] || '').toLowerCase();
  if (!['client', 'server'].includes(rawScope)) throw new ApiError(400, 'bad_scope', 'scope: client или server');
  const scope = rawScope === 'server' ? 'global' : 'local';
  let hvid = null;
  let minutes = null;
  if (scope === 'local') {
    if (args[3] && /^\d{6}$/.test(args[3])) hvid = args[3];
    else hvid = actor.hvid; // moderator (and admin) may target themselves implicitly
    if (args[4]) minutes = args[4];
  } else {
    if (args[3]) minutes = args[3];
  }
  if (action === 'stop') {
    const count = stopEvent(db, actor, { name, scope, hvid });
    return count ? 'Эвент остановлен' : 'Такой эвент не запущен';
  }
  const event = startEvent(db, actor, { name, scope, hvid, minutes });
  return `Эвент ${event.emoji} ${event.label} запущен ${event.scope === 'global' ? 'на весь сервер' : 'для ' + event.hvid} до ${new Date(event.endsAt).toLocaleTimeString('ru-RU')}`;
}
function cmdPromo(db, actor, args) {
  const action = String(args[0] || 'list').toLowerCase();
  if (action === 'create' || action === 'add') {
    const promo = createPromo(db, actor, args[1], args[2], args[3], args[4]);
    return `Промокод ${promo.code} создан: +${promo.reward} голды, ${promo.maxUses} использований, до ${new Date(promo.expiresAt).toLocaleDateString('ru-RU')}`;
  }
  if (action === 'delete' || action === 'remove') {
    return `Промокод ${deletePromo(db, args[1])} удалён`;
  }
  if (action === 'list') {
    const list = listPromos(db);
    if (!list.length) return 'Промокодов нет';
    return list.map((promo) => `${promo.code} · +${promo.reward} · осталось ${promo.usesLeft}/${promo.maxUses} · до ${new Date(promo.expiresAt).toLocaleDateString('ru-RU')}`).join('\n');
  }
  if (action === 'info') {
    const promo = findPromo(db, args[1]);
    if (!promo) throw new ApiError(404, 'promo_not_found', 'Промокод не найден');
    return `${promo.code}: +${promo.reward} голды, осталось ${promo.usesLeft}/${promo.maxUses}, до ${new Date(promo.expiresAt).toLocaleString('ru-RU')}, создан ${promo.createdBy}`;
  }
  throw new ApiError(400, 'bad_promo_action', 'promo create|delete|list|info');
}
function cmdSetRank(db, actor, args) {
  const target = findUser(db, args[0]);
  const rank = String(args[1] || '').toLowerCase();
  if (!RANKS[rank]) throw new ApiError(400, 'bad_rank', 'Ранг: player, moderator, admin');
  if (target.hvid === actor.hvid) throw new ApiError(400, 'bad_target', 'Свой ранг менять нельзя');
  if (target.rank === 'admin' && rank !== 'admin') {
    const admins = Object.values(db.users).filter((u) => u.rank === 'admin').length;
    if (admins <= 1) throw new ApiError(403, 'forbidden', 'Нельзя снять последнего админа');
  }
  target.rank = rank;
  return `Ранг ${target.hvid}: ${RANKS[rank].label}`;
}
function cmdDeleteAccount(db, actor, args) {
  const target = findUser(db, args[0]);
  if (target.hvid === actor.hvid) throw new ApiError(400, 'bad_target', 'Свой аккаунт удалить нельзя');
  if (target.rank !== 'player') throw new ApiError(403, 'forbidden', 'Сначала снимите ранг: setrank <hvid> player');
  const reason = sanitizeText(args.slice(1).join(' '), 160);
  if (!reason) throw new ApiError(400, 'need_reason', 'Нужна причина: deleteaccount <hvid> <причина>');
  if (!db.deleted) db.deleted = {};
  const now = Date.now();
  for (const [h, t] of Object.entries(db.deleted)) {
    if (now - t.at > 90 * 86400000) delete db.deleted[h];
  }
  db.deleted[target.hvid] = {
    hvid: target.hvid,
    at: now,
    reason,
    by: actor.hvid,
    deviceId: target.deviceId || null,
    noticed: false,
  };
  delete db.users[target.hvid];
  db.events = (db.events || []).filter((e) => e.hvid !== target.hvid);
  return `Аккаунт ${target.hvid} полностью удалён из базы (${reason})`;
}
function cmdBanIp(db, actor, args, ctx) {
  let ip = normIp(args[0]);
  if (/^\d{6}$/.test(ip)) ip = normIp(findUser(db, ip).lastIp);
  if (!net.isIP(ip)) throw new ApiError(400, 'bad_ip', 'Укажи IP или HVID игрока с известным IP');
  if (isPrivateIp(ip)) throw new ApiError(400, 'bad_ip', 'Нельзя банить локальный или внутренний адрес');
  if (ctx && ctx.ip && ctx.ip === ip) throw new ApiError(400, 'bad_ip', 'Нельзя забанить свой IP');
  const ms = parseDuration(args[1]);
  if (!ms) throw new ApiError(400, 'bad_time', 'Время: 30m, 2h, 7d, perm');
  const reason = sanitizeText(args.slice(2).join(' ') || 'без причины', 160);
  if (!db.ipBans) db.ipBans = {};
  const now = Date.now();
  db.ipBans[ip] = { at: now, until: now + ms, reason, by: actor.hvid };
  return `IP ${ip} забанен до ${new Date(now + ms).toISOString()} (${reason})`;
}
function execute(db, actor, line, ctx = {}) {
  if (rankLevel(actor.rank) < 1) throw new ApiError(403, 'forbidden', 'Команды доступны только модераторам и админам');
  const featureResult = FEATURES.command(db, actor, line);
  if (featureResult !== undefined) return featureResult;
  const tokens = tokenize(line);
  if (!tokens.length) throw new ApiError(400, 'empty', 'Пустая команда');
  const command = tokens[0].toLowerCase();
  const args = tokens.slice(1);
  if (actor.rank === 'moderator' && !MODERATOR_COMMANDS.has(command)) {
    throw new ApiError(403, 'forbidden', 'Эта команда доступна только админу');
  }
  switch (command) {
    case 'help':
      return helpText(actor);
    case 'whoami':
      return `HVID: ${actor.hvid}\nРанг: ${RANKS[actor.rank].label}\nГолда: ${actor.gold}`;
    case 'online': {
      const now = Date.now();
      const count = Object.values(db.users).filter((u) => now - (u.lastSeen || 0) < 5 * 60000).length;
      return `Онлайн: ${count}`;
    }
    case 'ban':
      return cmdBan(db, actor, args);
    case 'unban': {
      const target = findUser(db, args[0]);
      target.bannedUntil = 0;
      target.banReason = '';
      return `Бан ${target.hvid} снят`;
    }
    case 'kick':
      return cmdKick(db, actor, args);
    case 'addvalue':
      return cmdValue(db, actor, args, 'add');
    case 'removevalue':
      return cmdValue(db, actor, args, 'remove');
    case 'cleanvalue':
      return cmdValue(db, actor, args, 'clean');
    case 'vipeaccount':
      return cmdVipe(db, actor, args);
    case 'setrecord':
      return cmdRecord(db, actor, args, false);
    case 'cleanrecord':
      return cmdRecord(db, actor, args, true);
    case 'announcement': {
      const text = sanitizeText(args.join(' '), 240);
      if (!text) throw new ApiError(400, 'empty', 'Нужен текст объявления');
      db.announcements.push({ id: Date.now() + Math.floor(Math.random() * 1000), text, at: Date.now(), by: actor.hvid });
      if (db.announcements.length > 50) db.announcements = db.announcements.slice(-50);
      return 'Объявление отправлено всем игрокам';
    }
    case 'event':
      return cmdEvent(db, actor, args);
    case 'event_list': {
      pruneEvents(db);
      const list = visibleEvents(db, actor);
      return list.length ? list.map((e) => `${e.emoji} ${e.label} (${e.scope})`).join('\n') : 'Активных эвентов нет';
    }
    case 'setrank':
      return cmdSetRank(db, actor, args);
    case 'resetpassword': {
      const target = findUser(db, args[0]);
      target.passwordHash = '';
      target.passwordSalt = '';
      target.kickSeq = (target.kickSeq | 0) + 1;
      killSessions(db, target.hvid);
      return `Пароль ${target.hvid} сброшен. Игрок задаст новый при следующем входе со своего устройства.`;
    }
    case 'setpassword': {
      const target = findUser(db, args[0]);
      const password = String(args[1] || '');
      if (password.length < 6) throw new ApiError(400, 'bad_password', 'Пароль должен быть не короче 6 символов');
      setPassword(target, password);
      target.kickSeq = (target.kickSeq | 0) + 1;
      killSessions(db, target.hvid);
      return `Пароль ${target.hvid} обновлён`;
    }
    case 'promo':
      return cmdPromo(db, actor, args);
    case 'deleteaccount':
      return cmdDeleteAccount(db, actor, args);
    case 'banip':
      return cmdBanIp(db, actor, args, ctx);
    case 'unbanip': {
      const ip = normIp(args[0]);
      if (!db.ipBans || !db.ipBans[ip]) throw new ApiError(404, 'no_ban', 'Такого бана нет');
      delete db.ipBans[ip];
      return `Бан IP ${ip} снят`;
    }
    case 'hideboard': {
      const target = findUser(db, args[0]);
      target.lbHidden = true;
      return `Игрок ${target.hvid} скрыт из лидербордов`;
    }
    case 'showboard': {
      const target = findUser(db, args[0]);
      target.lbHidden = false;
      return `Игрок ${target.hvid} снова виден в лидербордах`;
    }
    case 'lbhidden': {
      const hidden = Object.values(db.users).filter((u) => u.lbHidden);
      return hidden.length ? hidden.map((u) => `${u.hvid} · голда ${Math.trunc(u.gold)} · рекорд ${Math.trunc(u.best)}`).join('\n') : 'Скрытых игроков нет';
    }
    case 'audit': {
      const count = clampInt(args[0], 1, 50, 15);
      const list = (db.audit || []).slice(-count);
      return list.length
        ? list.map((e) => `${new Date(e.at).toISOString().replace('T', ' ').slice(0, 19)} · ${e.by} (${e.ip}) · ${e.line}`).join('\n')
        : 'Журнал пуст';
    }
    case 'iplist': {
      const now = Date.now();
      const list = Object.entries(db.ipBans || {}).filter(([, b]) => b.until > now);
      return list.length
        ? list.map(([ip, b]) => `${ip} · до ${new Date(b.until).toISOString()} · ${b.reason}`).join('\n')
        : 'Банов по IP нет';
    }
    default:
      throw new ApiError(400, 'unknown_command', `Неизвестная команда: ${command}`);
  }
}
module.exports = { execute, helpText, rankLevel };
});
__define('./src/updates', function (module, exports, require, __dirname) {
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const UPDATES_DIR = path.join(__dirname, '..', 'updates');
const MANIFEST = path.join(UPDATES_DIR, 'manifest.json');
function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  } catch {
    return { latest: '1.0.0', minSupported: '1.0.0', patches: [] };
  }
}
function versionParts(value) {
  return String(value || '0')
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10) || 0);
}
function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}
/** Returns only the patches the client can apply on top of its current build. */
function check(clientVersion) {
  const manifest = readManifest();
  const patches = (manifest.patches || [])
    .filter((patch) => {
      if (compareVersions(clientVersion, patch.version) >= 0) return false;
      if (patch.minVersion && compareVersions(clientVersion, patch.minVersion) < 0) return false;
      return true;
    })
    .map((patch) => ({
      version: patch.version,
      notes: patch.notes || '',
      content: patch.content || null,
      hotfix: patch.hotfix ? `/updates/${patch.hotfix}` : null,
      hash: patch.hash || null,
    }));
  return {
    latest: manifest.latest || '1.0.0',
    minSupported: manifest.minSupported || '1.0.0',
    mustUpdate: compareVersions(clientVersion, manifest.minSupported || '1.0.0') < 0,
    patches,
  };
}
module.exports = { check, compareVersions, readManifest, UPDATES_DIR };
});
__define('./src/api', function (module, exports, require, __dirname) {
'use strict';
const https = require('node:https');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readJson, sendJson } = require('./src/http');
const { ApiError, randomId } = require('./src/util');
const {
  createUser, createSession, publicProfile, resolveSession, auth, authStaff, checkBan,
  verifyPassword, setPassword: setUserPassword, touchClient, randomPassword, clientIp,
} = require('./src/accounts');
const { visibleEvents, pruneEvents, modifiers } = require('./src/events');
const { execute } = require('./src/commands');
const { grantPack, packState } = require('./src/packs');
const { play } = require('./src/casino');
const { applyPromo } = require('./src/promo');
const updates = require('./src/updates');
const { storageInfo, backupNow } = require('./src/db');
const config = require('./src/config');
function save(db) {
  // Injected by server.js to avoid a circular require.
  if (typeof db.__save === 'function') db.__save();
}
function onlineCount(db) {
  const now = Date.now();
  return Object.values(db.users).filter((user) => now - (user.lastSeen || 0) < 5 * 60000).length;
}
function stateFor(db, user) {
  pruneEvents(db);
  return {
    now: Date.now(),
    serverVersion: db.meta.version || '1.0.0',
    online: onlineCount(db),
    profile: publicProfile(user),
    kickSeq: user.kickSeq | 0,
    events: visibleEvents(db, user),
    packs: ['admin', 'moderator'].includes(user.rank) ? packState(user) : [],
    announcements: (db.announcements || [])
      .filter((item) => Date.now() - item.at < 30 * 60000)
      .slice(-10),
  };
}
const geoCache = new Map();
// ---------- защита входа: 3 ошибки -> 5, 10, 15 минут, дальше по кругу ----------
const loginGuard = new Map();
const LOCK_STEPS = [5, 10, 15];
function guardKey(kind, value) { return `${kind}:${value}`; }
function checkLock(keys) {
  const now = Date.now();
  for (const key of keys) {
    const g = loginGuard.get(key);
    if (g && g.until > now) {
      throw new ApiError(429, 'login_locked', `Слишком много неверных попыток. Подожди ${Math.ceil((g.until - now) / 60000)} мин.`, { until: g.until });
    }
  }
}
function registerFail(keys) {
  const now = Date.now();
  for (const key of keys) {
    const g = loginGuard.get(key) || { fails: 0, until: 0, level: 0, at: 0 };
    g.fails += 1;
    g.at = now;
    if (g.fails >= 3) {
      g.fails = 0;
      g.until = now + LOCK_STEPS[g.level % LOCK_STEPS.length] * 60000;
      g.level += 1;
    }
    loginGuard.set(key, g);
  }
}
function registerOk(key) {
  const g = loginGuard.get(key);
  if (g && g.until <= Date.now()) loginGuard.delete(key);
}
setInterval(() => {
  const now = Date.now();
  for (const [key, g] of loginGuard) if (g.until < now && now - g.at > 3600000) loginGuard.delete(key);
}, 600000).unref();
function logLogin(user, ip, ok) {
  if (!Array.isArray(user.loginLog)) user.loginLog = [];
  user.loginLog.push({ at: Date.now(), ip, country: user.country || '', ok });
  if (user.loginLog.length > 20) user.loginLog = user.loginLog.slice(-20);
}
// ---------- бан по IP ----------
function activeIpBan(db, ip) {
  const ban = db.ipBans && ip ? db.ipBans[ip] : null;
  if (!ban) return null;
  if (ban.until <= Date.now()) { delete db.ipBans[ip]; return null; }
  return ban;
}
function isAdminRequest(db, req) {
  try { return resolveSession(db, req).user.rank === 'admin'; } catch { return false; }
}
// ---------- метрики сервера ----------
let lagMs = 0;
let lagLast = Date.now();
setInterval(() => { const now = Date.now(); lagMs = Math.max(0, now - lagLast - 1000); lagLast = now; }, 1000).unref();
let cpuPct = 0;
let cpuLast = process.cpuUsage();
let cpuLastT = process.hrtime.bigint();
setInterval(() => {
  const used = process.cpuUsage(cpuLast);
  const t = process.hrtime.bigint();
  const dt = Number(t - cpuLastT) / 1000;
  cpuPct = dt > 0 ? Math.min(100, ((used.user + used.system) / dt) * 100) : 0;
  cpuLast = process.cpuUsage();
  cpuLastT = t;
}, 1000).unref();
const reqRing = new Array(60).fill(0);
let reqSec = Math.floor(Date.now() / 1000);
function countReq(n) {
  const s = Math.floor(Date.now() / 1000);
  if (s !== reqSec) {
    for (let i = reqSec + 1; i <= Math.min(s, reqSec + 60); i++) reqRing[i % 60] = 0;
    reqSec = s;
  }
  reqRing[s % 60] += n;
}
// ---------- серверный контроль забега ----------
// Забег начинается запросом /api/run/start, а результат принимается только с его runId.
// Сервер знает физику игры и считает максимум, который возможен за прошедшее время.
const RUN = {
  introMs: 1700, // вступление перед бегом (машет рукой и разворачивается)
  maxRunMs: 3 * 3600 * 1000,
  goldPerSec: 3.2, // максимум золота в секунду без способностей (с запасом)
};
// Способности, которые добавляют золото: перезарядка (сек) и максимум золота за одно включение.
const ABILITY_BOUNDS = {
  default_gold: { cd: 35, gold: 160 },
  golda_gold: { cd: 30, gold: 70 },
  man_gold: { cd: 35, gold: 190 },
  putin: { cd: 35, gold: 30, ride: true },
  putin_gold: { cd: 45, gold: 80, ride: true },
  tomperl_gold: { cd: 30, gold: 45 },
};
/** Максимальная дистанция за `seconds` секунд бега: скорость растёт со счётом до потолка 2.2. */
function maxDistanceFor(seconds, skinId) {
  let score = 0;
  const steps = Math.min(Math.ceil(seconds), 10800);
  for (let i = 0; i < steps; i++) {
    const speed = Math.min(0.55 + 0.0006 * score, 2.2);
    const part = Math.min(1, seconds - i);
    score += 18 * speed * part; // 60 кадров * 0.3 * скорость
  }
  const ride = ABILITY_BOUNDS[skinId] && ABILITY_BOUNDS[skinId].ride ? 1.35 : 1; // бусик: x2 скорость 5 сек
  return Math.ceil(score * ride * 1.08 + 30);
}
/** Максимум золота за `seconds` секунд с учётом способности скина и множителя эвента. */
function maxGoldFor(seconds, skinId, mult) {
  const ability = ABILITY_BOUNDS[skinId];
  const activations = ability ? Math.floor(seconds / ability.cd) + 1 : 0;
  const base = RUN.goldPerSec * seconds + (ability ? activations * ability.gold : 0) + 15;
  return Math.ceil(base * Math.max(1, mult));
}
// ---------- ограничение частоты запросов ----------
const rateBuckets = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start > windowMs) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) if (now - bucket.start > 60000) rateBuckets.delete(key);
}, 60000).unref();
// ---------- лидерборд ----------
let boardCache = { at: 0, gold: [], distance: [] };
function buildBoards(db) {
  const now = Date.now();
  if (now - boardCache.at < 5000) return boardCache;
  const eligible = Object.values(db.users).filter((u) => !u.lbHidden && !(u.bannedUntil && u.bannedUntil > now));
  const make = (field) => eligible
    .filter((u) => (u[field] || 0) > 0)
    .sort((a, b) => (b[field] - a[field]) || ((a.createdAt || 0) - (b.createdAt || 0)))
    .map((u) => ({ hvid: u.hvid, value: Math.trunc(u[field]), skin: u.skin || 'default' }));
  boardCache = { at: now, gold: make('gold'), distance: make('best') };
  return boardCache;
}
/** Анонимное имя для рейтинга: настоящий HVID (он же логин) игрокам не показывается. */
function boardLabel(db, hvid) {
  const hash = crypto.createHmac('sha256', String(db.meta.lbSalt || 'salt')).update(String(hvid)).digest('hex');
  return `Игрок ${hash.slice(0, 4).toUpperCase()}`;
}
// ---------- музыка из папки assets/songs ----------
const SONG_EXT = new Set(['.mp3', '.ogg', '.opus', '.wav', '.m4a', '.aac', '.flac', '.webm']);
let musicCache = { at: 0, list: [] };
function listMusic() {
  const now = Date.now();
  if (now - musicCache.at < 5000) return musicCache.list;
  const dir = path.join(__dirname, '..', 'public', 'assets', 'songs');
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && SONG_EXT.has(path.extname(entry.name).toLowerCase()))
      .map((entry) => ({
        file: entry.name,
        name: path.basename(entry.name, path.extname(entry.name)).replace(/[_]+/g, ' ').trim() || entry.name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  } catch { /* папки songs ещё нет */ }
  musicCache = { at: now, list };
  return list;
}
function isPrivateIp(ip) {
  return !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.')
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('100.64.');
}
function lookupCountry(ip) {
  return new Promise((resolve) => {
    if (!ip || isPrivateIp(ip)) return resolve('');
    const cached = geoCache.get(ip);
    if (cached && Date.now() - cached.at < 86400000) return resolve(cached.code);
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      if (code) geoCache.set(ip, { code, at: Date.now() });
      resolve(code);
    };
    const request = https.get('https://ipwho.is/' + encodeURIComponent(ip), { timeout: 3500 }, (response) => {
      let raw = '';
      response.on('data', (chunk) => { raw += chunk; if (raw.length > 50000) request.destroy(); });
      response.on('end', () => {
        try {
          const data = JSON.parse(raw);
          finish(data && data.success ? String(data.country_code || '').toUpperCase().slice(0, 2) : '');
        } catch { finish(''); }
      });
    });
    request.on('timeout', () => { request.destroy(); finish(''); });
    request.on('error', () => finish(''));
  });
}
async function ensureCountry(user) {
  if (!user || user.country || !user.lastIp || isPrivateIp(user.lastIp)) return;
  const code = await lookupCountry(user.lastIp);
  if (code) user.country = code;
}
/** Обновляет текущую страну при каждом входе; страна регистрации запоминается один раз. */
async function refreshCountry(user) {
  const code = await lookupCountry(user.lastIp);
  if (code) user.country = code;
  if (!user.regCountry && user.country) user.regCountry = user.country;
}
function adminPlayerRow(user, now) {
  const online = now - (user.lastSeen || 0) < 5 * 60000;
  const banned = Boolean(user.bannedUntil && user.bannedUntil > now);
  return {
    hvid: user.hvid,
    rank: user.rank,
    gold: Math.trunc(user.gold || 0),
    best: Math.trunc(user.best || 0),
    runs: user.runs | 0,
    createdAt: user.createdAt || 0,
    lastSeen: user.lastSeen || 0,
    online,
    banned,
    bannedUntil: user.bannedUntil || 0,
    banReason: user.banReason || '',
    banCount: user.banCount | 0,
    ip: user.lastIp || '',
    country: user.country || '',
    regCountry: user.regCountry || '',
    countryMismatch: Boolean(user.regCountry && user.country && user.regCountry !== user.country),
    lastPing: user.lastPing | 0,
    pingAt: user.pingAt || 0,
    lastLoginAt: user.lastLoginAt || 0,
    lbHidden: Boolean(user.lbHidden),
    suspicion: user.suspicion | 0,
    hasPassword: Boolean(user.passwordHash),
    passwordChangedAt: user.passwordChangedAt || 0,
    skin: user.skin || 'default',
    skinsCount: Array.isArray(user.skins) ? user.skins.length : 0,
    kickSeq: user.kickSeq | 0,
  };
}
function adminPlayerDetail(db, user) {
  const now = Date.now();
  const sessions = Object.values(db.sessions || {}).filter((session) => session.hvid === user.hvid);
  return {
    ...adminPlayerRow(user, now),
    loginLog: (Array.isArray(user.loginLog) ? user.loginLog : []).slice().reverse(),
    skins: Array.isArray(user.skins) ? user.skins : [],
    promoUsed: Array.isArray(user.promoUsed) ? user.promoUsed : [],
    banHistory: (Array.isArray(user.banHistory) ? user.banHistory : []).slice(-20).reverse(),
    sessionCount: sessions.length,
    events: visibleEvents(db, user).map((event) => ({ id: event.id, name: event.name, label: event.label, emoji: event.emoji, endsAt: event.endsAt, scope: event.scope })),
  };
}
function getClientVersion(url) {
  return String(url.searchParams.get('version') || '0.0.0');
}
async function handle(req, res, url, db) {
  const pathname = url.pathname;
  const method = req.method || 'GET';
  if (method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, now: Date.now(), version: db.meta.version || '1.0.0' });
  }
  countReq(1);
  {
    const ban = activeIpBan(db, clientIp(req));
    if (ban && !isAdminRequest(db, req)) {
      throw new ApiError(403, 'ip_banned', 'Ваш IP заблокирован', { until: ban.until, reason: ban.reason });
    }
  }
  {
    // Защита от флуда: лимит запросов на IP и на сессию.
    const header = String(req.headers.authorization || '');
    const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    if (rateLimited(`ip:${clientIp(req)}`, 600, 10000) || (token && rateLimited(`tok:${token}`, 70, 10000))) {
      throw new ApiError(429, 'rate_limited', 'Слишком много запросов. Подожди несколько секунд.');
    }
  }
  if (pathname === '/api/config' && method === 'GET') {
    return sendJson(res, 200, {
      version: db.meta.version || '1.0.0',
      skins: config.SKINS,
      packs: config.PACKS,
      events: config.EVENTS.map(({ aliases, ...rest }) => rest),
      casino: config.CASINO,
      ranks: config.RANKS,
      limits: config.LIMITS,
    });
  }
  if (pathname === '/api/updates/check' && method === 'GET') {
    return sendJson(res, 200, updates.check(getClientVersion(url)));
  }
  if (pathname === '/api/auth/start' && method === 'POST') {
    const body = await readJson(req);
    const deviceId = String(body.deviceId || '').slice(0, 80) || null;
    const ip = clientIp(req) || 'unknown';
    let user = null;
    const deletedNotice = (gone) => {
      gone.noticed = true;
      save(db);
      return new ApiError(403, 'account_deleted', 'Ваш аккаунт удалён', { deletedAt: gone.at, reason: gone.reason, hvid: gone.hvid });
    };
    if (body.hvid) {
      const hvid = String(body.hvid).trim();
      const keys = [guardKey('ip', ip), guardKey('acc', `${hvid}@${ip}`)];
      checkLock(keys);
      user = db.users[hvid] || null;
      if (!user) {
        const gone = db.deleted && db.deleted[hvid];
        if (gone && !gone.noticed && deviceId && gone.deviceId === deviceId) throw deletedNotice(gone);
        registerFail(keys);
        throw new ApiError(401, 'bad_credentials', 'Неверный HVID или пароль');
      }
      const sameDevice = Boolean(deviceId && user.deviceId && user.deviceId === deviceId);
      if (!sameDevice && (!user.passwordHash || !verifyPassword(user, body.password))) {
        registerFail(keys);
        logLogin(user, ip, false);
        throw new ApiError(401, 'bad_credentials', 'Неверный HVID или пароль');
      }
      registerOk(keys[1]);
    } else if (deviceId) {
      user = Object.values(db.users).find((candidate) => candidate.deviceId === deviceId) || null;
      if (!user) {
        const gone = Object.values(db.deleted || {}).find((t) => t.deviceId === deviceId && !t.noticed);
        if (gone) throw deletedNotice(gone);
      }
    }
    if (!user) {
      const dayAgo = Date.now() - 86400000;
      const fresh = Object.values(db.users).filter((u) => u.lastIp === ip && (u.createdAt || 0) > dayAgo).length;
      if (fresh >= 10) throw new ApiError(429, 'too_many_accounts', 'Слишком много новых аккаунтов с этого адреса');
      user = createUser(db, deviceId);
      if (Object.keys(db.users).length === 1) {
        console.log(`[accounts] первый аккаунт: HVID ${user.hvid}. Выдай админа: node tools/admin.js ${user.hvid} admin`);
      }
    } else if (deviceId && !user.deviceId) {
      user.deviceId = deviceId;
    }
    touchClient(user, req);
    checkBan(user);
    await refreshCountry(user);
    user.lastLoginAt = Date.now();
    logLogin(user, ip, true);
    const token = createSession(db, user);
    save(db);
    return sendJson(res, 200, {
      token,
      profile: publicProfile(user),
      kickSeq: user.kickSeq | 0,
      serverVersion: db.meta.version || '1.0.0',
    });
  }
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJson(req);
    const hvid = String(body.hvid || '').trim();
    const password = String(body.password || '');
    const deviceId = String(body.deviceId || '').slice(0, 80) || null;
    if (!/^\d{6}$/.test(hvid)) throw new ApiError(400, 'bad_hvid', 'HVID — это 6 цифр');
    const ip = clientIp(req) || 'unknown';
    const keys = [guardKey('ip', ip), guardKey('acc', `${hvid}@${ip}`)];
    checkLock(keys);
    const user = db.users[hvid];
    const fail = () => {
      registerFail(keys);
      if (user) logLogin(user, ip, false);
      return new ApiError(401, 'bad_credentials', 'Неверный HVID или пароль');
    };
    if (!user) throw fail();
    if (!user.passwordHash) {
      // Без пароля войти можно только с устройства-владельца. Чужой HVID больше не даёт захватить аккаунт.
      const own = Boolean(deviceId && user.deviceId && user.deviceId === deviceId);
      if (!own || password.length < 6) throw fail();
      setUserPassword(user, password);
    } else if (!verifyPassword(user, password)) {
      throw fail();
    }
    registerOk(keys[1]);
    touchClient(user, req);
    checkBan(user);
    await refreshCountry(user);
    user.lastLoginAt = Date.now();
    logLogin(user, ip, true);
    const token = createSession(db, user);
    save(db);
    return sendJson(res, 200, {
      token,
      profile: publicProfile(user),
      kickSeq: user.kickSeq | 0,
      serverVersion: db.meta.version || '1.0.0',
    });
  }
  if (pathname === '/api/auth/set-password' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    if (user.passwordHash && !verifyPassword(user, body.oldPassword)) {
      throw new ApiError(401, 'bad_password', 'Неверный текущий пароль');
    }
    setUserPassword(user, body.password);
    save(db);
    return sendJson(res, 200, { ok: true, profile: publicProfile(user) });
  }
  if (pathname === '/api/me' && method === 'GET') {
    const { user } = resolveSession(db, req);
    checkBan(user);
    return sendJson(res, 200, { profile: publicProfile(user), kickSeq: user.kickSeq | 0 });
  }
  if (pathname === '/api/state' && method === 'GET') {
    const { user } = auth(db, req);
    const ping = Number(url.searchParams.get('ping'));
    if (url.searchParams.has('ping') && Number.isFinite(ping) && ping >= 0) {
      user.lastPing = Math.min(60000, Math.round(ping));
      user.pingAt = Date.now();
    }
    return sendJson(res, 200, stateFor(db, user));
  }
  if (pathname === '/api/run/start' && method === 'POST') {
    const { user } = auth(db, req);
    const now = Date.now();
    if (user.run && now - user.run.startedAt < 1500) throw new ApiError(429, 'too_fast', 'Слишком быстро');
    user.run = { id: randomId(8), startedAt: now, skin: user.skin || 'default', mult: Math.max(1, modifiers(db, user).gold), dist: Math.max(1, modifiers(db, user).distance) };
    return sendJson(res, 200, { runId: user.run.id, serverNow: now });
  }
  if (pathname === '/api/run/finish' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    const run = user.run;
    if (!run || !body.runId || run.id !== String(body.runId)) {
      throw new ApiError(409, 'run_required', 'Забег не найден на сервере. Обнови игру (Ctrl+F5) и попробуй снова.');
    }
    user.run = null; // runId одноразовый
    const now = Date.now();
    const elapsed = Math.max(0, Math.min(now - run.startedAt - RUN.introMs, RUN.maxRunMs)) / 1000;
    const goldMult = Math.max(run.mult || 1, modifiers(db, user).gold);
    const distMult = Math.max(1, run.dist || 1, modifiers(db, user).distance || 1);
    const maxDist = Math.ceil(maxDistanceFor(elapsed, run.skin) * distMult);
    const maxGold = maxGoldFor(elapsed, run.skin, goldMult);
    let distance = Math.max(0, Math.trunc(Number(body.distance) || 0));
    let gold = Math.max(0, Math.trunc(Number(body.gold) || 0));
    if (distance > maxDist || gold > maxGold) {
      user.suspicion = (user.suspicion | 0) + 1;
      console.warn(`[cheat?] ${user.hvid} dist=${distance}/${maxDist} gold=${gold}/${maxGold} elapsed=${elapsed.toFixed(1)}s skin=${run.skin} strikes=${user.suspicion}`);
      distance = Math.min(distance, maxDist);
      gold = Math.min(gold, maxGold);
    }
    user.lastRunAt = now;
    const recordBroken = distance > (user.best || 0);
    if (recordBroken) user.best = distance;
    user.gold = Math.trunc(user.gold) + gold;
    user.runs = (user.runs | 0) + 1;
    save(db);
    return sendJson(res, 200, {
      profile: publicProfile(user),
      recordBroken,
      addedGold: gold,
      addedDistance: distance,
    });
  }
  if (pathname === '/api/leaderboard' && method === 'GET') {
    const { user } = auth(db, req);
    const type = url.searchParams.get('type') === 'distance' ? 'distance' : 'gold';
    const board = buildBoards(db)[type];
    const staff = user.rank !== 'player';
    const entries = board.slice(0, 50).map((entry, index) => ({
      rank: index + 1,
      name: entry.hvid === user.hvid ? 'Вы' : ((db.users[entry.hvid] && db.users[entry.hvid].nick) || boardLabel(db, entry.hvid)),
      hvid: staff ? entry.hvid : undefined,
      value: entry.value,
      skin: entry.skin,
      isMe: entry.hvid === user.hvid,
    }));
    const mine = board.findIndex((entry) => entry.hvid === user.hvid);
    return sendJson(res, 200, {
      type,
      entries,
      total: board.length,
      me: { rank: mine >= 0 ? mine + 1 : null, value: Math.trunc(type === 'gold' ? user.gold : user.best), hidden: Boolean(user.lbHidden) },
      updatedAt: Date.now(),
    });
  }
  if (pathname === '/api/music' && method === 'GET') {
    return sendJson(res, 200, { songs: listMusic() });
  }
  if (pathname === '/api/shop/buy' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    const skin = config.findSkin(String(body.skinId || ''));
    if (!skin) throw new ApiError(404, 'no_skin', 'Скин не найден');
    if (!user.skins.includes(skin.id)) {
      if (user.gold < skin.price) throw new ApiError(400, 'not_enough_gold', 'Недостаточно голды');
      user.gold = Math.trunc(user.gold) - skin.price;
      user.skins.push(skin.id);
    }
    user.skin = skin.id;
    save(db);
    return sendJson(res, 200, { profile: publicProfile(user), skin });
  }
  if (pathname === '/api/shop/equip' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    const skin = config.findSkin(String(body.skinId || ''));
    if (!skin) throw new ApiError(404, 'no_skin', 'Скин не найден');
    if (!user.skins.includes(skin.id)) throw new ApiError(403, 'not_owned', 'Скин не куплен');
    user.skin = skin.id;
    save(db);
    return sendJson(res, 200, { profile: publicProfile(user), skin });
  }
  if (pathname === '/api/casino/play' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    const result = play(db, user, String(body.game || ''), body.bet);
    save(db);
    return sendJson(res, 200, { ...result, profile: publicProfile(user) });
  }
  if (pathname === '/api/promo/apply' && method === 'POST') {
    const { user } = auth(db, req);
    const body = await readJson(req);
    const result = applyPromo(db, user, body.code);
    save(db);
    return sendJson(res, 200, { ok: true, ...result, profile: publicProfile(user) });
  }
  if (pathname === '/api/admin/server-stats' && method === 'GET') {
    authStaff(db, req, 'admin');
    countReq(0);
    const mem = process.memoryUsage();
    const storage = storageInfo();
    return sendJson(res, 200, {
      now: Date.now(),
      uptimeSec: Math.round(process.uptime()),
      node: process.version,
      cpuPercent: Math.round(cpuPct * 10) / 10,
      cpuCores: os.cpus().length,
      loadAvg: os.loadavg().map((n) => Math.round(n * 100) / 100),
      eventLoopLagMs: Math.round(lagMs),
      requestsPerMinute: reqRing.reduce((a, b) => a + b, 0),
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
        systemTotal: os.totalmem(),
        systemFree: os.freemem(),
      },
      online: onlineCount(db),
      users: Object.keys(db.users).length,
      sessions: Object.keys(db.sessions).length,
      activeEvents: db.events.length,
      ipBans: Object.keys(db.ipBans || {}).length,
      db: { size: storage.dbSize, backups: storage.backupCount, persistent: storage.persistent },
    });
  }
  if (pathname === '/api/admin/storage' && method === 'GET') {
    authStaff(db, req, 'admin');
    return sendJson(res, 200, storageInfo());
  }
  if (pathname === '/api/admin/db/export' && method === 'GET') {
    authStaff(db, req, 'admin');
    const safeDb = JSON.parse(JSON.stringify(db));
    safeDb.sessions = {};
    return sendJson(res, 200, { exportedAt: new Date().toISOString(), storage: storageInfo(), db: safeDb });
  }
  if (pathname === '/api/admin/db/backup' && method === 'POST') {
    authStaff(db, req, 'admin');
    backupNow(db);
    return sendJson(res, 200, { ok: true, storage: storageInfo() });
  }
  if (pathname === '/api/admin/players' && method === 'GET') {
    authStaff(db, req, 'admin');
    const now = Date.now();
    const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
    const players = Object.values(db.users)
      .filter((user) => {
        if (!search) return true;
        return String(user.hvid).includes(search) || String(user.rank || '').toLowerCase().includes(search);
      })
      .map((user) => adminPlayerRow(user, now))
      .sort((a, b) => (Number(b.online) - Number(a.online)) || (b.lastSeen - a.lastSeen));
    return sendJson(res, 200, { now, onlineWindow: 5 * 60000, players });
  }
  const playerDetailMatch = pathname.match(/^\/api\/admin\/players\/(\d{6})$/);
  if (playerDetailMatch && method === 'GET') {
    authStaff(db, req, 'admin');
    const target = db.users[playerDetailMatch[1]];
    if (!target) throw new ApiError(404, 'no_user', 'Игрок не найден');
    await ensureCountry(target);
    save(db);
    return sendJson(res, 200, { player: adminPlayerDetail(db, target), now: Date.now() });
  }
  const playerResetMatch = pathname.match(/^\/api\/admin\/players\/(\d{6})\/reset-password$/);
  if (playerResetMatch && method === 'POST') {
    authStaff(db, req, 'admin');
    const target = db.users[playerResetMatch[1]];
    if (!target) throw new ApiError(404, 'no_user', 'Игрок не найден');
    const password = randomPassword(10);
    setUserPassword(target, password);
    target.kickSeq = (target.kickSeq | 0) + 1;
    for (const [token, session] of Object.entries(db.sessions || {})) {
      if (session.hvid === target.hvid) delete db.sessions[token];
    }
    save(db);
    return sendJson(res, 200, { ok: true, password, player: adminPlayerDetail(db, target) });
  }
  if (pathname === '/api/admin/pack' && method === 'POST') {
    const { user } = authStaff(db, req, 'moderator');
    const body = await readJson(req);
    const granted = grantPack(db, user, body.amount);
    save(db);
    return sendJson(res, 200, {
      ...granted,
      profile: publicProfile(user),
      packs: packState(user),
    });
  }
  if (pathname === '/api/admin/event' && method === 'POST') {
    const { user } = authStaff(db, req, 'moderator');
    const body = await readJson(req);
    const action = String(body.action || 'start').toLowerCase();
    const events = require('./src/events'); // lazy: avoids load-order issues
    let event = null;
    let stopped = 0;
    if (action === 'stop') {
      stopped = events.stopEvent(db, user, body);
    } else {
      event = events.startEvent(db, user, body);
    }
    save(db);
    return sendJson(res, 200, {
      event,
      stopped,
      profile: publicProfile(user),
      events: visibleEvents(db, user),
    });
  }
  if (pathname === '/api/admin/command' && method === 'POST') {
    const { user } = authStaff(db, req, 'moderator');
    const body = await readJson(req);
    const line = String(body.line || '').slice(0, 500);
    const output = execute(db, user, line, { ip: clientIp(req) });
    if (!Array.isArray(db.audit)) db.audit = [];
    db.audit.push({ at: Date.now(), by: user.hvid, ip: clientIp(req), line: line.replace(/^(\s*setpassword\s+\S+\s+).*/i, '$1***').slice(0, 200) });
    if (db.audit.length > 500) db.audit = db.audit.slice(-500);
    save(db);
    return sendJson(res, 200, { output, profile: publicProfile(user) });
  }
  // Optional helper for the first admin: only works when BOOTSTRAP_SECRET is
  // configured in the environment.
  if (pathname === '/api/auth/bootstrap' && method === 'POST') {
    const body = await readJson(req);
    const secret = process.env.BOOTSTRAP_SECRET || '';
    const given = Buffer.from(String(body.secret || ''));
    const wanted = Buffer.from(secret);
    if (!secret || given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
      throw new ApiError(403, 'forbidden', 'Неверный секрет');
    }
    const hvid = String(body.hvid || '').trim();
    const user = db.users[hvid];
    if (!user) throw new ApiError(404, 'no_user', 'Сначала создай аккаунт в игре');
    user.rank = 'admin';
    save(db);
    return sendJson(res, 200, { profile: publicProfile(user) });
  }
  throw new ApiError(404, 'not_found', 'Не найдено');
}
module.exports = { handle, stateFor, onlineCount };
});
__define('./server', function (module, exports, require, __dirname) {
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadDb, saveDb, storageInfo, DATA_DIR } = require('./src/db');
const { sendJson, sendText, serveStatic } = require('./src/http');
const { ApiError } = require('./src/util');
const { handle } = require('./src/api');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPDATES_DIR = path.join(__dirname, 'updates');
const VENDOR_CACHE = path.join(DATA_DIR, 'vendor-three.min.js');
if (!fs.existsSync(path.join(PUBLIC_DIR, 'index.html'))) {
  console.warn('[golda] public/index.html не найден: залей папку public/ целиком, иначе клиент не откроется.');
}
const db = loadDb();
db.__save = () => saveDb(db);
const THREE_CDNS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
  'https://unpkg.com/three@0.128.0/build/three.min.js',
];
let threeCache = null;
let threeFailedAt = 0;
async function getThree() {
  if (threeCache) return threeCache;
  if (Date.now() - threeFailedAt < 5 * 60000) return null;
  const localCandidates = [
    path.join(PUBLIC_DIR, 'vendor', 'three.min.js'),
    path.join(PUBLIC_DIR, 'assets', 'three.min.js'),
    VENDOR_CACHE,
  ];
  for (const file of localCandidates) {
    try {
      const buffer = fs.readFileSync(file);
      if (buffer.length > 100000) {
        threeCache = buffer;
        return buffer;
      }
    } catch { /* try next */ }
  }
  for (const url of THREE_CDNS) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 100000) continue;
      threeCache = buffer;
      try {
        fs.mkdirSync(path.dirname(VENDOR_CACHE), { recursive: true });
        fs.writeFileSync(VENDOR_CACHE, buffer);
      } catch { /* cache is best-effort */ }
      console.log(`[vendor] three.js cached from ${url} (${buffer.length} bytes)`);
      return buffer;
    } catch (error) {
      console.warn(`[vendor] ${url} failed: ${error.message}`);
    }
  }
  threeFailedAt = Date.now();
  return null;
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (await FEATURES.handle(req, res, url, db)) return;
    if (url.pathname.startsWith('/api/')) {
      await handle(req, res, url, db);
      return;
    }
    if (url.pathname === '/vendor/three.min.js' && (req.method === 'GET' || req.method === 'HEAD')) {
      const buffer = await getThree();
      if (!buffer) return sendText(res, 502, '3D engine is not available');
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Content-Length': buffer.length,
        'Cache-Control': 'public, max-age=86400',
      });
      return res.end(buffer);
    }
    if (url.pathname.startsWith('/updates/')) {
      const relative = url.pathname.slice('/updates/'.length);
      if (serveStatic(req, res, UPDATES_DIR, `/${relative}`)) return;
      return sendText(res, 404, 'Not found');
    }
    if (serveStatic(req, res, PUBLIC_DIR, url.pathname)) return;
    sendText(res, 404, 'Not found');
  } catch (error) {
    if (error instanceof ApiError) {
      const payload = { error: error.code, message: error.message, ...(error.extra || {}) };
      return sendJson(res, error.status, payload);
    }
    if (error && error.status === 413) return sendJson(res, 413, { error: 'too_large', message: error.message });
    if (error && error.status === 400) return sendJson(res, 400, { error: 'bad_request', message: error.message });
    console.error('[server] unhandled error:', error);
    if (!res.headersSent) sendJson(res, 500, { error: 'server_error', message: 'Внутренняя ошибка сервера' });
    else res.end();
  }
});
server.listen(PORT, HOST, () => {
  console.log(`[golda] server listening on http://${HOST}:${PORT}`);
  console.log(`[golda] public: ${PUBLIC_DIR}`);
  const storage = storageInfo();
  console.log(`[golda] data:   ${storage.dataDir} (persistent: ${storage.persistent ? 'yes' : 'NO'}, volume: ${storage.volumeMounted ? 'yes' : 'no'}, backups: ${storage.backupCount})`);
  if (!storage.persistent) console.warn('[golda] ВНИМАНИЕ: база на временном диске. Подключи Railway Volume и DATA_DIR=/data, иначе db.json сотрётся при деплое.');
});
function shutdown(signal) {
  console.log(`[golda] ${signal}, saving db...`);
  try { saveDb(db); } catch (error) { console.error('[golda] save failed', error); }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
});
__require('./server');
