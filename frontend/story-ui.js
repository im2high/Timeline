import {drawGraph, formatDate, formatEventDate} from "./visuals.js";

export const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
export const action = (title, key, classes = "", extra = "") =>
  `<button type="button" class="${classes}" data-action="${key}" ${extra}>${title}</button>`;
export const worldPath = (id, page = "timeline") => `/universe/${id}/${page}`;
export const detailPath = (world, kind, id) => worldPath(world, `${kind}/${id}`);
export const trackKinds = {story:"Сюжет", character:"Персонаж", era:"Эпоха", faction:"Фракция"};
export const dateAttributes = 'type="date" min="0001-01-01" max="9999-12-31"';
const blank = (text) => `<p class="empty">${text}</p>`;

export function nodeIndex(data) {
  return new Map([
    ...data.characters.map(item => [`character:${item.id}`, {id:item.id, title:item.name || "Без имени", kind:"character"}]),
    ...data.events.map(item => [`event:${item.id}`, {id:item.id, title:item.title || "Без названия", kind:"event"}]),
  ]);
}

export function eventDate(event, byId) {
  const title = event.after_event_id && byId.get(event.after_event_id)?.title;
  return formatEventDate(event, title);
}

function relatedItems(data, kind, id, byNode) {
  const key = `${kind}:${id}`;
  return data.relations.flatMap(relation => {
    const source = `${relation.source_type}:${relation.source_id}`;
    const target = `${relation.target_type}:${relation.target_id}`;
    const other = source === key ? target : target === key ? source : "";
    const node = byNode.get(other);
    return node ? [{...node, relation}] : [];
  });
}

export function periodText(edge) {
  if (edge.starts_on && edge.ends_on) return `${formatDate(edge.starts_on)} — ${formatDate(edge.ends_on)}`;
  if (edge.starts_on) return `с ${formatDate(edge.starts_on)}`;
  if (edge.ends_on) return `до ${formatDate(edge.ends_on)} включительно`;
  return "";
}

function relationCaption(edge) {
  const period = periodText(edge);
  return `${escape(edge.relation_type || "Связь")}${period ? ` · ${escape(period)}` : ""}`;
}

export function detailView(data, kind, itemId) {
  const event = kind === "event";
  const {universe, events, characters, plotlines, portrait_ids} = data;
  const item = (event ? events : characters).find(row => row.id === itemId);
  const back = `<a href="${worldPath(universe.id, event ? "timeline" : "relations")}" data-link>← ${event ? "Хронология" : "Граф связей"}</a>`;
  if (!item) return `<div class="detail-back">${back}</div>${blank("Эта запись больше недоступна.")}`;

  const title = (event ? item.title : item.name) || (event ? "Без названия" : "Без имени");
  const byEvent = new Map(events.map(item => [item.id, item]));
  const others = relatedItems(data, kind, itemId, nodeIndex(data));
  const cast = others.filter(node => node.kind === "character");
  const linkedEvents = others.filter(node => node.kind === "event");
  const tracks = event ? plotlines.filter(line => item.plotline_ids.includes(line.id)) : [];
  const hasPortrait = !event && portrait_ids.includes(item.id);
  const attach = event ? action("+ Участник", "new-relation", "plain",
    `data-target="event:${item.id}" data-source-kind="character"`) :
    action("+ Связать с событием", "new-relation", "plain", `data-source="character:${item.id}" data-target-kind="event"`);

  function linkedRow(node) {
    return `<li class="story-linked-row">
      <a href="${detailPath(universe.id, node.kind, node.id)}" data-link>${escape(node.title)}</a>
      <small>${relationCaption(node.relation)}</small>
      ${action("Редактировать связь", "edit-relation", "plain row-edit", `data-id="${node.relation.id}"`)}
    </li>`;
  }

  const personalStory = events.filter(entry => linkedEvents.some(link => link.id === entry.id));
  return `<div class="detail-back">${back}</div>
    <section class="detail-heading">
      ${hasPortrait ? `<img class="portrait-frame" alt="Портрет персонажа" src="/api/characters/${item.id}/portrait">` : ""}
      <div class="detail-title">
        <h1>${escape(title)}</h1>
        ${event ? `<p class="detail-date">${escape(eventDate(item, byEvent))}${item.place ? ` · ${escape(item.place)}` : ""}</p>` : ""}
        ${tracks.length ? `<ul class="detail-tracks">${tracks.map(line => `<li>${escape(line.title)}</li>`).join("")}</ul>` : ""}
      </div>
      ${action("Редактировать", `edit-${kind}`, "primary", `data-id="${item.id}"`)}
    </section>
    <div class="detail-grid">
      <div class="detail-column">
        <section class="notebook detail-section">
          <h2>Описание</h2>
          ${item.description ? `<p class="story-text">${escape(item.description)}</p>` : blank("Описание пока пустое.")}
        </section>
        ${event ? `<section class="detail-section note-page"><h2>Заметки автора</h2>
          <p class="story-text">${escape(item.author_notes || "Заметок пока нет.")}</p></section>
          ${linkedEvents.length ? `<section class="notebook detail-section"><h2>Связанные события</h2><ul class="story-linked">${linkedEvents.map(linkedRow).join("")}</ul></section>` : ""}` :
          `<section class="notebook detail-section">
            <header class="panel-head"><h2>Личная хронология</h2>${attach}</header>
            ${personalStory.length ? `<ol class="story-linked personal-story">${personalStory.map(entry =>
              `<li><small>${escape(eventDate(entry, byEvent))}</small>${linkedEvents.filter(link => link.id === entry.id)
                .map(link => `<div class="story-linked-row"><a href="${detailPath(universe.id, "event", entry.id)}" data-link>${escape(link.title)}</a>
                <small>${relationCaption(link.relation)}</small></div>`).join("")}</li>`).join("")}</ol>` :
              blank("Свяжи персонажа с событием, и оно появится здесь.")}
          </section>`}
      </div>
      <aside class="detail-column">
        <section class="relation-list detail-section">
          <header class="panel-head"><h2>${event ? "Участники" : "Связанные персонажи"}</h2>
            ${event ? attach : action("+ Связь", "new-relation", "plain", `data-source="character:${item.id}" data-target-kind="character"`)}</header>
          ${cast.length ? `<ul class="story-linked">${cast.map(linkedRow).join("")}</ul>` : blank("Пока никого.")}
        </section>
        ${event ? "" : `<section class="people-list detail-section"><h2>Портрет</h2>
          <form id="portrait-form"><label>Фото или иллюстрация<input type="file" name="image" accept="image/png,image/jpeg,image/webp" required></label>
          <p class="error" role="alert"></p><button type="submit">Загрузить</button>
          ${hasPortrait ? action("Убрать портрет", "portrait-remove", "plain") : ""}</form></section>`}
      </aside>
    </div>`;
}

export async function imageContent(file, longSides, maxLength) {
  if (file.size > 12 * 1024 * 1024) throw new Error("Выбери изображение до 12 МБ.");
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Подойдёт PNG, JPEG или WebP.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Не удалось открыть изображение."); });
  try {
    const canvas = document.createElement("canvas");
    for (const longSide of longSides) {
      const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL("image/webp", .75);
      const prefix = "data:image/webp;base64,";
      if (encoded.startsWith(prefix) && encoded.length - prefix.length <= maxLength) return encoded.slice(prefix.length);
    }
  } finally {
    bitmap.close();
  }
  throw new Error("Браузер не смог подготовить изображение. Попробуй изображение поменьше.");
}

export function graphItems(data, {mode = "characters", date = "", type = "", query = ""} = {}) {
  const byNode = nodeIndex(data);
  const startDates = new Map();
  for (const event of data.events) {
    const anchor = event.after_event_id && startDates.get(event.after_event_id);
    const start = event.event_date || anchor?.end || "";
    startDates.set(event.id, {start, end:event.end_date || start});
  }
  let nodes = [...byNode].flatMap(([id, node]) => (
    node.kind === "character" || (mode === "all" && (!date || startDates.get(node.id).start <= date))
  ) ? [{id, label:node.title, kind:node.kind}] : []);
  const ids = new Set(nodes.map(node => node.id));
  let edges = data.relations.map(item => ({
    ...item, source:`${item.source_type}:${item.source_id}`, target:`${item.target_type}:${item.target_id}`,
  })).filter(edge => ids.has(edge.source) && ids.has(edge.target) &&
    (!type || edge.relation_type === type) &&
    (!date || (!edge.starts_on || edge.starts_on <= date) && (!edge.ends_on || edge.ends_on >= date)));
  const matching = query.trim().toLocaleLowerCase("ru");
  if (matching || type) {
    const found = new Set(nodes.filter(node => matching && node.label.toLocaleLowerCase("ru").includes(matching))
      .map(node => node.id));
    edges = edges.filter(edge => !matching || found.has(edge.source) || found.has(edge.target));
    const linked = new Set(edges.flatMap(edge => [edge.source, edge.target]));
    nodes = nodes.filter(node => found.has(node.id) || linked.has(node.id));
  }
  return {nodes, edges};
}

export async function renderPublicView(app, api, token) {
  try {
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new Error("Проверь адрес ссылки.");
    const view = await api(`/api/share/${token}`);
    const byEvent = new Map(view.events.map(event => [event.id, event]));
    document.title = `${view.title} — Timeline`;
    app.innerHTML = `<div class="public-view stage"><div class="public-header"><a href="/" class="brand">Timeline</a><span>Только чтение</span></div>
      <header class="public-heading"><h1>${escape(view.title)}</h1><p>${escape(view.universe.title)}${view.as_of ? ` · На ${escape(formatDate(view.as_of))}` : ""}</p></header>
      ${view.view === "timeline" ? `<section class="notebook"><ol class="timeline">
        ${view.events.map(event => `<li class="time-row"><span class="time-label">${escape(eventDate(event, byEvent))}</span>
        <span class="time-dot" aria-hidden="true"></span><div class="event-card"><h2 class="event-title">${escape(event.title || "Без названия")}</h2>
        ${event.description ? `<p class="event-description">${escape(event.description)}</p>` : ""}
        ${event.place ? `<p class="tag">${escape(event.place)}</p>` : ""}</div></li>`).join("")}
      </ol></section>` : `<section class="notebook public-graph"><div class="graph-viewport" id="public-graph" tabindex="0" aria-label="Опубликованный граф"></div><div id="public-links"></div></section>`}
    </div>`;
    if (view.view === "relations") {
      const mode = view.events.length ? "all" : "characters";
      const {nodes, edges} = graphItems(view, {mode});
      const names = new Map(nodes.map(node => [node.id, node.label]));
      const viewport = app.querySelector("#public-graph");
      const links = app.querySelector("#public-links");
      let focus = "";
      const paint = () => {
        drawGraph(viewport, nodes, edges, focus, 1, {positions:view.layouts[mode]});
        links.innerHTML = `<ul class="public-link-list">${edges.filter(edge => !focus || [edge.source, edge.target].includes(focus))
          .map(edge => `<li>${escape(names.get(edge.source))} → ${escape(names.get(edge.target))}<small>${relationCaption(edge)}</small></li>`).join("")}</ul>`;
      };
      viewport.addEventListener("click", event => {
        const key = event.target.closest("[data-node]")?.dataset.node;
        if (!key) return;
        focus = focus === key ? "" : key;
        paint();
        viewport.querySelector(`[data-node="${key}"]`)?.focus({preventScroll:true});
      });
      new ResizeObserver(paint).observe(viewport);
      paint();
    }
  } catch (error) {
    app.innerHTML = `<div class="stage public-view"><h1>Публикация недоступна</h1><p>${escape(error.message)}</p><a href="/">Открыть Timeline</a></div>`;
  } finally {
    app.removeAttribute("aria-busy");
  }
}
