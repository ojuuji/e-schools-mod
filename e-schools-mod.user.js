// ==UserScript==
// @name         e-schools.by mod
// @namespace    https://github.com/ojuuji/e-schools-mod
// @version      0.3.11
// @author       Mikalai Ananenka
// @downloadURL  https://esm.ojuuji.com/e-schools-mod.user.js
// @updateURL    https://esm.ojuuji.com/e-schools-mod.meta.js
// @supportURL   https://github.com/ojuuji/e-schools-mod/issues
// @homepageURL  https://esm.ojuuji.com
// @match        https://diary.e-schools.by/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(() => {
  'use strict';

  // ---------- default collapsed sidebar (must run before the app store hydrates) ----------

  const DIARY_STORE_KEY = 'e-school-app-diary';
  const NAV_DEFAULT_MARK_KEY = 'e-school-mod-nav-default-applied';

  function applyDefaultCollapsedSidebar() {
    try {
      const storage = window.localStorage;
      if (storage.getItem(NAV_DEFAULT_MARK_KEY)) return;
      let data = null;
      try {
        data = JSON.parse(storage.getItem(DIARY_STORE_KEY) || 'null');
      } catch {
        data = null;
      }
      if (data && typeof data === 'object' && data.state && typeof data.state === 'object') {
        data.state.navCollapsed = true;
      } else {
        data = { state: { navCollapsed: true }, version: 0 };
      }
      storage.setItem(DIARY_STORE_KEY, JSON.stringify(data));
      storage.setItem(NAV_DEFAULT_MARK_KEY, '1');
    } catch {}
  }

  applyDefaultCollapsedSidebar();

  // ---------- network capture (must be installed at document-start) ----------

  const api = { auth: null, school: null, classUuid: null, student: null };

  function noteAuth(value) {
    if (value) api.auth = String(value);
  }

  function noteApiUrl(url) {
    try {
      const u = String(url);
      let m = u.match(/\/api\/v1\/education\/diary\/schools\/([^/?#]+)\/classes\/([^/?#]+)\/students\/([^/?#]+)/);
      if (m) {
        api.school = m[1];
        api.classUuid = m[2];
        api.student = m[3];
        return;
      }
      m = u.match(/\/api\/v1\/education\/diary\/schools\/([^/?#]+)\/students\/([^/?#]+)/);
      if (m) {
        api.school = m[1];
        api.student = m[2];
      }
    } catch {}
  }

  try {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      try {
        noteApiUrl(url);
      } catch {}
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
      try {
        if (String(name).toLowerCase() === 'authorization') noteAuth(value);
      } catch {}
      return origSetHeader.call(this, name, value);
    };
  } catch {}

  try {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        noteApiUrl(url);
        const headers = (init && init.headers) || (input && input.headers);
        if (headers) {
          const auth = new Headers(headers).get('authorization');
          if (auth) noteAuth(auth);
        }
      } catch {}
      return origFetch.apply(this, arguments);
    };
  } catch {}

  // ---------- constants ----------

  const HIDE_ATTR = 'data-esm-hidden';
  const WEEK_LABEL_ATTR = 'data-esm-week-label';
  const WEEK_CARD_ATTR = 'data-esm-week-card';
  const FINAL_CARD_ATTR = 'data-esm-final-card';
  const WEEK_CONTROLS_ATTR = 'data-esm-week-controls';
  const DAY_CARD_ATTR = 'data-esm-day-card';
  const SUMMARY_CONTENT_ATTR = 'data-esm-summary-content';
  const DAY_GRID_ATTR = 'data-esm-day-grid';
  const TEACHER_MESSAGES_ATTR = 'data-esm-teacher-messages';
  const QUARTER_TAB_ATTR = 'data-esm-quarter-tab';
  const QUARTER_ACTIVE_ATTR = 'data-esm-quarter-active';
  const QUARTER_HIDE_ATTR = 'data-esm-quarter-hidden';
  const QUARTER_PANEL_ATTR = 'data-esm-quarter-panel';
  const QUARTER_SELECTOR_ATTR = 'data-esm-quarter-selector';
  const QUARTER_OPTION_ATTR = 'data-esm-quarter-option';
  const QUARTER_SELECT_ATTR = 'data-esm-quarter-select';
  const QUARTER_OPTION_ACTIVE_ATTR = 'data-esm-quarter-option-active';
  const TAB_GROUP_ATTR = 'data-esm-tab-group';
  const TABS_SELECT_ATTR = 'data-esm-tabs-select';
  const TAB_CURRENT = 'Текущие уроки';
  const TAB_FINAL = 'Итоговые отметки';
  const TAB_QUARTER = 'Отметки в четверти';
  const TABS_SELECT_OPTIONS = [
    ['current', TAB_CURRENT],
    ['final', TAB_FINAL],
    ['quarter', TAB_QUARTER],
  ];
  const STUDENT_HEADER_PREFIX = 'Электронный дневник обучающегося';
  const STUDENT_CLASS_RE = /^Электронный дневник обучающегося\s+(.+?)\s+класса/;
  const APP_BAR_TITLE = 'Электронный дневник';

  const QUARTER_LABELS = {
    FIRST_QUARTER: '1 четверть',
    SECOND_QUARTER: '2 четверть',
    THIRD_QUARTER: '3 четверть',
    FOURTH_QUARTER: '4 четверть',
    EXAM: 'Экзамен',
    YEAR: 'Годовая',
  };

  const quartersMeta = { status: 'idle', list: [], weeks: [], currentId: null, loading: false, error: null };
  const quarterDataCache = new Map();
  let quarterState = { status: 'idle', rows: null, quarter: null, error: null };
  let selectedQuarterId = null;
  let quarterActive = false;
  let quarterLoadToken = 0;

  function getQuarterId(q) {
    return q.uuid || q.title;
  }

  function getQuarterLabel(q) {
    return q ? QUARTER_LABELS[q.title] || q.title : '';
  }

  function getSelectedQuarter() {
    return quartersMeta.list.find((q) => getQuarterId(q) === selectedQuarterId) || null;
  }

  function getPageContainer() {
    return document.querySelector('header.MuiAppBar-root + .MuiContainer-root');
  }

  // ---------- API helpers ----------

  async function apiGet(path, options) {
    const opts = options || {};
    const headers = {
      Accept: 'application/json, text/plain, */*',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(api.auth ? { Authorization: api.auth } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(path, {
      method: opts.method || 'GET',
      body: opts.body,
      headers,
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async function waitForApi() {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (api.auth && api.school && api.student) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!api.auth) throw new Error('не удалось получить авторизацию');
    if (!api.school || !api.student) throw new Error('не удалось определить обучающегося');
  }

  async function ensureClassUuid() {
    if (api.classUuid) return api.classUuid;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dd = pad(now.getDate());
    const mm = pad(now.getMonth() + 1);
    const yyyy = now.getFullYear();
    const dateStr = `${dd}.${mm}.${yyyy}`;
    const data = await apiGet(
      `/api/v1/education/diary/schools/${api.school}/students/${api.student}/classes`,
      { method: 'POST', body: JSON.stringify({ from: dateStr, to: dateStr }) },
    );
    const uuid =
      data?.classes_by_date?.[`${yyyy}-${mm}-${dd}`]?.[0] ||
      data?.classes?.[0]?.uuid;
    if (!uuid) throw new Error('не удалось определить класс');
    api.classUuid = uuid;
    return uuid;
  }

  async function loadQuartersMeta() {
    if (quartersMeta.loading) return;
    quartersMeta.loading = true;
    quartersMeta.status = 'loading';
    quartersMeta.error = null;
    refresh();
    try {
      await waitForApi();
      const [activities, weekActivities] = await Promise.all([
        apiGet('/api/v1/education/diary/time_activities'),
        apiGet('/api/v1/education/diary/time_activities/week_activities'),
      ]);
      const list = (Array.isArray(activities) ? activities : [])
        .filter((x) => x && (x.type === 'QUARTER' || /QUARTER/.test(String(x.title))))
        .sort((a, b) => a.start_date - b.start_date);
      if (!list.length) throw new Error('не найден учебный период');
      quartersMeta.list = list;
      quartersMeta.weeks = Array.isArray(weekActivities) ? weekActivities : [];
      const now = Date.now();
      const current =
        list.find((q) => now >= q.start_date && now <= q.end_date) ||
        [...list].reverse().find((q) => q.start_date <= now) ||
        list[0];
      quartersMeta.currentId = getQuarterId(current);
      quartersMeta.status = 'ready';
      if (!selectedQuarterId) selectedQuarterId = quartersMeta.currentId;
    } catch (err) {
      quartersMeta.status = 'error';
      quartersMeta.error = err && err.message ? err.message : String(err);
    } finally {
      quartersMeta.loading = false;
      refresh();
    }
  }

  async function loadQuarterData() {
    const quarter = getSelectedQuarter();
    if (!quarter || quartersMeta.status !== 'ready') return;
    const quarterId = getQuarterId(quarter);
    const token = ++quarterLoadToken;
    quarterState = { status: 'loading', rows: null, quarter, error: null };
    refresh();

    try {
      await waitForApi();
      const classUuid = await ensureClassUuid();
      const cacheKey = `${api.school}|${classUuid}|${api.student}|${quarterId}`;
      if (quarterDataCache.has(cacheKey)) {
        const cached = quarterDataCache.get(cacheKey);
        if (token === quarterLoadToken && selectedQuarterId === quarterId) {
          quarterState = { status: 'ready', rows: cached.rows, quarter, error: null };
          refresh();
        }
        return;
      }

      const weeks = quartersMeta.weeks
        .filter((w) => w.start_ts <= quarter.end_date && w.end_ts >= quarter.start_date)
        .sort((a, b) => a.start_ts - b.start_ts);

      const lessonsByWeek = await Promise.all(
        weeks.map((w) =>
          apiGet(
            `/api/v1/education/diary/schools/${api.school}/classes/${classUuid}/students/${api.student}/lessons?week_activity_uuid=${encodeURIComponent(w.uuid)}`,
          ),
        ),
      );

      const subjects = new Map();
      for (const lessons of lessonsByWeek) {
        if (!Array.isArray(lessons)) continue;
        const days = [...lessons].sort((a, b) => a.date - b.date);
        for (const day of days) {
          const slots = [...(day.slots || [])].sort((a, b) => a.number - b.number);
          for (const slot of slots) {
            const lm = slot.lesson_mark;
            if (!lm || lm.mark == null) continue;
            const markStr = String(lm.mark).trim();
            if (!markStr) continue;
            const id = slot.subject_id || slot.subject_title || 'unknown';
            let entry = subjects.get(id);
            if (!entry) {
              entry = { title: slot.subject_title || '—', marks: [], values: [] };
              subjects.set(id, entry);
            }
            entry.marks.push(markStr);
            const parts = markStr.includes('/') ? markStr.split('/') : [markStr];
            for (const part of parts) {
              const s = part.trim().replace(',', '.');
              if (/^\d+(?:\.\d+)?$/.test(s)) entry.values.push(Number(s));
            }
          }
        }
      }

      const rows = [...subjects.values()]
        .map((s) => ({
          title: s.title,
          marks: s.marks,
          count: s.values.length,
          average: s.values.length
            ? s.values.reduce((a, b) => a + b, 0) / s.values.length
            : null,
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'ru'));

      quarterDataCache.set(cacheKey, { rows });
      if (token === quarterLoadToken && selectedQuarterId === quarterId) {
        quarterState = { status: 'ready', rows, quarter, error: null };
        refresh();
      }
    } catch (err) {
      if (token === quarterLoadToken && selectedQuarterId === quarterId) {
        quarterState = {
          status: 'error',
          rows: null,
          quarter,
          error: err && err.message ? err.message : String(err),
        };
        refresh();
      }
    }
  }

  // ---------- styles ----------

  function createStyle() {
    const style = document.createElement('style');
    const card = `:is([${WEEK_CARD_ATTR}], [${FINAL_CARD_ATTR}])`;
    style.textContent = `
    :root {
      --esm-fit-pad: 0px;
      --esm-fit-font: 0px;
    }
    [${HIDE_ATTR}],
    [${QUARTER_HIDE_ATTR}],
    [${WEEK_CARD_ATTR}] { display: none !important; }
    #date-fieldControl { overflow: hidden !important; }

    .MuiCard-root,
    .MuiDrawer-paper,
    header.MuiAppBar-root { border-radius: 5px !important; }
    header.MuiAppBar-root > .MuiBox-root {
      height: 52px !important;
      min-height: 0 !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }
    header.MuiAppBar-root .MuiStack-root { height: 52px !important; min-height: 0 !important; }
    header.MuiAppBar-root h3 { font-size: 20px !important; line-height: 1.2 !important; }
    div.MuiBox-root:has(> header.MuiAppBar-root) { margin-top: 63px !important; }

    header.MuiAppBar-root + .MuiContainer-root {
      padding-top: 4px !important;
      padding-bottom: 8px !important;
      padding-right: 4px !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root { margin-top: 4px !important; }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root > .MuiBox-root {
      padding-left: 0 !important;
      padding-right: 0 !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root .MuiButton-root {
      padding: 8px 20px !important;
      min-height: 0 !important;
      height: auto !important;
    }
    .MuiButton-root.MuiButton-sizeSquare {
      width: 38px !important;
      height: 38px !important;
      min-width: 38px !important;
      padding: 0 !important;
    }
    [${WEEK_LABEL_ATTR}] {
      align-self: center;
      margin-right: 4px;
      font-size: 18px;
      font-weight: 600;
      line-height: 1.2;
      white-space: nowrap;
      text-align: right;
    }

    [${QUARTER_TAB_ATTR}],
    [${TABS_SELECT_ATTR}] {
      box-sizing: border-box;
      font-family: inherit;
      font-size: 16px;
      font-weight: 400;
      line-height: 19.2px;
      border-radius: 8px;
      border: 1px solid #B3CCEC;
      background: #fff;
      color: #252525;
      cursor: pointer;
    }
    [${QUARTER_TAB_ATTR}] {
      padding: 8px 20px;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    [${TABS_SELECT_ATTR}] {
      display: none;
      padding: 8px 12px;
      min-width: 0;
      max-width: 100%;
    }
    [${QUARTER_TAB_ATTR}][${QUARTER_ACTIVE_ATTR}],
    [${QUARTER_SELECTOR_ATTR}] button[${QUARTER_OPTION_ACTIVE_ATTR}] {
      background: #4982DD;
      border-color: #4982DD;
      color: #fff;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root[${QUARTER_ACTIVE_ATTR}] .MuiButton-root {
      background-color: #fff !important;
      color: #252525 !important;
      border: 1px solid #B3CCEC !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root[${QUARTER_ACTIVE_ATTR}] .MuiButton-root .MuiTypography-root { color: inherit !important; }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root[${QUARTER_ACTIVE_ATTR}] [${WEEK_CONTROLS_ATTR}] { display: none !important; }
    [${QUARTER_SELECTOR_ATTR}] { display: none; }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root[${QUARTER_ACTIVE_ATTR}] [${QUARTER_SELECTOR_ATTR}] {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    [${QUARTER_SELECTOR_ATTR}] button,
    [${QUARTER_SELECTOR_ATTR}] select {
      box-sizing: border-box;
      font-family: inherit;
      font-size: 16px;
      font-weight: 400;
      line-height: 19.2px;
      padding: 8px 20px;
      border-radius: 8px;
      border: 1px solid #B3CCEC;
      background: #fff;
      color: #252525;
      cursor: pointer;
      white-space: nowrap;
    }
    [${QUARTER_SELECTOR_ATTR}] select { display: none; min-width: 0; max-width: 100%; }

    [${QUARTER_PANEL_ATTR}] {
      margin-top: 4px;
      padding: 8px 10px;
      background: #fff;
      border-radius: 5px;
      color: #252525;
      overflow-x: auto;
    }
    [${QUARTER_PANEL_ATTR}] .esm-q-state { padding: 8px 2px; color: #5E5E5E; font-size: 14px; }
    [${QUARTER_PANEL_ATTR}] table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      background: #fff;
      font-size: 15px;
      color: #252525;
    }
    [${QUARTER_PANEL_ATTR}] th,
    [${QUARTER_PANEL_ATTR}] td {
      padding: 2px 6px;
      border-left: 1px solid #B3CCEC;
      border-bottom: 1px solid #B3CCEC;
      background: #fff;
      text-align: left;
      vertical-align: top;
      line-height: 1.3;
      word-break: break-word;
    }
    [${QUARTER_PANEL_ATTR}] th:last-child,
    [${QUARTER_PANEL_ATTR}] td:last-child { border-right: 1px solid #B3CCEC; }
    [${QUARTER_PANEL_ATTR}] thead th {
      border-top: 1px solid #B3CCEC;
      background: #DCE5F1;
      padding: 4px 6px;
      font-size: 15px;
      font-weight: 600;
      color: #252525;
    }
    [${QUARTER_PANEL_ATTR}] thead tr:first-child th:first-child { border-top-left-radius: 8px; }
    [${QUARTER_PANEL_ATTR}] thead tr:first-child th:last-child { border-top-right-radius: 8px; }
    [${QUARTER_PANEL_ATTR}] tbody tr:last-child td:first-child { border-bottom-left-radius: 8px; }
    [${QUARTER_PANEL_ATTR}] tbody tr:last-child td:last-child { border-bottom-right-radius: 8px; }
    [${QUARTER_PANEL_ATTR}] th.esm-q-num,
    [${QUARTER_PANEL_ATTR}] td.esm-q-num { width: 32px; text-align: center; }
    [${QUARTER_PANEL_ATTR}] th.esm-q-avg,
    [${QUARTER_PANEL_ATTR}] td.esm-q-avg { width: 1%; text-align: center; font-weight: 600; white-space: nowrap; }
    [${QUARTER_PANEL_ATTR}] tr.esm-q-total td {
      background: #DCE5F1;
      padding: 4px 6px;
      font-size: 15px;
      font-weight: 600;
    }
    @media (min-width: 900px) {
      [${QUARTER_PANEL_ATTR}] { padding: 12px 14px; }
      [${QUARTER_PANEL_ATTR}] table { font-size: 16px; }
      [${QUARTER_PANEL_ATTR}] th,
      [${QUARTER_PANEL_ATTR}] td { padding: 7px 12px; line-height: 1.4; }
      [${QUARTER_PANEL_ATTR}] thead th { padding: 9px 12px; font-size: 16px; }
      [${QUARTER_PANEL_ATTR}] th.esm-q-num,
      [${QUARTER_PANEL_ATTR}] td.esm-q-num { width: 44px; }
      [${QUARTER_PANEL_ATTR}] tr.esm-q-total td { padding: 9px 12px; font-size: 16px; }
    }

    .MuiCard-root:has(> [${DAY_GRID_ATTR}]) { margin-top: 0 !important; margin-bottom: 0 !important; }
    [${DAY_GRID_ATTR}] { margin-top: 0 !important; row-gap: calc(6px + var(--esm-fit-pad) * 0.5) !important; column-gap: 8px !important; }
    [${DAY_GRID_ATTR}] > * { padding-top: 0 !important; }
    [${DAY_GRID_ATTR}] > .MuiBox-root:has(> svg) { display: none !important; }
    [${SUMMARY_CONTENT_ATTR}] { padding: calc(2px + var(--esm-fit-pad) * 0.25) 4px !important; gap: 4px !important; }
    [${DAY_CARD_ATTR}] { margin: calc(2px + var(--esm-fit-pad) * 0.25) 0 !important; }
    [${DAY_CARD_ATTR}] .MuiCardContent-root { padding: calc(2px + var(--esm-fit-pad) * 0.25) 4px !important; }
    [${DAY_GRID_ATTR}] > * { align-self: stretch !important; }
    [${DAY_GRID_ATTR}] > * > .MuiCard-root { height: 100% !important; }
    [${DAY_CARD_ATTR}]:has(> .MuiCardContent-root > [${TEACHER_MESSAGES_ATTR}]) {
      display: flex !important;
      flex-direction: column !important;
    }
    [${DAY_CARD_ATTR}] > .MuiCardContent-root:has(> [${TEACHER_MESSAGES_ATTR}]) {
      flex: 1 1 auto !important;
      display: flex !important;
      flex-direction: column !important;
      min-height: 0 !important;
    }
    [${TEACHER_MESSAGES_ATTR}] { margin-top: auto !important; }
    [${DAY_CARD_ATTR}] .MuiTableContainer-root { margin: 0 !important; overflow: visible !important; }
    [${DAY_CARD_ATTR}] .MuiTableCell-root,
    [${DAY_CARD_ATTR}] .MuiTableCell-root div {
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-root > div,
    [${DAY_CARD_ATTR}] .MuiTableCell-root > div > div { padding: 0 !important; margin: 0 !important; }
    [${DAY_CARD_ATTR}] .MuiTableCell-root {
      padding: calc(2px + var(--esm-fit-pad)) 4px !important;
      font-size: calc(15px + var(--esm-fit-font)) !important;
      line-height: 1.25 !important;
    }
    [${DAY_CARD_ATTR}] .MuiTypography-root { font-size: calc(15px + var(--esm-fit-font)) !important; line-height: 1.3 !important; }
    [${DAY_CARD_ATTR}] td[id$="_homework"] .MuiTypography-root {
      display: block !important;
      overflow: visible !important;
      -webkit-line-clamp: none !important;
      line-clamp: none !important;
      -webkit-box-orient: initial !important;
      text-overflow: clip !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-head { padding-top: calc(1px + var(--esm-fit-pad) * 0.5) !important; padding-bottom: calc(1px + var(--esm-fit-pad) * 0.5) !important; }
    [${DAY_CARD_ATTR}] .MuiTableCell-head .MuiTypography-root { font-size: calc(13px + var(--esm-fit-font) * 0.6) !important; }
    [${DAY_CARD_ATTR}] thead th[colspan] {
      width: auto !important;
      min-width: 0 !important;
      padding: calc(2px + var(--esm-fit-pad) * 0.6) 4px !important;
      font-size: calc(17px + var(--esm-fit-font) * 0.8) !important;
      line-height: 1.25 !important;
    }
    [${DAY_CARD_ATTR}] th#start,
    [${DAY_CARD_ATTR}] td[id$="_start"] { width: 44px !important; min-width: 0 !important; white-space: nowrap; }
    [${DAY_CARD_ATTR}] th#subject,
    [${DAY_CARD_ATTR}] td[id$="_subject"] { width: 30% !important; min-width: 0 !important; }
    [${DAY_CARD_ATTR}] th#homework,
    [${DAY_CARD_ATTR}] td[id$="_homework"] { width: auto !important; min-width: 0 !important; }
    [${DAY_CARD_ATTR}] th#mark,
    [${DAY_CARD_ATTR}] td[id$="_mark"] { width: 38px !important; min-width: 0 !important; text-align: center; }
    @media (max-width: 899.95px) {
      div.MuiBox-root:has(> header.MuiAppBar-root) { margin-top: 53px !important; }
      header.MuiAppBar-root + .MuiContainer-root {
        padding-left: 0 !important;
        display: grid !important;
        grid-template-columns: auto minmax(0, 1fr) !important;
        column-gap: 8px !important;
        row-gap: 4px !important;
        align-items: center !important;
      }
      header.MuiAppBar-root + .MuiContainer-root > * { grid-column: 1 / -1 !important; }
      #date-fieldControl { position: absolute !important; margin: 0 !important; }
      header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root {
        grid-column: 1 !important;
        grid-row: 1 !important;
        padding-left: 4px !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
        min-width: 0 !important;
      }
      header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root[${QUARTER_ACTIVE_ATTR}] { grid-column: 1 / -1 !important; }
      header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root > * { margin-left: 0 !important; }
      header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root > .MuiBox-root:has(> [${TAB_GROUP_ATTR}]) {
        flex: 0 1 auto !important;
        min-width: 0 !important;
      }
      ${card}:not([${QUARTER_HIDE_ATTR}]) { display: contents !important; }
      ${card} > .MuiCardContent-root { display: contents !important; }
      ${card} > .MuiCardContent-root > .MuiStack-root {
        grid-column: 2 !important;
        grid-row: 1 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: flex-start !important;
        gap: 8px !important;
        min-width: 0 !important;
        margin: 0 !important;
      }
      ${card} > .MuiCardContent-root > .MuiStack-root > * { margin-left: 0 !important; }
      [${FINAL_CARD_ATTR}] > .MuiCardContent-root > .MuiStack-root > .MuiButton-root { order: 1 !important; flex: 0 0 auto !important; }
      ${card} > .MuiCardContent-root > .MuiStack-root > .MuiTypography-bodyLgSemibold {
        order: 2 !important;
        min-width: 0 !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
      }
      ${card} > .MuiCardContent-root > :not(.MuiStack-root) {
        grid-column: 1 / -1 !important;
        order: 999 !important;
        width: 100% !important;
        margin: 0 !important;
      }
      ${card} > .MuiCardContent-root > :not(.MuiStack-root) .MuiButton-root {
        width: 100% !important;
        margin-top: 0 !important;
      }
      [${TAB_GROUP_ATTR}] { flex: 0 1 auto !important; min-width: 0 !important; }
      [${TAB_GROUP_ATTR}] > .MuiButton-root,
      [${TAB_GROUP_ATTR}] > [${QUARTER_TAB_ATTR}] { display: none !important; }
      [${TABS_SELECT_ATTR}] { display: block !important; width: auto !important; max-width: 100% !important; }
      [${QUARTER_SELECTOR_ATTR}] button { display: none !important; }
      [${QUARTER_SELECTOR_ATTR}] select { display: block !important; max-width: 100% !important; }
      [${QUARTER_PANEL_ATTR}] { padding: 0 !important; }
      [${DAY_CARD_ATTR}] th#subject,
      [${DAY_CARD_ATTR}] td[id$="_subject"] { width: auto !important; }
      [${DAY_CARD_ATTR}] th#mark,
      [${DAY_CARD_ATTR}] td[id$="_mark"] { width: 1% !important; white-space: nowrap; }
      [${DAY_CARD_ATTR}] td[id$="_subject"] .MuiTypography-root {
        display: block !important;
        overflow: visible !important;
        -webkit-line-clamp: none !important;
        line-clamp: none !important;
        -webkit-box-orient: initial !important;
        text-overflow: clip !important;
      }
      [${DAY_CARD_ATTR}] td[id$="_subject"] > div { position: relative !important; }
      [${DAY_CARD_ATTR}] td[id$="_subject"]:has(> div > .MuiTypography-bodySm:not(:empty)) > div > .MuiBox-root > .MuiBox-root:first-child { padding-right: 46px !important; }
      [${DAY_CARD_ATTR}] td[id$="_subject"] > div > .MuiTypography-bodySm {
        position: absolute;
        top: 0;
        right: 0;
        margin: 0 !important;
        line-height: 1.3 !important;
        font-size: 15px !important;
        white-space: nowrap;
      }
    }
    @media (max-width: 599.95px) {
      ${card} .MuiTypography-bodyLgSemibold,
      [${WEEK_LABEL_ATTR}] { display: none !important; }
    }
    `;
    return style;
  }

  // ---------- existing diary tweaks ----------

  function findStudentHeaderH3() {
    for (const h3 of document.querySelectorAll('h3')) {
      if (h3.textContent.trim().startsWith(STUDENT_HEADER_PREFIX)) return h3;
    }
    return null;
  }

  function updateStudentHeader() {
    const h3 = findStudentHeaderH3();
    if (!h3) return;
    h3.closest('.MuiCard-root')?.setAttribute(HIDE_ATTR, '');
    const match = h3.textContent.trim().match(STUDENT_CLASS_RE);
    if (!match) return;
    const name = h3.parentElement?.querySelector('p')?.textContent.trim() || '';
    const title = [APP_BAR_TITLE, match[1], name].filter(Boolean).join(', ');
    for (const appTitle of document.querySelectorAll('header.MuiAppBar-root h3')) {
      if (appTitle.textContent.trim() !== APP_BAR_TITLE) continue;
      if (appTitle.firstChild?.nodeType === Node.TEXT_NODE) {
        appTitle.firstChild.nodeValue = title;
      } else {
        appTitle.textContent = title;
      }
    }
  }

  function updateDayRows() {
    for (const row of document.querySelectorAll('tbody tr')) {
      if (!row.querySelector('td[id$="_subject"]')) continue;
      const isEmpty = [...row.querySelectorAll('td')].every((td) => td.textContent.trim() === '');
      if (isEmpty) {
        row.setAttribute(HIDE_ATTR, '');
      } else {
        row.removeAttribute(HIDE_ATTR);
      }
    }
  }

  function markDayTables() {
    for (const table of document.querySelectorAll('table.MuiTable-root')) {
      if (!table.querySelector('td[id$="_subject"]')) continue;
      const card = table.closest('.MuiCard-root');
      if (card) card.setAttribute(DAY_CARD_ATTR, '');
      const grid = table.closest('.MuiGrid2-container');
      if (grid) grid.setAttribute(DAY_GRID_ATTR, '');
    }
  }

  function updateWeekLabel() {
    const existing = [...document.querySelectorAll(`[${WEEK_LABEL_ATTR}]`)];
    const container = getPageContainer();
    const removeAll = () => existing.forEach((el) => el.remove());
    if (!container) {
      removeAll();
      return;
    }

    const gridCard = [...container.children].find(
      (el) =>
        el.classList.contains('MuiCard-root') &&
        el.querySelector(`:scope > [${DAY_GRID_ATTR}]`),
    );
    const weekCard = gridCard && gridCard.previousElementSibling;
    const weekSpan =
      weekCard && weekCard.classList.contains('MuiCard-root')
        ? weekCard.querySelector('.MuiTypography-bodyLgSemibold')
        : null;
    if (!weekCard || !weekSpan) {
      removeAll();
      return;
    }
    weekCard.setAttribute(WEEK_CARD_ATTR, '');

    const stack = container.querySelector(':scope > .MuiStack-root');
    const buttonGroups = stack
      ? [...stack.children].filter((el) => el.querySelector('button'))
      : [];
    const rightGroup = buttonGroups.find((el) =>
      [...el.querySelectorAll('button')].some((b) => b.textContent.trim() === ''),
    );
    if (!rightGroup) {
      removeAll();
      return;
    }
    rightGroup.setAttribute(WEEK_CONTROLS_ATTR, '');

    let label = rightGroup.querySelector(`:scope > [${WEEK_LABEL_ATTR}]`);
    if (!label) {
      label = document.createElement('span');
      label.setAttribute(WEEK_LABEL_ATTR, '');
      rightGroup.prepend(label);
    }
    existing.forEach((el) => {
      if (el !== label) el.remove();
    });
    const text = weekSpan.textContent.trim();
    if (label.textContent !== text) label.textContent = text;
  }

  function markSummaryCard() {
    for (const p of document.querySelectorAll('p')) {
      if (!p.textContent.trim().startsWith('Количество пропущенных уроков')) continue;
      const content = p.closest('.MuiCardContent-root');
      if (content) content.setAttribute(SUMMARY_CONTENT_ATTR, '');
    }
  }

  function markFinalMarksCard() {
    const cards = new Set();
    for (const el of document.querySelectorAll('.MuiTypography-bodyLgSemibold')) {
      if (!el.textContent.trim().startsWith('Отметки за')) continue;
      const card = el.closest('.MuiCard-root');
      if (card) cards.add(card);
    }
    for (const el of document.querySelectorAll(`[${FINAL_CARD_ATTR}]`)) {
      if (!cards.has(el)) el.removeAttribute(FINAL_CARD_ATTR);
    }
    for (const card of cards) {
      card.setAttribute(FINAL_CARD_ATTR, '');
      const tableCard = card.nextElementSibling;
      if (
        tableCard &&
        tableCard.classList.contains('MuiCard-root') &&
        tableCard.querySelector('table.MuiTable-root')
      ) {
        tableCard.setAttribute(DAY_CARD_ATTR, '');
      }
    }
  }

  function moveTeacherMessages() {
    const clones = [...document.querySelectorAll(`[${TEACHER_MESSAGES_ATTR}]`)];
    const heading = [...document.querySelectorAll('.MuiTypography-root')].find(
      (el) =>
        !el.closest(`[${TEACHER_MESSAGES_ATTR}]`) &&
        el.textContent.trim() === 'Сообщения классного руководителя',
    );
    const root = heading && heading.parentElement;
    if (!root) {
      clones.forEach((el) => el.remove());
      return;
    }
    const satHeader = [...document.querySelectorAll('th[colspan]')].find((th) =>
      th.textContent.trim().startsWith('Суббота'),
    );
    const satTable = satHeader
      ? satHeader.closest('.MuiTableContainer-root') || satHeader.closest('table')
      : null;
    const dest = satTable && satTable.parentNode;
    if (!dest) {
      clones.forEach((el) => el.remove());
      return;
    }
    let clone = clones[0];
    clones.slice(1).forEach((el) => el.remove());
    if (!clone) {
      clone = root.cloneNode(true);
      clone.setAttribute(TEACHER_MESSAGES_ATTR, '');
    }
    clone.removeAttribute(HIDE_ATTR);
    if (clone.__esmHtml !== root.innerHTML) {
      clone.innerHTML = root.innerHTML;
      clone.__esmHtml = root.innerHTML;
    }
    if (clone.className !== root.className) clone.className = root.className;
    if (clone.parentNode !== dest || clone !== dest.lastElementChild) {
      dest.appendChild(clone);
    }
    root.setAttribute(HIDE_ATTR, '');
  }

  // ---------- quarter marks tab ----------

  function ensureQuarterButton() {
    const finalBtn = findNativeTabButton(TAB_FINAL);
    if (!finalBtn || !finalBtn.parentElement) return;
    const parent = finalBtn.parentElement;
    let btn = parent.querySelector(`:scope > [${QUARTER_TAB_ATTR}]`);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute(QUARTER_TAB_ATTR, '');
      btn.textContent = TAB_QUARTER;
      btn.addEventListener('click', onQuarterTabClick);
      parent.insertBefore(btn, finalBtn.nextSibling);
    }
    if (quarterActive) btn.setAttribute(QUARTER_ACTIVE_ATTR, '');
    else btn.removeAttribute(QUARTER_ACTIVE_ATTR);
  }

  function findNativeTabButton(label) {
    return [...document.querySelectorAll('button')].find(
      (b) =>
        b.textContent.trim() === label &&
        !b.hasAttribute(QUARTER_TAB_ATTR) &&
        !b.closest(`[${QUARTER_SELECTOR_ATTR}]`),
    ) || null;
  }

  function onTabsSelectChange(e) {
    const select = e.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    if (value === 'quarter') {
      const quarterBtn = document.querySelector(`button[${QUARTER_TAB_ATTR}]`);
      if (quarterBtn) {
        quarterBtn.click();
      } else {
        onQuarterTabClick(e);
      }
      refresh();
      return;
    }
    quarterActive = false;
    refresh();
    select.value = value;
    const btn = findNativeTabButton(value === 'final' ? TAB_FINAL : TAB_CURRENT);
    if (btn) btn.click();
    setTimeout(refresh, 0);
  }

  function renderTabsSelect() {
    const finalBtn = findNativeTabButton(TAB_FINAL);
    const group = finalBtn && finalBtn.parentElement;
    if (!group) return;
    group.setAttribute(TAB_GROUP_ATTR, '');
    let select = group.querySelector(`:scope > select[${TABS_SELECT_ATTR}]`);
    if (!select) {
      select = document.createElement('select');
      select.setAttribute(TABS_SELECT_ATTR, '');
      select.setAttribute('aria-label', 'Раздел дневника');
      for (const [value, label] of TABS_SELECT_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = label;
        select.append(opt);
      }
      select.addEventListener('change', onTabsSelectChange);
      group.insertBefore(select, group.firstChild);
    }
    const activeValue = quarterActive
      ? 'quarter'
      : finalBtn.classList.contains('MuiButton-containedPrimary')
        ? 'final'
        : 'current';
    if (select.value !== activeValue) select.value = activeValue;
  }

  async function onQuarterTabClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (quarterActive && quarterState.status !== 'error' && quartersMeta.status !== 'error') return;
    quarterActive = true;
    refresh();
    if (quartersMeta.status !== 'ready') {
      await loadQuartersMeta();
    }
    if (quartersMeta.status === 'ready' && selectedQuarterId) {
      await loadQuarterData();
    }
  }

  function selectQuarter(id) {
    if (!id || id === selectedQuarterId) return;
    selectedQuarterId = id;
    refresh();
    loadQuarterData();
  }

  function onQuarterSelectClick(e) {
    const btn = e.target instanceof Element ? e.target.closest(`button[${QUARTER_OPTION_ATTR}]`) : null;
    if (btn) selectQuarter(btn.getAttribute(QUARTER_OPTION_ATTR));
  }

  function onQuarterSelectChange(e) {
    const select = e.target;
    if (select instanceof HTMLSelectElement && select.hasAttribute(QUARTER_SELECT_ATTR)) {
      selectQuarter(select.value);
    }
  }

  function renderQuarterSelector() {
    const container = getPageContainer();
    if (!container) return;
    const stack = container.querySelector(':scope > .MuiStack-root');
    if (!stack) return;
    let selector = stack.querySelector(`:scope > [${QUARTER_SELECTOR_ATTR}]`);
    if (!selector) {
      selector = document.createElement('div');
      selector.setAttribute(QUARTER_SELECTOR_ATTR, '');
      selector.addEventListener('click', onQuarterSelectClick);
      selector.addEventListener('change', onQuarterSelectChange);
      stack.append(selector);
    }
    const signature = JSON.stringify([
      selectedQuarterId,
      quartersMeta.status,
      quartersMeta.list.map((q) => [getQuarterId(q), getQuarterLabel(q)]),
    ]);
    if (selector.__esmSig === signature) return;
    selector.__esmSig = signature;
    selector.textContent = '';
    const select = document.createElement('select');
    select.setAttribute(QUARTER_SELECT_ATTR, '');
    select.setAttribute('aria-label', 'Четверть');
    for (const q of quartersMeta.list) {
      const id = getQuarterId(q);
      const label = getQuarterLabel(q) || 'Четверть';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute(QUARTER_OPTION_ATTR, id);
      btn.textContent = label;
      if (id === selectedQuarterId) btn.setAttribute(QUARTER_OPTION_ACTIVE_ATTR, '');
      selector.append(btn);
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = label;
      if (id === selectedQuarterId) opt.selected = true;
      select.append(opt);
    }
    selector.append(select);
  }

  function onDocumentClick(e) {
    if (!quarterActive) return;
    const target = e.target instanceof Element ? e.target.closest('button') : null;
    if (
      !target ||
      target.hasAttribute(QUARTER_TAB_ATTR) ||
      target.closest(`[${QUARTER_SELECTOR_ATTR}]`)
    ) {
      return;
    }
    const label = target.textContent.trim();
    if (label === TAB_CURRENT || label === TAB_FINAL) {
      quarterActive = false;
      refresh();
      setTimeout(refresh, 0);
    }
  }

  function applyQuarterView() {
    const container = getPageContainer();
    if (!container) return;
    const stack = container.querySelector(':scope > .MuiStack-root');
    if (stack) {
      if (quarterActive) stack.setAttribute(QUARTER_ACTIVE_ATTR, '');
      else stack.removeAttribute(QUARTER_ACTIVE_ATTR);
    }
    for (const child of container.children) {
      if (child === stack || child.hasAttribute(QUARTER_PANEL_ATTR)) continue;
      if (quarterActive) child.setAttribute(QUARTER_HIDE_ATTR, '');
      else child.removeAttribute(QUARTER_HIDE_ATTR);
    }
  }

  function formatAverage(avg) {
    if (avg == null) return '—';
    return (Math.floor(avg * 100 + 1e-9) / 100).toFixed(2);
  }

  function makeCell(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    return el;
  }

  function makeStateBlock(text) {
    return makeCell('div', 'esm-q-state', text);
  }

  function renderQuarterPanel() {
    const old = document.querySelector(`[${QUARTER_PANEL_ATTR}]`);
    if (!quarterActive) {
      if (old) old.remove();
      return;
    }
    const container = getPageContainer();
    if (!container) return;

    let panel = old;
    if (!panel) {
      panel = document.createElement('div');
      panel.setAttribute(QUARTER_PANEL_ATTR, '');
      const stack = container.querySelector(':scope > .MuiStack-root');
      container.insertBefore(panel, stack ? stack.nextSibling : null);
    }

    const signature = JSON.stringify([
      quarterState.status,
      quarterState.error,
      (quarterState.quarter && quarterState.quarter.title) || selectedQuarterId,
      quarterState.rows,
      quartersMeta.status,
      quartersMeta.error,
    ]);
    if (panel.__esmSig === signature) return;
    panel.__esmSig = signature;
    panel.textContent = '';

    if (quarterState.status === 'error') {
      panel.append(makeStateBlock(`Не удалось загрузить отметки: ${quarterState.error || 'ошибка'}`));
      return;
    }

    if (quartersMeta.status === 'error' && quarterState.status !== 'ready') {
      panel.append(makeStateBlock(`Не удалось загрузить список четвертей: ${quartersMeta.error || 'ошибка'}`));
      return;
    }

    if (quarterState.status !== 'ready') {
      panel.append(makeStateBlock('Загрузка отметок…'));
      return;
    }

    const rows = quarterState.rows || [];
    if (!rows.length) {
      panel.append(makeStateBlock('Отметок в этой четверти пока нет'));
      return;
    }

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    headRow.append(
      makeCell('th', 'esm-q-num', '№'),
      makeCell('th', '', 'Предмет'),
      makeCell('th', '', 'Отметки'),
      makeCell('th', 'esm-q-avg', 'Ср. балл'),
    );
    thead.append(headRow);

    const tbody = document.createElement('tbody');
    rows.forEach((row, index) => {
      const tr = document.createElement('tr');
      tr.append(
        makeCell('td', 'esm-q-num', String(index + 1)),
        makeCell('td', '', row.title),
        makeCell('td', '', row.marks.join(', ')),
        makeCell('td', 'esm-q-avg', formatAverage(row.average)),
      );
      tbody.append(tr);
    });

    const totalCount = rows.reduce((n, r) => n + (r.count || 0), 0);
    if (totalCount) {
      const totalAvg =
        rows.reduce((s, r) => s + (r.average || 0) * (r.count || 0), 0) / totalCount;
      const tr = document.createElement('tr');
      tr.className = 'esm-q-total';
      tr.append(
        makeCell('td', 'esm-q-num', ''),
        makeCell('td', '', 'Итого'),
        makeCell('td', '', ''),
        makeCell('td', 'esm-q-avg', formatAverage(totalAvg)),
      );
      tbody.append(tr);
    }

    table.append(thead, tbody);
    panel.append(table);
  }

  // ---------- viewport height fit ----------

  const FIT_MAX_PAD = 12;
  const FIT_FONT_PER_PAD = 0.3;
  const FIT_MAX_FONT = 3.5;
  let fitPad = 0;
  let fitFont = 0;
  let fitRaf = 0;
  let fitRuns = 0;

  function applyFit(pad, font) {
    fitPad = pad;
    fitFont = font;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--esm-fit-pad', `${pad.toFixed(2)}px`);
    rootStyle.setProperty('--esm-fit-font', `${font.toFixed(2)}px`);
  }

  function measureFitTarget() {
    const grid = document.querySelector(`[${DAY_GRID_ATTR}]`);
    if (!grid || grid.getClientRects().length === 0) return null;
    const cards = [...grid.querySelectorAll(`[${DAY_CARD_ATTR}]`)].filter(
      (card) => card.getClientRects().length > 0,
    );
    if (!cards.length) return null;
    const rowsByTop = new Map();
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      let key = Math.round(rect.top);
      for (const existing of rowsByTop.keys()) {
        if (Math.abs(existing - rect.top) <= 2) {
          key = existing;
          break;
        }
      }
      const rows = [...card.querySelectorAll('tbody tr')].filter(
        (tr) => !tr.hasAttribute(HIDE_ATTR) && tr.getClientRects().length > 0,
      ).length;
      rowsByTop.set(key, Math.max(rowsByTop.get(key) || 0, rows));
    }
    const totalRows = [...rowsByTop.values()].reduce((a, b) => a + b, 0);
    if (!totalRows) return null;
    const container = getPageContainer();
    if (!container) return null;
    const docEl = document.documentElement;
    const viewportHeight = docEl.clientHeight;
    const bottom = container.getBoundingClientRect().bottom + window.scrollY;
    // Anything below the container (body margins, trailing nodes) still adds to
    // scroll height; subtract it so we don't create a small scrollbar.
    const trailing = bottom <= viewportHeight ? Math.max(0, docEl.scrollHeight - viewportHeight) : 0;
    return { totalRows, free: viewportHeight - bottom - trailing - 3 };
  }

  function fitDayTables() {
    fitRuns += 1;
    if (window.innerWidth < 900) {
      if (fitPad !== 0 || fitFont !== 0) applyFit(0, 0);
      fitRuns = 0;
      return;
    }
    const info = measureFitTarget();
    if (!info) {
      if (fitPad !== 0 || fitFont !== 0) applyFit(0, 0);
      fitRuns = 0;
      return;
    }
    const { totalRows, free } = info;
    // Each effective grid row grows by 2*pad + ~1.3*font (font = 0.3*pad).
    const perPad = 2 + FIT_FONT_PER_PAD * 1.3;
    let nextPad = fitPad + free / (totalRows * perPad);
    nextPad = Math.max(0, Math.min(FIT_MAX_PAD, nextPad));
    const nextFont = Math.min(FIT_MAX_FONT, nextPad * FIT_FONT_PER_PAD);
    const changed = Math.abs(nextPad - fitPad) >= 0.05;
    if (changed) applyFit(nextPad, nextFont);
    if (changed && Math.abs(free) > 1.5 && fitRuns < 8) {
      queueFit();
    } else {
      fitRuns = 0;
    }
  }

  function queueFit() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
      fitRaf = 0;
      fitDayTables();
    });
  }

  function scheduleFit() {
    fitRuns = 0;
    queueFit();
  }

  // ---------- refresh loop ----------

  function refresh() {
    updateStudentHeader();
    updateDayRows();
    markDayTables();
    moveTeacherMessages();
    updateWeekLabel();
    markSummaryCard();
    markFinalMarksCard();
    ensureQuarterButton();
    renderTabsSelect();
    renderQuarterSelector();
    applyQuarterView();
    renderQuarterPanel();
    scheduleFit();
  }

  let scheduled = false;
  function scheduleRefresh() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      refresh();
    });
  }

  function initDom() {
    document.head.append(createStyle());
    document.addEventListener('click', onDocumentClick, true);
    window.addEventListener('resize', scheduleFit);
    refresh();
    const root = document.getElementById('root') || document.body;
    new MutationObserver(scheduleRefresh).observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDom, { once: true });
  } else {
    initDom();
  }
})();
