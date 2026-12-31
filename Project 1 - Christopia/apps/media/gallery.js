// Christopia Media Center — Gallery Tab
// Private local photo library, illustrated travel world map (manual pins only, no GPS),
// personal museum of featured photos, and separate explicit friend-only sharing.

import {
  addPhoto,
  listPhotos,
  updatePhoto,
  removePhoto,
  sharePhoto,
  revokePhoto,
  listShares,
  validateJpegDataUrl,
  sanitizeImageSrc,
} from "./library.js";
import { createOnlineClient, DEFAULT_ONLINE_BASE_URL } from "../../core/networking/online-client.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const TABS = [
  { id: "library", label: "Photos" },
  { id: "map", label: "Travel Map" },
  { id: "museum", label: "Museum" },
  { id: "share", label: "Friend Share" },
];

const CONTINENT_PATHS = [
  // North America
  "M75,78 L155,62 L215,78 L232,108 L195,142 L162,158 L148,185 L122,175 L108,142 L72,115 Z",
  // Greenland
  "M245,35 L298,28 L315,52 L285,72 L248,62 Z",
  // South America
  "M172,202 L228,215 L252,258 L232,315 L202,355 L186,348 L175,288 L158,238 Z",
  // Europe
  "M355,72 L428,64 L456,92 L438,125 L395,132 L362,118 L348,95 Z",
  // Africa
  "M358,148 L432,144 L472,178 L462,235 L428,298 L392,302 L372,248 L344,195 Z",
  // Asia
  "M442,64 L575,55 L678,78 L705,118 L665,165 L618,195 L562,188 L508,175 L465,142 L444,105 Z",
  // Japan / Islands
  "M688,118 L708,108 L714,132 L695,145 Z",
  // Australia
  "M605,248 L678,242 L702,278 L682,315 L622,312 L598,282 Z",
  // Antarctica
  "M180,378 L635,374 L655,395 L165,395 Z",
];

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props ?? {})) {
    if (val === undefined || val === null) continue;
    if (key === "className") {
      node.className = val;
    } else if (key === "dataset" && typeof val === "object") {
      for (const [dk, dv] of Object.entries(val)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key in node) {
      node[key] = val;
    } else {
      node.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null && child !== false) {
      node.append(child);
    }
  }
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, String(val));
  }
  return node;
}

function buildWorldMapSvg() {
  const svg = svgEl("svg", {
    class: "mg-map-svg",
    viewBox: "0 0 800 400",
    role: "img",
    "aria-label": "Illustrated travel world map",
  });

  // Ocean graticule lines
  for (let x = 100; x < 800; x += 100) {
    svg.append(
      svgEl("line", {
        x1: x,
        y1: 0,
        x2: x,
        y2: 400,
        stroke: "rgba(255,255,255,0.35)",
        "stroke-width": 1,
        "stroke-dasharray": "4 4",
      }),
    );
  }
  for (let y = 80; y < 400; y += 80) {
    svg.append(
      svgEl("line", {
        x1: 0,
        y1: y,
        x2: 800,
        y2: y,
        stroke: "rgba(255,255,255,0.35)",
        "stroke-width": 1,
        "stroke-dasharray": y === 200 ? "none" : "4 4",
      }),
    );
  }

  // Stylized continents
  for (const d of CONTINENT_PATHS) {
    svg.append(
      svgEl("path", {
        d,
        fill: "#d6efc7",
        stroke: "#487c4b",
        "stroke-width": 2,
        "stroke-linejoin": "round",
      }),
    );
  }

  // Compass rose (bottom-left)
  const compass = svgEl("g", { transform: "translate(52,338)" });
  compass.append(
    svgEl("circle", {
      cx: 0,
      cy: 0,
      r: 20,
      fill: "rgba(255,255,255,0.75)",
      stroke: "#0b5f8f",
      "stroke-width": 1.5,
    }),
    svgEl("polygon", { points: "0,-15 4,0 0,-3 -4,0", fill: "#c92a2a" }),
    svgEl("polygon", { points: "0,15 4,0 0,3 -4,0", fill: "#0b5f8f" }),
  );
  const northLabel = svgEl("text", {
    x: 0,
    y: -23,
    "text-anchor": "middle",
    fill: "#09486d",
    "font-size": 10,
    "font-weight": "bold",
  });
  northLabel.textContent = "N";
  compass.append(northLabel);
  svg.append(compass);

  return svg;
}

function clamp01(num) {
  if (!Number.isFinite(num)) return null;
  return Math.min(1, Math.max(0, Math.round(num * 1000) / 1000));
}

function parsePercentInput(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new Error("Map coordinates must be percentages between 0 and 100.");
  }
  return clamp01(num / 100);
}

function formatPercent(coord) {
  return typeof coord === "number" && Number.isFinite(coord)
    ? `${Math.round(coord * 100)}%`
    : "Unpinned";
}

function friendLabel(friend) {
  if (!friend || typeof friend !== "object") return "";
  const dn = typeof friend.displayName === "string" ? friend.displayName.trim() : "";
  return dn && dn !== friend.username ? `${dn} (@${friend.username})` : `@${friend.username}`;
}

function safeLocalPhotoSrc(src) {
  try {
    return validateJpegDataUrl(src);
  } catch {
    return "";
  }
}

/**
 * Mount the Media Center Gallery tab into `root`.
 * @param {{ root: HTMLElement, notify?: (msg: string) => void, clientFactory?: (opts?: { onAuthInvalidated?: Function }) => ReturnType<typeof createOnlineClient> }} options
 */
export function mount({ root, notify, clientFactory } = {}) {
  if (!root || typeof root.append !== "function" || typeof root.replaceChildren !== "function") {
    throw new TypeError("mount({ root, notify }) requires a valid root DOM element.");
  }

  const emitNotify = typeof notify === "function" ? notify : () => {};

  let destroyed = false;
  let suspended = false;
  let mountGen = 0;
  let shareGen = 0;

  let activeTab = "library";
  let photos = [];
  let albumFilter = "";
  let selectedPhotoId = null;
  let editingPhotoId = null;
  let pickingPinOnMap = false;

  let localLoading = false;
  let localError = "";
  let statusMessage = "";

  // Memory-only friend sharing state (never persisted, cleared on revoke/logout/error/suspend).
  let serverUrl = DEFAULT_ONLINE_BASE_URL;
  let currentUser = "";
  let friends = [];
  let remoteShares = [];
  let shareBusy = false;
  let shareError = "";
  let sharePhotoId = "";
  let shareRecipient = "";
  let pendingPreview = null; // { photoId, recipient, title, album, src }

  function handleAuthInvalidated(info = {}) {
    if (destroyed) return;
    clearRemoteState({ keepError: true });
    currentUser = "";
    shareRecipient = "";
    sharePhotoId = "";
    shareError =
      info?.code === "account_suspended"
        ? "Account suspended. Remote shares and session state were cleared."
        : "Session expired or revoked. Remote shares and session state were cleared.";
    announce(shareError);
    render();
  }

  const client =
    typeof clientFactory === "function"
      ? clientFactory({ onAuthInvalidated: handleAuthInvalidated })
      : createOnlineClient({ onAuthInvalidated: handleAuthInvalidated });

  const container = el("section", {
    className: "mg-root",
    "aria-label": "Media Center Gallery",
  });
  const liveRegion = el("div", {
    className: "mg-sr-only",
    role: "status",
    "aria-live": "polite",
  });

  function announce(msg) {
    statusMessage = msg || "";
    liveRegion.textContent = statusMessage;
    if (statusMessage) {
      emitNotify(statusMessage);
    }
  }

  function clearRemoteState({ keepError = false } = {}) {
    shareGen += 1;
    friends = [];
    remoteShares = [];
    pendingPreview = null;
    shareBusy = false;
    if (!keepError) {
      shareError = "";
    }
    if (!client.isSignedIn()) {
      currentUser = "";
      shareRecipient = "";
    }
  }

  function getDistinctAlbums() {
    const set = new Set();
    let hasUnfiled = false;
    for (const p of photos) {
      if (p.album) set.add(p.album);
      else hasUnfiled = true;
    }
    return {
      albums: Array.from(set).sort((a, b) => a.localeCompare(b)),
      hasUnfiled,
    };
  }

  function getFilteredPhotos() {
    if (!albumFilter) return photos;
    if (albumFilter === "__unfiled__") {
      return photos.filter((p) => !p.album);
    }
    return photos.filter((p) => p.album === albumFilter);
  }

  function getSelectedPhoto() {
    return photos.find((p) => p.id === selectedPhotoId) ?? null;
  }

  async function loadLocalPhotos() {
    const myGen = mountGen;
    localLoading = true;
    localError = "";
    render();
    try {
      const list = await listPhotos();
      if (destroyed || myGen !== mountGen) return;
      photos = list;
      if (selectedPhotoId && !photos.some((p) => p.id === selectedPhotoId)) {
        selectedPhotoId = null;
      }
      if (editingPhotoId && !photos.some((p) => p.id === editingPhotoId)) {
        editingPhotoId = null;
      }
      if (sharePhotoId && !photos.some((p) => p.id === sharePhotoId)) {
        sharePhotoId = "";
        pendingPreview = null;
      }
    } catch (err) {
      if (destroyed || myGen !== mountGen) return;
      localError = err?.message || "Failed to load local photos.";
    } finally {
      if (!destroyed && myGen === mountGen) {
        localLoading = false;
        render();
      }
    }
  }

  async function refreshShares({ silent = false } = {}) {
    if (destroyed || suspended || !client.isSignedIn()) {
      clearRemoteState();
      render();
      return;
    }

    const myMountGen = mountGen;
    const myShareGen = ++shareGen;
    shareBusy = true;
    shareError = "";
    render();

    try {
      const [stateRes, authorizedShares] = await Promise.all([
        client.request("state", {}),
        listShares(client),
      ]);
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      const nextUser = typeof stateRes?.user?.username === "string" ? stateRes.user.username : "";
      const rawFriends = Array.isArray(stateRes?.friends) ? stateRes.friends : [];
      currentUser = nextUser;
      friends = rawFriends.filter((f) => f && typeof f.username === "string" && f.username.length > 0);
      remoteShares = Array.isArray(authorizedShares) ? authorizedShares : [];
      if (shareRecipient && !friends.some((f) => f.username === shareRecipient)) {
        shareRecipient = "";
        pendingPreview = null;
      }
      if (!silent) {
        announce(`Loaded ${remoteShares.length} shared photo(s).`);
      }
    } catch (err) {
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      if (err?.status === 401 || err?.code === "account_suspended") {
        client.disconnect?.();
        handleAuthInvalidated({ status: err?.status, code: err?.code });
        return;
      }
      // Clear remote shares/friends immediately on error so stale data never lingers.
      friends = [];
      remoteShares = [];
      pendingPreview = null;
      shareError = err?.message || "Failed to refresh friend shares.";
    } finally {
      if (!destroyed && myMountGen === mountGen && myShareGen === shareGen) {
        shareBusy = false;
        render();
      }
    }
  }

  async function handleLogin(username, password, nextUrl) {
    if (destroyed || suspended) return;
    const myMountGen = mountGen;
    const myShareGen = ++shareGen;
    shareBusy = true;
    shareError = "";
    render();

    try {
      serverUrl = client.connect(nextUrl || DEFAULT_ONLINE_BASE_URL);
      await client.request("login", { username, password });
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      currentUser = username;
      announce(`Signed in as @${username}.`);
      await refreshShares({ silent: true });
    } catch (err) {
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      clearRemoteState({ keepError: true });
      shareError = err?.message || "Sign in failed.";
      render();
    }
  }

  async function handleLogout() {
    const myMountGen = mountGen;
    const logoutPromise = client.request("logout", {});
    clearRemoteState();
    currentUser = "";
    shareRecipient = "";
    sharePhotoId = "";
    const myShareGen = shareGen;
    render();
    try {
      await logoutPromise;
    } catch {
      // Token and remote state are already cleared locally.
    }
    if (!destroyed && myMountGen === mountGen && myShareGen === shareGen && !client.isSignedIn()) {
      announce("Signed out and cleared remote shares.");
      render();
    }
  }

  async function handleConfirmShare() {
    if (!pendingPreview || destroyed || suspended || !client.isSignedIn()) return;
    const { photoId, recipient } = pendingPreview;
    const myMountGen = mountGen;
    const myShareGen = ++shareGen;
    shareBusy = true;
    shareError = "";
    render();

    try {
      await sharePhoto(client, photoId, recipient);
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      pendingPreview = null;
      announce(`Shared photo with @${recipient}.`);
      await refreshShares({ silent: true });
    } catch (err) {
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      if (err?.status === 401 || err?.code === "account_suspended") {
        client.disconnect?.();
        handleAuthInvalidated({ status: err?.status, code: err?.code });
        return;
      }
      friends = [];
      remoteShares = [];
      pendingPreview = null;
      shareError = err?.message || "Failed to share photo.";
      shareBusy = false;
      render();
    }
  }

  async function handleRevokeShare(remoteId) {
    if (destroyed || suspended || !client.isSignedIn()) return;
    const myMountGen = mountGen;
    const myShareGen = ++shareGen;
    // Clear remote shares immediately on revoke, then revalidate.
    remoteShares = [];
    pendingPreview = null;
    shareBusy = true;
    shareError = "";
    render();

    try {
      await revokePhoto(client, remoteId);
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      announce("Revoked shared photo.");
      await refreshShares({ silent: true });
    } catch (err) {
      if (destroyed || suspended || myMountGen !== mountGen || myShareGen !== shareGen) {
        return;
      }
      if (err?.status === 401 || err?.code === "account_suspended") {
        client.disconnect?.();
        handleAuthInvalidated({ status: err?.status, code: err?.code });
        return;
      }
      friends = [];
      remoteShares = [];
      shareError = err?.message || "Failed to revoke share.";
      shareBusy = false;
      render();
    }
  }

  function renderHeader() {
    const tablist = el("div", {
      className: "mg-tablist",
      role: "tablist",
      "aria-label": "Gallery sections",
    });

    TABS.forEach((tab, idx) => {
      const isSelected = activeTab === tab.id;
      const btn = el(
        "button",
        {
          type: "button",
          className: "mg-tab",
          role: "tab",
          id: `mg-tab-${tab.id}`,
          "aria-selected": String(isSelected),
          tabIndex: isSelected ? 0 : -1,
          onClick: () => {
            activeTab = tab.id;
            render();
          },
          onKeydown: (e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            const nextIdx =
              e.key === "ArrowRight"
                ? (idx + 1) % TABS.length
                : (idx - 1 + TABS.length) % TABS.length;
            activeTab = TABS[nextIdx].id;
            render();
            container.querySelector(`#mg-tab-${activeTab}`)?.focus();
          },
        },
        tab.label,
      );
      tablist.append(btn);
    });

    const pill = el(
      "span",
      {
        className: `mg-status-pill ${client.isSignedIn() && currentUser ? "is-online" : ""}`,
      },
      client.isSignedIn() && currentUser ? `Online: @${currentUser}` : "Local Private Vault",
    );

    return el("div", { className: "mg-panel mg-header" }, tablist, pill);
  }

  function renderImportForm() {
    const fileInput = el("input", {
      id: "mg-import-file",
      className: "mg-input",
      type: "file",
      accept: "image/*",
      required: true,
    });
    const titleInput = el("input", {
      id: "mg-import-title",
      className: "mg-input",
      type: "text",
      maxLength: 200,
      placeholder: "e.g. Harbor Sunset",
    });
    const albumInput = el("input", {
      id: "mg-import-album",
      className: "mg-input",
      type: "text",
      maxLength: 100,
      placeholder: "e.g. Summer Trip",
    });
    const placeInput = el("input", {
      id: "mg-import-place",
      className: "mg-input",
      type: "text",
      maxLength: 200,
      placeholder: "e.g. Kyoto, Japan",
    });
    const featuredInput = el("input", {
      id: "mg-import-featured",
      type: "checkbox",
    });

    const form = el(
      "form",
      {
        className: "mg-panel",
        onSubmit: async (e) => {
          e.preventDefault();
          const file = fileInput.files?.[0];
          if (!file) {
            localError = "Choose an image file to import.";
            render();
            return;
          }
          const myGen = mountGen;
          localError = "";
          localLoading = true;
          render();
          try {
            const added = await addPhoto(file, {
              title: titleInput.value,
              album: albumInput.value,
              place: placeInput.value,
              featured: featuredInput.checked,
            });
            if (destroyed || myGen !== mountGen) return;
            photos = [...photos, added];
            selectedPhotoId = added.id;
            announce(`Imported "${added.title || "Untitled photo"}" privately (EXIF/GPS stripped).`);
          } catch (err) {
            if (destroyed || myGen !== mountGen) return;
            localError = err?.message || "Failed to import photo.";
          } finally {
            if (!destroyed && myGen === mountGen) {
              localLoading = false;
              render();
            }
          }
        },
      },
      el("h3", { className: "mg-heading" }, "Import Private Photo (Local Only)"),
      el(
        "p",
        { className: "mg-muted" },
        "Photos are re-encoded in-browser to strip EXIF/GPS metadata and stored locally. Nothing is uploaded.",
      ),
      el(
        "div",
        { className: "mg-form-grid", style: "margin-top:6px" },
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-import-file" }, "Image File"), fileInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-import-title" }, "Title"), titleInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-import-album" }, "Album"), albumInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-import-place" }, "Place Label"), placeInput),
      ),
      el(
        "div",
        { className: "mg-actions", style: "margin-top:8px" },
        el("label", { className: "mg-field mg-field--row mg-label", htmlFor: "mg-import-featured" }, featuredInput, "Feature in Personal Museum"),
        el("button", { type: "submit", className: "mg-btn mg-btn--primary", disabled: localLoading }, "Import Locally"),
      ),
    );
    return form;
  }

  function renderEditorPanel(photo) {
    if (!photo) return null;
    const titleInput = el("input", {
      id: "mg-edit-title",
      className: "mg-input",
      type: "text",
      maxLength: 200,
      value: photo.title,
    });
    const albumInput = el("input", {
      id: "mg-edit-album",
      className: "mg-input",
      type: "text",
      maxLength: 100,
      value: photo.album,
    });
    const placeInput = el("input", {
      id: "mg-edit-place",
      className: "mg-input",
      type: "text",
      maxLength: 200,
      value: photo.place,
    });
    const xInput = el("input", {
      id: "mg-edit-x",
      className: "mg-input",
      type: "number",
      min: 0,
      max: 100,
      step: "0.1",
      placeholder: "0-100%",
      value: typeof photo.x === "number" ? String(Math.round(photo.x * 1000) / 10) : "",
    });
    const yInput = el("input", {
      id: "mg-edit-y",
      className: "mg-input",
      type: "number",
      min: 0,
      max: 100,
      step: "0.1",
      placeholder: "0-100%",
      value: typeof photo.y === "number" ? String(Math.round(photo.y * 1000) / 10) : "",
    });
    const featuredInput = el("input", {
      id: "mg-edit-featured",
      type: "checkbox",
      checked: Boolean(photo.featured),
    });

    return el(
      "form",
      {
        className: "mg-panel",
        onSubmit: async (e) => {
          e.preventDefault();
          const myGen = mountGen;
          localError = "";
          try {
            const nextX = parsePercentInput(xInput.value);
            const nextY = parsePercentInput(yInput.value);
            const updated = await updatePhoto(photo.id, {
              title: titleInput.value,
              album: albumInput.value,
              place: placeInput.value,
              x: nextX,
              y: nextY,
              featured: featuredInput.checked,
            });
            if (destroyed || myGen !== mountGen) return;
            photos = photos.map((p) => (p.id === updated.id ? updated : p));
            editingPhotoId = null;
            announce(`Saved changes to "${updated.title || "Untitled photo"}".`);
            render();
          } catch (err) {
            if (destroyed || myGen !== mountGen) return;
            localError = err?.message || "Failed to update photo.";
            render();
          }
        },
      },
      el("h3", { className: "mg-heading" }, `Edit Photo: ${photo.title || "Untitled"}`),
      el(
        "div",
        { className: "mg-form-grid" },
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-edit-title" }, "Title"), titleInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-edit-album" }, "Album"), albumInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-edit-place" }, "Place"), placeInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-edit-x" }, "Map X (%)"), xInput),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-edit-y" }, "Map Y (%)"), yInput),
      ),
      el(
        "div",
        { className: "mg-actions", style: "margin-top:8px" },
        el("label", { className: "mg-field mg-field--row mg-label", htmlFor: "mg-edit-featured" }, featuredInput, "Featured in Museum"),
        el("button", { type: "submit", className: "mg-btn mg-btn--primary" }, "Save"),
        el(
          "button",
          {
            type: "button",
            className: "mg-btn",
            onClick: () => {
              selectedPhotoId = photo.id;
              pickingPinOnMap = true;
              activeTab = "map";
              render();
            },
          },
          "Pick Pin on Map",
        ),
        el(
          "button",
          {
            type: "button",
            className: "mg-btn",
            onClick: () => {
              editingPhotoId = null;
              render();
            },
          },
          "Cancel",
        ),
      ),
    );
  }

  function renderLibraryTab() {
    const frag = el("div", {
      role: "tabpanel",
      "aria-labelledby": "mg-tab-library",
      style: "display:flex;flex-direction:column;gap:8px",
    });

    frag.append(renderImportForm());
    if (localError) frag.append(el("p", { className: "mg-error", role: "alert" }, localError));

    const { albums, hasUnfiled } = getDistinctAlbums();
    const filterSelect = el(
      "select",
      {
        id: "mg-album-filter",
        className: "mg-select",
        onChange: (e) => {
          albumFilter = e.target.value;
          render();
        },
      },
      el("option", { value: "", selected: albumFilter === "" }, `All Albums (${photos.length})`),
      ...albums.map((alb) => el("option", { value: alb, selected: albumFilter === alb }, alb)),
      hasUnfiled ? el("option", { value: "__unfiled__", selected: albumFilter === "__unfiled__" }, "Unfiled") : null,
    );

    const filtered = getFilteredPhotos();
    const toolbar = el(
      "div",
      { className: "mg-panel mg-toolbar" },
      el("div", { className: "mg-field", style: "min-width:170px" }, el("label", { className: "mg-label", htmlFor: "mg-album-filter" }, "Filter by Album"), filterSelect),
      el("span", { className: "mg-muted" }, `Showing ${filtered.length} of ${photos.length} private photo(s)`),
    );
    frag.append(toolbar);

    const editingPhoto = photos.find((p) => p.id === editingPhotoId) ?? null;
    if (editingPhoto) {
      frag.append(renderEditorPanel(editingPhoto));
    }

    if (filtered.length === 0) {
      frag.append(
        el(
          "div",
          { className: "mg-panel" },
          el("p", { className: "mg-muted" }, photos.length === 0 ? "No private photos imported yet." : "No photos match this album filter."),
        ),
      );
      return frag;
    }

    const grid = el("div", { className: "mg-photo-grid" });
    for (const photo of filtered) {
      const isSelected = photo.id === selectedPhotoId;
      const safeSrc = safeLocalPhotoSrc(photo.src);
      const card = el(
        "article",
        { className: `mg-card ${isSelected ? "is-selected" : ""}` },
        el(
          "div",
          { className: "mg-thumb-wrap" },
          safeSrc
            ? el("img", {
                className: "mg-thumb",
                src: safeSrc,
                alt: photo.title || photo.place || "Private photo",
              })
            : el("p", { className: "mg-error" }, "Blocked unsafe image."),
        ),
        el("h4", { className: "mg-card-title" }, photo.title || "Untitled Photo"),
        el("p", { className: "mg-card-meta" }, `${photo.album || "Unfiled"}${photo.place ? ` • ${photo.place}` : ""}`),
        el(
          "div",
          { className: "mg-badge-row" },
          photo.featured ? el("span", { className: "mg-badge mg-badge--featured" }, "Museum") : null,
          typeof photo.x === "number" && typeof photo.y === "number"
            ? el("span", { className: "mg-badge" }, `Pin ${formatPercent(photo.x)}, ${formatPercent(photo.y)}`)
            : null,
        ),
        el(
          "div",
          { className: "mg-actions" },
          el(
            "button",
            {
              type: "button",
              className: "mg-btn mg-btn--sm",
              onClick: () => {
                selectedPhotoId = photo.id;
                editingPhotoId = photo.id;
                render();
              },
            },
            "Edit",
          ),
          el(
            "button",
            {
              type: "button",
              className: "mg-btn mg-btn--sm",
              onClick: () => {
                selectedPhotoId = photo.id;
                pickingPinOnMap = true;
                activeTab = "map";
                render();
              },
            },
            "Pin",
          ),
          el(
            "button",
            {
              type: "button",
              className: "mg-btn mg-btn--sm mg-btn--danger",
              onClick: async () => {
                const myGen = mountGen;
                try {
                  await removePhoto(photo.id);
                  if (destroyed || myGen !== mountGen) return;
                  photos = photos.filter((p) => p.id !== photo.id);
                  if (selectedPhotoId === photo.id) selectedPhotoId = null;
                  if (editingPhotoId === photo.id) editingPhotoId = null;
                  announce(`Removed "${photo.title || "Untitled photo"}" from local vault.`);
                  render();
                } catch (err) {
                  if (destroyed || myGen !== mountGen) return;
                  localError = err?.message || "Failed to remove photo.";
                  render();
                }
              },
            },
            "Delete",
          ),
        ),
      );
      grid.append(card);
    }

    frag.append(el("div", { className: "mg-panel" }, grid));
    return frag;
  }

  function renderMapTab() {
    const frag = el("div", {
      role: "tabpanel",
      "aria-labelledby": "mg-tab-map",
      style: "display:flex;flex-direction:column;gap:8px",
    });

    const selected = getSelectedPhoto() ?? photos[0] ?? null;
    if (selected && !selectedPhotoId) selectedPhotoId = selected.id;

    const photoSelect = el(
      "select",
      {
        id: "mg-map-photo-select",
        className: "mg-select",
        disabled: photos.length === 0,
        onChange: (e) => {
          selectedPhotoId = e.target.value || null;
          render();
        },
      },
      photos.length === 0
        ? el("option", { value: "" }, "No local photos available")
        : photos.map((p) =>
            el("option", { value: p.id, selected: selected?.id === p.id }, p.title || p.place || "Untitled Photo"),
          ),
    );

    const togglePickBtn = el(
      "button",
      {
        type: "button",
        className: `mg-btn ${pickingPinOnMap ? "mg-btn--primary" : ""}`,
        disabled: !selected,
        "aria-pressed": String(pickingPinOnMap),
        onClick: () => {
          pickingPinOnMap = !pickingPinOnMap;
          render();
        },
      },
      pickingPinOnMap ? "Click Map to Place Pin (Active)" : "Place Pin on Map",
    );

    const clearPinBtn = el(
      "button",
      {
        type: "button",
        className: "mg-btn",
        disabled: !selected || typeof selected.x !== "number",
        onClick: async () => {
          if (!selected) return;
          const myGen = mountGen;
          try {
            const updated = await updatePhoto(selected.id, { x: null, y: null });
            if (destroyed || myGen !== mountGen) return;
            photos = photos.map((p) => (p.id === updated.id ? updated : p));
            pickingPinOnMap = false;
            announce(`Cleared map pin for "${updated.title || "Untitled photo"}".`);
            render();
          } catch (err) {
            if (destroyed || myGen !== mountGen) return;
            localError = err?.message || "Failed to clear map pin.";
            render();
          }
        },
      },
      "Clear Pin",
    );

    const controlsPanel = el(
      "div",
      { className: "mg-panel" },
      el("h3", { className: "mg-heading" }, "Illustrated Travel World Map (Manual Pins Only)"),
      el("p", { className: "mg-muted" }, "Never reads GPS. Select a photo and click the map (or enter X/Y %) to place a manual travel pin."),
      el(
        "div",
        { className: "mg-actions", style: "margin-top:6px" },
        el("div", { className: "mg-field", style: "flex:1 1 180px" }, el("label", { className: "mg-label", htmlFor: "mg-map-photo-select" }, "Selected Photo"), photoSelect),
        togglePickBtn,
        clearPinBtn,
      ),
    );
    frag.append(controlsPanel);

    if (localError) frag.append(el("p", { className: "mg-error", role: "alert" }, localError));

    const mapStage = el("div", {
      className: `mg-map-stage ${pickingPinOnMap && selected ? "is-picking" : ""}`,
      onClick: async (e) => {
        if (!pickingPinOnMap || !selected) return;
        if (e.target.closest?.(".mg-pin")) return;
        const rect = mapStage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = clamp01((e.clientX - rect.left) / rect.width);
        const y = clamp01((e.clientY - rect.top) / rect.height);
        const myGen = mountGen;
        try {
          const updated = await updatePhoto(selected.id, { x, y });
          if (destroyed || myGen !== mountGen) return;
          photos = photos.map((p) => (p.id === updated.id ? updated : p));
          pickingPinOnMap = false;
          announce(`Pinned "${updated.title || "Untitled photo"}" at ${formatPercent(x)}, ${formatPercent(y)}.`);
          render();
        } catch (err) {
          if (destroyed || myGen !== mountGen) return;
          localError = err?.message || "Failed to place map pin.";
          render();
        }
      },
    });
    mapStage.append(buildWorldMapSvg());

    const pinnedPhotos = photos.filter((p) => typeof p.x === "number" && typeof p.y === "number");
    for (const p of pinnedPhotos) {
      const pin = el("button", {
        type: "button",
        className: `mg-pin ${selected?.id === p.id ? "is-active" : ""}`,
        style: `left:${p.x * 100}%;top:${p.y * 100}%`,
        "aria-label": `Pin: ${p.title || "Untitled"}${p.place ? ` (${p.place})` : ""} at ${formatPercent(p.x)}, ${formatPercent(p.y)}`,
        title: `${p.title || "Untitled"}${p.place ? ` — ${p.place}` : ""}`,
        onClick: (e) => {
          e.stopPropagation();
          selectedPhotoId = p.id;
          pickingPinOnMap = false;
          render();
        },
      });
      mapStage.append(pin);
    }

    const mapPanel = el("div", { className: "mg-panel" }, mapStage);
    if (selected) {
      mapPanel.append(
        el(
          "div",
          { className: "mg-inset mg-map-legend", style: "margin-top:8px" },
          el(
            "div",
            null,
            el("strong", null, selected.title || "Untitled Photo"),
            el("p", { className: "mg-muted" }, `${selected.place || "No place label"} • Pin: ${formatPercent(selected.x)}, ${formatPercent(selected.y)}`),
          ),
          el("span", { className: "mg-badge" }, `${pinnedPhotos.length} pinned`),
        ),
      );
    }
    frag.append(mapPanel);
    return frag;
  }

  function renderMuseumTab() {
    const frag = el("div", {
      role: "tabpanel",
      "aria-labelledby": "mg-tab-museum",
      style: "display:flex;flex-direction:column;gap:8px",
    });

    const featured = photos.filter((p) => Boolean(p.featured));
    frag.append(
      el(
        "div",
        { className: "mg-panel" },
        el("h3", { className: "mg-heading" }, "Personal Museum"),
        el("p", { className: "mg-muted" }, "Curated exhibit of your featured private photos and captions."),
      ),
    );

    if (featured.length === 0) {
      frag.append(
        el(
          "div",
          { className: "mg-panel" },
          el("p", { className: "mg-muted" }, "No featured exhibits yet. Mark any photo as Featured in the Photos tab."),
        ),
      );
      return frag;
    }

    const grid = el("div", { className: "mg-museum-grid" });
    for (const photo of featured) {
      const captionParts = [];
      if (photo.place) captionParts.push(photo.place);
      if (photo.album) captionParts.push(`Album: ${photo.album}`);
      if (typeof photo.x === "number" && typeof photo.y === "number") {
        captionParts.push(`Map (${formatPercent(photo.x)}, ${formatPercent(photo.y)})`);
      }

      const safeSrc = safeLocalPhotoSrc(photo.src);
      grid.append(
        el(
          "article",
          { className: "mg-exhibit" },
          el(
            "div",
            { className: "mg-thumb-wrap" },
            safeSrc
              ? el("img", {
                  className: "mg-thumb",
                  src: safeSrc,
                  alt: photo.title || photo.place || "Museum exhibit",
                })
              : el("p", { className: "mg-error" }, "Blocked unsafe image."),
          ),
          el(
            "div",
            { className: "mg-placard" },
            el("h4", { className: "mg-placard-title" }, photo.title || "Untitled Exhibit"),
            el("p", { className: "mg-placard-caption" }, captionParts.join(" — ") || "Private Collection"),
          ),
          el(
            "div",
            { className: "mg-actions" },
            el(
              "button",
              {
                type: "button",
                className: "mg-btn mg-btn--sm",
                onClick: async () => {
                  const myGen = mountGen;
                  try {
                    const updated = await updatePhoto(photo.id, { featured: false });
                    if (destroyed || myGen !== mountGen) return;
                    photos = photos.map((p) => (p.id === updated.id ? updated : p));
                    announce(`Removed "${updated.title || "Untitled"}" from Museum.`);
                    render();
                  } catch (err) {
                    if (destroyed || myGen !== mountGen) return;
                    localError = err?.message || "Failed to update exhibit.";
                    render();
                  }
                },
              },
              "Unfeature",
            ),
          ),
        ),
      );
    }
    frag.append(el("div", { className: "mg-panel" }, grid));
    return frag;
  }

  function renderShareTab() {
    const frag = el("div", {
      role: "tabpanel",
      "aria-labelledby": "mg-tab-share",
      style: "display:flex;flex-direction:column;gap:8px",
    });

    if (!client.isSignedIn()) {
      const urlInput = el("input", {
        id: "mg-share-url",
        className: "mg-input",
        type: "url",
        value: serverUrl,
        required: true,
      });
      const userInput = el("input", {
        id: "mg-share-user",
        className: "mg-input",
        type: "text",
        autoComplete: "username",
        required: true,
      });
      const passInput = el("input", {
        id: "mg-share-pass",
        className: "mg-input",
        type: "password",
        autoComplete: "current-password",
        required: true,
      });

      const loginForm = el(
        "form",
        {
          className: "mg-panel",
          onSubmit: async (e) => {
            e.preventDefault();
            const u = userInput.value.trim();
            const p = passInput.value;
            const url = urlInput.value.trim();
            passInput.value = "";
            if (!u || !p) {
              shareError = "Username and password are required.";
              render();
              return;
            }
            await handleLogin(u, p, url);
          },
        },
        el("h3", { className: "mg-heading" }, "Explicit Friend Sharing (Memory-Only Login)"),
        el(
          "p",
          { className: "mg-muted" },
          "Separate from your private local vault. Credentials stay in memory only, and nothing is uploaded unless you preview and confirm.",
        ),
        el(
          "div",
          { className: "mg-form-grid", style: "margin-top:6px" },
          el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-share-url" }, "Server URL (Loopback)"), urlInput),
          el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-share-user" }, "Username"), userInput),
          el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-share-pass" }, "Password"), passInput),
        ),
        el(
          "div",
          { className: "mg-actions", style: "margin-top:8px" },
          el("button", { type: "submit", className: "mg-btn mg-btn--primary", disabled: shareBusy }, shareBusy ? "Signing In..." : "Sign In"),
        ),
        shareError ? el("p", { className: "mg-error", role: "alert" }, shareError) : null,
      );
      frag.append(loginForm);
      return frag;
    }

    // Signed-in header
    frag.append(
      el(
        "div",
        { className: "mg-panel mg-toolbar" },
        el("div", null, el("h3", { className: "mg-heading", style: "margin-bottom:2px" }, `Friend Sharing (@${currentUser || "online"})`), el("p", { className: "mg-muted" }, "Remote shares are never cached locally.")),
        el(
          "div",
          { className: "mg-actions" },
          el("button", { type: "button", className: "mg-btn", disabled: shareBusy, onClick: () => refreshShares() }, shareBusy ? "Refreshing..." : "Refresh Shares"),
          el("button", { type: "button", className: "mg-btn mg-btn--danger", onClick: () => handleLogout() }, "Sign Out"),
        ),
      ),
    );

    if (shareError) {
      frag.append(el("p", { className: "mg-error", role: "alert" }, shareError));
    }

    // Friend picker + photo picker -> Preview / Confirm
    const photoSelect = el(
      "select",
      {
        id: "mg-share-photo-select",
        className: "mg-select",
        disabled: photos.length === 0 || shareBusy,
        onChange: (e) => {
          sharePhotoId = e.target.value;
          pendingPreview = null;
          render();
        },
      },
      el("option", { value: "", selected: !sharePhotoId }, photos.length === 0 ? "Import a local photo first" : "Choose a local photo..."),
      ...photos.map((p) =>
        el("option", { value: p.id, selected: sharePhotoId === p.id }, p.title || p.place || "Untitled Photo"),
      ),
    );

    const friendSelect = el(
      "select",
      {
        id: "mg-share-friend-select",
        className: "mg-select",
        disabled: friends.length === 0 || shareBusy,
        onChange: (e) => {
          shareRecipient = e.target.value;
          pendingPreview = null;
          render();
        },
      },
      el("option", { value: "", selected: !shareRecipient }, friends.length === 0 ? "No friends available" : "Choose a friend..."),
      ...friends.map((f) => el("option", { value: f.username, selected: shareRecipient === f.username }, friendLabel(f))),
    );

    const sendPanel = el(
      "div",
      { className: "mg-panel" },
      el("h4", { className: "mg-subheading" }, "Share a Photo with a Friend"),
      el(
        "div",
        { className: "mg-form-grid" },
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-share-photo-select" }, "Local Photo"), photoSelect),
        el("div", { className: "mg-field" }, el("label", { className: "mg-label", htmlFor: "mg-share-friend-select" }, "Friend"), friendSelect),
      ),
      el(
        "div",
        { className: "mg-actions", style: "margin-top:8px" },
        el(
          "button",
          {
            type: "button",
            className: "mg-btn mg-btn--primary",
            disabled: !sharePhotoId || !shareRecipient || shareBusy,
            onClick: () => {
              const targetPhoto = photos.find((p) => p.id === sharePhotoId);
              if (!targetPhoto || !shareRecipient) return;
              pendingPreview = {
                photoId: targetPhoto.id,
                recipient: shareRecipient,
                title: targetPhoto.title,
                album: targetPhoto.album,
                src: targetPhoto.src,
              };
              render();
            },
          },
          "Preview Share",
        ),
      ),
    );

    if (pendingPreview) {
      const safePreviewSrc = safeLocalPhotoSrc(pendingPreview.src);
      sendPanel.append(
        el(
          "div",
          { className: "mg-preview-box", style: "margin-top:8px", role: "region", "aria-label": "Confirm photo share" },
          el("strong", null, `Confirm Upload to @${pendingPreview.recipient}`),
          el("p", { className: "mg-muted" }, "Only this EXIF/GPS-stripped JPEG and its title/album will be sent. Local coordinates and other photos stay private."),
          el(
            "div",
            { className: "mg-preview-media" },
            safePreviewSrc
              ? el("img", {
                  className: "mg-preview-img",
                  src: safePreviewSrc,
                  alt: pendingPreview.title || "Share preview",
                })
              : el("p", { className: "mg-error" }, "Blocked unsafe image."),
            el(
              "div",
              null,
              el("p", { className: "mg-card-title" }, pendingPreview.title || "Untitled Photo"),
              el("p", { className: "mg-muted" }, `Album: ${pendingPreview.album || "None"}`),
              el(
                "div",
                { className: "mg-actions", style: "margin-top:8px" },
                el(
                  "button",
                  {
                    type: "button",
                    className: "mg-btn mg-btn--primary",
                    disabled: shareBusy,
                    onClick: () => handleConfirmShare(),
                  },
                  shareBusy ? "Sending..." : "Confirm & Send Share",
                ),
                el(
                  "button",
                  {
                    type: "button",
                    className: "mg-btn",
                    disabled: shareBusy,
                    onClick: () => {
                      pendingPreview = null;
                      render();
                    },
                  },
                  "Cancel",
                ),
              ),
            ),
          ),
        ),
      );
    }

    frag.append(sendPanel);

    const incoming = remoteShares.filter((item) => item.to === currentUser);
    const outgoing = remoteShares.filter((item) => item.from === currentUser);

    const incomingPanel = el(
      "div",
      { className: "mg-panel" },
      el("h4", { className: "mg-subheading" }, `Incoming Shares (${incoming.length})`),
      incoming.length === 0
        ? el("p", { className: "mg-muted" }, "No incoming shared photos.")
        : el(
            "ul",
            { className: "mg-share-list" },
            ...incoming.map((item) => {
              const safeImg = sanitizeImageSrc(item.image);
              return el(
                "li",
                { className: "mg-share-item" },
                safeImg
                  ? el("img", {
                      className: "mg-share-thumb",
                      src: safeImg,
                      alt: item.title || `Photo from @${item.from}`,
                      loading: "lazy",
                      decoding: "async",
                      referrerPolicy: "no-referrer",
                    })
                  : el("p", { className: "mg-error" }, "Blocked unsafe image."),
                el(
                  "div",
                  { className: "mg-share-info" },
                  el("strong", null, item.title || "Shared Photo"),
                  el("p", { className: "mg-muted" }, `From @${item.from}${item.album ? ` • ${item.album}` : ""}`),
                ),
              );
            }),
          ),
    );

    const outgoingPanel = el(
      "div",
      { className: "mg-panel" },
      el("h4", { className: "mg-subheading" }, `Outgoing Shares (${outgoing.length})`),
      outgoing.length === 0
        ? el("p", { className: "mg-muted" }, "No outgoing shared photos.")
        : el(
            "ul",
            { className: "mg-share-list" },
            ...outgoing.map((item) => {
              const safeImg = sanitizeImageSrc(item.image);
              return el(
                "li",
                { className: "mg-share-item" },
                safeImg
                  ? el("img", {
                      className: "mg-share-thumb",
                      src: safeImg,
                      alt: item.title || `Photo to @${item.to}`,
                      loading: "lazy",
                      decoding: "async",
                      referrerPolicy: "no-referrer",
                    })
                  : el("p", { className: "mg-error" }, "Blocked unsafe image."),
                el(
                  "div",
                  { className: "mg-share-info" },
                  el("strong", null, item.title || "Shared Photo"),
                  el("p", { className: "mg-muted" }, `To @${item.to}${item.album ? ` • ${item.album}` : ""}`),
                ),
                el(
                  "button",
                  {
                    type: "button",
                    className: "mg-btn mg-btn--sm mg-btn--danger",
                    disabled: shareBusy,
                    onClick: () => handleRevokeShare(item.id),
                  },
                  "Revoke",
                ),
              );
            }),
          ),
    );

    frag.append(el("div", { className: "mg-share-split" }, incomingPanel, outgoingPanel));
    return frag;
  }

  function render() {
    if (destroyed) return;
    let body;
    if (activeTab === "map") body = renderMapTab();
    else if (activeTab === "museum") body = renderMuseumTab();
    else if (activeTab === "share") body = renderShareTab();
    else body = renderLibraryTab();

    container.replaceChildren(liveRegion, renderHeader(), body);
  }

  root.replaceChildren(container);
  render();
  void loadLocalPhotos();

  return {
    suspend() {
      if (destroyed) return;
      suspended = true;
      pickingPinOnMap = false;
      clearRemoteState();
      render();
    },
    resume() {
      if (destroyed) return;
      suspended = false;
      void loadLocalPhotos();
      if (client.isSignedIn()) {
        void refreshShares({ silent: true });
      } else {
        render();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      suspended = true;
      mountGen += 1;
      clearRemoteState();
      client.disconnect();
      photos = [];
      selectedPhotoId = null;
      editingPhotoId = null;
      root.replaceChildren();
    },
  };
}
