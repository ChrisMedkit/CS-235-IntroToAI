/**
 * Create an in-memory Web Storage mock (localStorage / sessionStorage) with optional
 * fault injection (`quotaFull`, `blockedRead`, `blockedWrite`, `failSetItem`, `failRemoveItem`)
 * and operation logging (`calls`).
 */
export function createMemoryStorage(initial = {}, opts = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  const calls = [];
  const state = {
    quotaFull: Boolean(opts.quotaFull ?? opts.full),
    blockedRead: Boolean(opts.blockedRead ?? opts.blocked),
    blockedWrite: Boolean(opts.blockedWrite ?? opts.blocked),
    failSetItem: Boolean(opts.failSetItem),
    failRemoveItem: Boolean(opts.failRemoveItem),
  };

  const makeStorageError = (name) => {
    const err = new Error(name);
    err.name = name;
    return err;
  };

  const assertReadable = () => {
    if (state.blockedRead) throw makeStorageError("SecurityError");
  };

  const assertWritable = () => {
    if (state.blockedRead || state.blockedWrite) throw makeStorageError("SecurityError");
    if (state.quotaFull || state.failSetItem) throw makeStorageError("QuotaExceededError");
  };

  return {
    map,
    _map: map,
    calls,
    dump: () => map,
    get quotaFull() {
      return state.quotaFull;
    },
    set quotaFull(val) {
      state.quotaFull = Boolean(val);
    },
    get full() {
      return state.quotaFull;
    },
    set full(val) {
      state.quotaFull = Boolean(val);
    },
    get blockedRead() {
      return state.blockedRead;
    },
    set blockedRead(val) {
      state.blockedRead = Boolean(val);
    },
    get blockedWrite() {
      return state.blockedWrite;
    },
    set blockedWrite(val) {
      state.blockedWrite = Boolean(val);
    },
    get blocked() {
      return state.blockedRead || state.blockedWrite;
    },
    set blocked(val) {
      const next = Boolean(val);
      state.blockedRead = next;
      state.blockedWrite = next;
    },
    get failSetItem() {
      return state.failSetItem;
    },
    set failSetItem(val) {
      state.failSetItem = Boolean(val);
    },
    get failRemoveItem() {
      return state.failRemoveItem;
    },
    set failRemoveItem(val) {
      state.failRemoveItem = Boolean(val);
    },
    reset(nextInitial = {}) {
      map.clear();
      for (const [k, v] of Object.entries(nextInitial)) {
        map.set(String(k), String(v));
      }
      calls.length = 0;
      state.quotaFull = false;
      state.blockedRead = false;
      state.blockedWrite = false;
      state.failSetItem = false;
      state.failRemoveItem = false;
    },
    get length() {
      assertReadable();
      return map.size;
    },
    key(index) {
      if (opts.forbidKeyAndClear) {
        throw new Error("Unexpected storage.key() access");
      }
      assertReadable();
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key) {
      const k = String(key);
      calls.push({ op: "getItem", key: k });
      opts.onGet?.(k);
      assertReadable();
      return map.has(k) ? map.get(k) : null;
    },
    setItem(key, value) {
      const k = String(key);
      const v = String(value);
      calls.push({ op: "setItem", key: k, value: v });
      opts.onSet?.(k, v);
      assertWritable();
      map.set(k, v);
    },
    removeItem(key) {
      const k = String(key);
      calls.push({ op: "removeItem", key: k });
      opts.onRemove?.(k);
      if (state.blockedRead || state.blockedWrite) throw makeStorageError("SecurityError");
      if (state.failRemoveItem) throw makeStorageError("StorageBlockedError");
      map.delete(k);
    },
    clear() {
      if (opts.forbidKeyAndClear) {
        throw new Error("Unexpected storage.clear() access");
      }
      if (state.blockedRead || state.blockedWrite) throw makeStorageError("SecurityError");
      map.clear();
    },
  };
}

function applyGlobalPatches(patches) {
  const saved = [];
  for (const [key, value] of Object.entries(patches)) {
    saved.push([key, Object.getOwnPropertyDescriptor(globalThis, key)]);
    if (value === undefined) {
      delete globalThis[key];
    } else {
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: true,
      });
    }
  }
  return () => {
    for (let i = saved.length - 1; i >= 0; i -= 1) {
      const [key, desc] = saved[i];
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete globalThis[key];
      }
    }
  };
}

/**
 * Patch `globalThis` properties for the duration of test `t` and restore exact property
 * descriptors in `t.after()`. Returns the manual restore function.
 */
export function installMockGlobals(t, patches) {
  const restore = applyGlobalPatches(patches);
  if (t && typeof t.after === "function") {
    t.after(restore);
  }
  return restore;
}

/**
 * Temporarily patch `globalThis` properties while running `fn()`, restoring exact property
 * descriptors in a `finally` block.
 */
export async function withMockGlobals(patches, fn) {
  const restore = applyGlobalPatches(patches);
  try {
    return await fn();
  } finally {
    restore();
  }
}
