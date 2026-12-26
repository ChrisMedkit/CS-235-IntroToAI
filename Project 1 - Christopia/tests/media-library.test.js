import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  MEDIA_DB_NAME,
  MEDIA_DB_VERSION,
  PHOTOS_STORE,
  MAX_PHOTO_DATA_URL_CHARS,
  MediaError,
  addPhoto,
  listPhotos,
  updatePhoto,
  removePhoto,
  sharePhoto,
  revokePhoto,
  listShares,
} from "../apps/media/library.js";

function makeFakeIndexedDB() {
  const databases = new Map();

  function getOrCreate(name) {
    let state = databases.get(name);
    if (!state) {
      state = { version: 0, stores: new Map() };
      databases.set(name, state);
    }
    return state;
  }

  function makeDomStringList(names) {
    const arr = Array.from(names);
    return {
      get length() {
        return arr.length;
      },
      contains: (name) => arr.includes(name),
      item: (i) => arr[i] ?? null,
      [Symbol.iterator]: () => arr[Symbol.iterator](),
    };
  }

  function createDbHandle(state) {
    const handle = {
      name: MEDIA_DB_NAME,
      get version() {
        return state.version;
      },
      get objectStoreNames() {
        return makeDomStringList(state.stores.keys());
      },
      closed: false,
      onversionchange: null,
      onclose: null,
      close() {
        this.closed = true;
        this.onclose?.();
      },
      createObjectStore(storeName, opts = {}) {
        const store = { keyPath: opts.keyPath ?? "id", data: new Map() };
        state.stores.set(storeName, store);
        return store;
      },
      transaction(storeName, mode) {
        const store = state.stores.get(storeName);
        if (!store) throw new Error(`Missing object store: ${storeName}`);
        const tx = {
          mode,
          error: null,
          oncomplete: null,
          onabort: null,
          onerror: null,
          aborted: false,
          abort() {
            this.aborted = true;
            queueMicrotask(() => this.onabort?.());
          },
          objectStore(name) {
            if (name !== storeName) throw new Error(`Unknown store: ${name}`);
            return {
              add(val) {
                const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (tx.aborted) return;
                  const key = val[store.keyPath];
                  if (store.data.has(key)) {
                    req.error = new Error("Key already exists");
                    req.onerror?.();
                    return;
                  }
                  store.data.set(key, structuredClone(val));
                  req.result = key;
                  req.onsuccess?.();
                  queueMicrotask(() => {
                    if (!tx.aborted) tx.oncomplete?.();
                  });
                });
                return req;
              },
              put(val) {
                const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (tx.aborted) return;
                  const key = val[store.keyPath];
                  store.data.set(key, structuredClone(val));
                  req.result = key;
                  req.onsuccess?.();
                  queueMicrotask(() => {
                    if (!tx.aborted) tx.oncomplete?.();
                  });
                });
                return req;
              },
              get(key) {
                const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (tx.aborted) return;
                  req.result = store.data.has(key) ? structuredClone(store.data.get(key)) : undefined;
                  req.onsuccess?.();
                  if (mode === "readonly") {
                    queueMicrotask(() => {
                      if (!tx.aborted) tx.oncomplete?.();
                    });
                  }
                });
                return req;
              },
              getAll() {
                const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (tx.aborted) return;
                  req.result = Array.from(store.data.values(), (v) => structuredClone(v));
                  req.onsuccess?.();
                  queueMicrotask(() => {
                    if (!tx.aborted) tx.oncomplete?.();
                  });
                });
                return req;
              },
              delete(key) {
                const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (tx.aborted) return;
                  store.data.delete(key);
                  req.onsuccess?.();
                  queueMicrotask(() => {
                    if (!tx.aborted) tx.oncomplete?.();
                  });
                });
                return req;
              },
            };
          },
        };
        return tx;
      },
    };
    return handle;
  }

  return {
    open(name, version = 1) {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        const state = getOrCreate(name);
        const handle = createDbHandle(state);
        req.result = handle;
        if (state.version < version) {
          state.version = version;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };
}

let savedIndexedDB;
let savedDocument;
let savedCreateImageBitmap;
let savedFetch;
let fetchCalls;
let canvasToDataUrlCalls;

beforeEach(() => {
  savedIndexedDB = globalThis.indexedDB;
  savedDocument = globalThis.document;
  savedCreateImageBitmap = globalThis.createImageBitmap;
  savedFetch = globalThis.fetch;

  fetchCalls = [];
  canvasToDataUrlCalls = [];

  globalThis.indexedDB = makeFakeIndexedDB();
  globalThis.fetch = async (...args) => {
    fetchCalls.push(args);
    throw new Error("Unexpected network fetch during offline test");
  };

  let bitmapClosed = false;
  globalThis.createImageBitmap = async (file) => ({
    width: 1200,
    height: 900,
    _sourceFile: file,
    close() {
      bitmapClosed = true;
    },
    get closed() {
      return bitmapClosed;
    },
  });

  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      return {
        width: 0,
        height: 0,
        getContext(kind) {
          assert.equal(kind, "2d");
          return {
            fillStyle: "",
            fillRect() {},
            drawImage() {},
          };
        },
        toDataURL(mime, quality) {
          canvasToDataUrlCalls.push({ mime, quality, width: this.width, height: this.height });
          // Clean synthetic JPEG data URL (no EXIF/GPS bytes).
          return `data:image/jpeg;base64,${Buffer.from("clean-reencoded-jpeg").toString("base64")}`;
        },
      };
    },
  };
});

afterEach(() => {
  globalThis.indexedDB = savedIndexedDB;
  globalThis.document = savedDocument;
  globalThis.createImageBitmap = savedCreateImageBitmap;
  globalThis.fetch = savedFetch;
});

test("offline CRUD: addPhoto, listPhotos, updatePhoto, removePhoto without network calls", async () => {
  assert.equal(MEDIA_DB_NAME, "christopia-media");
  assert.equal(MEDIA_DB_VERSION, 1);
  assert.equal(PHOTOS_STORE, "photos");

  const fakeFile = new Blob(["EXIF_GPS_LAT_44.87_LON_-91.92_FAKE_PAYLOAD"], { type: "image/jpeg" });

  const added = await addPhoto(fakeFile, {
    title: "  Stout Clock Tower  ",
    album: "Campus",
    place: "Menomonie, WI",
    x: 0.42,
    y: 0.73,
    featured: true,
  });

  assert.equal(typeof added.id, "string");
  assert.ok(added.id.length > 0);
  assert.equal(added.title, "Stout Clock Tower");
  assert.equal(added.album, "Campus");
  assert.equal(added.place, "Menomonie, WI");
  assert.equal(added.x, 0.42);
  assert.equal(added.y, 0.73);
  assert.equal(added.featured, true);
  assert.match(added.src, /^data:image\/jpeg;base64,/);
  assert.ok(added.src.length <= MAX_PHOTO_DATA_URL_CHARS);
  assert.ok(!added.src.includes("EXIF_GPS_LAT"));
  assert.equal(canvasToDataUrlCalls.length, 1);
  assert.equal(canvasToDataUrlCalls[0].mime, "image/jpeg");

  const listed = await listPhotos();
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0], added);

  const updated = await updatePhoto(added.id, {
    title: "Clock Tower Museum",
    x: null,
    y: 0.99,
    featured: false,
  });
  assert.equal(updated.title, "Clock Tower Museum");
  assert.equal(updated.x, null);
  assert.equal(updated.y, 0.99);
  assert.equal(updated.featured, false);
  assert.equal(updated.src, added.src);

  const afterUpdate = await listPhotos();
  assert.deepEqual(afterUpdate, [updated]);

  const removed = await removePhoto(added.id);
  assert.deepEqual(removed, { removed: true, id: added.id });

  const afterRemove = await listPhotos();
  assert.deepEqual(afterRemove, []);
  assert.equal(fetchCalls.length, 0);
});

test("validates normalized 0..1 coordinates and patch fields", async () => {
  const fakeFile = new Blob(["img"], { type: "image/png" });

  await assert.rejects(
    () => addPhoto(fakeFile, { x: -0.01 }),
    (err) => err instanceof MediaError && err.code === "INVALID_COORD",
  );
  await assert.rejects(
    () => addPhoto(fakeFile, { y: 1.01 }),
    (err) => err instanceof MediaError && err.code === "INVALID_COORD",
  );
  await assert.rejects(
    () => addPhoto(fakeFile, { x: Number.NaN }),
    (err) => err instanceof MediaError && err.code === "INVALID_COORD",
  );

  const item = await addPhoto(fakeFile, { title: "Museum" });
  assert.equal(item.x, null);
  assert.equal(item.y, null);
  assert.equal(item.featured, false);

  await assert.rejects(
    () => updatePhoto(item.id, { src: "data:image/png;base64,AAAA" }),
    (err) => err instanceof MediaError && err.code === "INVALID_PATCH",
  );
  await assert.rejects(
    () => updatePhoto("missing-id", { title: "Nope" }),
    (err) => err instanceof MediaError && err.code === "NOT_FOUND",
  );
});

test("explicit sharePhoto, revokePhoto, and listShares enforce auth and never cache remote images", async () => {
  const fakeFile = new Blob(["img"], { type: "image/jpeg" });
  const local = await addPhoto(fakeFile, {
    title: "Shared Horizon",
    album: "Travel",
    place: "Secret Coordinates",
    x: 0.25,
    y: 0.75,
    featured: true,
  });

  const unauthClient = {
    isSignedIn: () => false,
    request: async () => {
      throw new Error("should not call");
    },
  };
  await assert.rejects(
    () => sharePhoto(unauthClient, local.id, "bob", "mut-1"),
    (err) => err instanceof MediaError && err.code === "UNAUTHENTICATED",
  );

  const calls = [];
  const client = {
    isSignedIn: () => true,
    async request(action, body) {
      calls.push({ action, body });
      if (action === "social" && body.op === "create") {
        return {
          item: {
            id: "remote-photo-1",
            kind: "photo",
            from: "alice",
            to: body.to,
            createdAt: 1700000000000,
            image: body.image,
            title: body.title,
            album: body.album,
          },
        };
      }
      if (action === "state") {
        return {
          user: { username: "alice" },
          content: {
            items: [
              {
                id: "remote-photo-1",
                kind: "photo",
                from: "alice",
                to: "bob",
                createdAt: 1700000000000,
                image: local.src,
                title: "Shared Horizon",
                album: "Travel",
              },
              {
                id: "remote-photo-from-bob",
                kind: "photo",
                from: "bob",
                to: "alice",
                createdAt: 1700000001000,
                image: "data:image/jpeg;base64,QUJDRA==",
                title: "Bob's Photo",
              },
              {
                id: "unauthorized-leak",
                kind: "photo",
                from: "bob",
                to: "carol",
                createdAt: 1700000002000,
                image: "data:image/jpeg;base64,QUJDRA==",
              },
              {
                id: "unsafe-image",
                kind: "photo",
                from: "bob",
                to: "alice",
                createdAt: 1700000003000,
                image: "javascript:alert(1)",
              },
              {
                id: "not-a-photo",
                kind: "message",
                from: "bob",
                to: "alice",
                createdAt: 1700000004000,
                text: "hi",
              },
            ],
          },
        };
      }
      if (action === "social" && body.op === "remove") {
        return { removed: true, id: body.id };
      }
      throw new Error(`Unexpected call: ${action}`);
    },
  };

  const shared = await sharePhoto(client, local.id, "bob", "mut-1");
  assert.equal(shared.id, "remote-photo-1");
  assert.equal(calls[0].action, "social");
  assert.equal(calls[0].body.op, "create");
  assert.equal(calls[0].body.kind, "photo");
  assert.equal(calls[0].body.to, "bob");
  assert.equal(calls[0].body.mutationId, "mut-1");
  assert.equal(calls[0].body.image, local.src);
  assert.equal(calls[0].body.place, undefined);
  assert.equal(calls[0].body.x, undefined);
  assert.equal(calls[0].body.y, undefined);

  const shares = await listShares(client);
  assert.equal(shares.length, 2);
  assert.deepEqual(
    shares.map((s) => s.id),
    ["remote-photo-1", "remote-photo-from-bob"],
  );

  // Remote photos must never be persisted into local IndexedDB.
  const localAfterList = await listPhotos();
  assert.equal(localAfterList.length, 1);
  assert.equal(localAfterList[0].id, local.id);

  const revoked = await revokePhoto(client, "remote-photo-1");
  assert.deepEqual(revoked, { removed: true, id: "remote-photo-1" });
});
