export const WEEKS = 52;
export const DAYS = 7;

export const PALETTES = {
  light: {
    bg: "#EAE3E5",
    surface: "#F3EEF0",
    border: "#D5C8CC",
    ink: "#1B1958",
    muted: "#7C6E79",
    ribbon: "#FA1F17",
    todayRing: "#1F1D95",
    cellOff: "#DFD5D8",
    cellOn: "#24BBE0",
  },
  dark: {
    bg: "#12113B",
    surface: "#18164D",
    border: "#2B2970",
    ink: "#ECE2E5",
    muted: "#938EB8",
    ribbon: "#FA1F17",
    todayRing: "#ECE2E5",
    cellOff: "#232163",
    cellOn: "#47DBFF",
  },
};

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function formatDateKeyFromUTC(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysUTC(date, offset) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset));
}

/**
 * Build 52x7 Monday-start calendar aligned to the user's timezone offset in minutes
 * (default +540 = Asia/Tokyo JST).
 */
export function buildCalendarDates(tzOffsetMinutes = 540, nowMs = Date.now()) {
  const shifted = new Date(nowMs + tzOffsetMinutes * 60 * 1000);
  const today = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const todayKey = formatDateKeyFromUTC(today);

  // Monday = 0 ... Sunday = 6
  const weekdayIndex = (today.getUTCDay() + 6) % 7;
  const thisMonday = addDaysUTC(today, -weekdayIndex);
  const startMonday = addDaysUTC(thisMonday, -(WEEKS - 1) * DAYS);

  const dates = [];
  for (let col = 0; col < WEEKS; col++) {
    for (let row = 0; row < DAYS; row++) {
      const d = addDaysUTC(startMonday, col * DAYS + row);
      const key = formatDateKeyFromUTC(d);
      dates.push({
        date: d,
        key,
        col,
        row,
        isToday: key === todayKey,
        isFuture: d.getTime() > today.getTime(),
      });
    }
  }
  return { dates, todayKey };
}

export function computeMonthLabels(dates) {
  const labels = [];
  let lastCol = -99;

  for (let col = 0; col < WEEKS; col++) {
    const firstOfCol = dates[col * DAYS].date;
    let targetMonth = null;

    if (col === 0) {
      targetMonth = firstOfCol.getUTCMonth();
    } else {
      for (let row = 0; row < DAYS; row++) {
        const d = dates[col * DAYS + row].date;
        if (d.getUTCDate() === 1) {
          targetMonth = d.getUTCMonth();
          break;
        }
      }
    }

    if (targetMonth !== null && col - lastCol >= 3) {
      labels.push({ col, text: MONTH_NAMES[targetMonth] });
      lastCol = col;
    }
  }
  return labels;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeCsvField(val) {
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function slugify(text) {
  const cleaned = (text || "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "habit-heatmap";
}

export function renderHeatmapSVG(state, { theme = "light", tzOffsetMinutes = 540, nowMs = Date.now() } = {}) {
  const palette = theme === "dark" ? PALETTES.dark : PALETTES.light;
  const { dates } = buildCalendarDates(tzOffsetMinutes, nowMs);
  const monthLabels = computeMonthLabels(dates);
  const doneMap = state && state.dates && typeof state.dates === "object" ? state.dates : {};

  const cellSize = 12;
  const gap = 3;
  const step = cellSize + gap;

  const padX = 28;
  const padTop = 54;
  const padBottom = 26;
  const dayAxisW = 20;
  const monthAxisH = 18;

  const gridX = padX + dayAxisW;
  const gridY = padTop + monthAxisH;
  const gridW = WEEKS * cellSize + (WEEKS - 1) * gap;
  const gridH = DAYS * cellSize + (DAYS - 1) * gap;

  const width = gridX + gridW + padX;
  const height = gridY + gridH + padBottom;

  const title = (state && state.project ? state.project.trim() : "") || "Habit Log";
  const rangeText = `${dates[0].key} — ${dates[dates.length - 1].key}`;

  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">`
  );
  parts.push(
    `<defs><clipPath id="card-clip"><rect width="${width}" height="${height}" rx="10"/></clipPath></defs>`
  );
  parts.push(`<g clip-path="url(#card-clip)">`);
  parts.push(`<rect width="${width}" height="${height}" fill="${palette.surface}"/>`);
  parts.push(`<rect x="0" y="0" width="${width}" height="3" fill="${palette.ribbon}"/>`);
  parts.push(`</g>`);
  parts.push(
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="10" fill="none" stroke="${palette.border}" stroke-width="1"/>`
  );

  // Header
  parts.push(
    `<text x="${padX}" y="34" fill="${palette.ink}" font-family="Space Grotesk, -apple-system, BlinkMacSystemFont, sans-serif" font-size="17" font-weight="600" letter-spacing="-0.3">${escapeXml(title)}</text>`
  );
  parts.push(
    `<text x="${width - padX}" y="34" text-anchor="end" fill="${palette.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">${escapeXml(rangeText)}</text>`
  );

  // Month labels
  for (const item of monthLabels) {
    const mx = gridX + item.col * step;
    parts.push(
      `<text x="${mx}" y="${gridY - 6}" fill="${palette.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5">${escapeXml(item.text)}</text>`
    );
  }

  // Weekday labels
  const dayMarks = [
    { row: 0, label: "M" },
    { row: 2, label: "W" },
    { row: 4, label: "F" },
    { row: 6, label: "S" },
  ];
  for (const dm of dayMarks) {
    const dy = gridY + dm.row * step + cellSize - 2;
    parts.push(
      `<text x="${gridX - 7}" y="${dy}" text-anchor="end" fill="${palette.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9">${dm.label}</text>`
    );
  }

  // 52 x 7 square cells
  for (const item of dates) {
    const done = Boolean(doneMap[item.key]);
    const x = gridX + item.col * step;
    const y = gridY + item.row * step;
    const fill = done ? palette.cellOn : palette.cellOff;
    const opacityAttr = item.isFuture && !done ? ` fill-opacity="0.48"` : "";
    parts.push(
      `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}"${opacityAttr}><title>${escapeXml(item.key)}: ${done ? 1 : 0}</title></rect>`
    );
    if (item.isToday) {
      parts.push(
        `<rect x="${x - 1}" y="${y - 1}" width="${cellSize + 2}" height="${cellSize + 2}" rx="3" fill="none" stroke="${palette.todayRing}" stroke-width="1.2"/>`
      );
    }
  }

  parts.push("</svg>");
  return parts.join("\n");
}

export function renderHeatmapCSV(state, { tzOffsetMinutes = 540, nowMs = Date.now() } = {}) {
  const { dates, todayKey } = buildCalendarDates(tzOffsetMinutes, nowMs);
  const projectName = state && state.project ? state.project.trim() : "";
  const doneMap = state && state.dates && typeof state.dates === "object" ? state.dates : {};

  const lines = ["project,date,done"];
  for (const item of dates) {
    const done = doneMap[item.key] ? 1 : 0;
    lines.push(`${escapeCsvField(projectName)},${item.key},${done}`);
  }
  return {
    csv: "\uFEFF" + lines.join("\n") + "\n",
    filename: `${slugify(projectName)}-${todayKey}.csv`,
  };
}
