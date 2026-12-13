"use strict";

// Дані контрольного графа та формула (3.6) з підрозділу 3.6 звіту.
const RouteModel = (() => {
  const version = "1.0.2";
  const graphVersion = "G1";
  const catalog = [
    { id: "F-01", name: "Фарба Ф-01", hazardClass: 3 },
    { id: "O-02", name: "Очищувач О-02", hazardClass: 8 },
  ];

  const graph = [
    { from: "A", to: "B", km: 10, minutes: 10, severity: 3 },
    { from: "B", to: "E", km: 10, minutes: 10, severity: 3, requiresClassRule: true, blockedClass: 3 },
    { from: "A", to: "C", km: 20, minutes: 20, severity: 4 },
    { from: "C", to: "D", km: 10, minutes: 10, severity: 3 },
    { from: "D", to: "E", km: 20, minutes: 20, severity: 4 },
    { from: "B", to: "D", km: 10, minutes: 10, severity: 7 },
    { from: "C", to: "E", km: 20, minutes: 20, severity: 12 },
  ].map(edge => {
    const risk = knownMeasure(edge.severity) ? 0.001 * edge.severity : null;
    const weight = [edge.km, edge.minutes, risk].every(knownMeasure)
      ? 0.3 * (edge.km / 10) + 0.2 * (edge.minutes / 10) + 0.5 * (risk / 0.001)
      : null;
    return { ...edge, risk, weight };
  });

  function knownMeasure(value) {
    return Number.isFinite(value) && value >= 0;
  }

  function isAllowed(edge, hazardClass) {
    // У G1 перелік застосовних правил повний. Ребра без правила не мають класової заборони.
    if (!edge.requiresClassRule && !Object.hasOwn(edge, "blockedClass")) return true;
    if (!Number.isInteger(edge.blockedClass) || edge.blockedClass <= 0) return null;
    return edge.blockedClass !== hazardClass;
  }

  function shortestPath(edges, edgeCost) {
    const remaining = new Set(edges.flatMap(edge => [edge.from, edge.to]));
    const costs = new Map([["A", 0]]);
    const previous = new Map();

    // Алгоритм Дейкстри для невід’ємних ваг. Попереднє ребро відновлює шлях.
    while (remaining.size) {
      let current;
      let lowest = Infinity;
      for (const node of remaining) {
        const cost = costs.get(node) ?? Infinity;
        if (cost < lowest) {
          lowest = cost;
          current = node;
        }
      }
      if (current === undefined || current === "E") break;
      remaining.delete(current);
      for (const edge of edges) {
        if (edge.from !== current || !remaining.has(edge.to)) continue;
        const nextCost = lowest + edgeCost(edge);
        if (nextCost < (costs.get(edge.to) ?? Infinity)) {
          costs.set(edge.to, nextCost);
          previous.set(edge.to, edge);
        }
      }
    }

    if (!previous.has("E")) return null;
    const path = [];
    for (let node = "E"; node !== "A";) {
      const edge = previous.get(node);
      path.unshift(edge);
      node = edge.from;
    }
    return path;
  }

  const measures = [
    ["km", "довжина"], ["minutes", "тривалість"], ["severity", "оцінка наслідків"],
    ["risk", "ризик"], ["weight", "вага"],
  ];

  function findRoute(network, hazardClass) {
    if (!catalog.some(cargo => cargo.hazardClass === hazardClass)) {
      throw new Error("Для цього класу немає даних у навчальному довіднику.");
    }
    const possible = [];
    const verified = [];
    const missing = new Map();
    for (const edge of network) {
      const access = isAllowed(edge, hazardClass);
      if (access === false) continue;
      possible.push(edge);
      const fields = access === null ? ["допуск за класом"] : [];
      for (const [key, label] of measures) {
        if (!knownMeasure(edge[key])) fields.push(label);
      }
      if (fields.length) missing.set(edge, fields);
      else verified.push(edge);
    }

    const path = shortestPath(verified, edge => edge.weight);
    if (!path) {
      // Пошук за кількістю ребер встановлює лише зв’язність, коли частина даних невідома.
      const candidate = missing.size ? shortestPath(possible, () => 1) : null;
      if (!candidate) return null;
      const gaps = candidate.filter(edge => missing.has(edge))
        .map(edge => edge.from + "–" + edge.to + " (" + missing.get(edge).join(", ") + ")");
      const error = new Error("Недостатньо даних для розрахунку маршруту. Уточніть параметри " + gaps.join(", ") + ".");
      error.code = "INSUFFICIENT_DATA";
      throw error;
    }
    return {
      nodes: ["A", ...path.map(edge => edge.to)],
      weights: path.map(edge => edge.weight),
      score: path.reduce((sum, edge) => sum + edge.weight, 0),
      km: path.reduce((sum, edge) => sum + edge.km, 0),
      minutes: path.reduce((sum, edge) => sum + edge.minutes, 0),
      risk: path.reduce((sum, edge) => sum + edge.risk, 0),
    };
  }

  function createRequest({ cargoId, volume, packaging }) {
    const cargo = catalog.find(entry => entry.id === cargoId);
    if (!cargo) throw new Error("Оберіть вантаж із довідника.");
    const input = String(volume ?? "").trim();
    const liters = Number(input.replace(",", "."));
    if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input) || !Number.isFinite(liters) || liters <= 0) {
      throw new Error("Введіть об’єм партії в літрах, більший за нуль.");
    }
    if (typeof packaging !== "string" || !packaging.trim()) {
      throw new Error("Вкажіть тип пакування.");
    }
    const graphSnapshot = graph.map(edge => ({
      from: edge.from, to: edge.to,
      weight: knownMeasure(edge.weight) ? edge.weight : null,
      access: isAllowed(edge, cargo.hazardClass),
      complete: measures.every(([key]) => knownMeasure(edge[key])),
    }));
    const accessBE = graphSnapshot.filter(edge => edge.from === "B" && edge.to === "E")
      .map(edge => edge.access);
    let beAllowed = accessBE.includes(true);
    if (!beAllowed && (!accessBE.length || accessBE.includes(null))) beAllowed = null;
    return {
      version, graphVersion, cargoId, cargoName: cargo.name, hazardClass: cargo.hazardClass,
      volume: liters, packaging: packaging.trim(),
      beAllowed, graphSnapshot,
      route: findRoute(graph, cargo.hazardClass),
    };
  }

  return { version, graphVersion, catalog, graph, isAllowed, findRoute, createRequest };
})();

if (typeof module !== "undefined" && module.exports) module.exports = RouteModel;
