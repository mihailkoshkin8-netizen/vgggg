'use strict';
/**
 * ГОЛДА РАН: серверные доп. функции.
 * Положи файл рядом с server.js (в корень проекта).
 *
 * Что делает:
 *  1) определяет устройство игрока (android / windows / ... и app / browser) и запоминает
 *     устройство регистрации и устройство последнего захода;
 *  2) команда админки `appupdate <версия>`: приложения с другой версией не пускает (403 app_outdated);
 *  3) список и скачивание файлов .apk / .exe из public/assets/apps;
 *  4) ник игрока (POST /api/profile/nick);
 *  5) карточка игрока в админке: доп. данные и остановка локальных эвентов.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const APPS_DIR = path.join(__dirname, 'public', 'assets', 'apps');
const APP_EXT = { android: '.apk', windows: '.exe' };
const ALLOW_HEADERS = 'Authorization, Content-Type, X-Golda-Client, X-Golda-Platform, X-Golda-App-Version';
// Эти запросы работают даже у устаревшего приложения (чтобы оно могло показать окно и скачать новое).
const GATE_EXEMPT = new Set(['/api/health', '/api/config', '/api/updates/check', '/api/app/downloads']);

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { resolve({}); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function guessPlatform(ua) {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macos';
  if (/Linux|X11/i.test(ua)) return 'linux';
  return 'unknown';
}

/** Читает «паспорт» клиента: заголовки X-Golda-* или метку GoldaApp/<версия> (<платформа>) в User-Agent. */
function parseClient(req) {
  const h = req.headers || {};
  const ua = String(h['user-agent'] || '');
  let client = String(h['x-golda-client'] || '').toLowerCase();
  let platform = String(h['x-golda-platform'] || '').toLowerCase();
  let appVersion = String(h['x-golda-app-version'] || '').trim();
  const mark = /GoldaApp\/([0-9A-Za-z.\-]+)\s*\(([a-z]+)\)/i.exec(ua);
  if (mark) {
    client = 'app';
    if (!appVersion) appVersion = mark[1];
    if (!platform || platform === 'web' || platform === 'unknown') platform = mark[2].toLowerCase();
  }
  if (client !== 'app') client = 'browser';
  if (!/^[a-z0-9_-]{1,20}$/.test(platform) || platform === 'web') platform = guessPlatform(ua);
  if (client === 'app') {
    if (!/^[0-9A-Za-z.\-]{1,20}$/.test(appVersion)) appVersion = '0.0.0';
  } else {
    appVersion = '';
  }
  return { client, platform, appVersion };
}

function getToken(req) {
  const header = String((req.headers || {}).authorization || '');
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

function userFromToken(db, req) {
  const token = getToken(req);
  if (!token) return null;
  const session = db.sessions && db.sessions[token];
  return session ? (db.users[session.hvid] || null) : null;
}

function trackClient(db, user, client) {
  const record = { client: client.client, platform: client.platform, appVersion: client.appVersion, at: Date.now() };
  let changed = false;
  if (!user.regClient) {
    // Устройство регистрации известно только у аккаунтов, созданных уже после установки этого файла.
    const fresh = Date.now() - (user.createdAt || 0) < 10 * 60000;
    user.regClient = fresh ? record : { client: '', platform: '', appVersion: '', at: 0 };
    changed = true;
  }
  const last = user.lastClient;
  if (!last || last.client !== record.client || last.platform !== record.platform || last.appVersion !== record.appVersion) {
    user.lastClient = record;
    changed = true;
  }
  if (changed && typeof db.__save === 'function') db.__save();
}

function listApps() {
  const out = { android: null, windows: null };
  let names = [];
  try { names = fs.readdirSync(APPS_DIR); } catch { return out; }
  for (const platform of Object.keys(APP_EXT)) {
    let best = null;
    for (const name of names) {
      if (path.extname(name).toLowerCase() !== APP_EXT[platform]) continue;
      try {
        const stat = fs.statSync(path.join(APPS_DIR, name));
        if (!stat.isFile()) continue;
        if (!best || stat.mtimeMs > best.updatedAt) best = { name, size: stat.size, updatedAt: stat.mtimeMs };
      } catch { /* skip */ }
    }
    if (best) out[platform] = { ...best, url: `/api/app/download/${platform}` };
  }
  return out;
}

function sendApp(req, res, platform) {
  const info = listApps()[platform];
  if (!info) return sendJson(res, 404, { error: 'no_file', message: 'Файл приложения ещё не загружен' });
  const file = path.join(APPS_DIR, info.name);
  const safe = info.name.replace(/[^\w.\-]+/g, '_');
  res.writeHead(200, {
    'Content-Type': platform === 'android' ? 'application/vnd.android.package-archive' : 'application/octet-stream',
    'Content-Length': info.size,
    'Content-Disposition': `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(info.name)}`,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function localEventsOf(db, hvid) {
  const now = Date.now();
  return (db.events || [])
    .filter((e) => e.scope === 'local' && e.hvid === hvid && e.endsAt > now)
    .map((e) => ({ id: e.id, name: e.name, label: e.label, emoji: e.emoji, endsAt: e.endsAt, startedBy: e.startedBy || '' }));
}

// ---- скины ----
const SKIN_IDS = ['default', 'default_gold', 'golda', 'golda_gold', 'man', 'man_gold', 'putin', 'putin_gold', 'tomperl', 'tomperl_gold'];
function knownSkin(db, id) {
  if (SKIN_IDS.includes(id)) return true;
  if (!/^[a-z0-9_]{1,40}$/.test(id)) return false;
  return Object.values(db.users).some((u) => Array.isArray(u.skins) && u.skins.includes(id));
}

// ---- босс ----
// Победа засчитывается, только если забег шёл достаточно долго (2000 м быстрее минуты не пробежать)
// и бой длился не меньше 10 секунд (с эвентом x2 метры 2000 м пробегаются быстрее, поэтому порог 45 секунд).
const BOSS = { minRunMs: 45000, minFightMs: 10000 };

function bossBoard(db, user) {
  const now = Date.now();
  const rows = Object.values(db.users)
    .filter((u) => (u.bossKills | 0) > 0 && !u.lbHidden && !(u.bannedUntil && u.bannedUntil > now))
    .sort((a, b) => ((b.bossKills | 0) - (a.bossKills | 0)) || ((a.createdAt || 0) - (b.createdAt || 0)));
  const label = (hvid) => 'Игрок ' + crypto.createHmac('sha256', String(db.meta.lbSalt || 'salt')).update(String(hvid)).digest('hex').slice(0, 4).toUpperCase();
  const staff = user.rank !== 'player';
  const entries = rows.slice(0, 50).map((u, i) => ({
    rank: i + 1,
    name: u.hvid === user.hvid ? 'Вы' : (u.nick || label(u.hvid)),
    hvid: staff ? u.hvid : undefined,
    value: u.bossKills | 0,
    skin: u.skin || 'default',
    isMe: u.hvid === user.hvid,
  }));
  const mine = rows.findIndex((u) => u.hvid === user.hvid);
  return {
    type: 'boss',
    entries,
    total: rows.length,
    me: { rank: mine >= 0 ? mine + 1 : null, value: user.bossKills | 0, hidden: Boolean(user.lbHidden) },
    updatedAt: now,
  };
}

function cleanNick(raw) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
}

async function handle(req, res, url, db) {
  const p = url.pathname;
  if (!p.startsWith('/api/')) return false;
  res.setHeader('Access-Control-Allow-Headers', ALLOW_HEADERS);
  if (req.method === 'OPTIONS') return false;

  const client = parseClient(req);
  const user = userFromToken(db, req);
  if (user) trackClient(db, user, client);

  // ---- блокировка устаревших приложений (команда appupdate) ----
  const gate = db.meta && db.meta.appUpdate;
  if (gate && gate.version && client.client === 'app' && client.appVersion !== gate.version
      && !GATE_EXEMPT.has(p) && !p.startsWith('/api/app/download/')
      && !(user && user.rank === 'admin')) {
    return sendJson(res, 403, {
      error: 'app_outdated',
      message: 'Вход ограничен. Обновите приложение.',
      requiredVersion: gate.version,
      yourVersion: client.appVersion,
      since: gate.at || 0,
    }), true;
  }

  // ---- скачивание приложений ----
  if (p === '/api/app/downloads' && req.method === 'GET') return sendJson(res, 200, listApps()), true;
  const dl = /^\/api\/app\/download\/(android|windows)$/.exec(p);
  if (dl && (req.method === 'GET' || req.method === 'HEAD')) return sendApp(req, res, dl[1]), true;

  // ---- ник ----
  if (p === '/api/profile/nick' && req.method === 'POST') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized', message: 'Нужен вход в аккаунт' }), true;
    if (user.bannedUntil && user.bannedUntil > Date.now()) {
      return sendJson(res, 403, { error: 'banned', message: 'Вы забанены', until: user.bannedUntil, reason: user.banReason || 'без причины' }), true;
    }
    const body = await readBody(req);
    const nick = cleanNick(body.nick);
    if (nick) {
      if (nick.length < 3 || nick.length > 16) return sendJson(res, 400, { error: 'bad_nick', message: 'Ник: от 3 до 16 символов' }), true;
      if (!/^[A-Za-zА-Яа-яЁё0-9_. -]+$/.test(nick)) {
        return sendJson(res, 400, { error: 'bad_nick', message: 'В нике можно буквы, цифры, пробел, _ . -' }), true;
      }
      const lower = nick.toLowerCase();
      for (const other of Object.values(db.users)) {
        if (other.hvid !== user.hvid && other.nick && other.nick.toLowerCase() === lower) {
          return sendJson(res, 409, { error: 'nick_taken', message: 'Такой ник уже занят' }), true;
        }
      }
    }
    user.nick = nick;
    user.nickChangedAt = Date.now();
    if (typeof db.__save === 'function') db.__save();
    return sendJson(res, 200, { ok: true, nick }), true;
  }

  // ---- босс ----
  if (p === '/api/boss/me' && req.method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized', message: 'Нужен вход в аккаунт' }), true;
    return sendJson(res, 200, { kills: user.bossKills | 0 }), true;
  }
  if (p === '/api/boss/start' && req.method === 'POST') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized', message: 'Нужен вход в аккаунт' }), true;
    const run = user.run;
    if (!run) return sendJson(res, 409, { error: 'run_required', message: 'Забег не найден на сервере' }), true;
    const now = Date.now();
    if (now - run.startedAt < BOSS.minRunMs) user.suspicion = (user.suspicion | 0) + 1;
    user.boss = { runId: run.id, at: now };
    return sendJson(res, 200, { ok: true }), true;
  }
  if (p === '/api/boss/win' && req.method === 'POST') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized', message: 'Нужен вход в аккаунт' }), true;
    const run = user.run;
    const fight = user.boss;
    const now = Date.now();
    if (!run || !fight || fight.runId !== run.id
        || fight.at - run.startedAt < BOSS.minRunMs || now - fight.at < BOSS.minFightMs) {
      user.suspicion = (user.suspicion | 0) + 1;
      user.boss = null;
      return sendJson(res, 409, { error: 'boss_invalid', message: 'Победа не прошла проверку сервера' }), true;
    }
    user.boss = null;
    user.bossKills = (user.bossKills | 0) + 1;
    user.lastBossAt = now;
    if (typeof db.__save === 'function') db.__save();
    return sendJson(res, 200, { ok: true, kills: user.bossKills }), true;
  }
  if (p === '/api/leaderboard' && req.method === 'GET' && url.searchParams.get('type') === 'boss') {
    if (!user) return sendJson(res, 401, { error: 'unauthorized', message: 'Нужен вход в аккаунт' }), true;
    return sendJson(res, 200, bossBoard(db, user)), true;
  }

  // ---- админка: количество побеждённых боссов ----
  const killsRoute = /^\/api\/admin\/players\/(\d{6})\/bosskills$/.exec(p);
  if (killsRoute && req.method === 'POST') {
    if (!user || user.rank !== 'admin') return sendJson(res, 403, { error: 'forbidden', message: 'Недостаточно прав' }), true;
    const target = db.users[killsRoute[1]];
    if (!target) return sendJson(res, 404, { error: 'no_user', message: 'Игрок не найден' }), true;
    const body = await readBody(req);
    const kills = Math.trunc(Number(body.kills));
    if (!Number.isFinite(kills) || kills < 0 || kills > 1000000) {
      return sendJson(res, 400, { error: 'bad_kills', message: 'Число от 0 до 1 000 000' }), true;
    }
    target.bossKills = kills;
    if (typeof db.__save === 'function') db.__save();
    return sendJson(res, 200, { ok: true, kills }), true;
  }

  // ---- админка: выдать или забрать скин ----
  const skinRoute = /^\/api\/admin\/players\/(\d{6})\/skins$/.exec(p);
  if (skinRoute && req.method === 'POST') {
    if (!user || user.rank !== 'admin') return sendJson(res, 403, { error: 'forbidden', message: 'Недостаточно прав' }), true;
    const target = db.users[skinRoute[1]];
    if (!target) return sendJson(res, 404, { error: 'no_user', message: 'Игрок не найден' }), true;
    const body = await readBody(req);
    const skinId = String(body.skinId || '');
    const action = String(body.action || '');
    if (!knownSkin(db, skinId)) return sendJson(res, 400, { error: 'no_skin', message: 'Такого скина нет' }), true;
    if (!Array.isArray(target.skins)) target.skins = ['default'];
    if (action === 'give') {
      if (!target.skins.includes(skinId)) target.skins.push(skinId);
    } else if (action === 'take') {
      if (skinId === 'default') return sendJson(res, 400, { error: 'bad_skin', message: 'Базовый скин забрать нельзя' }), true;
      target.skins = target.skins.filter((id) => id !== skinId);
      if (target.skin === skinId) target.skin = 'default';
    } else {
      return sendJson(res, 400, { error: 'bad_action', message: 'give или take' }), true;
    }
    if (typeof db.__save === 'function') db.__save();
    return sendJson(res, 200, { ok: true, skins: target.skins, skin: target.skin || 'default' }), true;
  }

  // ---- админка: доп. данные карточки игрока ----
  const extra = /^\/api\/admin\/players\/(\d{6})\/extra$/.exec(p);
  if (extra && req.method === 'GET') {
    if (!user || user.rank !== 'admin') return sendJson(res, 403, { error: 'forbidden', message: 'Недостаточно прав' }), true;
    const target = db.users[extra[1]];
    if (!target) return sendJson(res, 404, { error: 'no_user', message: 'Игрок не найден' }), true;
    return sendJson(res, 200, {
      hvid: target.hvid,
      nick: target.nick || '',
      regClient: target.regClient || null,
      lastClient: target.lastClient || null,
      localEvents: localEventsOf(db, target.hvid),
      bossKills: target.bossKills | 0,
      skins: Array.isArray(target.skins) ? target.skins : [],
      skin: target.skin || 'default',
      now: Date.now(),
    }), true;
  }

  // ---- админка: остановить локальный эвент игрока ----
  const stop = /^\/api\/admin\/players\/(\d{6})\/events\/([A-Za-z0-9]+)\/stop$/.exec(p);
  if (stop && req.method === 'POST') {
    if (!user || user.rank !== 'admin') return sendJson(res, 403, { error: 'forbidden', message: 'Недостаточно прав' }), true;
    const before = (db.events || []).length;
    db.events = (db.events || []).filter((e) => !(e.id === stop[2] && e.scope === 'local' && e.hvid === stop[1]));
    const removed = before - db.events.length;
    if (removed && typeof db.__save === 'function') db.__save();
    return sendJson(res, 200, { ok: true, removed, localEvents: localEventsOf(db, stop[1]) }), true;
  }

  return false;
}

/** Консольные команды. Возвращает текст, либо undefined, если команда не наша. */
function command(db, actor, line) {
  const tokens = String(line || '').trim().split(/\s+/);
  if ((tokens[0] || '').toLowerCase() !== 'appupdate') return undefined;
  if (!actor || actor.rank !== 'admin') return 'Команда appupdate доступна только админу';
  db.meta = db.meta || {};
  const arg = (tokens[1] || '').trim();
  const fmt = (ts) => new Date(ts).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
  if (!arg) {
    const g = db.meta.appUpdate;
    return g && g.version
      ? `Сейчас приложение пускается только с версией ${g.version} (команда от ${fmt(g.at)}). Снять: appupdate off`
      : 'Ограничение версий выключено. Включить: appupdate 1.4.0';
  }
  if (['off', 'clear', 'none', '0'].includes(arg.toLowerCase())) {
    delete db.meta.appUpdate;
    return 'Ограничение версий приложения снято';
  }
  if (!/^\d+(\.\d+){1,3}$/.test(arg)) return 'Версия в формате 1.4.0. Пример: appupdate 1.4.0';
  db.meta.appUpdate = { version: arg, at: Date.now(), by: actor.hvid };
  return `Готово. Приложения с версией не ${arg} теперь не пускаются в игру (в браузере ничего не меняется). Админы не блокируются.`;
}

module.exports = { handle, command, parseClient };
