/**
 * Interactive 2D/3D Canvas & Table renderer for Math Lab and CS Lab frames.
 */

const LINE_PALETTE = [
  "#0b6fa4",
  "#c94a1a",
  "#1b7f5a",
  "#6d3fa8",
  "#b87400",
  "#1878ad",
  "#9a2257",
];

function isFiniteCoord(pt) {
  return (
    Array.isArray(pt) &&
    pt.length >= 2 &&
    Number.isFinite(pt[0]) &&
    Number.isFinite(pt[1]) &&
    (pt.length < 3 || pt[2] === undefined || Number.isFinite(pt[2]))
  );
}

function detect3D(points, lines) {
  for (const pt of points) {
    if (Array.isArray(pt) && pt.length >= 3 && Number.isFinite(pt[2])) return true;
  }
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    for (const pt of line) {
      if (Array.isArray(pt) && pt.length >= 3 && Number.isFinite(pt[2])) return true;
    }
  }
  return false;
}

function computeBounds(points, lines, is3D) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;

  const visit = (pt) => {
    if (!isFiniteCoord(pt)) return;
    const x = pt[0];
    const y = pt[1];
    const z = is3D && Number.isFinite(pt[2]) ? pt[2] : 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    count += 1;
  };

  for (const pt of points) visit(pt);
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    for (const pt of line) visit(pt);
  }

  if (count === 0) {
    return { minX: -1, maxX: 1, minY: -1, maxY: 1, minZ: -1, maxZ: 1, empty: true };
  }

  if (maxX - minX < 1e-9) {
    minX -= 1;
    maxX += 1;
  }
  if (maxY - minY < 1e-9) {
    minY -= 1;
    maxY += 1;
  }
  if (maxZ - minZ < 1e-9) {
    minZ -= 1;
    maxZ += 1;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, empty: false };
}

function niceStep(range, targetTicks = 6) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const frac = rough / 10 ** exp;
  let niceFrac = 10;
  if (frac <= 1.5) niceFrac = 1;
  else if (frac <= 3) niceFrac = 2;
  else if (frac <= 7) niceFrac = 5;
  return niceFrac * 10 ** exp;
}

function formatTick(val) {
  if (Math.abs(val) < 1e-10) return "0";
  const abs = Math.abs(val);
  if (abs >= 1000 || abs < 0.01) return val.toExponential(1);
  return Number(val.toFixed(3)).toString();
}

export function createLabRenderer({
  canvas,
  tableWrap,
  frameTitleEl,
  frameDetailEl,
  viewModeEl,
  resetViewBtn,
  zoomInBtn,
  zoomOutBtn,
} = {}) {
  const ctx = canvas?.getContext?.("2d") ?? null;
  const ac = new AbortController();
  const { signal } = ac;

  let currentFrame = null;
  let currentIs3D = false;
  let suspended = false;
  let destroyed = false;

  const camera = {
    zoom: 1,
    panX: 0,
    panY: 0,
    yaw: -0.65,
    pitch: 0.45,
  };

  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let resizeObserver = null;

  function syncCanvasSize() {
    if (!canvas || !ctx) return { width: 0, height: 0 };
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 480));
    const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 300));
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: cssW, height: cssH };
  }

  function renderTable(table) {
    if (!tableWrap) return;
    tableWrap.replaceChildren();
    if (!Array.isArray(table) || table.length === 0) return;

    const tbl = document.createElement("table");
    tbl.className = "lab-table";

    const hasHeader = table.length > 1 && Array.isArray(table[0]);
    if (hasHeader) {
      const thead = document.createElement("thead");
      const tr = document.createElement("tr");
      for (const cell of table[0]) {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = cell == null ? "" : String(cell);
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      tbl.appendChild(thead);
    }

    const tbody = document.createElement("tbody");
    const startRow = hasHeader ? 1 : 0;
    for (let r = startRow; r < table.length; r++) {
      const row = table[r];
      if (!Array.isArray(row)) continue;
      const tr = document.createElement("tr");
      for (const cell of row) {
        const td = document.createElement("td");
        td.textContent = cell == null ? "" : String(cell);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    tableWrap.appendChild(tbl);
  }

  function draw2D(width, height, points, lines, bounds) {
    const pad = 34;
    const plotW = Math.max(20, width - pad * 2);
    const plotH = Math.max(20, height - pad * 2);
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    const midX = (bounds.minX + bounds.maxX) / 2;
    const midY = (bounds.minY + bounds.maxY) / 2;
    const baseScale = Math.min(plotW / spanX, plotH / spanY) * 0.92;
    const scale = baseScale * camera.zoom;

    const toScreenX = (x) => width / 2 + (x - midX) * scale + camera.panX;
    const toScreenY = (y) => height / 2 - (y - midY) * scale + camera.panY;

    const worldMinX = midX - (width / 2 + camera.panX) / scale;
    const worldMaxX = midX + (width / 2 - camera.panX) / scale;
    const worldMinY = midY - (height / 2 - camera.panY) / scale;
    const worldMaxY = midY + (height / 2 + camera.panY) / scale;

    const stepX = niceStep(worldMaxX - worldMinX, 6);
    const stepY = niceStep(worldMaxY - worldMinY, 5);

    ctx.lineWidth = 1;
    ctx.strokeStyle = "#e2eff7";
    ctx.font = "10px ui-monospace, Menlo, monospace";
    ctx.fillStyle = "#4b697d";

    const startX = Math.floor(worldMinX / stepX) * stepX;
    for (let x = startX; x <= worldMaxX; x += stepX) {
      const sx = toScreenX(x);
      if (sx < 0 || sx > width) continue;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
      ctx.fillText(formatTick(x), sx + 3, height - 6);
    }

    const startY = Math.floor(worldMinY / stepY) * stepY;
    for (let y = startY; y <= worldMaxY; y += stepY) {
      const sy = toScreenY(y);
      if (sy < 0 || sy > height) continue;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
      ctx.fillText(formatTick(y), 5, sy - 3);
    }

    // Origin axes
    const ox = toScreenX(0);
    const oy = toScreenY(0);
    ctx.strokeStyle = "#96b9cf";
    ctx.lineWidth = 1.25;
    if (ox >= 0 && ox <= width) {
      ctx.beginPath();
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, height);
      ctx.stroke();
    }
    if (oy >= 0 && oy <= height) {
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.lineTo(width, oy);
      ctx.stroke();
    }

    // Lines
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!Array.isArray(line) || line.length < 2) continue;
      ctx.strokeStyle = LINE_PALETTE[i % LINE_PALETTE.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      for (const pt of line) {
        if (!isFiniteCoord(pt)) {
          started = false;
          continue;
        }
        const sx = toScreenX(pt[0]);
        const sy = toScreenY(pt[1]);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();
    }

    // Points
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (!isFiniteCoord(pt)) continue;
      const sx = toScreenX(pt[0]);
      const sy = toScreenY(pt[1]);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? "#c94a1a" : "#0b5f8f";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
  }

  function draw3D(width, height, points, lines, bounds) {
    const midX = (bounds.minX + bounds.maxX) / 2;
    const midY = (bounds.minY + bounds.maxY) / 2;
    const midZ = (bounds.minZ + bounds.maxZ) / 2;
    const maxSpan = Math.max(
      bounds.maxX - bounds.minX,
      bounds.maxY - bounds.minY,
      bounds.maxZ - bounds.minZ,
      1e-6,
    );
    const normScale = 2 / maxSpan;
    const cosY = Math.cos(camera.yaw);
    const sinY = Math.sin(camera.yaw);
    const cosP = Math.cos(camera.pitch);
    const sinP = Math.sin(camera.pitch);
    const viewScale = Math.min(width, height) * 0.42 * camera.zoom;
    const fov = 4.2;

    const project = (pt) => {
      const nx = (pt[0] - midX) * normScale;
      const ny = (pt[1] - midY) * normScale;
      const nz = ((Number.isFinite(pt[2]) ? pt[2] : 0) - midZ) * normScale;

      const x1 = nx * cosY - nz * sinY;
      const z1 = nx * sinY + nz * cosY;
      const y2 = ny * cosP - z1 * sinP;
      const z2 = ny * sinP + z1 * cosP;

      const depth = Math.max(0.35, fov + z2);
      const persp = fov / depth;
      return {
        sx: width / 2 + x1 * viewScale * persp + camera.panX,
        sy: height / 2 - y2 * viewScale * persp + camera.panY,
        depth: z2,
      };
    };

    // Subtle 3D axis triad in bottom-left corner
    const triadOriginX = 36;
    const triadOriginY = height - 34;
    const triadLen = 20;
    const axes = [
      { vec: [1, 0, 0], label: "X", color: "#c94a1a" },
      { vec: [0, 1, 0], label: "Y", color: "#1b7f5a" },
      { vec: [0, 0, 1], label: "Z", color: "#0b6fa4" },
    ];
    ctx.font = "10px ui-monospace, Menlo, monospace";
    for (const ax of axes) {
      const [vx, vy, vz] = ax.vec;
      const rx = vx * cosY - vz * sinY;
      const rz = vx * sinY + vz * cosY;
      const ry = vy * cosP - rz * sinP;
      const tx = triadOriginX + rx * triadLen;
      const ty = triadOriginY - ry * triadLen;
      ctx.strokeStyle = ax.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(triadOriginX, triadOriginY);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.fillStyle = ax.color;
      ctx.fillText(ax.label, tx + 3, ty + 3);
    }

    // Collect depth-sorted segments
    const segments = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!Array.isArray(line) || line.length < 2) continue;
      const color = LINE_PALETTE[i % LINE_PALETTE.length];
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1];
        const b = line[j];
        if (!isFiniteCoord(a) || !isFiniteCoord(b)) continue;
        const pa = project(a);
        const pb = project(b);
        segments.push({
          pa,
          pb,
          depth: (pa.depth + pb.depth) / 2,
          color,
        });
      }
    }
    segments.sort((a, b) => b.depth - a.depth);

    ctx.lineCap = "round";
    ctx.lineWidth = 1.8;
    for (const seg of segments) {
      ctx.strokeStyle = seg.color;
      ctx.beginPath();
      ctx.moveTo(seg.pa.sx, seg.pa.sy);
      ctx.lineTo(seg.pb.sx, seg.pb.sy);
      ctx.stroke();
    }

    // Depth-sorted points
    const projPoints = [];
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (!isFiniteCoord(pt)) continue;
      projPoints.push({ ...project(pt), idx: i });
    }
    projPoints.sort((a, b) => b.depth - a.depth);

    for (const p of projPoints) {
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = p.idx === 0 ? "#c94a1a" : "#0b5f8f";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
  }

  function redraw() {
    if (destroyed || suspended || !ctx) return;
    const { width, height } = syncCanvasSize();
    if (width <= 0 || height <= 0) return;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    if (!currentFrame) {
      ctx.fillStyle = "#5b778a";
      ctx.font = "13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No active frame. Click Run to compute.", width / 2, height / 2);
      ctx.textAlign = "left";
      return;
    }

    const points = Array.isArray(currentFrame.points) ? currentFrame.points : [];
    const lines = Array.isArray(currentFrame.lines) ? currentFrame.lines : [];
    const bounds = computeBounds(points, lines, currentIs3D);

    if (bounds.empty) {
      ctx.fillStyle = "#5b778a";
      ctx.font = "13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("This step has telemetry in the table below.", width / 2, height / 2);
      ctx.textAlign = "left";
      return;
    }

    if (currentIs3D) {
      draw3D(width, height, points, lines, bounds);
    } else {
      draw2D(width, height, points, lines, bounds);
    }
  }

  function renderFrame(frame) {
    if (destroyed) return;
    currentFrame = frame ?? null;

    if (!currentFrame) {
      currentIs3D = false;
      if (frameTitleEl) frameTitleEl.textContent = "Ready";
      if (frameDetailEl) frameDetailEl.textContent = "Select a simulation and click Run.";
      if (viewModeEl) viewModeEl.textContent = "2D View";
      renderTable([]);
      redraw();
      return;
    }

    const points = Array.isArray(currentFrame.points) ? currentFrame.points : [];
    const lines = Array.isArray(currentFrame.lines) ? currentFrame.lines : [];
    currentIs3D = detect3D(points, lines);

    if (frameTitleEl) frameTitleEl.textContent = String(currentFrame.title ?? "Frame");
    if (frameDetailEl) frameDetailEl.textContent = String(currentFrame.detail ?? "");
    if (viewModeEl) {
      viewModeEl.textContent = currentIs3D ? "3D Orbit (drag to rotate)" : "2D Pan/Zoom";
    }
    renderTable(currentFrame.table);
    redraw();
  }

  function resetView() {
    camera.zoom = 1;
    camera.panX = 0;
    camera.panY = 0;
    camera.yaw = -0.65;
    camera.pitch = 0.45;
    redraw();
  }

  function zoomBy(factor) {
    camera.zoom = Math.max(0.2, Math.min(20, camera.zoom * factor));
    redraw();
  }

  function setSuspended(nextSuspended) {
    suspended = Boolean(nextSuspended);
    if (!suspended) redraw();
  }

  if (canvas) {
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (destroyed) return;
        dragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      },
      { signal },
    );

    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (!dragging || destroyed) return;
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        if (currentIs3D && !e.shiftKey) {
          camera.yaw += dx * 0.01;
          camera.pitch = Math.max(-1.45, Math.min(1.45, camera.pitch + dy * 0.01));
        } else {
          camera.panX += dx;
          camera.panY += dy;
        }
        redraw();
      },
      { signal },
    );

    const stopDrag = () => {
      dragging = false;
    };
    canvas.addEventListener("pointerup", stopDrag, { signal });
    canvas.addEventListener("pointercancel", stopDrag, { signal });

    canvas.addEventListener(
      "wheel",
      (e) => {
        if (destroyed) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        zoomBy(factor);
      },
      { passive: false, signal },
    );
  }

  resetViewBtn?.addEventListener("click", resetView, { signal });
  zoomInBtn?.addEventListener("click", () => zoomBy(1.25), { signal });
  zoomOutBtn?.addEventListener("click", () => zoomBy(0.8), { signal });

  if (typeof ResizeObserver !== "undefined" && canvas) {
    resizeObserver = new ResizeObserver(() => {
      if (!suspended && !destroyed) redraw();
    });
    resizeObserver.observe(canvas);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    ac.abort();
    resizeObserver?.disconnect();
    resizeObserver = null;
    currentFrame = null;
  }

  return {
    renderFrame,
    resetView,
    zoomBy,
    setSuspended,
    redraw,
    destroy,
  };
}
