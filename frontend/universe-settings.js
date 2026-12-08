import {action, escape, imageContent, trackKinds, worldPath} from "./story-ui.js";

export const demoTitle = "Архипелаг Аврора";
export const auroraCover = '<img class="aurora-cover" src="/static/assets/aurora.webp" alt="" width="1050" height="700">';
const coverRevisions = new Map();

export function refreshCover(id) {
  coverRevisions.set(id, Date.now());
}

export function worldStart(world) {
  return worldPath(world.id, world.default_view || "timeline");
}

export function worldCover(world) {
  if (world.has_cover) {
    const revision = coverRevisions.get(world.id);
    return `<img class="aurora-cover" src="/api/universes/${world.id}/cover${revision ? `?v=${revision}` : ""}" alt="">`;
  }
  return world.title === demoTitle ? auroraCover : "";
}

function coverPreview(world) {
  return worldCover(world) || '<span>Обложка не загружена</span>';
}

export function settingsTracks(lines) {
  return lines.length ? `<ul class="side-list settings-tracks">${lines.map(line => `<li>
    <button class="list-button" type="button" data-action="edit-plotline" data-id="${line.id}"><span>${escape(line.title)}
      <span class="caption">${trackKinds[line.kind]}</span></span></button>
  </li>`).join("")}</ul>` : '<p class="side-foot">Дорожек пока нет.</p>';
}

export function worldSettingsView({universe, plotlines}) {
  const {id} = universe;
  return `
    <header class="settings-heading">
      <nav class="settings-nav" aria-label="Разделы вселенной">
        <a href="${worldPath(id)}" data-link>← Хронология</a>
        <a href="${worldPath(id, "relations")}" data-link>Граф связей</a>
      </nav>
      <h1>Настройки вселенной</h1>
      <p>${escape(universe.title || "Без названия")}</p>
    </header>
    <div class="settings-grid">
      <form id="world-settings-form" class="notebook settings-card">
        <h2>Название и оформление</h2>
        <label>Название<input name="title" maxlength="100" required value="${escape(universe.title)}"></label>
        <label>Описание<textarea name="description" maxlength="4000" rows="4">${escape(universe.description)}</textarea></label>
        <label>Открывать при выборе вселенной<select name="default_view">
          <option value="timeline" ${universe.default_view !== "relations" ? "selected" : ""}>Хронологию</option>
          <option value="relations" ${universe.default_view === "relations" ? "selected" : ""}>Граф связей</option>
        </select></label>
        <div class="settings-cover">
          <div class="settings-cover-preview">${coverPreview(universe)}</div>
          <div class="settings-cover-controls">
            <label>Обложка<input name="cover" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <input name="cover_remove" type="hidden" value="">
            ${action("Убрать обложку", "settings-cover-remove", "plain", universe.has_cover ? "" : "hidden")}
          </div>
        </div>
        <p class="error" role="alert"></p>
        <button type="submit" class="primary">Сохранить настройки</button>
      </form>
      <aside class="settings-side">
        <section class="people-list settings-card">
          <header class="panel-head"><h2>Сюжетные дорожки</h2>${action("+", "new-plotline", "icon-btn", 'aria-label="Добавить дорожку"')}</header>
          <div id="settings-tracks">${settingsTracks(plotlines)}</div>
        </section>
        <section class="relation-list settings-card">
          <h2>Ссылки для чтения</h2>
          <div id="settings-shares" aria-live="polite"><p class="side-foot">Загрузка…</p></div>
          <p class="side-foot">Новые ссылки можно создать из хронологии или графа.</p>
        </section>
      </aside>
      <section class="notebook settings-card delete-world">
        <div><h2>Удаление вселенной</h2>
          <p>Вместе с ней удалятся события, персонажи, связи и ссылки для чтения.</p></div>
        ${action("Удалить вселенную", "settings-delete-world", "danger")}
      </section>
    </div>`;
}

export function showCoverSelection(form, world) {
  const file = form.elements.cover.files[0];
  const removing = Boolean(form.elements.cover_remove.value);
  const preview = form.querySelector(".settings-cover-preview");
  const button = form.querySelector('[data-action="settings-cover-remove"]');
  if (file) {
    const url = URL.createObjectURL(file);
    const image = document.createElement("img");
    image.className = "aurora-cover";
    image.alt = "";
    image.onload = image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
    preview.replaceChildren(image);
  } else preview.innerHTML = coverPreview(removing ? {...world, has_cover:false} : world);
  button.hidden = !file && !world.has_cover;
  button.textContent = file ? "Сбросить выбор" : removing ? "Оставить текущую" : "Убрать обложку";
}

export async function settingsPayload(form) {
  const values = new FormData(form);
  const payload = {
    title:values.get("title"), description:values.get("description").trim() || null,
    default_view:values.get("default_view"),
  };
  const file = form.elements.cover.files[0];
  if (file) payload.cover_content = await imageContent(file, [820, 650, 500, 360], 38_000);
  else if (values.get("cover_remove")) payload.cover_content = null;
  return payload;
}
