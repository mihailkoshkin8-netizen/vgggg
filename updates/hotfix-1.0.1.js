/**
 * Пример «обновления по воздуху».
 *
 * Сервер отдаёт этот файл через /updates/hotfix-1.0.1.js. Клиент скачивает его
 * при запуске и вызывает apply(api) ПОСЛЕ загрузки игры, поэтому хотфикс может
 * поправить конфиг, тексты или подменить функции через api.hooks.
 *
 * api = {
 *   config  — живой объект CONFIG (правки применяются сразу),
 *   version — версия клиента,
 *   notify  — показать уведомление,
 *   hooks   — реестр хуков приложения (см. js/core/hooks.js),
 * }
 */
export function apply(api) {
  api.config.otaDemo = true;
  api.config.texts = api.config.texts || {};
  api.config.texts.otaDemo = 'OTA работает: этот текст прилетел с сервера.';

  // Пример правки баланса без выпуска нового APK:
  // api.config.casino.roulette.threeOfKind = 6;
  //
  // Пример замены функции через хук:
  // api.hooks.set('economy.goldMultiplier', () => 2);

  api.notify('OTA-патч 1.0.1 применён', 'success');
}
