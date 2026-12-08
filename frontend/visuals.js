const months = ["янв.", "февр.", "мар.", "апр.", "мая", "июня", "июля", "авг.", "сент.", "окт.", "нояб.", "дек."];

export function formatDate(value) {
  if (!value) return "Без даты";
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${months[month - 1]} ${year}`;
}

export function formatEventDate(event, anchorTitle) {
  if (event.date_label) return event.date_label;
  if (event.after_event_id && anchorTitle) return `После «${anchorTitle}»`;
  if (event.end_date && event.event_date !== event.end_date) {
    return `${formatDate(event.event_date)} — ${formatDate(event.end_date)}`;
  }
  return formatDate(event.event_date);
}

function shorten(value, limit) {
  const chars = Array.from(value);
  return chars.length <= limit ? value : chars.slice(0, limit - 1).join("") + "…";
}

function drawEdge(ctx, a, b, offset, dim) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance < 1) return;
  const normal = {x: (a.y - b.y) / distance, y: (b.x - a.x) / distance};
  const center = {x:(a.x + b.x) / 2 + normal.x * offset, y:(a.y + b.y) / 2 + normal.y * offset};
  const dx = b.x - center.x;
  const dy = b.y - center.y;
  const crop = Math.min(0.96, Math.min(57 / Math.max(1, Math.abs(dx)), 25 / Math.max(1, Math.abs(dy))));
  const end = {x:b.x - dx * crop, y:b.y - dy * crop};
  const angle = Math.atan2(end.y - center.y, end.x - center.x);
  ctx.strokeStyle = dim ? "#c6c4bc" : "#647a8a";
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(center.x, center.y, end.x, end.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(end.x - 9 * Math.cos(angle - .46), end.y - 9 * Math.sin(angle - .46));
  ctx.lineTo(end.x - 9 * Math.cos(angle + .46), end.y - 9 * Math.sin(angle + .46));
  ctx.fill();
  return {start:a, control:center, end};
}

function paintEdgeLabels(ctx, labels, positions, width, height) {
  if (!labels.length) return;
  const occupied = [...positions.values()].map(({x, y}) => ({
    left:x - 59, right:x + 59, top:y - 29, bottom:y + 29,
  }));
  ctx.font = "550 11px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fits = rect => rect.left > 4 && rect.right < width - 4 && rect.top > 3 && rect.bottom < height - 3 &&
    !occupied.some(box => rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top);

  for (const {text, curve} of labels) {
    const halfWidth = ctx.measureText(text).width / 2 + 5;
    const {start, control, end} = curve;
    for (const t of [.57, .44, .68, .34, .78, .25]) {
      const a = (1 - t) ** 2;
      const b = 2 * (1 - t) * t;
      const c = t * t;
      const x = a * start.x + b * control.x + c * end.x;
      const y = a * start.y + b * control.y + c * end.y;
      const rect = {left:x - halfWidth, right:x + halfWidth, top:y - 8, bottom:y + 8};
      if (!fits(rect)) continue;
      ctx.fillStyle = "#fffbf0";
      ctx.beginPath();
      ctx.roundRect(rect.left, rect.top, 2 * halfWidth, 16, 3);
      ctx.fill();
      ctx.fillStyle = "#2c4860";
      ctx.fillText(text, x, y);
      occupied.push({...rect, left:rect.left - 3, right:rect.right + 3});
      break;
    }
  }
}

export function drawGraph(viewport, nodes, edges, focus, zoom, {positions = {}, onMove = null} = {}) {
  if (!nodes.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "В этом представлении пока нет узлов.";
    viewport.replaceChildren(empty);
    return;
  }
  const viewWidth = Math.max(280, viewport.clientWidth - 2);
  const ring = nodes.length <= 12;
  const columns = Math.ceil(Math.sqrt(nodes.length * 1.18));
  const width = ring ? Math.max(viewWidth, nodes.length > 7 ? 590 : nodes.length > 5 ? 425 : 310) : Math.max(viewWidth, columns * 158);
  const height = ring ? (nodes.length > 7 ? 540 : 354) : Math.ceil(nodes.length / columns) * 122;
  const inset = {x:64, y:28};
  const usable = {x:width - 2 * inset.x, y:height - 2 * inset.y};
  const position = new Map(nodes.map((node, i) => {
    const saved = positions[node.id];
    if (saved) return [node.id, {x:inset.x + saved.x * usable.x, y:inset.y + saved.y * usable.y}];
    const angle = -Math.PI / 2 + i * Math.PI * 2 / nodes.length;
    const one = nodes.length === 1;
    const x = ring ? width / 2 + (one ? 0 : (width / 2 - 76) * Math.cos(angle)) : (i % columns + .5) * width / columns;
    const y = ring ? height / 2 + (one ? 0 : (height / 2 - 57) * Math.sin(angle)) : (Math.floor(i / columns) + .5) * 122;
    return [node.id, {x, y}];
  }));
  const scroll = [viewport.scrollLeft, viewport.scrollTop];
  const space = document.createElement("div");
  space.className = "graph-space";
  space.style.width = `${width * zoom}px`;
  space.style.height = `${height * zoom}px`;
  const canvas = document.createElement("canvas");
  const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(9_000_000 / (width * height)));
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(height * ratio);
  canvas.style.width = space.style.width;
  canvas.style.height = space.style.height;
  canvas.setAttribute("aria-hidden", "true");
  space.append(canvas);

  const neighbors = new Set([focus]);
  const pairs = new Map();
  for (const edge of edges) {
    const key = [edge.source, edge.target].sort().join("/");
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(edge);
    if (edge.source === focus || edge.target === focus) {
      neighbors.add(edge.source);
      neighbors.add(edge.target);
    }
  }

  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const showLabels = Boolean(focus) || (nodes.length <= 8 && edges.length <= 10);
  const paintEdges = () => {
    ctx.clearRect(0, 0, width, height);
    const labels = [];
    for (const dim of (focus ? [true, false] : [false])) {
      for (const group of pairs.values()) {
        group.forEach((edge, index) => {
          if (Boolean(focus && edge.source !== focus && edge.target !== focus) !== dim) return;
          const bend = (index - (group.length - 1) / 2) * 38;
          const curve = drawEdge(ctx, position.get(edge.source), position.get(edge.target),
            edge.source < edge.target ? bend : -bend, dim);
          if (curve && !dim && showLabels && labels.length < 24) {
            labels.push({text:shorten(edge.relation_type || "Связь", 24), curve});
          }
        });
      }
    }
    paintEdgeLabels(ctx, labels, position, width, height);
  };

  for (const node of nodes) {
    const button = document.createElement("button");
    const point = position.get(node.id);
    const apply = () => {
      button.style.left = `${point.x * zoom}px`;
      button.style.top = `${point.y * zoom}px`;
    };
    button.type = "button";
    button.className = `graph-node ${node.kind}${focus && !neighbors.has(node.id) ? " dim" : ""}`;
    button.dataset.action = "graph-node";
    button.dataset.node = node.id;
    button.style.transform = `translate(-50%,-50%) scale(${zoom})`;
    button.textContent = shorten(node.label, 31);
    button.title = node.label;
    button.setAttribute("aria-label", node.label);
    button.setAttribute("aria-pressed", String(node.id === focus));
    apply();
    space.append(button);
    if (onMove) enablePositioning(button, point, inset, usable, zoom, () => {
      apply();
      paintEdges();
    }, coords => onMove(node.id, coords));
  }
  paintEdges();
  viewport.replaceChildren(space);
  viewport.scrollTo(...scroll);
}

function enablePositioning(button, point, inset, usable, zoom, paint, save) {
  let drag = null;
  let suppressClick = false;
  const clamp = (value, min, range) => Math.min(min + range, Math.max(min, value));
  const move = (x, y) => {
    point.x = clamp(x, inset.x, usable.x);
    point.y = clamp(y, inset.y, usable.y);
    paint();
  };
  const persist = () => save({x:(point.x - inset.x) / usable.x, y:(point.y - inset.y) / usable.y});

  button.classList.add("movable");
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return;
    suppressClick = false;
    drag = {pointer:event.pointerId, x:event.clientX, y:event.clientY, origin:{...point}, moved:false};
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointermove", event => {
    if (drag?.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    move(drag.origin.x + dx / zoom, drag.origin.y + dy / zoom);
  });
  button.addEventListener("pointerup", event => {
    if (drag?.pointer !== event.pointerId) return;
    if (drag.moved) {
      suppressClick = true;
      persist();
    }
    drag = null;
  });
  button.addEventListener("lostpointercapture", () => {
    if (!drag) return;
    move(drag.origin.x, drag.origin.y);
    drag = null;
  });
  button.addEventListener("click", event => {
    if (!suppressClick) return;
    suppressClick = false;
    if (event.detail !== 0) event.stopPropagation();
  });
  const arrows = {ArrowLeft:[-1, 0], ArrowRight:[1, 0], ArrowUp:[0, -1], ArrowDown:[0, 1]};
  button.addEventListener("keydown", event => {
    const delta = arrows[event.key];
    if (!delta) return;
    event.preventDefault();
    if (event.repeat) return;
    const step = event.shiftKey ? 28 : 9;
    move(point.x + step * delta[0], point.y + step * delta[1]);
    persist();
  });
}

function wrapText(ctx, value, width, maxLines = Infinity) {
  const rows = [];
  for (const paragraph of value.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        rows.push(line);
        line = "";
      }
      if (ctx.measureText(word).width > width) {
        for (const char of word) {
          if (ctx.measureText(line + char).width > width) {
            rows.push(line);
            line = "";
          }
          line += char;
        }
      } else line = line ? `${line} ${word}` : word;
    }
    rows.push(line);
  }
  if (rows.length <= maxLines) return rows;
  const last = rows[maxLines - 1];
  let end = last;
  while (end && ctx.measureText(end + "…").width > width) end = end.slice(0, -1);
  return [...rows.slice(0, maxLines - 1), end + "…"];
}

export async function exportTimeline(world, events, eventNames = new Map()) {
  if (!events.length) throw new Error("Добавьте события для экспорта или измените фильтры.");
  if (events.length > 100) throw new Error("Для PNG выберите до 100 событий с помощью фильтров. Для всей хронологии доступна печать в PDF.");

  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const headingFont = "720 37px Onest, system-ui, sans-serif";
  const eventFont = "670 23px Onest, system-ui, sans-serif";
  const descriptionFont = "15px Onest, system-ui, sans-serif";
  ctx.font = headingFont;
  const headers = wrapText(ctx, world.title || "Без названия", 726, 2);
  ctx.font = descriptionFont;
  const introduction = world.description ? wrapText(ctx, world.description, 726, 3) : [];
  const entries = events.map(event => {
    ctx.font = eventFont;
    const title = wrapText(ctx, event.title || "Без названия", 592, 2);
    ctx.font = descriptionFont;
    const details = event.description ? wrapText(ctx, event.description, 592, 5) : [];
    ctx.font = "600 13px system-ui";
    const dates = wrapText(ctx, formatEventDate(event, eventNames.get(event.after_event_id)), 97, 4);
    const contentHeight = 26 + title.length * 28 + details.length * 21 + (event.event_type ? 21 : 0);
    return {title, details, dates, event, height:Math.max(contentHeight, 19 + dates.length * 17)};
  });
  const top = 70 + headers.length * 44 + introduction.length * 23;
  const height = top + entries.reduce((total, entry) => total + entry.height, 0) + 32;
  const scale = Math.min(1, 14500 / height);
  canvas.width = Math.ceil(820 * scale);
  canvas.height = Math.ceil(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fffcf4";
  ctx.fillRect(0, 0, 820, height);
  ctx.fillStyle = "#a04d36";
  ctx.fillRect(42, 29, 30, 2);
  ctx.fillStyle = "#293e52";
  ctx.font = headingFont;
  headers.forEach((line, i) => ctx.fillText(line, 42, 76 + i * 44));
  ctx.fillStyle = "#5d5b56";
  ctx.font = descriptionFont;
  introduction.forEach((line, i) => ctx.fillText(line, 42, 61 + headers.length * 44 + i * 23));
  ctx.fillStyle = "#cbb7a1";
  ctx.fillRect(42, top - 13, 736, 1);
  ctx.fillRect(151, top + 24, 1, entries.slice(0, -1).reduce((sum, entry) => sum + entry.height, 0));
  let y = top;
  entries.forEach(({title, details, dates, event, height: entryHeight}, index) => {
    ctx.fillStyle = "#a04d36";
    ctx.beginPath();
    ctx.arc(152, y + 24, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "600 13px system-ui";
    dates.forEach((date, i) => ctx.fillText(date, 42, y + 28 + i * 17));
    ctx.fillStyle = "#293e52";
    ctx.font = eventFont;
    let baseline = y + 29;
    title.forEach(line => { ctx.fillText(line, 179, baseline); baseline += 28; });
    if (event.event_type) {
      ctx.fillStyle = "#a04d36";
      ctx.font = "600 13px system-ui";
      ctx.fillText(shorten(event.event_type, 47), 179, baseline - 7, 592);
      baseline += 21;
    }
    ctx.fillStyle = "#5d5b56";
    ctx.font = descriptionFont;
    details.forEach(line => { ctx.fillText(line, 179, baseline - 7); baseline += 21; });
    y += entryHeight;
    if (index < entries.length - 1) {
      ctx.fillStyle = "#e8dac9";
      ctx.fillRect(179, y - 2, 599, 1);
    }
  });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Браузер не смог сохранить изображение.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(world.title || "Timeline").replace(/[\\/:*?"<>|]/g, "-")}-хронология.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
