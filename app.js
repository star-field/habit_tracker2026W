(() => {
  "use strict";

  const WEEKS = 52;
  const DAYS = 7;
  const MAX_LEVEL = 4;

  const STORAGE_KEYS = {
    project: "habit_heatmap_project_v1",
    data: "habit_heatmap_data_v1",
    theme: "habit_heatmap_theme_v1",
  };

  const PALETTES = {
    light: {
      bg: "#EAE3E5",
      surface: "#F3EEF0",
      border: "#D5C8CC",
      ink: "#1B1958",
      muted: "#7C6E79",
      ribbon: "#FA1F17",
      todayRing: "#1F1D95",
      levels: ["#DFD5D8", "#D9B03C", "#199B50", "#FE6F2B", "#FA1F17"],
    },
    dark: {
      bg: "#12113B",
      surface: "#18164D",
      border: "#2B2970",
      ink: "#ECE2E5",
      muted: "#938EB8",
      ribbon: "#FA1F17",
      todayRing: "#ECE2E5",
      levels: ["#232163", "#E0B843", "#22B85E", "#FF7833", "#FF2B22"],
    },
  };

  const MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  // --- Date helpers (local timezone, zero UTC drift) ---
  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDays(date, offset) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  }

  function buildCalendarDates() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = formatDateKey(today);

    // Monday = 0 ... Sunday = 6
    const weekdayIndex = (today.getDay() + 6) % 7;
    const thisMonday = addDays(today, -weekdayIndex);
    const startMonday = addDays(thisMonday, -(WEEKS - 1) * DAYS);

    const dates = [];
    for (let col = 0; col < WEEKS; col++) {
      for (let row = 0; row < DAYS; row++) {
        const d = addDays(startMonday, col * DAYS + row);
        const key = formatDateKey(d);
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

  function computeMonthLabels(dates) {
    const labels = [];
    let lastCol = -99;

    for (let col = 0; col < WEEKS; col++) {
      const firstOfCol = dates[col * DAYS].date;
      let targetMonth = null;

      if (col === 0) {
        targetMonth = firstOfCol.getMonth();
      } else {
        for (let row = 0; row < DAYS; row++) {
          const d = dates[col * DAYS + row].date;
          if (d.getDate() === 1) {
            targetMonth = d.getMonth();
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

  // --- State ---
  function loadState() {
    let project = "";
    let entries = {};
    let theme = null;

    try {
      project = localStorage.getItem(STORAGE_KEYS.project) || "";
      const raw = localStorage.getItem(STORAGE_KEYS.data);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          entries = parsed;
        }
      }
      theme = localStorage.getItem(STORAGE_KEYS.theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }

    if (theme !== "light" && theme !== "dark") {
      theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }

    return { project, entries, theme };
  }

  function saveProject(name) {
    try {
      localStorage.setItem(STORAGE_KEYS.project, name);
    } catch {}
  }

  function saveEntries(entries) {
    try {
      localStorage.setItem(STORAGE_KEYS.data, JSON.stringify(entries));
    } catch {}
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {}
  }

  // --- DOM refs ---
  const projectInput = document.getElementById("project-name");
  const btnSvg = document.getElementById("btn-svg");
  const btnCsv = document.getElementById("btn-csv");
  const btnTheme = document.getElementById("btn-theme");
  const themeLabel = document.getElementById("theme-label");
  const metaThemeColor = document.getElementById("meta-theme-color");
  const monthsRow = document.getElementById("months-row");
  const cellsGrid = document.getElementById("cells-grid");
  const heatmapScroll = document.getElementById("heatmap-scroll");
  const dateReadout = document.getElementById("date-readout");

  const state = loadState();
  const { dates, todayKey } = buildCalendarDates();
  const monthLabels = computeMonthLabels(dates);

  function getLevel(dateKey) {
    const val = Number(state.entries[dateKey] || 0);
    if (!Number.isInteger(val) || val < 0) return 0;
    return Math.min(val, MAX_LEVEL);
  }

  function setLevel(dateKey, level) {
    if (level === 0) {
      delete state.entries[dateKey];
    } else {
      state.entries[dateKey] = level;
    }
    saveEntries(state.entries);
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", PALETTES[theme].bg);
    }
    saveTheme(theme);
  }

  function updateReadout(dateKey) {
    dateReadout.textContent = dateKey;
  }

  // --- Render grid ---
  function renderMonthLabels() {
    const styles = getComputedStyle(document.documentElement);
    const cellSize = parseFloat(styles.getPropertyValue("--cell-size")) || 13;
    const cellGap = parseFloat(styles.getPropertyValue("--cell-gap")) || 3;
    const step = cellSize + cellGap;

    monthsRow.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const item of monthLabels) {
      const span = document.createElement("span");
      span.className = "month-label";
      span.textContent = item.text;
      span.style.left = `${item.col * step + 2}px`;
      frag.appendChild(span);
    }
    monthsRow.appendChild(frag);
  }

  function renderGrid() {
    cellsGrid.innerHTML = "";
    const frag = document.createDocumentFragment();

    for (const item of dates) {
      const level = getLevel(item.key);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cell";
      if (item.isToday) btn.classList.add("is-today");
      if (item.isFuture) btn.classList.add("is-future");
      btn.dataset.date = item.key;
      btn.dataset.level = String(level);
      btn.title = item.key;
      btn.setAttribute("aria-label", `${item.key}, level ${level}`);
      frag.appendChild(btn);
    }

    cellsGrid.appendChild(frag);
    renderMonthLabels();
    updateReadout(todayKey);
  }

  // --- Export helpers ---
  function slugify(text) {
    const cleaned = (text || "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "");
    return cleaned || "habit-heatmap";
  }

  function downloadBlob(content, mimeType, filename) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  function generateSVG() {
    const p = PALETTES[state.theme];
    const cellSize = 12;
    const gap = 3;
    const step = cellSize + gap;

    const padX = 28;
    const padTop = 58;
    const padBottom = 38;
    const dayAxisW = 20;
    const monthAxisH = 18;

    const gridX = padX + dayAxisW;
    const gridY = padTop + monthAxisH;
    const gridW = WEEKS * cellSize + (WEEKS - 1) * gap;
    const gridH = DAYS * cellSize + (DAYS - 1) * gap;

    const width = gridX + gridW + padX;
    const height = gridY + gridH + padBottom;

    const title = state.project.trim() || "Habit Log";
    const rangeText = `${dates[0].key} — ${dates[dates.length - 1].key}`;

    const parts = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">`
    );
    parts.push(
      `<defs><clipPath id="card-clip"><rect width="${width}" height="${height}" rx="10"/></clipPath></defs>`
    );
    parts.push(`<g clip-path="url(#card-clip)">`);
    parts.push(`<rect width="${width}" height="${height}" fill="${p.surface}"/>`);
    parts.push(`<rect x="0" y="0" width="${width}" height="3" fill="${p.ribbon}"/>`);
    parts.push(`</g>`);
    parts.push(`<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="10" fill="none" stroke="${p.border}" stroke-width="1"/>`);

    // Title & date range
    parts.push(
      `<text x="${padX}" y="35" fill="${p.ink}" font-family="Space Grotesk, -apple-system, BlinkMacSystemFont, sans-serif" font-size="17" font-weight="600" letter-spacing="-0.3">${escapeXml(title)}</text>`
    );
    parts.push(
      `<text x="${width - padX}" y="35" text-anchor="end" fill="${p.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">${escapeXml(rangeText)}</text>`
    );

    // Month labels
    for (const item of monthLabels) {
      const mx = gridX + item.col * step;
      parts.push(
        `<text x="${mx}" y="${gridY - 6}" fill="${p.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5">${escapeXml(item.text)}</text>`
      );
    }

    // Weekday labels (M, W, F, S)
    const dayMarks = [
      { row: 0, label: "M" },
      { row: 2, label: "W" },
      { row: 4, label: "F" },
      { row: 6, label: "S" },
    ];
    for (const dm of dayMarks) {
      const dy = gridY + dm.row * step + cellSize - 2;
      parts.push(
        `<text x="${gridX - 7}" y="${dy}" text-anchor="end" fill="${p.muted}" font-family="DM Mono, ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9">${dm.label}</text>`
      );
    }

    // 52 x 7 square cells
    for (const item of dates) {
      const level = getLevel(item.key);
      const x = gridX + item.col * step;
      const y = gridY + item.row * step;
      const fill = p.levels[level];
      const opacityAttr = item.isFuture ? ` fill-opacity="0.48"` : "";
      parts.push(
        `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}"${opacityAttr}><title>${escapeXml(item.key)}: ${level}</title></rect>`
      );
      if (item.isToday) {
        parts.push(
          `<rect x="${x - 1}" y="${y - 1}" width="${cellSize + 2}" height="${cellSize + 2}" rx="3" fill="none" stroke="${p.todayRing}" stroke-width="1.2"/>`
        );
      }
    }

    // Legend swatches
    const swatchSize = 10;
    const swatchGap = 4;
    const legendW = p.levels.length * swatchSize + (p.levels.length - 1) * swatchGap;
    const legendX = width - padX - legendW;
    const legendY = gridY + gridH + 15;
    for (let i = 0; i < p.levels.length; i++) {
      parts.push(
        `<rect x="${legendX + i * (swatchSize + swatchGap)}" y="${legendY}" width="${swatchSize}" height="${swatchSize}" rx="2" fill="${p.levels[i]}"/>`
      );
    }

    parts.push("</svg>");
    return parts.join("\n");
  }

  function generateCSV() {
    const projectName = state.project.trim();
    const lines = ["project,date,level"];
    for (const item of dates) {
      const level = getLevel(item.key);
      lines.push(
        `${escapeCsvField(projectName)},${item.key},${level}`
      );
    }
    return "\uFEFF" + lines.join("\n") + "\n";
  }

  // --- Events ---
  cellsGrid.addEventListener("click", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell) return;
    const dateKey = cell.dataset.date;
    const nextLevel = (getLevel(dateKey) + 1) % (MAX_LEVEL + 1);
    setLevel(dateKey, nextLevel);
    cell.dataset.level = String(nextLevel);
    cell.setAttribute("aria-label", `${dateKey}, level ${nextLevel}`);
    updateReadout(dateKey);
  });

  cellsGrid.addEventListener("pointerover", (e) => {
    const cell = e.target.closest(".cell");
    if (cell) updateReadout(cell.dataset.date);
  });

  cellsGrid.addEventListener("focusin", (e) => {
    const cell = e.target.closest(".cell");
    if (cell) updateReadout(cell.dataset.date);
  });

  projectInput.addEventListener("input", () => {
    state.project = projectInput.value;
    saveProject(state.project);
    document.title = state.project.trim() || "Habit Heatmap";
  });

  btnTheme.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  btnSvg.addEventListener("click", () => {
    const svg = generateSVG();
    const filename = `${slugify(state.project)}-${todayKey}.svg`;
    downloadBlob(svg, "image/svg+xml;charset=utf-8", filename);
  });

  btnCsv.addEventListener("click", () => {
    const csv = generateCSV();
    const filename = `${slugify(state.project)}-${todayKey}.csv`;
    downloadBlob(csv, "text/csv;charset=utf-8", filename);
  });

  window.addEventListener("resize", renderMonthLabels);

  // --- Init ---
  projectInput.value = state.project;
  document.title = state.project.trim() || "Habit Heatmap";
  applyTheme(state.theme);
  renderGrid();

  // On narrow screens, start scrolled to the latest week (today)
  requestAnimationFrame(() => {
    if (heatmapScroll.scrollWidth > heatmapScroll.clientWidth) {
      heatmapScroll.scrollLeft = heatmapScroll.scrollWidth;
    }
  });
})();
