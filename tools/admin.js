'use strict';

/**
 * Rank helper for the server owner. Works with data/db.json directly and does
 * not need the src/ folder, so it also runs in the minimal upload package.
 *
 *   node tools/admin.js              — list accounts
 *   node tools/admin.js 123456       — make 123456 an admin
 *   node tools/admin.js 123456 mod   — make 123456 a moderator
 *   node tools/admin.js 123456 player
 */

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const RANKS = { player: 'player', mod: 'moderator', moderator: 'moderator', admin: 'admin' };

function load() {
  if (!fs.existsSync(DB_FILE)) {
    console.log(`База ${DB_FILE} ещё не создана. Запусти сервер и зайди в игру, потом повтори.`);
    process.exit(0);
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

const db = load();
db.users = db.users || {};
const [hvid, rawRank] = process.argv.slice(2);

if (!hvid) {
  const users = Object.values(db.users).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  if (!users.length) {
    console.log('Аккаунтов пока нет. Запусти игру, чтобы создать первый.');
    process.exit(0);
  }
  console.log('HVID    | Ранг      | Голда      | Последний вход');
  console.log('--------|-----------|------------|----------------');
  for (const user of users.slice(0, 50)) {
    console.log(
      `${user.hvid} | ${String(user.rank || 'player').padEnd(9)} | ${String(user.gold || 0).padEnd(10)} | ${new Date(user.lastSeen || 0).toLocaleString('ru-RU')}`,
    );
  }
  process.exit(0);
}

const user = db.users[hvid];
if (!user) {
  console.error(`Аккаунт ${hvid} не найден.`);
  process.exit(1);
}

const rank = RANKS[rawRank || 'admin'];
if (!rank) {
  console.error('Ранг: player, moderator (mod), admin');
  process.exit(1);
}

user.rank = rank;
save(db);
console.log(`HVID ${hvid}: ранг ${rank}. Если сервер запущен — перезапусти его.`);
