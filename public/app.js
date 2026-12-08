(() => {
  "use strict";

  const WEEKS = 52;
  const DAYS = 7;
  const THEME_STORAGE_KEY = "habit_heatmap_theme_v2";

  const THEME_BG = {
    light: "#EAE3E5",
    dark: "#12113B",
  };

  const MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  // Local timezone offset in minutes east of UTC (e.g. JST = +540)
  const TZ_OFFSET = -new Date().getTimezoneOffset();

  // --- Date helpers ---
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

  // --- Theme ---
  function loadTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch {}
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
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
  const syncNote = document.getElementById("sync-note");

  // --- State ---
  const state = {
    project: "",
    dates: {},
    theme: loadTheme(),
  };

  const { dates, todayKey } = buildCalendarDates();
  const monthLabels = computeMonthLabels(dates);
  const cellElements = new Map();

  // Sequential write queue to avoid KV read-modify-write races on rapid taps
  let writeQueue = Promise.resolve();
  let pendingWrites = 0;
  let projectTimer = null;

  function setSyncNote(text) {
    syncNote.textContent = text;
  }

  function enqueueWrite(task) {
    pendingWrites++;
    const run = writeQueue.then(task).catch(() => {
      setSyncNote("Offline");
    }).finally(() => {
      pendingWrites--;
      if (pendingWrites === 0 && syncNote.textContent === "Saving") {
        setSyncNote("");
      }
    });
    writeQueue = run;
    return run;
  }

  function updateSvgHref() {
    btnSvg.href = `/heatmap.svg?theme=${encodeURIComponent(state.theme)}&tz=${TZ_OFFSET}`;
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", THEME_BG[theme]);
    }
    updateSvgHref();
    saveTheme(theme);
  }

  function updateCellDOM(dateKey) {
    const el = cellElements.get(dateKey);
    if (!el) return;
    const done = Boolean(state.dates[dateKey]);
    el.dataset.done = done ? "1" : "0";
    el.setAttribute("aria-pressed", done ? "true" : "false");
    el.setAttribute("aria-label", `${dateKey}, ${done ? "done" : "empty"}`);
  }

  function applyRemoteState(remote) {
    if (!remote || typeof remote !== "object") return;
    state.project = typeof remote.project === "string" ? remote.project : "";
    state.dates = remote.dates && typeof remote.dates === "object" ? { ...remote.dates } : {};

    if (document.activeElement !== projectInput) {
      projectInput.value = state.project;
    }
    document.title = state.project.trim() || "Habit Heatmap";

    for (const item of dates) {
      updateCellDOM(item.key);
    }
  }

  async function fetchRemoteState() {
    if (pendingWrites > 0 || projectTimer !== null) return;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (pendingWrites === 0 && projectTimer === null) {
        applyRemoteState(data);
        setSyncNote("");
      }
    } catch {
      setSyncNote("Offline");
    }
  }

  function saveProjectNow(name) {
    setSyncNote("Saving");
    return enqueueWrite(async () => {
      const res = await fetch("/api/project", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project: name }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    });
  }

  function saveToggle(dateKey, done) {
    setSyncNote("Saving");
    return enqueueWrite(async () => {
      const res = await fetch("/api/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: dateKey, done }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    });
  }

  // --- Render ---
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
    cellElements.clear();
    const frag = document.createDocumentFragment();

    for (const item of dates) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cell";
      if (item.isToday) btn.classList.add("is-today");
      if (item.isFuture) btn.classList.add("is-future");
      btn.dataset.date = item.key;
      btn.dataset.done = "0";
      btn.title = item.key;
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-label", `${item.key}, empty`);
      cellElements.set(item.key, btn);
      frag.appendChild(btn);
    }

    cellsGrid.appendChild(frag);
    renderMonthLabels();
    dateReadout.textContent = todayKey;
  }

  // --- Events ---
  cellsGrid.addEventListener("click", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell) return;
    const dateKey = cell.dataset.date;
    const nextDone = !Boolean(state.dates[dateKey]);

    if (nextDone) {
      state.dates[dateKey] = true;
    } else {
      delete state.dates[dateKey];
    }

    updateCellDOM(dateKey);
    dateReadout.textContent = dateKey;
    saveToggle(dateKey, nextDone);
  });

  cellsGrid.addEventListener("pointerover", (e) => {
    const cell = e.target.closest(".cell");
    if (cell) dateReadout.textContent = cell.dataset.date;
  });

  cellsGrid.addEventListener("focusin", (e) => {
    const cell = e.target.closest(".cell");
    if (cell) dateReadout.textContent = cell.dataset.date;
  });

  projectInput.addEventListener("input", () => {
    state.project = projectInput.value;
    document.title = state.project.trim() || "Habit Heatmap";
    if (projectTimer !== null) clearTimeout(projectTimer);
    projectTimer = setTimeout(() => {
      projectTimer = null;
      saveProjectNow(state.project);
    }, 350);
  });

  projectInput.addEventListener("blur", () => {
    if (projectTimer !== null) {
      clearTimeout(projectTimer);
      projectTimer = null;
      saveProjectNow(state.project);
    }
  });

  btnTheme.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  btnSvg.addEventListener("pointerdown", () => {
    if (projectTimer !== null) {
      clearTimeout(projectTimer);
      projectTimer = null;
      saveProjectNow(state.project);
    }
  });

  btnCsv.addEventListener("click", async () => {
    if (projectTimer !== null) {
      clearTimeout(projectTimer);
      projectTimer = null;
      await saveProjectNow(state.project);
    }
    await writeQueue;
    window.location.href = `/export.csv?tz=${TZ_OFFSET}`;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      fetchRemoteState();
    }
  });

  window.addEventListener("resize", renderMonthLabels);

  // --- Init ---
  applyTheme(state.theme);
  renderGrid();
  fetchRemoteState();

  requestAnimationFrame(() => {
    if (heatmapScroll.scrollWidth > heatmapScroll.clientWidth) {
      heatmapScroll.scrollLeft = heatmapScroll.scrollWidth;
    }
  });
})();
