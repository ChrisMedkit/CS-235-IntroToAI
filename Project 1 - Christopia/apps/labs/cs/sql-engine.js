import { roundNum, makeFrame, errorFrames, validateInputString } from "./helpers.js";

function parseSqlInput(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("--"));

  const tables = new Map();
  let curTable = null;
  let inQuery = false;
  const queryLines = [];

  for (const line of lines) {
    if (/^QUERY\s*:$/i.test(line)) {
      inQuery = true;
      curTable = null;
      continue;
    }
    if (inQuery) {
      queryLines.push(line);
      continue;
    }
    const tblMatch = line.match(/^TABLE\s+([a-z_][a-z0-9_]*)\s*\(([^)]+)\)$/i);
    if (tblMatch) {
      const name = tblMatch[1].toLowerCase();
      const cols = tblMatch[2].split(",").map((c) => c.trim().toLowerCase());
      curTable = { name, cols, rows: [] };
      tables.set(name, curTable);
      continue;
    }
    if (curTable) {
      const vals = line.split(",").map((v) => {
        const s = v.trim();
        if (s !== "" && !Number.isNaN(Number(s))) return Number(s);
        return s;
      });
      if (vals.length !== curTable.cols.length) {
        return { error: `Row '${line}' in table '${curTable.name}' has ${vals.length} values, expected ${curTable.cols.length}.` };
      }
      const rowObj = {};
      curTable.cols.forEach((c, idx) => {
        rowObj[c] = vals[idx];
        rowObj[`${curTable.name}.${c}`] = vals[idx];
      });
      curTable.rows.push(rowObj);
    } else {
      return { error: `Expected TABLE or QUERY:, got '${line}'.` };
    }
  }

  if (tables.size === 0) return { error: "No TABLE definitions found." };
  const sql = queryLines.join(" ").replace(/;+$/, "").trim();
  if (!sql) return { error: "Missing SQL SELECT query after QUERY:." };

  return { tables, sql };
}

function parseSqlSelect(sql) {
  const m = sql.match(
    /^SELECT\s+(.+?)\s+FROM\s+([a-z_][a-z0-9_]*)(?:\s+(?:INNER\s+)?JOIN\s+([a-z_][a-z0-9_]*)\s+ON\s+([^\s]+)\s*=\s*([^\s]+))?(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+([a-z0-9_.,\s]+?))?(?:\s+ORDER\s+BY\s+([a-z0-9_.]+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i,
  );
  if (!m) return { error: `Unsupported or malformed SQL query: '${sql}'.` };
  return {
    selectRaw: m[1].trim(),
    fromTable: m[2].toLowerCase(),
    joinTable: m[3] ? m[3].toLowerCase() : null,
    joinLeft: m[4] ? m[4].toLowerCase() : null,
    joinRight: m[5] ? m[5].toLowerCase() : null,
    whereRaw: m[6] ? m[6].trim() : null,
    groupByRaw: m[7] ? m[7].split(",").map((s) => s.trim().toLowerCase()) : null,
    orderCol: m[8] ? m[8].toLowerCase() : null,
    orderDir: (m[9] || "ASC").toUpperCase(),
    limit: m[10] ? Number(m[10]) : null,
  };
}

function evalWhereExpr(row, whereRaw) {
  const orParts = whereRaw.split(/\s+OR\s+/i);
  return orParts.some((orPart) => {
    const andParts = orPart.split(/\s+AND\s+/i);
    return andParts.every((cond) => {
      const m = cond.trim().match(/^([a-z0-9_.]+)\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/i);
      if (!m) throw new Error(`Invalid WHERE condition '${cond}'.`);
      const col = m[1].toLowerCase();
      const op = m[2];
      let rhs = m[3].trim();
      if ((rhs.startsWith("'") && rhs.endsWith("'")) || (rhs.startsWith('"') && rhs.endsWith('"'))) {
        rhs = rhs.slice(1, -1);
      } else if (!Number.isNaN(Number(rhs))) {
        rhs = Number(rhs);
      }
      const lhs = row[col];
      if (lhs === undefined) throw new Error(`Unknown column '${col}' in WHERE.`);
      if (op === "=") return lhs === rhs;
      if (op === "!=" || op === "<>") return lhs !== rhs;
      if (op === "<") return lhs < rhs;
      if (op === "<=") return lhs <= rhs;
      if (op === ">") return lhs > rhs;
      if (op === ">=") return lhs >= rhs;
      return false;
    });
  });
}

function rowsToTable(cols, rows) {
  return [cols, ...rows.slice(0, 20).map((r) => cols.map((c) => String(r[c] ?? "")))];
}

function runSqlEngine(input) {
  const parsed = parseSqlInput(input);
  if (parsed.error) return errorFrames("SQL Parse Error", parsed.error);

  const q = parseSqlSelect(parsed.sql);
  if (q.error) return errorFrames("SQL Syntax Error", q.error);

  const fromTbl = parsed.tables.get(q.fromTable);
  if (!fromTbl) return errorFrames("SQL Error", `Unknown table '${q.fromTable}'.`);

  const frames = [];
  const counts = [];
  const addFunnel = (stageIdx, name, detail, cols, rows) => {
    counts.push([stageIdx, rows.length]);
    frames.push(
      makeFrame({
        title: name,
        detail,
        points: counts.slice(),
        lines: counts.length >= 2 ? [counts.slice()] : [],
        table: rowsToTable(cols, rows),
      }),
    );
  };

  let currentRows = fromTbl.rows.map((r) => ({ ...r }));
  let currentCols = fromTbl.cols.map((c) => `${fromTbl.name}.${c}`);
  addFunnel(0, "Stage 1: Table Scan", `Scanned ${currentRows.length} rows from '${fromTbl.name}'.`, currentCols, currentRows);

  if (q.joinTable) {
    const joinTbl = parsed.tables.get(q.joinTable);
    if (!joinTbl) return [...frames, ...errorFrames("SQL Error", `Unknown JOIN table '${q.joinTable}'.`)];
    const joined = [];
    for (const lr of currentRows) {
      for (const rr of joinTbl.rows) {
        const merged = { ...lr, ...rr };
        if (merged[q.joinLeft] !== undefined && merged[q.joinLeft] === merged[q.joinRight]) {
          joined.push(merged);
        }
      }
    }
    currentRows = joined;
    currentCols = [...currentCols, ...joinTbl.cols.map((c) => `${joinTbl.name}.${c}`)];
    addFunnel(1, "Stage 2: Inner Join", `Joined with '${joinTbl.name}' -> ${currentRows.length} rows.`, currentCols, currentRows);
  }

  if (q.whereRaw) {
    try {
      currentRows = currentRows.filter((r) => evalWhereExpr(r, q.whereRaw));
    } catch (e) {
      return [...frames, ...errorFrames("SQL WHERE Error", e.message)];
    }
    addFunnel(frames.length, "Stage 3: Filter (WHERE)", `Filtered by '${q.whereRaw}' -> ${currentRows.length} rows.`, currentCols, currentRows);
  }

  const selectItems = q.selectRaw.split(",").map((s) => s.trim());
  const hasAgg = selectItems.some((item) => /^(COUNT|SUM|AVG|MIN|MAX)\(/i.test(item));

  let resultCols = [];
  let resultRows = [];

  if (q.groupByRaw || hasAgg) {
    const groups = new Map();
    for (const row of currentRows) {
      const key = q.groupByRaw ? q.groupByRaw.map((c) => String(row[c] ?? "")).join("|") : "__ALL__";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }

    for (const item of selectItems) {
      const aliasM = item.match(/^(.+?)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
      const expr = (aliasM ? aliasM[1] : item).trim();
      const label = (aliasM ? aliasM[2] : expr).toLowerCase();
      resultCols.push(label);
    }

    for (const groupRows of groups.values()) {
      const out = {};
      for (const item of selectItems) {
        const aliasM = item.match(/^(.+?)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
        const expr = (aliasM ? aliasM[1] : item).trim();
        const label = (aliasM ? aliasM[2] : expr).toLowerCase();
        const aggM = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\(([^)]+)\)$/i);
        if (aggM) {
          const fn = aggM[1].toUpperCase();
          const arg = aggM[2].trim().toLowerCase();
          if (fn === "COUNT") {
            out[label] = groupRows.length;
          } else {
            const nums = groupRows.map((r) => Number(r[arg])).filter((n) => Number.isFinite(n));
            if (fn === "SUM") out[label] = roundNum(nums.reduce((a, b) => a + b, 0));
            else if (fn === "AVG") out[label] = nums.length ? roundNum(nums.reduce((a, b) => a + b, 0) / nums.length, 2) : 0;
            else if (fn === "MIN") out[label] = nums.length ? Math.min(...nums) : 0;
            else if (fn === "MAX") out[label] = nums.length ? Math.max(...nums) : 0;
          }
        } else {
          out[label] = groupRows[0][expr.toLowerCase()];
        }
      }
      resultRows.push(out);
    }
    addFunnel(frames.length, "Stage 4: Group & Aggregate", `Produced ${resultRows.length} grouped row(s).`, resultCols, resultRows);
  } else {
    if (selectItems.length === 1 && selectItems[0] === "*") {
      resultCols = currentCols;
      resultRows = currentRows;
    } else {
      for (const item of selectItems) {
        const aliasM = item.match(/^([a-z0-9_.]+)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
        const col = (aliasM ? aliasM[1] : item).toLowerCase();
        const label = (aliasM ? aliasM[2] : col).toLowerCase();
        resultCols.push(label);
        for (const r of currentRows) {
          if (r[col] === undefined) {
            return [...frames, ...errorFrames("SQL Error", `Unknown column '${col}' in SELECT.`)];
          }
        }
      }
      resultRows = currentRows.map((r) => {
        const out = {};
        for (const item of selectItems) {
          const aliasM = item.match(/^([a-z0-9_.]+)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
          const col = (aliasM ? aliasM[1] : item).toLowerCase();
          const label = (aliasM ? aliasM[2] : col).toLowerCase();
          out[label] = r[col];
        }
        return out;
      });
    }
  }

  if (q.orderCol) {
    const dir = q.orderDir === "DESC" ? -1 : 1;
    resultRows.sort((a, b) => {
      const av = a[q.orderCol];
      const bv = b[q.orderCol];
      if (av === bv) return 0;
      return av < bv ? -dir : dir;
    });
  }
  if (q.limit !== null) {
    resultRows = resultRows.slice(0, q.limit);
  }

  addFunnel(
    frames.length,
    "Final Result (Project / Sort / Limit)",
    `Returned ${resultRows.length} row(s).`,
    resultCols,
    resultRows,
  );

  return frames;
}

export function run(input) {
  return runSqlEngine(input);
}
