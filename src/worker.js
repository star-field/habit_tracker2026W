import { renderHeatmapSVG, renderHeatmapCSV, slugify, buildCalendarDates } from "./svg.js";

const KV_KEY = "habit_board_v1";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function defaultState() {
  return {
    project: "",
    dates: {},
    updatedAt: null,
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return defaultState();
  const project = typeof raw.project === "string" ? raw.project.slice(0, 64) : "";
  const dates = {};
  if (raw.dates && typeof raw.dates === "object") {
    for (const [k, v] of Object.entries(raw.dates)) {
      if (DATE_RE.test(k) && Boolean(v)) {
        dates[k] = true;
      }
    }
  }
  const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
  return { project, dates, updatedAt };
}

async function readState(env) {
  const raw = await env.HABIT_KV.get(KV_KEY, "json");
  return normalizeState(raw);
}

async function writeState(env, state) {
  const next = normalizeState({
    ...state,
    updatedAt: new Date().toISOString(),
  });
  await env.HABIT_KV.put(KV_KEY, JSON.stringify(next));
  return next;
}

function parseTzOffset(url) {
  const raw = url.searchParams.get("tz");
  if (raw === null) return 540; // default Asia/Tokyo (+09:00)
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < -720 || parsed > 840) return 540;
  return parsed;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Dynamic SVG endpoint
    if (pathname === "/heatmap.svg" || pathname === "/api/heatmap.svg") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const state = await readState(env);
      const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
      const tzOffsetMinutes = parseTzOffset(url);
      const svg = renderHeatmapSVG(state, { theme, tzOffsetMinutes });
      const { todayKey } = buildCalendarDates(tzOffsetMinutes);
      const headers = {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Access-Control-Allow-Origin": "*",
      };
      if (url.searchParams.get("download") === "1") {
        const filename = `${slugify(state.project)}-${todayKey}.svg`;
        headers["Content-Disposition"] = `attachment; filename="${filename}"`;
      }
      return new Response(request.method === "HEAD" ? null : svg, { status: 200, headers });
    }

    // 2. CSV export endpoint
    if (pathname === "/export.csv" || pathname === "/api/export.csv") {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const state = await readState(env);
      const tzOffsetMinutes = parseTzOffset(url);
      const { csv, filename } = renderHeatmapCSV(state, { tzOffsetMinutes });
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // 3. State read API
    if (pathname === "/api/state") {
      if (request.method === "GET") {
        const state = await readState(env);
        return jsonResponse(state);
      }
      return new Response("Method Not Allowed", { status: 405 });
    }

    // 4. Toggle single cell API
    if (pathname === "/api/toggle") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON" }, 400);
      }
      const date = typeof body?.date === "string" ? body.date : "";
      if (!DATE_RE.test(date)) {
        return jsonResponse({ error: "Invalid date format" }, 400);
      }

      const state = await readState(env);
      const nextDone =
        typeof body.done === "boolean" ? body.done : !Boolean(state.dates[date]);

      if (nextDone) {
        state.dates[date] = true;
      } else {
        delete state.dates[date];
      }

      const saved = await writeState(env, state);
      return jsonResponse({ date, done: nextDone, updatedAt: saved.updatedAt });
    }

    // 5. Update project name API
    if (pathname === "/api/project") {
      if (request.method !== "PUT" && request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON" }, 400);
      }
      const project = typeof body?.project === "string" ? body.project.slice(0, 64) : "";
      const state = await readState(env);
      state.project = project;
      const saved = await writeState(env, state);
      return jsonResponse({ project: saved.project, updatedAt: saved.updatedAt });
    }

    // 6. Static assets fallback
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
