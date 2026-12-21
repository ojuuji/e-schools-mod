// ==UserScript==
// @name         E-Schools Mod
// @namespace    e-schools-mod
// @version      0.1.15
// @description  Fits diary to the viewport and adds per-subject marks summaries.
// @match        https://diary.e-schools.by/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const HIDE_ATTR = 'data-esm-hidden';
  const WEEK_LABEL_ATTR = 'data-esm-week-label';
  const DAY_CARD_ATTR = 'data-esm-day-card';
  const SUMMARY_CONTENT_ATTR = 'data-esm-summary-content';
  const DAY_GRID_ATTR = 'data-esm-day-grid';
  const STUDENT_HEADER_PREFIX = 'Электронный дневник обучающегося';
  const STUDENT_CLASS_RE = /^Электронный дневник обучающегося\s+(.+?)\s+класса/;
  const APP_BAR_TITLE = 'Электронный дневник';

  const style = document.createElement('style');
  style.textContent = `
    [${HIDE_ATTR}] { display: none !important; }

    .MuiCard-root,
    .MuiDrawer-paper {
      border-radius: 5px !important;
    }
    header.MuiAppBar-root {
      border-top-left-radius: 5px !important;
      border-top-right-radius: 5px !important;
      border-bottom-left-radius: 5px !important;
      border-bottom-right-radius: 5px !important;
    }
    header.MuiAppBar-root > .MuiBox-root {
      height: 52px !important;
      min-height: 0 !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }
    header.MuiAppBar-root .MuiStack-root {
      height: 52px !important;
      min-height: 0 !important;
    }
    header.MuiAppBar-root h3 {
      font-size: 20px !important;
      line-height: 1.2 !important;
    }
    div.MuiBox-root:has(> header.MuiAppBar-root) {
      margin-top: 63px !important;
    }

    header.MuiAppBar-root + .MuiContainer-root {
      padding-top: 4px !important;
      padding-bottom: 8px !important;
      padding-right: 8px !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root {
      margin-top: 4px !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root .MuiButton-root {
      padding: 8px 20px !important;
      min-height: 0 !important;
      height: auto !important;
    }
    header.MuiAppBar-root + .MuiContainer-root > .MuiStack-root .MuiButton-root.MuiButton-sizeSquare {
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

    .MuiCard-root:has(> [${DAY_GRID_ATTR}]) {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
    }
    [${DAY_GRID_ATTR}] {
      margin-top: 0 !important;
      row-gap: 6px !important;
      column-gap: 8px !important;
    }
    [${DAY_GRID_ATTR}] > * {
      padding-top: 0 !important;
    }
    [${SUMMARY_CONTENT_ATTR}] {
      padding: 2px 4px !important;
      gap: 4px !important;
    }
    [${DAY_CARD_ATTR}] {
      margin: 2px 0 !important;
    }
    [${DAY_CARD_ATTR}] .MuiCardContent-root {
      padding: 2px 4px !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableContainer-root {
      margin: 0 !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-root,
    [${DAY_CARD_ATTR}] .MuiTableCell-root div {
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-root > div,
    [${DAY_CARD_ATTR}] .MuiTableCell-root > div > div {
      padding: 0 !important;
      margin: 0 !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-root {
      padding: 2px 4px !important;
      font-size: 15px !important;
      line-height: 1.25 !important;
    }
    [${DAY_CARD_ATTR}] .MuiTypography-root {
      font-size: 15px !important;
      line-height: 1.3 !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-head {
      padding-top: 1px !important;
      padding-bottom: 1px !important;
    }
    [${DAY_CARD_ATTR}] .MuiTableCell-head .MuiTypography-root {
      font-size: 13px !important;
    }
    [${DAY_CARD_ATTR}] thead th[colspan] {
      width: auto !important;
      min-width: 0 !important;
      padding: 2px 4px !important;
      font-size: 17px !important;
      line-height: 1.25 !important;
    }
    [${DAY_CARD_ATTR}] th#start,
    [${DAY_CARD_ATTR}] td[id$="_start"] {
      width: 44px !important;
      min-width: 0 !important;
      white-space: nowrap;
    }
    [${DAY_CARD_ATTR}] th#subject,
    [${DAY_CARD_ATTR}] td[id$="_subject"] {
      width: 30% !important;
      min-width: 0 !important;
    }
    [${DAY_CARD_ATTR}] th#homework,
    [${DAY_CARD_ATTR}] td[id$="_homework"] {
      width: auto !important;
      min-width: 0 !important;
    }
    [${DAY_CARD_ATTR}] th#mark,
    [${DAY_CARD_ATTR}] td[id$="_mark"] {
      width: 38px !important;
      min-width: 0 !important;
      text-align: center;
    }
  `;
  document.head.append(style);

  function findStudentHeaderH3() {
    for (const h3 of document.querySelectorAll('h3')) {
      if (h3.textContent.trim().startsWith(STUDENT_HEADER_PREFIX)) return h3;
    }
    return null;
  }

  function hideStudentHeader() {
    const h3 = findStudentHeaderH3();
    const card = h3?.closest('.MuiCard-root');
    if (card) card.setAttribute(HIDE_ATTR, '');
  }

  function getStudentInfo() {
    const h3 = findStudentHeaderH3();
    if (!h3) return null;
    const match = h3.textContent.trim().match(STUDENT_CLASS_RE);
    if (!match) return null;
    const name = h3.parentElement?.querySelector('p')?.textContent.trim() || '';
    return { className: match[1], name };
  }

  function updateAppBarTitle() {
    const info = getStudentInfo();
    if (!info) return;
    const title = [APP_BAR_TITLE, info.className, info.name].filter(Boolean).join(', ');
    for (const h3 of document.querySelectorAll('header.MuiAppBar-root h3')) {
      if (h3.textContent.trim() !== APP_BAR_TITLE) continue;
      const textNode = h3.firstChild;
      if (textNode?.nodeType === Node.TEXT_NODE) {
        textNode.nodeValue = title;
      } else {
        h3.textContent = title;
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
    const container = document.querySelector('header.MuiAppBar-root + .MuiContainer-root');
    const removeAll = () => existing.forEach((el) => el.remove());
    if (!container) {
      removeAll();
      return;
    }

    let weekCard = null;
    let weekSpan = null;
    for (const child of container.children) {
      if (!child.classList.contains('MuiCard-root') || child.querySelector('table')) continue;
      const span = child.querySelector('.MuiTypography-bodyLgSemibold');
      if (span) {
        weekCard = child;
        weekSpan = span;
        break;
      }
    }
    if (!weekCard) {
      removeAll();
      return;
    }
    weekCard.setAttribute(HIDE_ATTR, '');

    const stack = container.querySelector(':scope > .MuiStack-root');
    const buttonGroups = stack
      ? [...stack.children].filter((el) => el.querySelector('button'))
      : [];
    const rightGroup =
      buttonGroups.find((el) =>
        [...el.querySelectorAll('button')].some((b) => b.textContent.trim() === ''),
      ) || buttonGroups[buttonGroups.length - 1];
    if (!rightGroup) {
      removeAll();
      return;
    }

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

  function refresh() {
    hideStudentHeader();
    updateAppBarTitle();
    updateDayRows();
    markDayTables();
    updateWeekLabel();
    markSummaryCard();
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

  refresh();

  const root = document.getElementById('root') || document.body;
  new MutationObserver(scheduleRefresh).observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
  });
})();
