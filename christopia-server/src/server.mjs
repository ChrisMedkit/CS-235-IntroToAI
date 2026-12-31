import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.mjs";
import { createAppServer } from "./http.mjs";
import { Store } from "./store.mjs";

/**
 * Initialize storage and start the loopback HTTP server.
 * @param {Partial<Parameters<typeof loadConfig>[1]>} [overrides]
 */
export async function startServer(overrides = {}) {
  const config = loadConfig(process.env, overrides);
  const store = new Store(config.dataDir, config.limits);
  await store.init();

  const server = createAppServer(config, store);

  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(config.port, config.host);
    });
  } catch (err) {
    await store.close().catch(() => {});
    throw err;
  }

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : config.port;

  return {
    config,
    store,
    server,
    url: `http://${config.host}:${actualPort}`,
    async close() {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      } finally {
        await store.close();
      }
    },
  };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  startServer()
    .then(({ url, config, close }) => {
      let closing = false;
      const shutdown = async () => {
        if (closing) return;
        closing = true;
        try {
          await close();
        } finally {
          process.exit(0);
        }
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
      console.log(`christopia-server listening on ${url} (dataDir: ${config.dataDir})`);
    })
    .catch((err) => {
      console.error(`Failed to start christopia-server: ${err.message}`);
      process.exit(1);
    });
}
