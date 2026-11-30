import '@testing-library/jest-dom/vitest';

// Node 25+/26 exposes a global localStorage getter that returns undefined unless
// --localstorage-file is passed, shadowing jsdom's Storage implementation in Vitest.
const hasWorkingLocalStorage = (() => {
  try {
    return typeof globalThis.localStorage?.clear === 'function';
  } catch {
    return false;
  }
})();

if (!hasWorkingLocalStorage) {
  const store = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key: string) => (store.has(key) ? (store.get(key) ?? null) : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });

  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  }
}
