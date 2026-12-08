import {drawGraph, exportTimeline, formatDate} from "./visuals.js";
import {
  action, dateAttributes, detailPath, detailView, escape, eventDate,
  graphItems, imageContent, periodText, renderPublicView, trackKinds, worldPath,
} from "./story-ui.js";
import {shareDialog, shareList} from "./sharing.js";
import {
  auroraCover, demoTitle, refreshCover, settingsPayload, settingsTracks, showCoverSelection,
  worldCover, worldSettingsView, worldStart,
} from "./universe-settings.js";

const examples = [
  {key:"aurora", title:demoTitle, description:"Острова над облаками, древний маяк и экспедиция за облачную границу."},
  {key:"dune", title:"Дюна Фрэнка Герберта", description:"Хронология шести романов и связи персонажей. Есть спойлеры."},
];

const app = document.querySelector("#app");
const notice = document.querySelector("#notice");
const editor = document.querySelector("#editor");
const editorForm = document.querySelector("#editor-form");
const editorError = document.querySelector("#editor-error");
const removeButton = document.querySelector("#remove-item");
const state = {user: null, worlds: [], data: null, authMode: "login", search: "", type: "", graphMode: "characters", focus: "", zoom: 1, version: 0, plotline:"", lanes:false, graphSearch:"", graphType:"", graphDate:"", moving:false};
const brand = `<a class="brand" href="/" data-link><span class="mark" aria-hidden="true"></span>Timeline</a>`;
const route = () => {
  const match = location.pathname.match(/^\/universe\/(\d+)\/(timeline|relations|event|character|settings)(?:\/(\d+))?\/?$/);
  return match ? {id:Number(match[1]), page:match[2], itemId:Number(match[3]) || null} : {id:null, page:"home"};
};
const publicToken = location.pathname.startsWith("/share/") ? location.pathname.split("/")[2] : null;
const kinds = {
  universe: {newTitle:"Новая вселенная", editTitle:"Настройки вселенной", path:"universes"},
  event: {newTitle:"Новое событие", editTitle:"Редактировать событие", path:"events"},
  character: {newTitle:"Новый персонаж", editTitle:"Редактировать персонажа", path:"characters"},
  plotline: {newTitle:"Новая дорожка", editTitle:"Редактировать дорожку", path:"plotlines"},
  relation: {newTitle:"Новая связь", editTitle:"Редактировать связь", path:"relations"},
};

async function api(url, method = "GET", body) {
  const options = {method};
  if (body !== undefined) {
    options.headers = {"Content-Type":"application/json"};
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    const message = typeof problem.detail === "string" ? problem.detail :
      Array.isArray(problem.detail) ? "Проверьте длину и формат полей." : "Не удалось выполнить запрос.";
    throw Object.assign(new Error(message), {status: response.status});
  }
  return response.status === 204 ? null : response.json();
}

let noticeTimer;
function tell(message) {
  notice.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.replaceChildren(), 4500);
}

function handleError(error) {
  if (error.status === 401 && state.user) {
    Object.assign(state, {user:null, worlds:[], data:null, feedback:[]});
    state.version++;
    if (editor.open) editor.close();
    renderEntry();
  }
  tell(error.message === "Failed to fetch" ? "Сервер недоступен. Попробуйте ещё раз." : error.message);
}

function renderEntry() {
  const register = state.authMode === "register";
  app.innerHTML = `<div class="entry">
    <header class="entry-brand">${brand}</header>
    <div class="entry-layout">
    <section class="entry-form">
      <h1>${register ? "Создать аккаунт" : "Войти в Timeline"}</h1>
      <p>Хронология, персонажи и связи для твоих миров.</p>
      <form id="auth-form">
        <label>Имя пользователя<input name="username" autocomplete="username" required minlength="3" maxlength="50"></label>
        ${register ? '<label>Электронная почта<input name="email" type="email" autocomplete="email" required maxlength="100"></label>' : ""}
        <label>Пароль<input type="password" name="password" required minlength="8" maxlength="128" autocomplete="${register ? "new-password" : "current-password"}"></label>
        <p class="error" role="alert"></p><button class="primary" type="submit">${register ? "Зарегистрироваться" : "Войти"}</button>
      </form>
      ${action(register ? "Уже есть аккаунт" : "Создать аккаунт", "switch-auth", "plain")}
    </section>
    <figure class="entry-cover">${auroraCover}<figcaption>Из мира «Архипелаг Аврора»</figcaption></figure>
    </div></div>`;
}

function renderShell() {
  const {id} = route();
  const world = state.worlds.find(item => item.id === id);
  const links = state.worlds.map(item => `
    <li><a href="${worldStart(item)}" ${item.id === id ? 'aria-current="true"' : ""} data-link>${escape(item.title || "Без названия")}</a></li>`).join("");
  app.innerHTML = `<div class="shell">
    <header class="topbar">
      <div class="topbar-inner">
        ${brand}
        <details class="world-switch">
          <summary>${world ? escape(world.title || "Без названия") : "Мои вселенные"}</summary>
          <div class="world-menu">
            <a href="/" data-link>Все вселенные</a>
            ${links ? `<ul>${links}</ul>` : ""}
            ${world ? `<a href="${worldPath(world.id, "settings")}" data-link>Настройки этой вселенной</a>` : ""}
            ${action("+ Новая вселенная", "new-universe", "plain")}
          </div>
        </details>
        <div class="profile"><span>${escape(state.user.username)}</span>${action("Выйти", "logout", "plain")}</div>
      </div>
    </header>
    <div class="stage" id="stage"></div>
  </div>`;
}

function renderHome() {
  const worlds = state.worlds.map(world => {
    const cover = worldCover(world);
    return `
    <a class="world-card" href="${worldStart(world)}" data-link>
      ${cover ? `<div class="card-cover">${cover}</div>` : ""}
      <div class="world-card-copy"><h2>${escape(world.title || "Без названия")}</h2><p>${escape(world.description)}</p></div>
      <span class="card-arrow nav-chevron" aria-hidden="true"></span>
    </a>`;
  }).join("");
  const exampleCards = examples.map(({key, title, description}) => {
    const alreadyAdded = state.worlds.some(world => world.title === title);
    const label = alreadyAdded ? "Создать ещё одну копию" : "Открыть пример";
    return `
      <div class="demo-example">
        <h3>${escape(title)}</h3>
        <p>${escape(description)}</p>
        ${action(label, "demo", "plain", `data-example="${key}" aria-label="${label} «${escape(title)}»"`)}
      </div>`;
  }).join("");
  const history = (state.feedback ?? []).map(item => `<div><small>${formatDate(item.created_at)}</small><p>${escape(item.message)}</p></div>`).join("");
  document.querySelector("#stage").innerHTML = `
    <section class="home-heading">
      <h1>Мои вселенные</h1>
      ${action("+ Новая вселенная", "new-universe", "primary")}
    </section>
    ${worlds ? `<div class="home-worlds">${worlds}</div>` : '<p class="home-empty">Создай первую вселенную или попробуй редактор на готовом примере.</p>'}
    <section class="demo-note" aria-labelledby="demo-heading">
      <h2 id="demo-heading">Готовые примеры</h2>
      ${exampleCards}
    </section>
    <details class="feedback">
      <summary>Обратная связь</summary>
      <form id="feedback-form"><label>Что стоит улучшить?<textarea name="message" minlength="5" maxlength="1500" required></textarea></label>
        <p class="error" role="alert"></p><button type="submit">Отправить</button></form>
      ${history ? `<div class="feedback-history"><h3>Твои сообщения</h3>${history}</div>` : ""}
    </details>`;
}

function stats(events, characters, relations) {
  const items = [
    [events, "событие", "события", "событий"],
    [characters, "персонаж", "персонажа", "персонажей"],
    [relations, "связь", "связи", "связей"],
  ];
  const plural = new Intl.PluralRules("ru");
  const forms = {one: 0, few: 1, many: 2, other: 2};
  return `<ul class="stats">${items.map(([count, ...labels]) =>
    `<li><strong>${count}</strong> ${labels[forms[plural.select(count)]]}</li>`).join("")}</ul>`;
}

function renderWorld() {
  const {id, page, itemId} = route();
  const {universe, events, characters, relations} = state.data;
  document.title = `${universe.title} — Timeline`;
  if (page === "settings") {
    document.querySelector("#stage").innerHTML = worldSettingsView(state.data);
    loadSettingsShares(universe.id);
    return;
  }
  if (page === "event" || page === "character") {
    document.querySelector("#stage").innerHTML = detailView(state.data, page, itemId);
    return;
  }
  const cover = worldCover(universe);
  document.querySelector("#stage").innerHTML = `
    <section class="world-heading">
      <div class="world-heading-copy">
        <h1>${escape(universe.title || "Без названия")}</h1>
        <p>${escape(universe.description)}</p>
        <div class="world-heading-meta">
          ${stats(events.length, characters.length, relations.length)}
          <a class="settings" href="${worldPath(id, "settings")}" aria-label="Настройки вселенной" data-link>Настройки</a>
        </div>
      </div>
      ${cover ? `<figure class="world-cover">${cover}</figure>` : ""}
    </section>
    <div class="world-toolbar">
      <nav class="tabs" aria-label="Разделы вселенной">
        <a href="${worldPath(id)}" class="${page === "timeline" ? "active" : ""}" ${page === "timeline" ? 'aria-current="page"' : ""} data-link>Хронология</a>
        <a href="${worldPath(id, "relations")}" class="${page === "relations" ? "active" : ""}" ${page === "relations" ? 'aria-current="page"' : ""} data-link>Граф связей</a>
      </nav>
      <div class="world-actions">${action("Ссылка для чтения", "share", "plain")}
        ${page === "relations" ? action("+ Добавить связь", "new-relation", "primary") : action("+ Добавить событие", "new-event", "primary")}</div>
    </div>
    <div class="workspace-grid ${page === "relations" ? "with-graph" : ""}">${page === "timeline" ? timelinePanel() : graphPanel()}${asidePanel(page)}</div>`;
  if (page === "timeline") paintTimeline();
  else paintGraph();
}

async function loadSettingsShares(id) {
  const list = document.querySelector("#settings-shares");
  if (!list) return;
  try {
    const shares = await api(`/api/universes/${id}/shares`);
    if (!list.isConnected) return;
    list.innerHTML = shares.length ? shareList(shares, "settings-revoke-share") :
      '<p class="side-foot">Активных ссылок пока нет.</p>';
  } catch (error) {
    if (!list.isConnected) return;
    list.replaceChildren();
    const message = document.createElement("p");
    message.className = "error";
    message.textContent = error.message;
    list.append(message);
  }
}

async function refreshPlotlines() {
  const {id, page} = route();
  if (page !== "settings") return loadPage();
  const tracks = document.querySelector("#settings-tracks");
  const data = await api(`/api/universes/${id}/workspace`);
  if (!tracks?.isConnected) return;
  state.data = data;
  tracks.innerHTML = settingsTracks(data.plotlines);
}

function timelinePanel() {
  const types = [...new Set(state.data.events.map(event => event.event_type).filter(Boolean))].sort();
  return `<section class="panel notebook timeline-panel">
    <h2 class="sr-only">Хронология</h2>
    <div class="filters"><input id="search-events" type="search" aria-label="Поиск по событиям" placeholder="Поиск по событиям" value="${escape(state.search)}">
      <select id="type-events" aria-label="Тип события"><option value="">Все типы</option>
        ${types.map(type => `<option ${type === state.type ? "selected" : ""}>${escape(type)}</option>`).join("")}</select>
      <div class="export-actions">${action("PNG", "export", "plain", 'aria-label="Экспорт PNG"')}${action("Печать / PDF", "print", "plain")}</div>
    </div>
    ${state.data.plotlines.length ? `<div class="track-controls">
      <select id="plotline-filter" aria-label="Сюжетная дорожка">
        <option value="">Все дорожки</option>
        ${state.data.plotlines.map(line => `<option value="${line.id}" ${state.plotline === String(line.id) ? "selected" : ""}>${escape(line.title)}</option>`).join("")}
        <option value="none" ${state.plotline === "none" ? "selected" : ""}>Без дорожки</option>
      </select>
      ${action("Вид по дорожкам", "lane-mode", "plain", `aria-pressed="${state.lanes}"`)}
    </div>` : ""}
    <div id="timeline-results"></div>
  </section>`;
}

function visibleEvents() {
  const query = state.search.trim().toLocaleLowerCase("ru");
  const byEvent = new Map(state.data.events.map(event => [event.id, event]));
  return state.data.events.filter(event => (!state.type || event.event_type === state.type) &&
    (!state.plotline || (state.plotline === "none" ? !event.plotline_ids.length : event.plotline_ids.includes(Number(state.plotline)))) &&
    (!query || [event.title, event.description, event.event_type, event.place, event.event_date, event.end_date, eventDate(event, byEvent)]
      .join(" ").toLocaleLowerCase("ru").includes(query)));
}

function timelineDate(event, byEvent) {
  if (event.date_label || event.end_date || event.after_event_id || !event.event_date) {
    return `<span class="time-label">${escape(eventDate(event, byEvent))}</span>`;
  }
  const date = formatDate(event.event_date);
  const split = date.lastIndexOf(" ");
  return `<time class="time-label" datetime="${event.event_date}"><span>${date.slice(0, split)}</span><small>${date.slice(split + 1)}</small></time>`;
}

function paintTimeline() {
  const events = visibleEvents();
  const {universe, plotlines} = state.data;
  const byEvent = new Map(state.data.events.map(event => [event.id, event]));
  const card = (event, compact = false) => `<a class="event-card" href="${detailPath(universe.id, "event", event.id)}" data-link>
    ${compact ? `<small class="lane-date">${escape(eventDate(event, byEvent))}</small>` : ""}
    <span class="event-title">${escape(event.title || "Без названия")}</span>
    ${!compact && event.description ? `<span class="event-description">${escape(event.description)}</span>` : ""}
    ${event.event_type ? `<span class="tag">${escape(event.event_type)}</span>` : ""}
  </a>`;
  const groups = state.lanes && plotlines.length ? [
    ...plotlines.filter(line => !state.plotline || state.plotline === String(line.id))
      .map(line => ({title:line.title, kind:trackKinds[line.kind], events:events.filter(event => event.plotline_ids.includes(line.id))})),
    ...(!state.plotline || state.plotline === "none" ?
      [{title:"Без дорожки", kind:"", events:events.filter(event => !event.plotline_ids.length)}] : []),
  ].filter(group => group.events.length) : [];
  document.querySelector("#timeline-results").innerHTML = events.length
    ? groups.length ? `<div class="lanes" tabindex="0" aria-label="Сюжетные дорожки">${groups.map(group =>
      `<section class="lane"><h3>${escape(group.title)}</h3>${group.kind ? `<small>${group.kind}</small>` : ""}
      <ol>${group.events.map(event => `<li>${card(event, true)}</li>`).join("")}</ol></section>`).join("")}</div>`
      : `<ol class="timeline">${events.map(event => `<li class="time-row">${timelineDate(event, byEvent)}<span class="time-dot" aria-hidden="true"></span>
      ${card(event)}</li>`).join("")}</ol>`
    : `<p class="empty">${state.data.events.length ? "По этим фильтрам ничего нет." : "Добавьте первое событие."}</p>`;
}

function graphPanel() {
  const types = [...new Set(state.data.relations.map(edge => edge.relation_type).filter(Boolean))].sort();
  return `<section class="panel notebook graph-panel">
    <h2 class="sr-only">Граф связей</h2>
    <div class="graph-controls">
      <select id="graph-mode" aria-label="Состав графа">
        <option value="characters" ${state.graphMode === "characters" ? "selected" : ""}>Персонажи</option>
        <option value="all" ${state.graphMode === "all" ? "selected" : ""}>Персонажи и события</option>
      </select>
      <div class="zoom-controls" role="group" aria-label="Масштаб графа">
        ${action("−", "zoom-out", "icon-btn", 'aria-label="Уменьшить"')}
        ${action("100%", "zoom-reset", "plain", 'aria-label="Сбросить масштаб"')}
        ${action("+", "zoom-in", "icon-btn", 'aria-label="Увеличить"')}
      </div>
    </div>
    <div class="graph-filters">
      <label>Узел<input id="graph-search" type="search" placeholder="Имя или событие" value="${escape(state.graphSearch)}"></label>
      <label>Тип связи<select id="graph-type"><option value="">Все связи</option>
        ${types.map(type => `<option ${state.graphType === type ? "selected" : ""}>${escape(type)}</option>`).join("")}</select></label>
      <label>Граф на дату<input id="graph-date" ${dateAttributes} value="${escape(state.graphDate)}" aria-describedby="graph-date-hint"></label>
    </div>
    <div id="graph-date-hint" class="sr-only">Связи без периода видны на любой дате.</div>
    <div class="graph-tools">
      ${action(state.moving ? "Закончить расстановку" : "Расставить узлы", "layout-mode", "plain", `aria-pressed="${state.moving}"`)}
      ${action("Сбросить раскладку", "layout-reset", "plain")}
      <small id="layout-hint" ${state.moving ? "" : "hidden"}>Перетаскивай мышью или стрелками на клавиатуре.</small>
    </div>
    <div class="graph-viewport" id="graph" tabindex="0" aria-label="Область графа"></div>
    <div class="graph-legend"></div>
  </section>`;
}

function currentGraph() {
  return graphItems(state.data, {
    mode:state.graphMode, query:state.graphSearch, type:state.graphType, date:state.graphDate,
  });
}

const pendingPositions = new Map();
function savePosition(key, coordinates) {
  const data = state.data;
  const world = data.universe.id;
  const mode = state.graphMode;
  const cacheKey = `${world}/${mode}/${key}`;
  const [node_type, id] = key.split(":");
  const layouts = data.layouts[mode];
  const previous = layouts[key];
  layouts[key] = coordinates;
  const pending = (pendingPositions.get(cacheKey) || Promise.resolve()).then(() =>
    api(`/api/universes/${world}/graph-layout/${mode}`, "PUT", {node_type, node_id:Number(id), ...coordinates})
  ).catch(error => {
    if (layouts[key] === coordinates) {
      if (previous) layouts[key] = previous;
      else delete layouts[key];
      if (state.data === data) paintGraph();
    }
    handleError(error);
  }).finally(() => {
    if (pendingPositions.get(cacheKey) === pending) pendingPositions.delete(cacheKey);
  });
  pendingPositions.set(cacheKey, pending);
}

function paintGraph() {
  const viewport = document.querySelector("#graph");
  if (!viewport) return;
  const {nodes, edges} = currentGraph();
  if (!nodes.some(node => node.id === state.focus)) state.focus = "";
  drawGraph(viewport, nodes, edges, state.focus, state.zoom, {
    positions:state.data.layouts[state.graphMode], onMove:state.moving ? savePosition : null,
  });
  const mode = document.querySelector('[data-action="layout-mode"]');
  mode.textContent = state.moving ? "Закончить расстановку" : "Расставить узлы";
  mode.setAttribute("aria-pressed", String(state.moving));
  document.querySelector("#layout-hint").hidden = !state.moving;
  document.querySelector('[data-action="layout-reset"]').hidden =
    !state.moving && !Object.keys(state.data.layouts[state.graphMode]).length;
  document.querySelector(".graph-legend").innerHTML = '<span><i class="legend-dot"></i>Персонаж</span>' +
    (state.graphMode === "all" ? '<span><i class="legend-dot event"></i>Событие</span>' : "");
  document.querySelector('[data-action="zoom-reset"]').textContent = `${Math.round(state.zoom * 100)}%`;
  const info = document.querySelector("#graph-information");
  const names = new Map(nodes.map(node => [node.id, node.label]));
  const filtered = edges.filter(edge => !state.focus || edge.source === state.focus || edge.target === state.focus);
  const [kind, id] = state.focus.split(":");
  info.innerHTML = `<h2>${state.focus ? escape(names.get(state.focus)) : "Связи"}</h2>
    ${state.focus ? `<div class="home-actions side-divider"><a class="node-detail" href="${detailPath(state.data.universe.id, kind, id)}" data-link>Открыть страницу</a>${action("Снять выбор", "unfocus", "plain")}</div>` : ""}
    ${filtered.length ? `<ul class="side-list">${filtered.map(edge => `<li><button type="button" class="list-button" data-action="edit-relation" data-id="${edge.id}">
      <span>${escape(edge.relation_type || "Связь")}<span class="caption">${escape(names.get(edge.source))} → ${escape(names.get(edge.target))}</span>${periodText(edge) ? `<span class="caption">${escape(periodText(edge))}</span>` : ""}</span></button></li>`).join("")}</ul>` : '<p class="side-foot">Связей в этом представлении пока нет.</p>'}`;
}

function asidePanel(page) {
  const people = state.data.characters;
  return `<aside class="workspace-aside">
    ${page === "relations" ? '<section class="relation-list" id="graph-information"></section>' : ""}
    ${page === "timeline" ? `<section class="people-list">
      <div class="panel-head"><h2>Сюжетные дорожки</h2>${action("+", "new-plotline", "icon-btn", 'aria-label="Добавить дорожку"')}</div>
      ${state.data.plotlines.length ? `<ul class="side-list">${state.data.plotlines.map(line => `<li>
        <button class="list-button" type="button" data-action="edit-plotline" data-id="${line.id}"><span>${escape(line.title)}
        <span class="caption">${trackKinds[line.kind]}</span></span></button></li>`).join("")}</ul>` :
        '<p class="side-foot">Добавь дорожку для героя, эпохи, фракции или сюжетной линии.</p>'}
    </section>` : ""}
    <section class="people-list"><div class="panel-head"><h2>Персонажи</h2>${action("+", "new-character", "icon-btn", 'aria-label="Добавить персонажа"')}</div>
    <div class="aside-body">
      ${people.length ? `<ul class="side-list">${people.map(person => `<li><a class="list-button character-link" href="${detailPath(state.data.universe.id, "character", person.id)}" data-link>
        <span>${escape(person.name || "Без имени")}</span></a></li>`).join("")}</ul>`
        : '<p class="side-foot">Добавьте персонажа, чтобы связать его с другими героями.</p>'}
    </div></section>
  </aside>`;
}

async function loadPage({refreshWorlds = false} = {}) {
  const version = ++state.version;
  const {id} = route();
  try {
    const [worlds, data, feedback] = await Promise.all([
      refreshWorlds ? api("/api/universes/") : state.worlds,
      id ? api(`/api/universes/${id}/workspace`) : null,
      id ? null : api("/api/feedback"),
    ]);
    if (version !== state.version) return;
    Object.assign(state, {worlds, data, feedback});
    if (state.type && !data?.events.some(event => event.event_type === state.type)) state.type = "";
    if (state.plotline && state.plotline !== "none" && !data?.plotlines.some(line => String(line.id) === state.plotline)) state.plotline = "";
    if (state.graphType && !data?.relations.some(edge => edge.relation_type === state.graphType)) state.graphType = "";
    if (state.focus && (!data || !currentGraph().nodes.some(node => node.id === state.focus))) state.focus = "";
    renderShell();
    if (id) renderWorld();
    else {
      document.title = "Timeline — студия историй";
      renderHome();
    }
  } catch (error) {
    if (version !== state.version) return;
    if (error.status === 404 && id) {
      tell("Вселенная не найдена.");
      return navigate("/", true);
    }
    handleError(error);
    if (state.user && !state.data) {
      renderShell();
      document.querySelector("#stage").innerHTML = '<p class="empty">Не удалось загрузить страницу. <a href="/" data-link>Вернуться к вселенным</a></p>';
    }
  } finally {
    app.removeAttribute("aria-busy");
  }
}

function navigate(url, replace = false) {
  const previous = route();
  if (new URL(url, location.href).pathname !== location.pathname) history[replace ? "replaceState" : "pushState"]({}, "", url);
  const current = route();
  if (previous.id !== current.id) {
    resetFilters();
    state.data = null;
    if (state.user) {
      renderShell();
      document.querySelector("#stage").innerHTML = '<p class="empty" role="status">Загрузка…</p>';
    }
  }
  if (state.user) return loadPage();
}

function resetFilters() {
  Object.assign(state, {
    search:"", type:"", focus:"", graphMode:"characters", zoom:1, plotline:"",
    lanes:false, graphSearch:"", graphType:"", graphDate:"", moving:false,
  });
}

const labelInput = (label, name, value, props = "") => `<label>${label}<input name="${name}" value="${escape(value)}" ${props}></label>`;
const description = value => `<label>Описание<textarea name="description" maxlength="4000">${escape(value)}</textarea></label>`;
let editing = null;

function openEditor(kind, id, preset = {}) {
  const config = kinds[kind];
  const list = kind === "universe" ? state.worlds : state.data?.[config.path];
  const item = id ? list.find(row => row.id === Number(id)) : null;
  if (kind === "relation" && state.data.characters.length + state.data.events.length < 2) {
    tell("Сначала добавьте хотя бы два узла — персонажей или события.");
    return;
  }
  app.querySelector(".world-switch")?.removeAttribute("open");
  editing = {kind, item, universeId:state.data?.universe.id};
  document.querySelector("#editor-title").textContent = item ? config.editTitle : config.newTitle;
  const name = kind === "character" ? "name" : "title";
  const fields = document.querySelector("#editor-fields");
  if (kind === "relation") {
    const nodes = [
      ...state.data.characters.map(person => [`character:${person.id}`, `Персонаж · ${person.name}`]),
      ...state.data.events.map(event => [`event:${event.id}`, `Событие · ${event.title}`]),
    ];
    const select = (title, field) => {
      const value = item ? `${item[field + "_type"]}:${item[field + "_id"]}` : (preset[field] || "");
      const candidates = preset[field + "Kind"] ? nodes.filter(([key]) => key.startsWith(preset[field + "Kind"] + ":")) : nodes;
      return `<label>${title}<select name="${field}" required><option value="">Выбери узел</option>${candidates.map(([key, label]) =>
        `<option value="${key}" ${key === value ? "selected" : ""}>${escape(label)}</option>`).join("")}</select></label>`;
    };
    fields.innerHTML = select("От кого или чего", "source") + select("К кому или чему", "target") +
      labelInput(preset.sourceKind === "character" ? "Роль участника" : "Тип связи", "relation_type", item?.relation_type,
        'required maxlength="50" placeholder="Например, «союзники»"') +
      `<div class="field-pair">${labelInput("Действует с", "starts_on", item?.starts_on, dateAttributes)}
        ${labelInput("Действует до", "ends_on", item?.ends_on, dateAttributes)}</div>`;
  } else if (kind === "plotline") {
    fields.innerHTML = labelInput("Название", "title", item?.title, 'required maxlength="100"') + `
      <label>Вид дорожки<select name="kind">${Object.entries(trackKinds).map(([key, text]) =>
        `<option value="${key}" ${item?.kind === key ? "selected" : ""}>${text}</option>`).join("")}</select></label>`;
  } else {
    fields.innerHTML = labelInput(kind === "character" ? "Имя" : "Название", name, item?.[name], 'required maxlength="100"') +
      description(item?.description);
    if (kind === "event") {
      const tracks = state.data.plotlines;
      const anchors = state.data.events.filter(event => event.id !== item?.id);
      fields.innerHTML += `<div class="field-pair">
        ${labelInput("Дата начала", "event_date", item?.event_date, dateAttributes)}
        ${labelInput("Дата окончания", "end_date", item?.end_date, dateAttributes)}
      </div>
      ${labelInput("Дата словами", "date_label", item?.date_label, 'maxlength="100" placeholder="Например, зима 2171"')}
      ${anchors.length ? `<label>Или после события<select name="after_event_id"><option value="">Без привязки</option>
        ${anchors.map(event => `<option value="${event.id}" ${item?.after_event_id === event.id ? "selected" : ""}>${escape(event.title || "Без названия")}</option>`).join("")}
      </select></label>` : ""}
      ${labelInput("Место", "place", item?.place, 'maxlength="100"')}
      ${labelInput("Тип события", "event_type", item?.event_type, 'maxlength="50"')}
      ${tracks.length ? `<fieldset class="track-picker"><legend>Сюжетные дорожки</legend>${tracks.map(line =>
        `<label class="check-row"><input type="checkbox" name="plotline_ids" value="${line.id}" ${item?.plotline_ids.includes(line.id) ? "checked" : ""}>
          <span>${escape(line.title)}</span></label>`).join("")}</fieldset>` : ""}
      <label>Заметки автора<textarea name="author_notes" maxlength="4000">${escape(item?.author_notes)}</textarea></label>`;
      const start = fields.querySelector('[name="event_date"]');
      const end = fields.querySelector('[name="end_date"]');
      const after = fields.querySelector('[name="after_event_id"]');
      const syncDates = () => {
        start.disabled = Boolean(after?.value);
        end.disabled = !start.value || start.disabled;
        if (after) after.disabled = Boolean(start.value);
      };
      start.addEventListener("change", syncDates);
      after?.addEventListener("change", syncDates);
      syncDates();
    }
  }
  removeButton.hidden = !item;
  editorError.textContent = "";
  editor.showModal();
  fields.querySelector("input, select")?.focus();
}

function editPayload(form, kind) {
  const values = new FormData(form);
  const data = Object.fromEntries(values);
  if (kind === "plotline") return data;
  if (kind !== "relation") {
    if (!data.description.trim()) data.description = null;
    if (kind === "event") {
      for (const key of ["event_date", "end_date", "event_type", "date_label", "place", "author_notes"]) {
        data[key] = data[key]?.trim() || null;
      }
      data.after_event_id = Number(data.after_event_id) || null;
      data.plotline_ids = values.getAll("plotline_ids").map(Number);
    }
    return data;
  }
  const [source_type, source] = data.source.split(":");
  const [target_type, target] = data.target.split(":");
  return {
    source_type, source_id:Number(source), target_type, target_id:Number(target), relation_type:data.relation_type,
    starts_on:data.starts_on || null, ends_on:data.ends_on || null,
  };
}

async function busy(button, operation, onError = handleError) {
  button.disabled = true;
  try { await operation(); }
  catch (error) {
    if (error.status === 401 && state.user) handleError(error);
    else onError(error);
  } finally { button.disabled = false; }
}

editorForm.addEventListener("submit", event => {
  event.preventDefault();
  const {kind, item, universeId} = editing;
  const resource = kinds[kind].path;
  const payload = editPayload(editorForm, kind);
  if (!item && kind !== "universe" && kind !== "plotline") payload.universe_id = universeId;
  const url = !item && kind === "plotline" ? `/api/universes/${universeId}/plotlines` : `/api/${resource}/${item ? item.id : ""}`;
  busy(event.submitter, async () => {
    const saved = await api(url, item ? "PUT" : "POST", payload);
    editor.close();
    if (kind === "universe") {
      if (item) state.worlds = state.worlds.map(world => world.id === saved.id ? saved : world);
      else {
        state.worlds.push(saved);
        return navigate(worldStart(saved));
      }
    }
    if (kind === "relation" && (payload.source_type === "event" || payload.target_type === "event")) state.graphMode = "all";
    if (!item && (kind === "event" || kind === "character")) {
      await navigate(detailPath(universeId, kind, saved.id));
      tell("Запись добавлена.");
      return;
    }
    if (kind === "plotline") await refreshPlotlines();
    else await loadPage();
    tell("Изменения сохранены.");
  }, error => { editorError.textContent = error.message; });
});

removeButton.addEventListener("click", () => {
  const {kind, item} = editing;
  const message = {
    universe:"Удалить вселенную вместе с её событиями, персонажами и связями?",
    event:"Удалить событие и его связи?", character:"Удалить персонажа и его связи?", relation:"Удалить связь?",
    plotline:"Удалить дорожку? Сами события останутся в хронологии.",
  }[kind];
  if (!confirm(message)) return;
  busy(removeButton, async () => {
    await api(`/api/${kinds[kind].path}/${item.id}`, "DELETE");
    editor.close();
    if (kind === "universe") {
      state.worlds = state.worlds.filter(world => world.id !== item.id);
      await navigate("/");
    } else if (route().page === kind && route().itemId === item.id) {
      await navigate(worldPath(item.universe_id, kind === "event" ? "timeline" : "relations"), true);
    } else if (kind === "plotline") await refreshPlotlines();
    else await loadPage();
    tell("Запись удалена.");
  }, error => { editorError.textContent = error.message; });
});
document.querySelector("#cancel-editor").addEventListener("click", () => editor.close());

app.addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  const errorMessage = form.querySelector(".error");
  errorMessage.textContent = "";
  if (form.id === "world-settings-form") {
    const id = route().id;
    busy(event.submitter, async () => {
      const payload = await settingsPayload(form);
      const saved = await api(`/api/universes/${id}`, "PUT", payload);
      if ("cover_content" in payload) refreshCover(id);
      state.worlds = state.worlds.map(world => world.id === id ? saved : world);
      if (route().id === id && route().page === "settings" && state.data) {
        state.data.universe = saved;
        renderShell();
        renderWorld();
        app.querySelector("#world-settings-form button[type=submit]")?.focus({preventScroll:true});
      }
      tell("Настройки сохранены.");
    }, error => { errorMessage.textContent = error.message; });
    return;
  }
  const payload = Object.fromEntries(new FormData(form));
  if (form.id === "auth-form") {
    busy(event.submitter, async () => {
      state.user = await api(`/api/auth/${state.authMode}`, "POST", payload);
      await loadPage({refreshWorlds:true});
    }, error => { errorMessage.textContent = error.message; });
  } else if (form.id === "portrait-form") {
    const item = route().itemId;
    busy(event.submitter, async () => {
      const content = await imageContent(payload.image, [420, 320, 240, 175], 56_000);
      await api(`/api/characters/${item}/portrait`, "PUT", {content});
      if (route().page === "character" && route().itemId === item) await loadPage();
      tell("Портрет сохранён.");
    }, error => { errorMessage.textContent = error.message; });
  } else if (form.id === "feedback-form") {
    busy(event.submitter, async () => {
      await api("/api/feedback", "POST", payload);
      await loadPage();
      tell("Сообщение сохранено.");
    }, error => { errorMessage.textContent = error.message; });
  }
});

const openShare = shareDialog(api, tell);

app.addEventListener("click", event => {
  const menu = app.querySelector(".world-switch[open]");
  if (menu && !menu.contains(event.target)) menu.open = false;
  const link = event.target.closest("[data-link]");
  if (link && state.user && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    navigate(link.getAttribute("href"));
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const key = button.dataset.action;
  if (key.startsWith("new-") || key.startsWith("edit-")) {
    openEditor(key.split("-")[1], button.dataset.id, button.dataset);
  } else if (key === "settings-cover-remove") {
    const form = button.form;
    if (form.elements.cover.files.length) form.elements.cover.value = "";
    else form.elements.cover_remove.value = form.elements.cover_remove.value ? "" : "1";
    showCoverSelection(form, state.data.universe);
  } else if (key === "settings-revoke-share") {
    if (!confirm("Отозвать ссылку? Она перестанет открываться.")) return;
    const world = route().id;
    busy(button, async () => {
      await api(`/api/shares/${button.dataset.id}`, "DELETE");
      if (route().id === world && route().page === "settings") await loadSettingsShares(world);
      tell("Ссылка отозвана.");
    });
  } else if (key === "settings-delete-world") {
    if (!confirm("Удалить вселенную вместе с её событиями, персонажами, связями и ссылками для чтения?")) return;
    const id = route().id;
    busy(button, async () => {
      await api(`/api/universes/${id}`, "DELETE");
      state.worlds = state.worlds.filter(world => world.id !== id);
      if (route().id === id) await navigate("/", true);
      tell("Вселенная удалена.");
    });
  } else if (key === "lane-mode") {
    state.lanes = !state.lanes;
    button.setAttribute("aria-pressed", String(state.lanes));
    paintTimeline();
  } else if (key === "layout-mode") {
    state.moving = !state.moving;
    paintGraph();
  } else if (key === "layout-reset") {
    const {data, graphMode} = state;
    if (!Object.keys(data.layouts[graphMode]).length) return tell("Сейчас используется обычная раскладка.");
    if (!confirm("Вернуть узлы к обычной раскладке?")) return;
    busy(button, async () => {
      const prefix = `${data.universe.id}/${graphMode}/`;
      await Promise.all([...pendingPositions.entries()].filter(([key]) => key.startsWith(prefix)).map(([, task]) => task));
      await api(`/api/universes/${data.universe.id}/graph-layout/${graphMode}`, "DELETE");
      data.layouts[graphMode] = {};
      if (state.data === data) paintGraph();
    });
  } else if (key === "share") {
    const view = route().page;
    openShare({data:state.data, view, events:view === "timeline" ? visibleEvents() : [],
      graph:view === "relations" ? currentGraph() : null, date:view === "relations" ? state.graphDate : ""});
  } else if (key === "portrait-remove") {
    const id = route().itemId;
    if (!confirm("Убрать портрет персонажа?")) return;
    busy(button, async () => {
      await api(`/api/characters/${id}/portrait`, "DELETE");
      if (route().page === "character" && route().itemId === id) await loadPage();
    });
  } else if (key === "switch-auth") {
    state.authMode = state.authMode === "login" ? "register" : "login";
    renderEntry();
    app.querySelector("input")?.focus();
  } else if (key === "logout") {
    busy(button, async () => {
      await api("/api/auth/logout", "POST");
      Object.assign(state, {user:null, worlds:[], data:null, feedback:[], authMode:"login"});
      state.version++;
      resetFilters();
      history.replaceState({}, "", "/");
      document.title = "Timeline — студия историй";
      renderEntry();
    });
  } else if (key === "demo") {
    busy(button, async () => {
      const world = await api(`/api/demo?example=${button.dataset.example}`, "POST");
      state.worlds.push(world);
      await navigate(worldStart(world));
    });
  } else if (key === "graph-node" || key === "unfocus") {
    state.focus = state.focus === button.dataset.node ? "" : (button.dataset.node ?? "");
    paintGraph();
    if (button.dataset.node) document.querySelector(`[data-node="${button.dataset.node}"]`)?.focus({preventScroll:true});
  } else if (key.startsWith("zoom-")) {
    state.zoom = key === "zoom-reset" ? 1 : Math.min(1.6, Math.max(.6, state.zoom + (key === "zoom-in" ? .2 : -.2)));
    paintGraph();
  } else if (key === "export" && state.data) {
    const names = new Map(state.data.events.map(item => [item.id, item.title]));
    busy(button, () => exportTimeline(state.data.universe, visibleEvents(), names));
  } else if (key === "print") window.print();
});

app.addEventListener("keydown", event => {
  const menu = event.target.closest(".world-switch[open]");
  if (event.key === "Escape" && menu) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});

app.addEventListener("input", event => {
  if (event.target.id === "search-events") {
    state.search = event.target.value;
    paintTimeline();
  } else if (event.target.id === "graph-search") {
    state.graphSearch = event.target.value;
    paintGraph();
  }
});
app.addEventListener("change", event => {
  if (event.target.name === "cover" && event.target.form?.id === "world-settings-form") {
    const form = event.target.form;
    form.elements.cover_remove.value = "";
    showCoverSelection(form, state.data.universe);
  } else if (event.target.id === "type-events") {
    state.type = event.target.value;
    paintTimeline();
  } else if (event.target.id === "plotline-filter") {
    state.plotline = event.target.value;
    paintTimeline();
  } else if (event.target.id === "graph-type" || event.target.id === "graph-date") {
    state[event.target.id === "graph-type" ? "graphType" : "graphDate"] = event.target.value;
    paintGraph();
  } else if (event.target.id === "graph-mode") {
    state.graphMode = event.target.value;
    state.focus = "";
    paintGraph();
  }
});
window.addEventListener("popstate", () => {
  resetFilters();
  state.data = null;
  if (state.user) {
    renderShell();
    loadPage();
  }
});
window.addEventListener("resize", () => {
  if (route().page === "relations" && state.data?.universe.id === route().id) paintGraph();
});

if (publicToken !== null) {
  await renderPublicView(app, api, publicToken);
} else {
  try {
    state.user = await api("/api/auth/me");
    await loadPage({refreshWorlds:true});
  } catch (error) {
    renderEntry();
    app.removeAttribute("aria-busy");
    if (error.status !== 401) handleError(error);
  }
}
