/** Shared runtime services. Filled by main.js after boot; no imports to avoid cycles. */
export const App = {
  game: null,
  ui: null,
  config: null,
  online: false,
  bootedAt: 0,
};
