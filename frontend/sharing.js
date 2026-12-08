import {action, escape} from "./story-ui.js";

const urlOf = token => new URL(`/share/${token}`, location.origin).href;

export function shareList(items, revokeAction = "share-revoke") {
  return `<ul class="share-history-list">${items.map(item => `
    <li><a href="${urlOf(item.token)}" target="_blank" rel="noopener noreferrer">${escape(item.title)}</a>
    <small>${item.view === "timeline" ? "Хронология" : "Граф связей"}</small>
    ${action("Отозвать", revokeAction, "plain danger", `data-id="${item.id}"`)}</li>`).join("")}</ul>`;
}

export function shareDialog(api, tell) {
  const dialog = document.querySelector("#share-dialog");
  const form = dialog.querySelector("form");
  const choices = dialog.querySelector("#share-choices");
  const history = dialog.querySelector("#share-history");
  const result = dialog.querySelector("#share-url");
  const error = dialog.querySelector(".error");
  let current = null;

  async function refreshList(view) {
    try {
      const all = await api(`/api/universes/${view.world}/shares`);
      if (current !== view) return;
      history.innerHTML = all.length ? `<h3>Выданные ссылки</h3>${shareList(all)}` : "";
    } catch (problem) {
      if (current === view) error.textContent = problem.message;
    }
  }

  function open({data, view, events, graph, date}) {
    current = {world:data.universe.id, view, graph, date};
    form.elements.namedItem("title").value = view === "timeline" ? "Хронология" : "Граф связей";
    result.hidden = true;
    result.querySelector("input").value = "";
    error.textContent = "";
    history.replaceChildren();
    const row = (name, id, label) => `<label class="check-row"><input type="checkbox" name="${name}" value="${id}"><span>${escape(label)}</span></label>`;
    const names = new Map((graph?.nodes ?? []).map(node => [node.id, node.label]));
    const sections = view === "timeline" ?
      [["События", events.map(event => row("event_ids", event.id, event.title || "Без названия"))]] :
      [
        ["Узлы", graph.nodes.map(node => {
          const [kind, id] = node.id.split(":");
          return row(`${kind}_ids`, id, node.label);
        })],
        ["Связи", graph.edges.map(edge => row("relation_ids", edge.id,
          `${names.get(edge.source)} → ${names.get(edge.target)} · ${edge.relation_type || "Связь"}`))],
      ];
    choices.innerHTML = sections.filter(([, rows]) => rows.length).map(([label, rows]) =>
      `<fieldset class="share-choices"><legend>${label}</legend><div>${rows.join("")}</div></fieldset>`).join("") ||
      '<p class="empty">В текущем представлении нечего опубликовать.</p>';
    dialog.querySelector('[type="submit"]').disabled = !choices.querySelector("input");
    dialog.querySelector('[data-action="share-all"]').hidden = !choices.querySelector("input");
    dialog.showModal();
    form.elements.namedItem("title").focus();
    refreshList(current);
  }

  function checkedNodes() {
    return new Set([...choices.querySelectorAll("input:checked:not([name=relation_ids])")]
      .map(input => `${input.name.replace("_ids", "")}:${input.value}`));
  }

  choices.addEventListener("change", event => {
    const input = event.target;
    if (!current.graph || input.type !== "checkbox") return;
    if (input.name === "relation_ids" && input.checked) {
      const edge = current.graph.edges.find(edge => edge.id === Number(input.value));
      for (const key of [edge.source, edge.target]) {
        const [kind, id] = key.split(":");
        choices.querySelector(`[name="${kind}_ids"][value="${id}"]`).checked = true;
      }
    }
    if (input.name !== "relation_ids" && !input.checked) {
      const selected = checkedNodes();
      const allowed = new Set(current.graph.edges.filter(edge => [edge.source, edge.target].every(key => selected.has(key)))
        .map(edge => edge.id));
      for (const item of choices.querySelectorAll("[name=relation_ids]:checked")) {
        if (!allowed.has(Number(item.value))) item.checked = false;
      }
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const view = current;
    const values = new FormData(form);
    const payload = {title:values.get("title"), view:view.view, as_of:view.date || null};
    for (const key of ["event_ids", "character_ids", "relation_ids"]) {
      payload[key] = values.getAll(key).map(Number);
    }
    error.textContent = "";
    event.submitter.disabled = true;
    try {
      const created = await api(`/api/universes/${view.world}/shares`, "POST", payload);
      if (current !== view) return;
      const url = urlOf(created.token);
      result.querySelector("input").value = url;
      result.querySelector("a").href = url;
      result.hidden = false;
      await refreshList(view);
      result.querySelector("input").focus();
    } catch (problem) {
      if (current === view) error.textContent = problem.message;
    } finally {
      if (current === view) event.submitter.disabled = false;
    }
  });

  dialog.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "share-close") dialog.close();
    if (button.dataset.action === "share-all") {
      for (const input of choices.querySelectorAll("input")) input.checked = true;
    }
    if (button.dataset.action === "share-copy") {
      const input = result.querySelector("input");
      try {
        await navigator.clipboard.writeText(input.value);
        tell("Ссылка скопирована.");
      } catch {
        input.focus();
        input.select();
      }
    }
    if (button.dataset.action === "share-revoke" && confirm("Отозвать ссылку? Она перестанет открываться.")) {
      const view = current;
      button.disabled = true;
      try {
        await api(`/api/shares/${button.dataset.id}`, "DELETE");
        if (current !== view) return;
        result.hidden = true;
        await refreshList(view);
      } catch (problem) {
        if (current === view) error.textContent = problem.message;
      } finally {
        button.disabled = false;
      }
    }
  });
  dialog.addEventListener("close", () => { current = null; });
  return open;
}
