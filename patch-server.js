'use strict';
/**
 * Автоматически вставляет новые функции в твои server.js и public/js/main.js.
 * Запуск (в корне проекта, где лежат server.js и features-server.js):
 *     node patch-server.js
 * Создаст резервные копии server.js.bak и main.js.bak и поправит файлы на месте.
 * Можно запускать повторно: уже внесённые правки пропускаются.
 */
const fs = require('node:fs');
const path = require('node:path');

const serverFile = path.resolve(process.argv[2] || 'server.js');
const mainFile = path.resolve(process.argv[3] || path.join('public', 'js', 'main.js'));
let failed = false;

function patch(file, steps) {
  if (!fs.existsSync(file)) { console.log(`[!] Нет файла ${file}`); failed = true; return; }
  let text = fs.readFileSync(file, 'utf8');
  const original = text;
  for (const step of steps) {
    if (text.includes(step.marker)) { console.log(`[=] ${step.name}: уже есть`); continue; }
    const next = text.replace(step.find, step.replace);
    if (next === text) { console.log(`[!] ${step.name}: не нашёл место для вставки. Вставь вручную (см. INSTALL.md)`); failed = true; continue; }
    text = next;
    console.log(`[+] ${step.name}: готово`);
  }
  if (text !== original) {
    fs.copyFileSync(file, file + '.bak');
    fs.writeFileSync(file, text);
  }
}

patch(serverFile, [
  {
    name: 'server.js: подключение features-server.js',
    marker: "const FEATURES = __nativeRequire(",
    find: /^(const __nativeRequire = require;)/m,
    replace: "$1\nconst FEATURES = __nativeRequire('./features-server.js');",
  },
  {
    name: 'server.js: обработчик запросов',
    marker: 'FEATURES.handle(',
    find: /^([ \t]*)(if \(url\.pathname\.startsWith\('\/api\/'\)\) \{)/m,
    replace: "$1if (await FEATURES.handle(req, res, url, db)) return;\n$1$2",
  },
  {
    name: 'server.js: ник в профиле',
    marker: "nick: user.nick || ''",
    find: /(function publicProfile\(user\) \{\s*return \{)/,
    replace: "$1\n    nick: user.nick || '',",
  },
  {
    name: 'server.js: ник в лидерборде',
    marker: 'db.users[entry.hvid].nick',
    find: /: boardLabel\(db, entry\.hvid\)/,
    replace: ": ((db.users[entry.hvid] && db.users[entry.hvid].nick) || boardLabel(db, entry.hvid))",
  },
  {
    name: 'server.js: команда appupdate',
    marker: 'FEATURES.command(',
    find: /^([ \t]*)(const tokens = tokenize\(line\);)/m,
    replace: "$1const featureResult = FEATURES.command(db, actor, line);\n$1if (featureResult !== undefined) return featureResult;\n$1$2",
  },
]);

patch(mainFile, [
  {
    name: 'main.js: подключение features-ext.js',
    marker: "./ui/features-ext.js",
    find: /^(import \{[^}]*\} from '\.\/ui\/fatal\.js';)/m,
    replace: "$1\nimport './ui/features-ext.js';",
  },
]);

if (!fs.existsSync(path.join(path.dirname(serverFile), 'features-server.js'))) {
  console.log('[!] Рядом с server.js нет features-server.js. Положи его туда.');
  failed = true;
}
console.log(failed ? '\nЕсть проблемы, смотри строки с [!].' : '\nВсё готово. Загрузи server.js, main.js и новые файлы на хостинг.');
process.exit(failed ? 1 : 0);
