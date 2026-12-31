// Lightweight, zero-dependency 2D SVG chart renderer compatible with Christopia's
// Function Plotter (2D) and Big-O Playground layouts, Win98/glass-blue styling,
// high-contrast/dark tokens, and semantic SVG class structure (.plot-container,
// .scatterlayer, path.js-line, .point, .legendtext).

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_COLORS = [
  "#000080",
  "#008000",
  "#800000",
  "#008080",
  "#800080",
  "#808000",
  "#ff0000",
  "#0000ff",
];

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function niceStep(span, targetTicks = 6) {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / Math.max(2, targetTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const step = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  return step * pow;
}

function linearTicks(min, max, targetTicks = 6) {
  const step = niceStep(max - min, targetTicks);
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-6 && ticks.length < 32; v += step) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : v;
    ticks.push(clean);
  }
  return ticks;
}

function logTicks(minVal, maxVal) {
  const loExp = Math.floor(Math.log10(Math.max(minVal, 1e-12)));
  const hiExp = Math.ceil(Math.log10(Math.max(maxVal, minVal * 10)));
  const span = Math.max(1, hiExp - loExp);
  const stride = Math.max(1, Math.ceil(span / 8));
  const ticks = [];
  for (let e = loExp; e <= hiExp; e += stride) {
    ticks.push(Math.pow(10, e));
  }
  return ticks;
}

function formatTick(v, isLog = false) {
  if (isLog) {
    const e = Math.round(Math.log10(v));
    if (e >= -2 && e <= 4) return String(Number(v.toPrecision(2)));
    return `10^${e}`;
  }
  const abs = Math.abs(v);
  if (abs === 0) return "0";
  if (abs >= 1e5 || abs < 1e-3) return v.toExponential(1);
  return String(Number(v.toPrecision(4)));
}

function computeDomain(traces, axisKey, axisLayout, isLog) {
  if (
    Array.isArray(axisLayout?.range) &&
    axisLayout.range.length === 2 &&
    Number.isFinite(axisLayout.range[0]) &&
    Number.isFinite(axisLayout.range[1]) &&
    axisLayout.range[0] < axisLayout.range[1]
  ) {
    return [axisLayout.range[0], axisLayout.range[1]];
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const tr of traces) {
    const arr = tr[axisKey];
    if (!Array.isArray(arr)) continue;
    for (const v of arr) {
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      if (isLog && v <= 0) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return isLog ? [1, 100] : [0, 10];
  }
  if (axisLayout?.rangemode === "tozero" && !isLog) {
    lo = Math.min(0, lo);
  }
  if (lo === hi) {
    return isLog ? [lo / 10, hi * 10] : [lo - 1, hi + 1];
  }
  if (isLog) {
    return [Math.pow(10, Math.floor(Math.log10(lo))), Math.pow(10, Math.ceil(Math.log10(hi)))];
  }
  const pad = (hi - lo) * 0.04;
  return [axisLayout?.rangemode === "tozero" && lo === 0 ? 0 : lo - pad, hi + pad];
}

/**
 * Render a 2D line/marker chart into `target` (element or element id).
 * Stores `target.data = traces` and `target.__chart2dState` for fast resize redraws.
 * @param {string|HTMLElement} target
 * @param {Array<object>} traces
 * @param {object} [layout]
 */
export function renderChart2D(target, traces = [], layout = {}, sizeHint = null) {
  const el = typeof target === "string" ? document.getElementById(target) : target;
  if (!el) return;

  el.data = traces;
  el.__chart2dState = { traces, layout };
  if (sizeHint && sizeHint.width > 0 && sizeHint.height > 0) {
    el.__chart2dSize = { width: sizeHint.width, height: sizeHint.height };
  }

  const rawW =
    sizeHint?.width ??
    el.__chart2dSize?.width ??
    layout.width ??
    Number(el.getAttribute?.("width") || 0);
  const rawH =
    sizeHint?.height ??
    el.__chart2dSize?.height ??
    layout.height ??
    Number(el.getAttribute?.("height") || 0);
  const width = Math.max(260, Math.round(rawW || 560));
  const height = Math.max(220, Math.round(rawH || 380));

  const paperBg = layout.paper_bgcolor || "#ffffff";
  const plotBg = layout.plot_bgcolor || paperBg;
  const fontColor = layout.font?.color || "#000000";
  const fontFamily = layout.font?.family || "system-ui, sans-serif";
  const colorway =
    Array.isArray(layout.colorway) && layout.colorway.length ? layout.colorway : DEFAULT_COLORS;

  const showLegend = layout.showlegend !== false && traces.length > 0;
  const legendRows = showLegend ? Math.max(1, Math.ceil(traces.length / Math.max(2, Math.floor((width - 40) / 140)))) : 0;
  const legendHeight = showLegend ? legendRows * 18 + 12 : 0;

  const ml = Math.max(46, layout.margin?.l ?? 52);
  const mr = Math.max(16, layout.margin?.r ?? 18);
  const mt = Math.max(14, layout.margin?.t ?? 16);
  const mb = Math.max(38, layout.margin?.b ?? 42) + legendHeight;

  const plotW = Math.max(60, width - ml - mr);
  const plotH = Math.max(60, height - mt - mb);

  const xLayout = layout.xaxis || {};
  const yLayout = layout.yaxis || {};
  const yLog = yLayout.type === "log";

  const [xMin, xMax] = computeDomain(traces, "x", xLayout, false);
  const [yMin, yMax] = computeDomain(traces, "y", yLayout, yLog);
  const logMin = yLog ? Math.log10(Math.max(yMin, 1e-12)) : 0;
  const logMax = yLog ? Math.log10(Math.max(yMax, yMin * 10)) : 1;

  const mapX = (x) => ml + ((x - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y) => {
    if (yLog) {
      const ly = Math.log10(y);
      return mt + plotH - ((ly - logMin) / (logMax - logMin)) * plotH;
    }
    return mt + plotH - ((y - yMin) / (yMax - yMin)) * plotH;
  };

  const container = document.createElement("div");
  container.className = "plot-container";
  container.style.position = "relative";
  container.style.width = "100%";
  container.style.height = "100%";

  const svg = svgEl("svg", {
    class: "main-svg",
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": `${xLayout.title?.text || "x"} vs ${yLayout.title?.text || "y"} chart`,
    style: `display:block;width:100%;height:100%;background:${paperBg};font-family:${fontFamily};user-select:none;`,
  });

  const clipId = `c2d-clip-${el.id || "plot"}-${Math.random().toString(36).slice(2, 7)}`;
  const defs = svgEl("defs");
  const clip = svgEl("clipPath", { id: clipId });
  clip.append(svgEl("rect", { x: ml, y: mt, width: plotW, height: plotH }));
  defs.append(clip);
  svg.append(defs);

  // Plot area background
  svg.append(svgEl("rect", { x: ml, y: mt, width: plotW, height: plotH, fill: plotBg }));

  const xGridColor = xLayout.gridcolor || "#dfdfdf";
  const yGridColor = yLayout.gridcolor || "#dfdfdf";
  const zeroColor = xLayout.zerolinecolor || yLayout.zerolinecolor || fontColor;

  // Grid & tick labels
  const gridGroup = svgEl("g", { class: "gridlayer" });
  const axisGroup = svgEl("g", { class: "axislayer", fill: fontColor, "font-size": "11" });

  const xTicks = linearTicks(xMin, xMax, Math.min(8, Math.max(4, Math.floor(plotW / 75))));
  for (const tv of xTicks) {
    const px = mapX(tv);
    if (px < ml - 1 || px > ml + plotW + 1) continue;
    gridGroup.append(
      svgEl("line", {
        x1: px.toFixed(1),
        y1: mt,
        x2: px.toFixed(1),
        y2: mt + plotH,
        stroke: tv === 0 ? zeroColor : xGridColor,
        "stroke-width": tv === 0 ? 1.25 : 1,
      }),
    );
    axisGroup.append(
      svgEl(
        "text",
        {
          x: px.toFixed(1),
          y: mt + plotH + 15,
          "text-anchor": "middle",
        },
        formatTick(tv, false),
      ),
    );
  }

  const yTicks = yLog
    ? logTicks(yMin, yMax)
    : linearTicks(yMin, yMax, Math.min(7, Math.max(4, Math.floor(plotH / 45))));
  for (const tv of yTicks) {
    const py = mapY(tv);
    if (py < mt - 1 || py > mt + plotH + 1) continue;
    gridGroup.append(
      svgEl("line", {
        x1: ml,
        y1: py.toFixed(1),
        x2: ml + plotW,
        y2: py.toFixed(1),
        stroke: !yLog && tv === 0 ? zeroColor : yGridColor,
        "stroke-width": !yLog && tv === 0 ? 1.25 : 1,
      }),
    );
    axisGroup.append(
      svgEl(
        "text",
        {
          x: ml - 6,
          y: (py + 4).toFixed(1),
          "text-anchor": "end",
        },
        formatTick(tv, yLog),
      ),
    );
  }

  // Border box around plot area
  gridGroup.append(
    svgEl("rect", {
      x: ml,
      y: mt,
      width: plotW,
      height: plotH,
      fill: "none",
      stroke: xGridColor,
      "stroke-width": 1,
    }),
  );

  // Axis titles
  if (xLayout.title?.text) {
    axisGroup.append(
      svgEl(
        "text",
        {
          x: (ml + plotW / 2).toFixed(1),
          y: mt + plotH + 32,
          "text-anchor": "middle",
          "font-size": "12",
        },
        xLayout.title.text,
      ),
    );
  }
  if (yLayout.title?.text) {
    const ty = mt + plotH / 2;
    axisGroup.append(
      svgEl(
        "text",
        {
          x: 14,
          y: ty.toFixed(1),
          "text-anchor": "middle",
          "font-size": "12",
          transform: `rotate(-90 14 ${ty.toFixed(1)})`,
        },
        yLayout.title.text,
      ),
    );
  }

  svg.append(gridGroup, axisGroup);

  // Traces
  const scatterLayer = svgEl("g", { class: "scatterlayer", "clip-path": `url(#${clipId})` });
  const legendItems = [];

  traces.forEach((tr, idx) => {
    const color = tr.line?.color || tr.marker?.color || colorway[idx % colorway.length];
    const mode = tr.mode || "lines";
    const xs = tr.x || [];
    const ys = tr.y || [];
    const traceGroup = svgEl("g", { class: "trace scatter" });

    if (mode.includes("lines")) {
      const parts = [];
      let penDown = false;
      for (let i = 0; i < xs.length; i++) {
        const xv = xs[i];
        const yv = ys[i];
        if (
          typeof xv !== "number" ||
          typeof yv !== "number" ||
          !Number.isFinite(xv) ||
          !Number.isFinite(yv) ||
          (yLog && yv <= 0)
        ) {
          penDown = false;
          continue;
        }
        const px = mapX(xv);
        const py = mapY(yv);
        if (!Number.isFinite(px) || !Number.isFinite(py)) {
          penDown = false;
          continue;
        }
        // Clamp extreme off-canvas y values to prevent huge SVG coordinates
        const cy = Math.max(mt - plotH * 2, Math.min(mt + plotH * 3, py));
        parts.push(`${penDown ? "L" : "M"}${px.toFixed(1)},${cy.toFixed(1)}`);
        penDown = true;
      }
      if (parts.length) {
        traceGroup.append(
          svgEl("path", {
            class: "js-line",
            d: parts.join(""),
            fill: "none",
            stroke: color,
            "stroke-width": tr.line?.width ?? 2.2,
            "stroke-linejoin": "round",
            "stroke-linecap": "round",
          }),
        );
      }
    }

    if (mode.includes("markers")) {
      const r = Math.max(3, Math.min(7, (tr.marker?.size ?? 8) / 2));
      for (let i = 0; i < xs.length; i++) {
        const xv = xs[i];
        const yv = ys[i];
        if (
          typeof xv !== "number" ||
          typeof yv !== "number" ||
          !Number.isFinite(xv) ||
          !Number.isFinite(yv) ||
          (yLog && yv <= 0)
        ) {
          continue;
        }
        const px = mapX(xv);
        const py = mapY(yv);
        traceGroup.append(
          svgEl("circle", {
            class: "point",
            cx: px.toFixed(1),
            cy: py.toFixed(1),
            r,
            fill: color,
            stroke: paperBg,
            "stroke-width": 1,
          }),
        );
      }
    }

    scatterLayer.append(traceGroup);
    if (tr.name) legendItems.push({ name: String(tr.name), color, isMarker: mode === "markers" });
  });

  svg.append(scatterLayer);

  // Legend
  if (showLegend && legendItems.length) {
    const legendGroup = svgEl("g", { class: "legend", "font-size": "11", fill: fontColor });
    const cols = Math.max(2, Math.floor(plotW / 135));
    const colW = plotW / Math.min(cols, legendItems.length);
    const baseY = mt + plotH + 48;
    legendItems.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const lx = ml + col * colW;
      const ly = baseY + row * 18;
      if (item.isMarker) {
        legendGroup.append(svgEl("circle", { cx: lx + 7, cy: ly - 4, r: 4, fill: item.color }));
      } else {
        legendGroup.append(
          svgEl("line", {
            x1: lx,
            y1: ly - 4,
            x2: lx + 16,
            y2: ly - 4,
            stroke: item.color,
            "stroke-width": 2.5,
          }),
        );
      }
      legendGroup.append(
        svgEl(
          "text",
          {
            class: "legendtext",
            x: lx + 21,
            y: ly,
          },
          item.name,
        ),
      );
    });
    svg.append(legendGroup);
  }

  // Lightweight hover coordinate readout
  const readout = document.createElement("div");
  readout.className = "chart2d-readout";
  Object.assign(readout.style, {
    position: "absolute",
    top: `${mt + 4}px`,
    right: `${mr + 4}px`,
    padding: "2px 6px",
    fontSize: "11px",
    fontFamily: fontFamily,
    background: paperBg,
    color: fontColor,
    border: `1px solid ${xGridColor}`,
    pointerEvents: "none",
    display: "none",
  });

  svg.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const sx = ((ev.clientX - box.left) / box.width) * width;
    const sy = ((ev.clientY - box.top) / box.height) * height;
    if (sx < ml || sx > ml + plotW || sy < mt || sy > mt + plotH) {
      readout.style.display = "none";
      return;
    }
    const xv = xMin + ((sx - ml) / plotW) * (xMax - xMin);
    const yv = yLog
      ? Math.pow(10, logMin + ((mt + plotH - sy) / plotH) * (logMax - logMin))
      : yMin + ((mt + plotH - sy) / plotH) * (yMax - yMin);
    readout.textContent = `x: ${formatTick(xv)}, y: ${formatTick(yv, yLog)}`;
    readout.style.display = "block";
  });
  svg.addEventListener("pointerleave", () => {
    readout.style.display = "none";
  });

  container.append(svg, readout);
  el.replaceChildren(container);
}

/** Re-render a 2D chart after container resize. */
export function resizeChart2D(el, sizeHint = null) {
  if (!el?.__chart2dState) return;
  let nextSize = sizeHint;
  if (!nextSize || !(nextSize.width > 0 && nextSize.height > 0)) {
    const rect = el.getBoundingClientRect?.();
    const w = Math.round(rect?.width || el.clientWidth || 0);
    const h = Math.round(rect?.height || el.clientHeight || 0);
    if (w > 0 && h > 0) nextSize = { width: w, height: h };
  }
  renderChart2D(el, el.__chart2dState.traces, el.__chart2dState.layout, nextSize);
}
