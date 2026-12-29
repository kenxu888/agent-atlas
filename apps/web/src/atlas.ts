import { formatInfo, type Locale } from "@agent-atlas/core";
import type { ScopeSimulationResult, ScopeTopologyGraph } from "@agent-atlas/atlas";
import { atlasState, type Workbench } from "./model.js";
import { samplePaths } from "./presets.js";
import { empty, heading, html, icon, localeText, number, pill, polarity, switchButton } from "./ui.js";

function reasons(locale: Locale) {
  const t = localeText(locale);
  return {
    glob: t("模式匹配", "Glob match"), directory: t("目录继承", "Directory"), always: t("始终启用", "Always-on"),
    manual: t("手动启用", "Manual"), "model-decision": t("模型决定", "Model decision"),
  };
}

export function renderSimulation(sim: ScopeSimulationResult, locale: Locale) {
  const t = localeText(locale);
  const labels = reasons(locale);
  return html`<div class="row">${heading("target", t("命中规则", "Matched rules"), sim.matchedDocs.length)}
    <span class="badge ${sim.overBudget ? "error" : "success"}">${number(sim.budgetPercent)}%</span></div>
    <div class="context-meter">
      <div class="row"><b>${t("上下文", "Context")}</b>${number(sim.totalTokens)} / ${number(sim.budgetLimit)} tokens</div>
      <progress aria-label="${t("上下文预算", "Context budget")}" class="${sim.overBudget ? "error" : ""}" max="${sim.budgetLimit}" value="${sim.totalTokens}"></progress>
    </div>
    <div class="clients"><small>${t("活动客户端", "Active clients")}</small>
      ${sim.activeClients.length ? sim.activeClients.map(id => html`<span class="badge info">${formatInfo(id).label}</span>`) : "—"}</div>
    <div class="matches">${sim.matchedDocs.length ? sim.matchedDocs.map(item => html`<article>
      <div class="row"><code>${item.doc.path}</code><b>${number(item.tokens)} t</b></div>
      <div class="row"><small>${labels[item.reason]} ${item.matchedGlobs.join(" · ")}</small><strong>${number(item.sharePercent)}%</strong></div>
      <progress aria-label="${item.doc.path}" max="100" value="${item.sharePercent}"></progress>
    </article>`) : empty(t("没有命中此路径的规则", "No rules match this path"))}</div>
    <div class="active-conflicts">
      ${heading("bolt", t("活动冲突", "Active conflicts"), sim.activeConflicts.length)}
      ${sim.activeConflicts.length ? sim.activeConflicts.map(conflict => html`<article>
        <h3>${conflict.key}</h3>${conflict.directives.map(d => html`<p>${d.file} · L${d.line} · ${polarity(locale, d.polarity)} <b>${d.value}</b></p>`)}
      </article>`) : empty(t("当前路径没有活动冲突", "No active conflicts for this path"))}
    </div>`;
}

// Keep whole path segments. The full label stays in the title and accessible name.
export function shortLabel(text: string) {
  const label = text.replace(/^Glob[:：]\s*/i, "");
  const cells = (value: string) => value.replace(/[^\x00-\x7f]/gu, "  ").length;
  if (cells(label) <= 21) return label;
  const parts = label.split("/");
  let tail = parts.pop()!;
  if (parts.length && cells(tail) <= 18) {
    while (parts.length > 1 && cells(parts.at(-1)! + "/" + tail) <= 18) {
      tail = parts.pop()! + "/" + tail;
    }
    return "…/" + tail;
  }
  // An unusually long basename can still be shortened at a word boundary.
  let prefix = "";
  for (const char of tail) {
    if (cells(prefix + char) > 19) break;
    prefix += char;
  }
  return (prefix.replace(/[\s._-]+[^\s._-]*$/, "") || prefix) + "…";
}

export function topologySvg(graph: ScopeTopologyGraph, locale: Locale, selected = -1) {
  const t = localeText(locale);
  const columns = [t("作用域", "Scopes"), t("规则文档", "Rule documents"), t("客户端", "Clients")];
  const sizes = columns.map((_, i) => graph.nodes.filter(item => item.layer === i).length);
  const rows = Math.max(...sizes, 1);
  const height = 58 + rows * 80;
  const offsets = [0, 0, 0];
  const positions = new Map(graph.nodes.map(item => {
    const layer = item.layer;
    const step = 80 * rows / sizes[layer]!;
    const y = Math.round(46 + step * (offsets[layer]! + .5));
    offsets[layer] = offsets[layer]! + 1;
    return [item.id, { x: 14 + layer * 336, y }];
  }));
  const focus = graph.nodes[selected]?.id;
  // Follow the selected node in both directions without crossing to a sibling
  // scope or client that happens to share one of its rule documents.
  const upstream = new Set<string>();
  const downstream = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.to === focus) upstream.add(edge.from);
    if (edge.from === focus) downstream.add(edge.to);
  }
  const linked = new Set<string>();
  const edges = graph.edges.map(edge => {
    const active = edge.from === focus || edge.to === focus || downstream.has(edge.from) || upstream.has(edge.to);
    if (active) {
      linked.add(edge.from);
      linked.add(edge.to);
    }
    return { edge, active };
  });
  return html`<svg class="topology" role="group" aria-label="${t("作用域拓扑图", "Scope topology")}" viewBox="0 0 948 ${height}">
    <defs>
      <linearGradient id="danger" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="934" y2="0">
        <stop offset=".27" stop-color="#f99820"/><stop offset=".37" stop-color="#fa4765"/>
      </linearGradient>
      <linearGradient id="flow" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="934" y2="0">
        <stop offset=".27" stop-color="#16bcd3"/><stop offset=".37" stop-color="#527aff"/>
        <stop offset=".63" stop-color="#527aff"/><stop offset=".73" stop-color="#16bcd3"/>
      </linearGradient>
    </defs>
    ${columns.map((name, i) => html`<text class="column" x="${138 + i * 336}" y="28" text-anchor="middle">0${i}　${name}</text>`)}
    ${edges.sort((a, b) => Number(a.active) - Number(b.active)).map(({ edge, active }) => {
      const from = positions.get(edge.from);
      const to = positions.get(edge.to);
      if (!from || !to) return null;
      const x = from.x + 248;
      const middle = (x + to.x) / 2;
      return html`<path class="edge ${edge.highRisk ? "high-risk" : ""} ${active ? "connected" : ""}"
        stroke="${edge.highRisk ? "url(#danger)" : "url(#flow)"}"
        d="M ${x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}">
        <title>${t(edge.labelZh, edge.label)}</title></path>`;
    })}
    ${graph.nodes.map((item, i) => {
      const pos = positions.get(item.id)!;
      const text = t(item.labelZh, item.label);
      return html`<g role="button" tabindex="0" aria-pressed="${String(i === selected)}" aria-label="${text}"
        data-action="inspect" data-value="${i}" class="vertex ${item.type}${linked.has(item.id) ? " linked" : ""}" transform="translate(${pos.x} ${pos.y})">
        <title>${text}</title><rect y="-26" width="248" height="52" rx="16"/>
        <circle cx="19" r="5" class="${item.hasConflict || item.severity === "error" ? "hot" : ""}"/>
        <text x="34" y="5">${shortLabel(text)}</text></g>`;
    })}
  </svg>`;
}

export function pathPills(state: Workbench) {
  return html`${samplePaths.map(path => pill("sample", path, path, state.path === path))}`;
}

export function renderGraph(data: ReturnType<typeof atlasState>, state: Workbench) {
  const t = localeText(state.locale);
  const { selected, neighbors, graph } = data;
  return html`<div class="row">${heading("atlas", t("作用域拓扑", "Scope topology"))}
    <div class="actions"><small class="risk-key">${t("高风险", "High risk")}</small>
      <button class="subtle" data-action="mermaid">${icon("copy")}${t("复制 Mermaid", "Copy Mermaid")}</button></div></div>
    <div class="diagram" id="diagram">${topologySvg(graph, state.locale, state.inspect)}</div>
    ${selected ? html`<article class="inspector">
      <div class="row"><h3>${t(selected.labelZh, selected.label)}</h3>
        ${selected.path && html`<button class="text-button" data-action="jump" data-value="${selected.path}">${icon("editor")}${t("编辑规则", "Edit rule")}</button>`}</div>
      <div class="clients">
        ${selected.trigger && html`<span>${reasons(state.locale)[selected.trigger]} ${selected.globs?.join(", ")}</span>`}
        ${selected.findingCount !== undefined && html`<b>${number(selected.tokens ?? selected.totalTokens ?? 0)} tokens</b>
          <span>${t("发现", "Findings")} ${selected.findingCount}</span>`}
      </div>
      <p>${t("相邻节点", "Connected to")} · ${neighbors.map(item => t(item.labelZh, item.label)).join(" · ")}</p>
    </article>` : empty(t("点选任意节点查看规则关系与详情", "Select any node to inspect its connections"))}`;
}

export function renderAtlas(state: Workbench) {
  const data = atlasState(state);
  const t = localeText(state.locale);
  return html`<section class="glass card simulator">
    <div class="row">${heading("search", t("文件路径模拟器", "File path simulator"))}
      <div class="actions">${switchButton("manual", t("包含手动规则", "Include manual"), state.manual)}
        ${switchButton("model", t("包含模型决定", "Include model decision"), state.model)}</div>
    </div>
    <input id="path" value="${state.path}" placeholder="${t("输入仓库中的任意路径", "Enter a repository path")}" aria-label="${t("文件路径", "File path")}" spellcheck="false" />
    <div id="samples" class="strip">${pathPills(state)}</div>
  </section>
  <div class="atlas-grid">
    <section id="simulation" class="glass card">${renderSimulation(data.simulation, state.locale)}</section>
    <section id="graph" class="glass card">${renderGraph(data, state)}</section>
  </div>`;
}
