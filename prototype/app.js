"use strict";

(() => {
  const { catalog, graph, graphVersion, version, createRequest } = RouteModel;
  const byId = id => document.getElementById(id);
  const form = byId("request-form");
  const cargoSelect = byId("cargo");
  const archivedCargo = new Option();
  archivedCargo.disabled = true;
  const canvas = byId("network");
  const storagePrefix = "diploma.route-request.v1.";
  const format = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 12 });
  const weightLabel = weight => Number.isFinite(weight) && weight >= 0 ? format.format(weight) : "?";
  let records = [];
  let displayed = null;
  let selectedId = null;

  for (const cargo of catalog) cargoSelect.add(new Option(cargo.name, cargo.id));
  byId("version").textContent = "v" + version;

  function message(id, text = "") {
    const element = byId(id);
    element.textContent = text;
    element.hidden = !text;
  }

  function drawNetwork() {
    const snapshot = displayed?.graphSnapshot;
    const edges = snapshot ?? graph;
    const referenceOnly = displayed && !snapshot;
    const graphLabel = referenceOnly
      ? "Довідкова схема " + graphVersion + " · картка " + displayed.graphVersion + " без знімка"
      : "Граф " + (displayed?.graphVersion ?? graphVersion);
    byId("graph-version").textContent = graphLabel + " · ребер " + edges.length;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.scale(canvas.width / width, canvas.height / height);
    const point = (x, y) => ({ x: x * width, y: y * height });
    const positions = {
      A: point(.07, .51), B: point(.29, .17), C: point(.28, .80),
      D: point(.63, .57), E: point(.93, .38),
    };
    const radius = width < 430 ? 12 : 15;
    const routeNodes = referenceOnly ? [] : displayed?.route?.nodes || [];
    const onRoute = edge => routeNodes.some((node, i) => node === edge.from && routeNodes[i + 1] === edge.to &&
      (!snapshot || (edge.access === true && edge.complete && edge.weight === displayed.route.weights[i])));
    const label = edge => weightLabel(snapshot && !edge.complete ? null : edge.weight);
    const ordered = [...edges].sort((a, b) => Number(onRoute(a)) - Number(onRoute(b)));
    for (const edge of ordered) {
      const start = positions[edge.from];
      const end = positions[edge.to];
      const bend = edge.from === "C" && edge.to === "E" ? point(.73, .87) : null;
      const first = bend || end;
      const last = bend || start;
      const angleStart = Math.atan2(first.y - start.y, first.x - start.x);
      const angleEnd = Math.atan2(end.y - last.y, end.x - last.x);
      const tip = { x: end.x - (radius + 3) * Math.cos(angleEnd), y: end.y - (radius + 3) * Math.sin(angleEnd) };
      const selected = onRoute(edge);
      const excluded = snapshot && (edge.access !== true || !edge.complete);
      const color = selected ? "#17634e" : excluded ? "#aa5138" : "#87998d";
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = selected ? 3.8 : 1.8;
      ctx.lineJoin = "round";
      ctx.setLineDash(excluded ? [6, 5] : []);
      ctx.beginPath();
      ctx.moveTo(start.x + (radius + 2) * Math.cos(angleStart), start.y + (radius + 2) * Math.sin(angleStart));
      if (bend) ctx.lineTo(bend.x, bend.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      for (const offset of [-.43, .43]) {
        ctx.lineTo(tip.x - 10 * Math.cos(angleEnd + offset), tip.y - 10 * Math.sin(angleEnd + offset));
      }
      ctx.fill();
      const labelX = (start.x + first.x) / 2;
      const labelY = (start.y + first.y) / 2;
      ctx.fillStyle = "#f7f9f4";
      ctx.fillRect(labelX - 8, labelY - 8, 16, 16);
      ctx.fillStyle = selected ? "#134a39" : excluded ? "#99462f" : "#43594a";
      ctx.font = (selected ? "bold " : "") + "12px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label(edge), labelX, labelY + 1);
    }
    for (const [name, pos] of Object.entries(positions)) {
      const active = routeNodes.includes(name);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#17634e" : "#ffffff";
      ctx.fill();
      ctx.strokeStyle = active ? "#104a38" : "#718b79";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = active ? "#ffffff" : "#254333";
      ctx.font = "bold 13px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, pos.x, pos.y + .5);
    }
    const weights = edges.map(edge => edge.from + "–" + edge.to + " " + label(edge)).join(", ");
    canvas.setAttribute("aria-label", graphLabel + ". Ваги ділянок " + weights + "." +
      (routeNodes.length ? " Обраний шлях " + routeNodes.join(" → ") + "." : ""));
  }

  function approachStatus(request) {
    if (!request.graphSnapshot) {
      if (request.beAllowed === true) return "allowed";
      if (request.beAllowed === null) return "unknown";
      return request.beAllowed === false ? "legacyExcluded" : "unrecorded";
    }
    const approaches = request.graphSnapshot.filter(edge => edge.from === "B" && edge.to === "E");
    if (!approaches.length) return "absent";
    const permitted = approaches.filter(edge => edge.access === true);
    if (permitted.length) return permitted.some(edge => edge.complete) ? "allowed" : "incomplete";
    return approaches.some(edge => edge.access === null) ? "unknown" : "blocked";
  }

  function showResult(request, savedId = null) {
    displayed = request;
    selectedId = savedId;
    const saved = savedId !== null;
    byId("hazard-source").textContent = saved ? "зі збереженої картки" : "із довідника";
    byId("form-state").textContent = saved ? "Збережено" : request ? "Розраховано" : "Чернетка";
    byId("form-state").classList.toggle("saved", saved);
    byId("calculate").disabled = saved;
    byId("calculate").firstChild.textContent = saved ? "Заявку збережено " : "Зберегти й розрахувати ";
    byId("calculate").lastElementChild.textContent = saved ? "✓" : "→";
    const route = request?.route;
    byId("route-path").textContent = route ? route.nodes.join(" → ") : request ? "Допустимого шляху немає" : "Очікує розрахунку";
    ["score", "km", "minutes", "risk"].forEach(key => {
      byId(key).textContent = route ? format.format(route[key]) : "—";
    });
    const decision = byId("decision");
    if (request) {
      const status = approachStatus(request);
      const hazard = request.hazardClass;
      const reason = {
        absent: "Ділянки B–E немає в цій версії графа.",
        blocked: "Ділянку B–E виключено для класу " + hazard + ".",
        unknown: "Допуск B–E для класу " + hazard + " потребує уточнення. Ділянку пропущено.",
        incomplete: "Проїзд B–E для класу " + hazard + " дозволено. Ділянку пропущено через неповні числові дані.",
        allowed: "Ділянку B–E допущено для класу " + hazard + ".",
        legacyExcluded: "У збереженій картці B–E виключено. Причину виключення не записано.",
        unrecorded: "Стан B–E у картці не записано.",
      }[status];
      decision.dataset.status = status;
      decision.textContent = reason +
        (route ? " Сума ваг " + route.weights.join(" + ") + " = " + format.format(route.score) + "." : "");
    } else {
      delete decision.dataset.status;
      decision.textContent = "Після розрахунку тут з’явиться рішення щодо ділянки B–E.";
    }
    drawNetwork();
    renderHistory();
  }

  function openRecord(record) {
    archivedCargo.remove();
    const current = catalog.find(cargo => cargo.id === record.cargoId);
    if (current?.name === record.cargoName && current.hazardClass === record.hazardClass) {
      cargoSelect.value = record.cargoId;
    } else {
      archivedCargo.text = record.cargoName;
      archivedCargo.value = record.cargoId;
      cargoSelect.add(archivedCargo);
      archivedCargo.selected = true;
    }
    byId("hazard").value = String(record.hazardClass);
    byId("volume").value = String(record.volume).replace(".", ",");
    byId("packaging").value = record.packaging;
    message("form-error");
    showResult(record, record.id);
  }

  function renderHistory() {
    const body = byId("history");
    body.replaceChildren();
    for (const record of records) {
      const row = body.insertRow();
      row.classList.toggle("selected", record.id === selectedId);
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = record.cargoName;
      open.setAttribute("aria-label", "Відкрити заявку «" + record.cargoName + "»");
      if (record.id === selectedId) open.setAttribute("aria-current", "true");
      open.addEventListener("click", () => {
        openRecord(record);
        byId("form-title").focus({ preventScroll: true });
        if (window.matchMedia("(max-width: 680px)").matches) byId("form-title").scrollIntoView({ block: "start" });
      });
      row.insertCell().append(open);
      for (const text of [
        record.hazardClass, String(record.volume).replace(".", ",") + " л · " + record.packaging,
        record.route?.nodes.join(" → ") || "Шляху немає", record.route ? format.format(record.route.score) : "—",
      ]) row.insertCell().textContent = text;
    }
    byId("empty-history").hidden = records.length !== 0;
    byId("history-table").hidden = records.length === 0;
    byId("count").textContent = records.length;
  }

  function validStoredGraph(record) {
    if (!Object.hasOwn(record, "graphSnapshot")) {
      return record.version === "1.0.0" || record.version === "1.0.1";
    }
    const edges = record.graphSnapshot;
    const nodes = ["A", "B", "C", "D", "E"];
    return Array.isArray(edges) && edges.every(edge => edge && nodes.includes(edge.from) && nodes.includes(edge.to) &&
      (edge.access === null || typeof edge.access === "boolean") && typeof edge.complete === "boolean" &&
      ((Number.isFinite(edge.weight) && edge.weight >= 0) || (edge.weight === null && !edge.complete)));
  }

  function readHistory() {
    const next = [];
    let unreadable = false;
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(storagePrefix)) continue;
        try {
          const record = JSON.parse(localStorage.getItem(key));
          if (!record || key !== storagePrefix + record.id ||
              ![record.id, record.createdAt, record.version, record.graphVersion, record.cargoId, record.cargoName, record.packaging]
                .every(value => typeof value === "string" && value.trim().length > 0) ||
              !Number.isInteger(record.hazardClass) || record.hazardClass < 1 ||
              !Number.isFinite(record.volume) || record.volume <= 0 || !validStoredGraph(record) ||
              (record.route !== null && (!Array.isArray(record.route?.nodes) || !Array.isArray(record.route?.weights) ||
                !["score", "km", "minutes", "risk"].every(k => Number.isFinite(record.route[k]))))) {
            unreadable = true;
            continue;
          }
          next.push(record);
        } catch {
          unreadable = true;
        }
      }
      records = next.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      message("storage-error", unreadable ? "Частину записів не вдалося прочитати." : "");
    } catch {
      message("storage-error", "Локальне сховище браузера недоступне.");
    }
    renderHistory();
  }

  form.addEventListener("input", () => {
    const cargo = catalog.find(entry => entry.id === cargoSelect.value);
    if (archivedCargo.isConnected) {
      archivedCargo.remove();
      cargoSelect.value = cargo?.id ?? "";
    }
    byId("hazard").value = cargo ? String(cargo.hazardClass) : "";
    message("form-error");
    if (displayed) {
      const copied = selectedId !== null;
      showResult(null);
      if (copied) byId("calculate").firstChild.textContent = "Зберегти як нову заявку ";
    }
  });

  byId("new-request").addEventListener("click", () => {
    archivedCargo.remove();
    form.reset();
    message("form-error");
    showResult(null);
    cargoSelect.focus();
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (selectedId) return;
    let request;
    try {
      request = createRequest({ cargoId: cargoSelect.value, volume: byId("volume").value, packaging: byId("packaging").value });
    } catch (error) {
      message("form-error", error.message);
      return;
    }
    message("form-error");
    try {
      const record = { ...request, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      localStorage.setItem(storagePrefix + record.id, JSON.stringify(record));
      readHistory();
      openRecord(record);
    } catch {
      showResult(request);
      message("form-error", "Маршрут розраховано. Зберегти заявку в цьому браузері не вдалося.");
    }
  });

  window.addEventListener("storage", event => {
    if (!event.key || event.key.startsWith(storagePrefix)) readHistory();
  });
  new ResizeObserver(drawNetwork).observe(canvas);
  readHistory();
  if (records.length) openRecord(records[0]);
  else showResult(null);
})();
