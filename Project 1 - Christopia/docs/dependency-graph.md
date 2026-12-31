# Christopia Architecture & Dependency Graph

> Generated deterministically by `node scripts/generate-architecture-docs.mjs`.
> Verify freshness and architectural invariants with `npm run arch:check` (or `node scripts/generate-architecture-docs.mjs --check`).
> Solid arrows (`-->`) denote static module/script dependencies; dashed arrows (`-.->`) denote dynamic imports, module-map dispatch, web workers, or lazy module-relative URLs.

## High-Level Layer & Cross-Package Architecture

```mermaid
flowchart LR
  layer_html["HTML Entry Points (24 pages)"]
  layer_bundles["bundles/* (65 files)"]
  layer_apps["apps/* (119 modules)"]
  layer_core["core/* (13 modules)"]
  layer_shared["shared/* (11 modules)"]
  layer_server["christopia-server/src (12 modules)"]
  layer_apps -->|"28 static"| layer_core
  layer_apps -.->|"3 dynamic"| layer_core
  layer_apps -->|"68 static"| layer_shared
  layer_apps -.->|"1 dynamic"| layer_shared
  layer_bundles -->|"21 entries"| layer_apps
  layer_bundles -->|"40 entries"| layer_core
  layer_core -.->|"1 dynamic"| layer_apps
  layer_core -->|"14 static"| layer_shared
  layer_core -.->|"1 dynamic"| layer_shared
  layer_html -->|"24 scripts"| layer_bundles
  layer_server -->|"2 static"| layer_shared
```

## Application Domain & Cross-App Dependencies

```mermaid
flowchart LR
  subgraph sg_cross_app["Cross-App Connected Domains"]
    app_assistant["apps/assistant (8)"]
    app_computer_science["apps/computer-science (9)"]
    app_desktop["apps/desktop (11)"]
    app_drive["apps/drive (6)"]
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
  srv_store_mjs --> srv_config_mjs
```

## Architecture Metrics & Boundary Verification

### Boundary Verification & Invariants

| Check / Metric | Count | Status |
| --- | ---: | --- |
| HTML entry points | 24 | Info |
| Site JS modules (`apps/` + `core/` + `shared/`) | 143 | Info |
| Server modules (`christopia-server/src/`) | 12 | Info |
| HTML script edges (first-party) | 24 | Info |
| Static JS/MJS edges (site / server) | 275 (253 / 22) | Info |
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
| `apps/assistant` | apps | 8 | 17 | 5 | 0 | 2 | 12 |
| `apps/computer-science` | apps | 9 | 16 | 5 | 1 | 0 | 28 |
| `apps/desktop` | apps | 11 | 24 | 8 | 0 | 1 | 14 |
| `apps/drive` | apps | 6 | 18 | 1 | 0 | 0 | 6 |
| `apps/experiments` | apps | 7 | 25 | 0 | 0 | 0 | 10 |
| `apps/home` | apps | 1 | 4 | 1 | 0 | 0 | 1 |
| `apps/labs` | apps | 36 | 63 | 24 | 1 | 0 | 94 |
| `apps/mathematics` | apps | 5 | 14 | 0 | 0 | 3 | 5 |
| `apps/media` | apps | 6 | 6 | 3 | 0 | 2 | 6 |
| `apps/social` | apps | 12 | 26 | 2 | 0 | 6 | 18 |
| `apps/universe` | apps | 6 | 7 | 2 | 0 | 3 | 6 |
| `christopia-server/src` | server | 12 | 22 | 1 | 0 | 0 | 21 |
| `core/networking` | core | 3 | 5 | 0 | 0 | 0 | 14 |
| `core/offline` | core | 1 | 0 | 0 | 0 | 0 | 1 |
| `core/security` | core | 2 | 4 | 0 | 0 | 0 | 4 |
| `core/shell` | core | 5 | 5 | 3 | 0 | 0 | 43 |
| `core/storage` | core | 2 | 2 | 0 | 0 | 0 | 12 |
| `shared/components` | shared | 3 | 0 | 0 | 0 | 0 | 20 |
| `shared/contracts` | shared | 5 | 4 | 0 | 0 | 0 | 35 |
| `shared/utilities` | shared | 3 | 0 | 0 | 0 | 0 | 35 |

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
| `apps/assistant` | `shared/contracts` | 1 | 1 | 0 | 0 | 2 |
| `apps/assistant` | `shared/utilities` | 3 | 0 | 0 | 0 | 3 |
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
| `apps/drive` | `core/security` | 3 | 0 | 0 | 0 | 3 |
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
| `core/shell` | `shared/contracts` | 3 | 0 | 0 | 0 | 3 |
| `core/shell` | `shared/utilities` | 1 | 0 | 0 | 0 | 1 |
| `core/storage` | `shared/utilities` | 2 | 0 | 0 | 0 | 2 |
| `shared/contracts` | `shared/utilities` | 3 | 0 | 0 | 0 | 3 |

### Top Fan-In Hubs

| Module | Total In | Static In | Dynamic In | Worker In | HTML Script In |
| --- | ---: | ---: | ---: | ---: | ---: |
| `shared/utilities/guards.js` | 26 | 26 | 0 | 0 | 0 |
| `core/shell/script.js` | 21 | 21 | 0 | 0 | 0 |
| `core/shell/embedded.js` | 19 | 19 | 0 | 0 | 0 |
| `shared/components/dom.js` | 17 | 17 | 0 | 0 | 0 |
| `shared/contracts/tools.js` | 16 | 16 | 0 | 0 | 0 |
| `apps/labs/cs/helpers.js` | 11 | 11 | 0 | 0 | 0 |
| `apps/labs/math/helpers.js` | 11 | 11 | 0 | 0 | 0 |
| `shared/contracts/records.js` | 11 | 10 | 1 | 0 | 0 |
| `apps/computer-science/cs-lib.js` | 8 | 8 | 0 | 0 | 0 |
| `core/networking/vendor-loader.js` | 8 | 8 | 0 | 0 | 0 |
| `shared/utilities/utils.js` | 8 | 8 | 0 | 0 | 0 |
| `apps/computer-science/cs-documents.js` | 8 | 2 | 6 | 0 | 0 |

### Top Fan-Out Hubs

| Module | Total Out | Static Out | Dynamic Out | Worker Out |
| --- | ---: | ---: | ---: | ---: |
| `apps/labs/worker.js` | 22 | 0 | 22 | 0 |
| `apps/labs/cs.js` | 12 | 12 | 0 | 0 |
| `apps/labs/math.js` | 12 | 12 | 0 | 0 |
| `apps/desktop/desktop.js` | 12 | 9 | 3 | 0 |
| `apps/drive/drive-ui.js` | 8 | 7 | 1 | 0 |
| `apps/experiments/experiment-editor.js` | 7 | 7 | 0 | 0 |
| `apps/desktop/files.js` | 7 | 3 | 4 | 0 |
| `apps/desktop/controls.js` | 6 | 6 | 0 | 0 |
| `apps/experiments/experiments.js` | 6 | 6 | 0 | 0 |
| `apps/social/journal.js` | 6 | 6 | 0 | 0 |
| `apps/social/online-sharing.js` | 6 | 6 | 0 | 0 |
| `apps/assistant/assistant-ui.js` | 6 | 4 | 2 | 0 |

### Production Bundles (`bundles/`)

Detected 65 bundle file(s) (51 JS, 14 CSS, 3975860 bytes / 3882.68 KiB total).

| Bundle File | Type | Bytes | KiB |
| --- | --- | ---: | ---: |
| `bundles/chunks/arcade-adventure-view.js` | `.js` | 56482 | 55.16 |
| `bundles/chunks/arcade-draw-view.js` | `.js` | 53255 | 52.01 |
| `bundles/chunks/arcade-puzzle-view.js` | `.js` | 83296 | 81.34 |
| `bundles/chunks/arcade-simulation-view.js` | `.js` | 57411 | 56.07 |
| `bundles/chunks/assistant-actions.js` | `.js` | 117921 | 115.16 |
| `bundles/chunks/cs-documents.js` | `.js` | 48638 | 47.50 |
| `bundles/chunks/desktop-command-palette.js` | `.js` | 4595 | 4.49 |
| `bundles/chunks/desktop-named-layouts.js` | `.js` | 5772 | 5.64 |
| `bundles/chunks/desktop-widgets.js` | `.js` | 30442 | 29.73 |
| `bundles/chunks/drive-preview.js` | `.js` | 39785 | 38.85 |
| `bundles/chunks/drive-store.js` | `.js` | 32458 | 31.70 |
| `bundles/chunks/drive-sync.js` | `.js` | 45491 | 44.42 |
| `bundles/chunks/drive-ui.js` | `.js` | 143215 | 139.86 |
| `bundles/chunks/experiments.js` | `.js` | 340714 | 332.73 |
| `bundles/chunks/labs-cs-catalog.js` | `.js` | 11029 | 10.77 |
| `bundles/chunks/labs-math-catalog.js` | `.js` | 7103 | 6.94 |
| `bundles/chunks/math-documents.js` | `.js` | 37036 | 36.17 |
| `bundles/chunks/media-gallery.js` | `.js` | 181074 | 176.83 |
| `bundles/chunks/media-music.js` | `.js` | 48378 | 47.24 |
| `bundles/chunks/media-tv.js` | `.js` | 31262 | 30.53 |
| `bundles/chunks/offline.js` | `.js` | 13292 | 12.98 |
| `bundles/chunks/online-sharing.js` | `.js` | 137688 | 134.46 |
| `bundles/chunks/records.js` | `.js` | 23641 | 23.09 |
| `bundles/chunks/services.js` | `.js` | 47281 | 46.17 |
| `bundles/chunks/stickers.js` | `.js` | 1020 | 1.00 |
| `bundles/chunks/study-coach.js` | `.js` | 41754 | 40.78 |
| `bundles/chunks/study-plan.js` | `.js` | 48426 | 47.29 |
| `bundles/chunks/universe-expedition.js` | `.js` | 27168 | 26.53 |
| `bundles/chunks/universe-scene.js` | `.js` | 58018 | 56.66 |
| `bundles/chunks/universe.js` | `.js` | 32164 | 31.41 |
| `bundles/pages/arcade.js` | `.js` | 67481 | 65.90 |
| `bundles/pages/assistant.js` | `.js` | 90670 | 88.54 |
| `bundles/pages/cs-big-o.js` | `.js` | 62693 | 61.22 |
| `bundles/pages/cs-data-structures.js` | `.js` | 52446 | 51.22 |
| `bundles/pages/cs-graphs.js` | `.js` | 47981 | 46.86 |
| `bundles/pages/cs-lab.js` | `.js` | 61352 | 59.91 |
| `bundles/pages/cs-regex.js` | `.js` | 47217 | 46.11 |
| `bundles/pages/cs-sorting.js` | `.js` | 44389 | 43.35 |
| `bundles/pages/math-lab.js` | `.js` | 57538 | 56.19 |
| `bundles/pages/math-latex.js` | `.js` | 25837 | 25.23 |
| `bundles/pages/math-matrix.js` | `.js` | 30776 | 30.05 |
| `bundles/pages/math-plotter.js` | `.js` | 50395 | 49.21 |
| `bundles/pages/math-scanner.js` | `.js` | 36336 | 35.48 |
| `bundles/pages/media.js` | `.js` | 34268 | 33.46 |
| `bundles/pages/shell.js` | `.js` | 18944 | 18.50 |
| `bundles/pages/social-events.js` | `.js` | 40155 | 39.21 |
| `bundles/pages/social-forum.js` | `.js` | 42899 | 41.89 |
| `bundles/pages/social-friends.js` | `.js` | 38161 | 37.27 |
| `bundles/pages/social-journal.js` | `.js` | 79218 | 77.36 |
| `bundles/pages/social-online.js` | `.js` | 69688 | 68.05 |
| `bundles/pages/tools.js` | `.js` | 238847 | 233.25 |
| `bundles/styles/arcade.css` | `.css` | 70114 | 68.47 |
| `bundles/styles/assistant.css` | `.css` | 65845 | 64.30 |
| `bundles/styles/base.css` | `.css` | 52525 | 51.29 |
| `bundles/styles/cs-tools.css` | `.css` | 62174 | 60.72 |
| `bundles/styles/embedded.css` | `.css` | 58707 | 57.33 |
| `bundles/styles/home.css` | `.css` | 62273 | 60.81 |
| `bundles/styles/labs.css` | `.css` | 63086 | 61.61 |
| `bundles/styles/math-latex.css` | `.css` | 80647 | 78.76 |
| `bundles/styles/me.css` | `.css` | 56681 | 55.35 |
| `bundles/styles/media.css` | `.css` | 72644 | 70.94 |
| `bundles/styles/social-journal.css` | `.css` | 64197 | 62.69 |
| `bundles/styles/social-online.css` | `.css` | 64917 | 63.40 |
| `bundles/styles/social.css` | `.css` | 60342 | 58.93 |
| `bundles/styles/tools.css` | `.css` | 98608 | 96.30 |
