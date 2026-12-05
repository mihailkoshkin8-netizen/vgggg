const listeners = new Map();

export const bus = {
  on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => bus.off(event, handler);
  },
  once(event, handler) {
    const off = bus.on(event, (payload) => {
      off();
      handler(payload);
    });
    return off;
  },
  off(event, handler) {
    listeners.get(event)?.delete(handler);
  },
  emit(event, payload) {
    const handlers = listeners.get(event);
    if (!handlers) return;
    for (const handler of Array.from(handlers)) {
      try {
        handler(payload);
      } catch (error) {
        console.error(`[bus] handler for "${event}" failed`, error);
      }
    }
  },
  clear() {
    listeners.clear();
  },
};
