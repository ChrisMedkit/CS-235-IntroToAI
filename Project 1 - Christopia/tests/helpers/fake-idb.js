function cloneValue(val) {
  return val === undefined ? undefined : structuredClone(val);
}

/**
 * Create a DOMStringList-compatible object from an iterable of names.
 */
export function makeDomStringList(namesIterable) {
  const arr = Array.from(namesIterable);
  return {
    get length() {
      return arr.length;
    },
    contains: (name) => arr.includes(name),
    item: (i) => arr[i] ?? null,
    [Symbol.iterator]: () => arr[Symbol.iterator](),
  };
}

/**
 * Create a transactional in-memory IndexedDB fake with atomic rollback, serialized readwrite
 * transactions, schema upgrades, `deleteDatabase`, fault injection (`openThrows`, `openBlocked`,
 * `failUpgrade`, `failOnWrite`, `failOnCommit`), and optional initial photo seeding.
 *
 * Accepts either an options object or an array of initial photo records (for media-gallery tests).
 */
export function makeFakeIndexedDB(optionsOrInitialPhotos = {}) {
  const options = Array.isArray(optionsOrInitialPhotos)
    ? { initialPhotos: optionsOrInitialPhotos }
    : (optionsOrInitialPhotos ?? {});

  const databases = new Map();
  const faults = {
    openThrows: options.openThrows ?? null,
    openBlocked: options.openBlocked ?? false,
    failUpgrade: options.failUpgrade ?? false,
    failOnWrite: options.failOnWrite ?? null,
    failOnCommit: options.failOnCommit ?? null,
  };

  function getOrCreateDbState(name) {
    let state = databases.get(name);
    if (!state) {
      state = {
        version: 0,
        stores: new Map(),
        openConnections: new Set(),
        writeChain: Promise.resolve(),
      };
      databases.set(name, state);
    }
    return state;
  }

  if (Array.isArray(options.initialPhotos)) {
    const mediaState = getOrCreateDbState("christopia-media");
    mediaState.version = 1;
    const data = new Map();
    for (const photo of options.initialPhotos) {
      data.set(photo.id, cloneValue(photo));
    }
    mediaState.stores.set("photos", {
      keyPath: "id",
      indexes: new Map(),
      data,
    });
  }

  function snapshotStores(stores) {
    const snap = new Map();
    for (const [name, store] of stores) {
      const data = new Map();
      for (const [k, v] of store.data) data.set(k, cloneValue(v));
      const indexes = new Map();
      for (const [idxName, idx] of store.indexes) indexes.set(idxName, { ...idx });
      snap.set(name, { keyPath: store.keyPath, indexes, data });
    }
    return snap;
  }

  function createDatabaseHandle(dbName, state, allowSchemaChanges, workingStores) {
    const activeStores = workingStores ?? state.stores;
    const handle = {
      name: dbName,
      get version() {
        return state.version;
      },
      get objectStoreNames() {
        return makeDomStringList(activeStores.keys());
      },
      closed: false,
      onversionchange: null,
      onclose: null,
      close() {
        if (handle.closed) return;
        handle.closed = true;
        state.openConnections.delete(handle);
        queueMicrotask(() => handle.onclose?.({ target: handle }));
      },
      createObjectStore(name, { keyPath = "id" } = {}) {
        if (!allowSchemaChanges) {
          throw new DOMException("Not in versionchange transaction", "InvalidStateError");
        }
        if (activeStores.has(name)) {
          throw new DOMException("Store exists", "ConstraintError");
        }
        const storeMeta = { keyPath, indexes: new Map(), data: new Map() };
        activeStores.set(name, storeMeta);
        return {
          name,
          keyPath,
          createIndex(idxName, idxKeyPath, idxOpts = {}) {
            storeMeta.indexes.set(idxName, { keyPath: idxKeyPath, unique: Boolean(idxOpts.unique) });
          },
        };
      },
      transaction(storeNames, mode = "readonly") {
        if (handle.closed) {
          throw new DOMException("Database connection is closing", "InvalidStateError");
        }
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of names) {
          if (!state.stores.has(name)) {
            throw new DOMException(`Object store ${name} not found`, "NotFoundError");
          }
        }
        return createTransaction(state, names, mode);
      },
    };
    return handle;
  }

  function createTransaction(state, scopeNames, mode) {
    let staged = null;
    let aborted = false;
    let finished = false;
    let started = false;
    let writeCount = 0;
    const queuedOps = [];
    let runningOps = false;
    let resolveChainGate = null;

    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStore(name) {
        if (!scopeNames.includes(name)) {
          throw new DOMException(`Store ${name} not in scope`, "NotFoundError");
        }
        return makeStoreView(name);
      },
      abort() {
        if (finished || aborted) return;
        aborted = true;
        staged = null;
        if (!tx.error) tx.error = new DOMException("Transaction aborted", "AbortError");
        finished = true;
        resolveChainGate?.();
        queueMicrotask(() => {
          tx.onabort?.({ target: tx });
        });
      },
    };

    function commitTransaction() {
      if (finished || aborted) return;
      if (mode === "readwrite" && faults.failOnCommit) {
        const err = faults.failOnCommit();
        if (err) {
          tx.error = err;
          aborted = true;
          staged = null;
          finished = true;
          resolveChainGate?.();
          queueMicrotask(() => {
            tx.onerror?.({ target: tx });
            tx.onabort?.({ target: tx });
          });
          return;
        }
      }
      if (mode === "readwrite" && staged) {
        for (const name of scopeNames) {
          state.stores.set(name, staged.get(name));
        }
      }
      finished = true;
      resolveChainGate?.();
      queueMicrotask(() => {
        tx.oncomplete?.({ target: tx });
      });
    }

    function drainQueue() {
      if (runningOps || !started || aborted || finished) return;
      if (queuedOps.length === 0) {
        commitTransaction();
        return;
      }
      runningOps = true;
      queueMicrotask(() => {
        runningOps = false;
        if (aborted || finished) return;
        const nextOp = queuedOps.shift();
        if (!nextOp) {
          commitTransaction();
          return;
        }
        const { req, fn } = nextOp;
        try {
          req.result = fn();
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          let stopped = false;
          const event = {
            target: req,
            stopPropagation() {
              stopped = true;
            },
          };
          req.onerror?.(event);
          if (!aborted && !finished) {
            tx.error = err;
            aborted = true;
            staged = null;
            finished = true;
            resolveChainGate?.();
            queueMicrotask(() => {
              if (!stopped) tx.onerror?.({ target: tx });
              tx.onabort?.({ target: tx });
            });
            return;
          }
        }
        drainQueue();
      });
    }

    function scheduleRequest(fn) {
      if (aborted || finished) {
        throw new DOMException("Transaction is inactive or aborted", "TransactionInactiveError");
      }
      const req = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
      };
      queuedOps.push({ req, fn });
      if (started) drainQueue();
      return req;
    }

    function getStore(storeName) {
      return staged.get(storeName);
    }

    function writeRecord(storeName, value, rejectDuplicate) {
      if (mode !== "readwrite" && mode !== "versionchange") {
        throw new DOMException("Readonly transaction", "ReadOnlyError");
      }
      return scheduleRequest(() => {
        const store = getStore(storeName);
        writeCount += 1;
        const injected = faults.failOnWrite?.({
          storeName,
          value: cloneValue(value),
          txOpCount: writeCount,
        });
        if (injected) throw injected;
        const key = value?.[store.keyPath];
        if (key === undefined || key === null) throw new DOMException("Invalid key", "DataError");
        if (rejectDuplicate && store.data.has(key)) {
          throw new DOMException("Key already exists", "ConstraintError");
        }
        store.data.set(key, cloneValue(value));
        return key;
      });
    }

    function makeStoreView(storeName) {
      return {
        name: storeName,
        get indexNames() {
          return makeDomStringList((staged ?? state.stores).get(storeName).indexes.keys());
        },
        get(key) {
          return scheduleRequest(() => cloneValue(getStore(storeName).data.get(key)));
        },
        getAll() {
          return scheduleRequest(() => Array.from(getStore(storeName).data.values(), cloneValue));
        },
        add(value) {
          return writeRecord(storeName, value, true);
        },
        put(value) {
          return writeRecord(storeName, value, false);
        },
        delete(key) {
          if (mode !== "readwrite" && mode !== "versionchange") {
            throw new DOMException("Readonly transaction", "ReadOnlyError");
          }
          return scheduleRequest(() => {
            const store = getStore(storeName);
            writeCount += 1;
            const injected = faults.failOnWrite?.({
              storeName,
              key,
              txOpCount: writeCount,
            });
            if (injected) throw injected;
            store.data.delete(key);
            return undefined;
          });
        },
        index(idxName) {
          const storeMeta = (staged ?? state.stores).get(storeName);
          const idx = storeMeta.indexes.get(idxName);
          if (!idx) throw new DOMException(`Index ${idxName} not found`, "NotFoundError");
          return {
            getAll(query) {
              return scheduleRequest(() => {
                const store = getStore(storeName);
                const out = [];
                for (const val of store.data.values()) {
                  if (query === undefined || val[idx.keyPath] === query) out.push(cloneValue(val));
                }
                return out;
              });
            },
          };
        },
      };
    }

    const start = () => {
      if (aborted || finished) {
        resolveChainGate?.();
        return;
      }
      staged = snapshotStores(state.stores);
      started = true;
      drainQueue();
    };

    if (mode === "readwrite") {
      const prev = state.writeChain;
      let gate;
      const donePromise = new Promise((resolve) => {
        gate = resolve;
      });
      resolveChainGate = gate;
      state.writeChain = prev.then(() => {
        start();
        return donePromise;
      });
    } else {
      queueMicrotask(start);
    }

    return tx;
  }

  return {
    faults,
    databases,
    injectRawItem(rawItem, dbName = "christopia-drive", storeName = "items") {
      const dbState = databases.get(dbName);
      const store = dbState?.stores.get(storeName);
      if (!store) throw new Error(`Store ${dbName}.${storeName} not initialized.`);
      store.data.set(rawItem[store.keyPath], cloneValue(rawItem));
    },
    deleteRawItem(id, dbName = "christopia-drive", storeName = "items") {
      const dbState = databases.get(dbName);
      const store = dbState?.stores.get(storeName);
      if (!store) throw new Error(`Store ${dbName}.${storeName} not initialized.`);
      store.data.delete(id);
    },
    open(name, version = 1) {
      if (faults.openThrows) throw faults.openThrows;
      const state = getOrCreateDbState(name);
      const req = {
        result: null,
        error: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      queueMicrotask(() => {
        if (faults.openBlocked) {
          req.onblocked?.({ target: req });
          return;
        }
        if (version > state.version) {
          for (const existingHandle of [...state.openConnections]) {
            existingHandle.onversionchange?.({ oldVersion: state.version, newVersion: version });
          }
          const workingStores = snapshotStores(state.stores);
          const oldVersion = state.version;
          const upgradeHandle = createDatabaseHandle(name, state, true, workingStores);
          let upgradeAborted = false;
          const upgradeTx = {
            error: null,
            onabort: null,
            onerror: null,
            objectStore(storeName) {
              const s = workingStores.get(storeName);
              return {
                getAll: () => ({
                  onsuccess: null,
                  onerror: null,
                  result: Array.from(s.data.values(), cloneValue),
                }),
              };
            },
            abort() {
              upgradeAborted = true;
              if (!upgradeTx.error) upgradeTx.error = new DOMException("Upgrade aborted", "AbortError");
              upgradeTx.onabort?.({ target: upgradeTx });
            },
          };

          req.result = upgradeHandle;
          req.transaction = upgradeTx;
          try {
            req.onupgradeneeded?.({ oldVersion, newVersion: version, target: req });
            if (faults.failUpgrade) {
              upgradeTx.error =
                typeof faults.failUpgrade === "function"
                  ? faults.failUpgrade()
                  : new DOMException("Upgrade storage failed", "QuotaExceededError");
              upgradeAborted = true;
            }
          } catch (err) {
            upgradeTx.error = err;
            upgradeAborted = true;
          }

          if (upgradeAborted) {
            req.result = null;
            req.transaction = null;
            req.error = upgradeTx.error ?? new DOMException("Upgrade aborted", "AbortError");
            req.onerror?.({ target: req });
            return;
          }

          state.stores = workingStores;
          state.version = version;
          req.transaction = null;
        }

        const handle = createDatabaseHandle(name, state, false);
        state.openConnections.add(handle);
        req.result = handle;
        req.onsuccess?.({ target: req });
      });

      return req;
    },
    deleteDatabase(name) {
      const state = databases.get(name);
      const req = { result: undefined, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        if (state) {
          for (const handle of [...state.openConnections]) {
            handle.onversionchange?.({ oldVersion: state.version, newVersion: null });
          }
          databases.delete(name);
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}
