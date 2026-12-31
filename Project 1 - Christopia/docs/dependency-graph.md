# Christopia Architecture & Dependency Graph

> Generated deterministically by `node scripts/generate-architecture-docs.mjs`.
> Verify freshness and architectural invariants with `npm run arch:check` (or `node scripts/generate-architecture-docs.mjs --check`).
> Solid arrows (`-->`) denote static module/script dependencies; dashed arrows (`-.->`) denote dynamic imports, module-map dispatch, web workers, or lazy module-relative URLs.

## High-Level Layer & Cross-Package Architecture

```mermaid
flowchart LR
  layer_html["HTML Entry Points (24 pages)"]
  layer_bundles["bundles/* (65 files)"]
  layer_apps["apps/* (124 modules)"]
  layer_core["core/* (13 modules)"]
  layer_shared["shared/* (12 modules)"]
  layer_server["christopia-server/src (12 modules)"]
  layer_apps -->|"29 static"| layer_core
  layer_apps -.->|"3 dynamic"| layer_core
  layer_apps -->|"70 static"| layer_shared
  layer_apps -.->|"1 dynamic"| layer_shared
  layer_bundles -->|"21 entries"| layer_apps
  layer_bundles -->|"40 entries"| layer_core
  layer_core -.->|"1 dynamic"| layer_apps
  layer_core -->|"15 static"| layer_shared
  layer_core -.->|"1 dynamic"| layer_shared
  layer_html -->|"24 scripts"| layer_bundles
  layer_server -->|"2 static"| layer_shared
```

## Application Domain & Cross-App Dependencies

```mermaid
flowchart LR
  subgraph sg_cross_app["Cross-App Connected Domains"]
    app_assistant["apps/assistant (12)"]
    app_computer_science["apps/computer-science (9)"]
    app_desktop["apps/desktop (11)"]
    app_drive["apps/drive (7)"]
    app_experiments["apps/experiments (7)"]
    app_labs["apps/labs (36)"]
    app_mathematics["apps/mathematics (5)"]
    app_media["apps/media (6)"]
    app_social["apps/social (12)"]
    app_universe["apps/universe (6)"]
  end
  subgraph sg_self_contained["Self-Contained App Domains"]
    app_arcade["apps/arcade (12)"]
    app_home["apps/home (1)"]
  end
  app_assistant -->|"3 static"| app_computer_science
  app_desktop -.->|"1 dynamic"| app_computer_science
  app_desktop -.->|"1 dynamic"| app_drive
  app_desktop -.->|"1 dynamic"| app_mathematics
  app_desktop -.->|"1 dynamic"| app_universe
  app_experiments -->|"1 static"| app_assistant
  app_experiments -->|"4 static"| app_labs
  app_media -->|"1 static"| app_social
  app_social -->|"1 static"| app_experiments
  app_social -.->|"1 dynamic, 3 CSS"| app_experiments
```

## Server Module Graph (`christopia-server/src/`)

```mermaid
flowchart LR
  subgraph sg_server["christopia-server/src"]
    srv_ai_mjs["ai.mjs"]
    srv_arcade_mjs["arcade.mjs"]
    srv_backup_mjs["backup.mjs"]
    srv_cli_mjs["cli.mjs"]
    srv_config_mjs["config.mjs"]
    srv_experiments_mjs["experiments.mjs"]
    srv_http_mjs["http.mjs"]
    srv_online_admin_mjs["online-admin.mjs"]
    srv_online_mjs["online.mjs"]
    srv_server_mjs["server.mjs"]
    srv_social_mjs["social.mjs"]
    srv_store_mjs["store.mjs"]
  end
  subgraph sg_contracts["Site Shared Contracts (shared/contracts)"]
    shared_contracts_ids_js["shared/contracts/ids.js"]
    shared_contracts_records_js["shared/contracts/records.js"]
  end
  srv_ai_mjs --> srv_store_mjs
  srv_arcade_mjs --> srv_store_mjs
  srv_backup_mjs --> srv_config_mjs
  srv_backup_mjs --> srv_online_mjs
  srv_backup_mjs --> srv_store_mjs
  srv_cli_mjs --> srv_backup_mjs
  srv_experiments_mjs --> srv_store_mjs
  srv_experiments_mjs --> shared_contracts_ids_js
  srv_experiments_mjs --> shared_contracts_records_js
  srv_http_mjs --> srv_ai_mjs
  srv_http_mjs -.->|"dynamic"| srv_online_mjs
  srv_http_mjs --> srv_store_mjs
  srv_online_admin_mjs --> srv_config_mjs
  srv_online_admin_mjs --> srv_online_mjs
  srv_online_mjs --> srv_arcade_mjs
  srv_online_mjs --> srv_config_mjs
  srv_online_mjs --> srv_experiments_mjs
  srv_online_mjs --> srv_social_mjs
  srv_online_mjs --> srv_store_mjs
  srv_server_mjs --> srv_config_mjs
  srv_server_mjs --> srv_http_mjs
  srv_server_mjs --> srv_store_mjs
  srv_social_mjs --> srv_store_mjs
  srv_store_mjs --> srv_config_mjs
```

## Architecture Metrics & Boundary Verification

### Boundary Verification & Invariants

| Check / Metric | Count | Status |
| --- | ---: | --- |
| HTML entry points | 24 | Info |
| Site JS modules (`apps/` + `core/` + `shared/`) | 149 | Info |
| Server modules (`christopia-server/src/`) | 12 | Info |
| HTML script edges (first-party) | 24 | Info |
| Static JS/MJS edges (site / server) | 290 (267 / 23) | Info |
| Dynamic JS/MJS edges (site / server) | 59 (58 / 1) | Info |
| Web Worker edges | 2 | Info |
| Module-relative CSS/vendor URL edges | 17 | Info |
| Server cross-package contract imports | 2 | Info |
| Static dependency cycles | 0 | PASS |
| Combined dependency cycles (static + dynamic + worker) | 0 | PASS |
| Layer invariant: `shared -> non-shared` | 0 | PASS |
| Layer invariant: `core static -> apps` | 0 | PASS |
| Layer invariant: `server -> non-contract` | 0 | PASS |
| Total layer violations | 0 | PASS |
| Broken/missing local targets | 0 | PASS |
| Unreachable (zero-inbound) site JS modules | 0 | PASS |

### Module & Edge Counts by Domain

| Domain | Layer | Modules | Out Static | Out Dynamic | Out Worker | Out URL | Inbound Edges |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `apps/arcade` | apps | 12 | 13 | 4 | 0 | 0 | 12 |
| `apps/assistant` | apps | 12 | 26 | 5 | 0 | 2 | 19 |
| `apps/computer-science` | apps | 9 | 16 | 5 | 1 | 0 | 28 |
| `apps/desktop` | apps | 11 | 24 | 8 | 0 | 1 | 14 |
| `apps/drive` | apps | 7 | 21 | 1 | 0 | 0 | 8 |
| `apps/experiments` | apps | 7 | 25 | 0 | 0 | 0 | 10 |
| `apps/home` | apps | 1 | 4 | 1 | 0 | 0 | 1 |
| `apps/labs` | apps | 36 | 63 | 24 | 1 | 0 | 94 |
| `apps/mathematics` | apps | 5 | 14 | 0 | 0 | 3 | 5 |
| `apps/media` | apps | 6 | 6 | 3 | 0 | 2 | 6 |
| `apps/social` | apps | 12 | 26 | 2 | 0 | 6 | 18 |
| `apps/universe` | apps | 6 | 7 | 2 | 0 | 3 | 6 |
| `christopia-server/src` | server | 12 | 23 | 1 | 0 | 0 | 22 |
| `core/networking` | core | 3 | 5 | 0 | 0 | 0 | 14 |
| `core/offline` | core | 1 | 0 | 0 | 0 | 0 | 1 |
| `core/security` | core | 2 | 4 | 0 | 0 | 0 | 5 |
| `core/shell` | core | 5 | 6 | 3 | 0 | 0 | 43 |
| `core/storage` | core | 2 | 2 | 0 | 0 | 0 | 12 |
| `shared/components` | shared | 3 | 0 | 0 | 0 | 0 | 20 |
| `shared/contracts` | shared | 6 | 5 | 0 | 0 | 0 | 38 |
| `shared/utilities` | shared | 3 | 0 | 0 | 0 | 0 | 36 |

### Cross-App Static Edges

| From Module | From Domain | To Module | To Domain |
| --- | --- | --- | --- |
| `apps/assistant/assistant-actions.js` | `apps/assistant` | `apps/computer-science/cs-documents.js` | `apps/computer-science` |
| `apps/assistant/assistant-graphs.js` | `apps/assistant` | `apps/computer-science/cs-documents.js` | `apps/computer-science` |
| `apps/assistant/assistant-graphs.js` | `apps/assistant` | `apps/computer-science/cs-lib.js` | `apps/computer-science` |
| `apps/experiments/experiment-editor.js` | `apps/experiments` | `apps/labs/cs.js` | `apps/labs` |
| `apps/experiments/experiment-editor.js` | `apps/experiments` | `apps/labs/math.js` | `apps/labs` |
| `apps/experiments/experiment-editor.js` | `apps/experiments` | `apps/labs/playback.js` | `apps/labs` |
| `apps/experiments/experiment-editor.js` | `apps/experiments` | `apps/labs/render.js` | `apps/labs` |
| `apps/experiments/experiment-report.js` | `apps/experiments` | `apps/assistant/assistant-core.js` | `apps/assistant` |
| `apps/media/library.js` | `apps/media` | `apps/social/online-sharing.js` | `apps/social` |
| `apps/social/online-sharing.js` | `apps/social` | `apps/experiments/experiment-records.js` | `apps/experiments` |

### Cross-App Dynamic & Lazy Boundaries

| From Module | To Target | Kind | Boundary |
| --- | --- | --- | --- |
| `apps/desktop/desktop.js` | `apps/universe/universe.js` | dynamic | `apps/desktop` -> `apps/universe` |
| `apps/desktop/files.js` | `apps/computer-science/cs-documents.js` | dynamic | `apps/desktop` -> `apps/computer-science` |
| `apps/desktop/files.js` | `apps/drive/drive-ui.js` | dynamic | `apps/desktop` -> `apps/drive` |
| `apps/desktop/files.js` | `apps/mathematics/math-documents.js` | dynamic | `apps/desktop` -> `apps/mathematics` |
| `apps/social/online-ui.js` | `apps/experiments/experiment-editor.css` | url | `apps/social` -> `apps/experiments` |
| `apps/social/online-ui.js` | `apps/experiments/experiment-report.css` | url | `apps/social` -> `apps/experiments` |
| `apps/social/online-ui.js` | `apps/experiments/experiments.css` | url | `apps/social` -> `apps/experiments` |
| `apps/social/online-ui.js` | `apps/experiments/experiments.js` | dynamic | `apps/social` -> `apps/experiments` |

### Domain-to-Domain Edge Summary

| From Domain | To Domain | Static | Dynamic | Worker | Lazy URL | Total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `apps/arcade` | `core/networking` | 1 | 0 | 0 | 0 | 1 |
| `apps/arcade` | `core/storage` | 1 | 0 | 0 | 0 | 1 |
| `apps/arcade` | `shared/utilities` | 4 | 0 | 0 | 0 | 4 |
| `apps/assistant` | `apps/computer-science` | 3 | 0 | 0 | 0 | 3 |
| `apps/assistant` | `core/networking` | 1 | 0 | 0 | 0 | 1 |
| `apps/assistant` | `core/storage` | 1 | 1 | 0 | 0 | 2 |
| `apps/assistant` | `shared/components` | 1 | 0 | 0 | 0 | 1 |
| `apps/assistant` | `shared/contracts` | 2 | 1 | 0 | 0 | 3 |
| `apps/assistant` | `shared/utilities` | 4 | 0 | 0 | 0 | 4 |
| `apps/computer-science` | `shared/components` | 1 | 0 | 0 | 0 | 1 |
| `apps/computer-science` | `shared/contracts` | 1 | 0 | 0 | 0 | 1 |
| `apps/computer-science` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `apps/desktop` | `apps/computer-science` | 0 | 1 | 0 | 0 | 1 |
| `apps/desktop` | `apps/drive` | 0 | 1 | 0 | 0 | 1 |
| `apps/desktop` | `apps/mathematics` | 0 | 1 | 0 | 0 | 1 |
| `apps/desktop` | `apps/universe` | 0 | 1 | 0 | 0 | 1 |
| `apps/desktop` | `core/security` | 1 | 0 | 0 | 0 | 1 |
| `apps/desktop` | `core/shell` | 2 | 0 | 0 | 0 | 2 |
| `apps/desktop` | `core/storage` | 0 | 1 | 0 | 0 | 1 |
| `apps/desktop` | `shared/components` | 5 | 0 | 0 | 0 | 5 |
| `apps/desktop` | `shared/contracts` | 7 | 0 | 0 | 0 | 7 |
| `apps/drive` | `core/security` | 4 | 0 | 0 | 0 | 4 |
| `apps/drive` | `core/storage` | 1 | 0 | 0 | 0 | 1 |
| `apps/drive` | `shared/components` | 3 | 0 | 0 | 0 | 3 |
| `apps/drive` | `shared/contracts` | 5 | 0 | 0 | 0 | 5 |
| `apps/drive` | `shared/utilities` | 2 | 0 | 0 | 0 | 2 |
| `apps/experiments` | `apps/assistant` | 1 | 0 | 0 | 0 | 1 |
| `apps/experiments` | `apps/labs` | 4 | 0 | 0 | 0 | 4 |
| `apps/experiments` | `core/networking` | 1 | 0 | 0 | 0 | 1 |
| `apps/experiments` | `core/storage` | 1 | 0 | 0 | 0 | 1 |
| `apps/experiments` | `shared/contracts` | 4 | 0 | 0 | 0 | 4 |
| `apps/experiments` | `shared/utilities` | 6 | 0 | 0 | 0 | 6 |
| `apps/home` | `core/networking` | 0 | 1 | 0 | 0 | 1 |
| `apps/home` | `core/shell` | 1 | 0 | 0 | 0 | 1 |
| `apps/home` | `shared/components` | 1 | 0 | 0 | 0 | 1 |
| `apps/home` | `shared/contracts` | 1 | 0 | 0 | 0 | 1 |
| `apps/home` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `apps/mathematics` | `core/networking` | 3 | 0 | 0 | 0 | 3 |
| `apps/mathematics` | `shared/components` | 3 | 0 | 0 | 0 | 3 |
| `apps/mathematics` | `shared/contracts` | 2 | 0 | 0 | 0 | 2 |
| `apps/mathematics` | `shared/utilities` | 6 | 0 | 0 | 0 | 6 |
| `apps/media` | `apps/social` | 1 | 0 | 0 | 0 | 1 |
| `apps/media` | `core/networking` | 2 | 0 | 0 | 0 | 2 |
| `apps/media` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `apps/social` | `apps/experiments` | 1 | 1 | 0 | 3 | 5 |
| `apps/social` | `core/networking` | 4 | 0 | 0 | 0 | 4 |
| `apps/social` | `core/storage` | 4 | 0 | 0 | 0 | 4 |
| `apps/social` | `shared/components` | 4 | 0 | 0 | 0 | 4 |
| `apps/social` | `shared/contracts` | 1 | 0 | 0 | 0 | 1 |
| `apps/social` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `apps/universe` | `core/networking` | 1 | 0 | 0 | 0 | 1 |
| `apps/universe` | `shared/contracts` | 2 | 0 | 0 | 0 | 2 |
| `apps/universe` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `christopia-server/src` | `shared/contracts` | 2 | 0 | 0 | 0 | 2 |
| `core/networking` | `core/storage` | 2 | 0 | 0 | 0 | 2 |
| `core/networking` | `shared/contracts` | 1 | 0 | 0 | 0 | 1 |
| `core/networking` | `shared/utilities` | 2 | 0 | 0 | 0 | 2 |
| `core/security` | `shared/contracts` | 3 | 0 | 0 | 0 | 3 |
| `core/security` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `core/shell` | `apps/home` | 0 | 1 | 0 | 0 | 1 |
| `core/shell` | `core/offline` | 0 | 1 | 0 | 0 | 1 |
| `core/shell` | `shared/components` | 1 | 1 | 0 | 0 | 2 |
| `core/shell` | `shared/contracts` | 4 | 0 | 0 | 0 | 4 |
| `core/shell` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `core/storage` | `shared/utilities` | 2 | 0 | 0 | 0 | 2 |
| `shared/contracts` | `shared/utilities` | 3 | 0 | 0 | 0 | 3 |

### Top Fan-In Hubs

| Module | Total In | Static In | Dynamic In | Worker In | HTML Script In |
| --- | ---: | ---: | ---: | ---: | ---: |
| `shared/utilities/guards.js` | 27 | 27 | 0 | 0 | 0 |
| `core/shell/script.js` | 21 | 21 | 0 | 0 | 0 |
| `core/shell/embedded.js` | 19 | 19 | 0 | 0 | 0 |
| `shared/components/dom.js` | 17 | 17 | 0 | 0 | 0 |
| `shared/contracts/tools.js` | 17 | 17 | 0 | 0 | 0 |
| `apps/labs/cs/helpers.js` | 11 | 11 | 0 | 0 | 0 |
| `apps/labs/math/helpers.js` | 11 | 11 | 0 | 0 | 0 |
| `shared/contracts/records.js` | 11 | 10 | 1 | 0 | 0 |
| `apps/computer-science/cs-lib.js` | 8 | 8 | 0 | 0 | 0 |
| `christopia-server/src/store.mjs` | 8 | 8 | 0 | 0 | 0 |
| `core/networking/vendor-loader.js` | 8 | 8 | 0 | 0 | 0 |
| `shared/utilities/utils.js` | 8 | 8 | 0 | 0 | 0 |

### Top Fan-Out Hubs

| Module | Total Out | Static Out | Dynamic Out | Worker Out |
| --- | ---: | ---: | ---: | ---: |
| `apps/labs/worker.js` | 22 | 0 | 22 | 0 |
| `apps/labs/cs.js` | 12 | 12 | 0 | 0 |
| `apps/labs/math.js` | 12 | 12 | 0 | 0 |
| `apps/desktop/desktop.js` | 12 | 9 | 3 | 0 |
| `apps/drive/drive-ui.js` | 9 | 8 | 1 | 0 |
| `apps/experiments/experiment-editor.js` | 7 | 7 | 0 | 0 |
| `apps/assistant/study-plan.js` | 7 | 6 | 1 | 0 |
| `apps/desktop/files.js` | 7 | 3 | 4 | 0 |
| `apps/desktop/controls.js` | 6 | 6 | 0 | 0 |
| `apps/experiments/experiments.js` | 6 | 6 | 0 | 0 |
| `apps/social/journal.js` | 6 | 6 | 0 | 0 |
| `apps/social/online-sharing.js` | 6 | 6 | 0 | 0 |

### Production Bundles (`bundles/`)

Detected 65 bundle file(s) (51 JS, 14 CSS, 4685416 bytes / 4575.60 KiB total).

| Bundle File | Type | Bytes | KiB |
| --- | --- | ---: | ---: |
| `bundles/chunks/arcade-adventure-view.js` | `.js` | 56482 | 55.16 |
| `bundles/chunks/arcade-draw-view.js` | `.js` | 55704 | 54.40 |
| `bundles/chunks/arcade-puzzle-view.js` | `.js` | 83456 | 81.50 |
| `bundles/chunks/arcade-simulation-view.js` | `.js` | 57411 | 56.07 |
| `bundles/chunks/assistant-actions.js` | `.js` | 135847 | 132.66 |
| `bundles/chunks/cs-documents.js` | `.js` | 48798 | 47.65 |
| `bundles/chunks/desktop-command-palette.js` | `.js` | 5471 | 5.34 |
| `bundles/chunks/desktop-named-layouts.js` | `.js` | 10636 | 10.39 |
| `bundles/chunks/desktop-widgets.js` | `.js` | 30979 | 30.25 |
| `bundles/chunks/drive-preview.js` | `.js` | 39945 | 39.01 |
| `bundles/chunks/drive-store.js` | `.js` | 50587 | 49.40 |
| `bundles/chunks/drive-sync.js` | `.js` | 66874 | 65.31 |
| `bundles/chunks/drive-ui.js` | `.js` | 230351 | 224.95 |
| `bundles/chunks/experiments.js` | `.js` | 362536 | 354.04 |
| `bundles/chunks/labs-cs-catalog.js` | `.js` | 11029 | 10.77 |
| `bundles/chunks/labs-math-catalog.js` | `.js` | 7103 | 6.94 |
| `bundles/chunks/math-documents.js` | `.js` | 37196 | 36.32 |
| `bundles/chunks/media-gallery.js` | `.js` | 205455 | 200.64 |
| `bundles/chunks/media-music.js` | `.js` | 48378 | 47.24 |
| `bundles/chunks/media-tv.js` | `.js` | 31236 | 30.50 |
| `bundles/chunks/offline.js` | `.js` | 14023 | 13.69 |
| `bundles/chunks/online-sharing.js` | `.js` | 158183 | 154.48 |
| `bundles/chunks/records.js` | `.js` | 23801 | 23.24 |
| `bundles/chunks/services.js` | `.js` | 48797 | 47.65 |
| `bundles/chunks/stickers.js` | `.js` | 1020 | 1.00 |
| `bundles/chunks/study-coach.js` | `.js` | 42391 | 41.40 |
| `bundles/chunks/study-plan.js` | `.js` | 91544 | 89.40 |
| `bundles/chunks/universe-expedition.js` | `.js` | 27168 | 26.53 |
| `bundles/chunks/universe-scene.js` | `.js` | 58018 | 56.66 |
| `bundles/chunks/universe.js` | `.js` | 32324 | 31.57 |
| `bundles/pages/arcade.js` | `.js` | 81827 | 79.91 |
| `bundles/pages/assistant.js` | `.js` | 109317 | 106.75 |
| `bundles/pages/cs-big-o.js` | `.js` | 75593 | 73.82 |
| `bundles/pages/cs-data-structures.js` | `.js` | 65517 | 63.98 |
| `bundles/pages/cs-graphs.js` | `.js` | 61052 | 59.62 |
| `bundles/pages/cs-lab.js` | `.js` | 74252 | 72.51 |
| `bundles/pages/cs-regex.js` | `.js` | 60117 | 58.71 |
| `bundles/pages/cs-sorting.js` | `.js` | 57460 | 56.11 |
| `bundles/pages/math-lab.js` | `.js` | 70438 | 68.79 |
| `bundles/pages/math-latex.js` | `.js` | 38821 | 37.91 |
| `bundles/pages/math-matrix.js` | `.js` | 43676 | 42.65 |
| `bundles/pages/math-plotter.js` | `.js` | 63295 | 61.81 |
| `bundles/pages/math-scanner.js` | `.js` | 49322 | 48.17 |
| `bundles/pages/media.js` | `.js` | 47168 | 46.06 |
| `bundles/pages/shell.js` | `.js` | 31844 | 31.10 |
| `bundles/pages/social-events.js` | `.js` | 54772 | 53.49 |
| `bundles/pages/social-forum.js` | `.js` | 57232 | 55.89 |
| `bundles/pages/social-friends.js` | `.js` | 52481 | 51.25 |
| `bundles/pages/social-journal.js` | `.js` | 99199 | 96.87 |
| `bundles/pages/social-online.js` | `.js` | 85905 | 83.89 |
| `bundles/pages/tools.js` | `.js` | 280511 | 273.94 |
| `bundles/styles/arcade.css` | `.css` | 77838 | 76.01 |
| `bundles/styles/assistant.css` | `.css` | 74694 | 72.94 |
| `bundles/styles/base.css` | `.css` | 59975 | 58.57 |
| `bundles/styles/cs-tools.css` | `.css` | 74135 | 72.40 |
| `bundles/styles/embedded.css` | `.css` | 66431 | 64.87 |
| `bundles/styles/home.css` | `.css` | 69723 | 68.09 |
| `bundles/styles/labs.css` | `.css` | 70810 | 69.15 |
| `bundles/styles/math-latex.css` | `.css` | 88371 | 86.30 |
| `bundles/styles/me.css` | `.css` | 64131 | 62.63 |
| `bundles/styles/media.css` | `.css` | 80368 | 78.48 |
| `bundles/styles/social-journal.css` | `.css` | 71921 | 70.24 |
| `bundles/styles/social-online.css` | `.css` | 72641 | 70.94 |
| `bundles/styles/social.css` | `.css` | 68066 | 66.47 |
| `bundles/styles/tools.css` | `.css` | 113770 | 111.10 |
