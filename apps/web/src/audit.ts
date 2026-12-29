import type { AgentFormat, Locale, SourceLocation } from "@agent-atlas/core";
import type { RuleConflict } from "@agent-atlas/auditor";
import type { AuditState, Workbench } from "./model.js";
import { empty, heading, html, icon, iconButton, localeText, number, pill, polarity } from "./ui.js";

function scoreRing(audit: AuditState, locale: Locale) {
  const { score, grade } = audit.report;
  const t = localeText(locale);
  return html`<div class="score-ring" role="img" aria-label="${t("评分", "Score")} ${score}/100 · ${grade}">
    <svg viewBox="0 0 160 160" aria-hidden="true">
      <defs>
        <linearGradient id="spectrum" x1="0" y1="1" x2="0.92" y2="0">
          <stop stop-color="#9855fa"/><stop offset=".38" stop-color="#5555ff"/>
          <stop offset=".68" stop-color="#158cff"/><stop offset="1" stop-color="#23dfed"/>
        </linearGradient>
        <linearGradient id="sheen" x2="0" y2="1">
          <stop stop-color="white" stop-opacity=".8"/><stop offset=".62" stop-color="white" stop-opacity="0"/>
          <stop offset="1" stop-color="#fff" stop-opacity=".4"/>
        </linearGradient>
      </defs>
      <circle cx="80" cy="80" r="77" fill="none" class="dial" pathLength="100" stroke-dasharray=".24 1.76"/>
      <circle cx="80" cy="80" r="63" class="track" stroke-width="15" fill="none"/>
      ${score > 0 && html`<g fill="none" stroke-linecap="round" stroke-dasharray="${score} 100" transform="rotate(-90 80 80)">
        <circle cx="80" cy="80" r="63" pathLength="100" class="arc" stroke="url(#spectrum)" stroke-width="15"/>
        <circle cx="80" cy="80" r="67" pathLength="100" stroke="url(#sheen)" stroke-width="3"/>
      </g>`}
    </svg>
    <div><strong>${score}</strong><span>${t("评级", "Grade")} ${grade}</span></div>
  </div>`;
}

function budgetBar(label: string, row: AuditState["total"], locale: Locale) {
  const t = localeText(locale);
  const width = Math.max(row.tokens, row.limit);
  return html`<div class="budget">
    <div class="row"><strong>${label}</strong><span class="figures"><b>${number(row.tokens)}</b> / ${number(row.limit)}
      <em class="${row.over ? "error" : "info"}">${number(row.percent)}%</em></span></div>
    <svg viewBox="0 0 ${width} 10" preserveAspectRatio="none" role="img" aria-label="${label} ${number(row.percent)}%">
      ${row.segments.map(item => html`<rect class="${item.level}" x="${item.start}" width="${item.tokens}" height="10">
        <title>${item.path} · ${number(item.tokens)} tokens</title></rect>`)}
      ${row.over && html`<rect x="${row.limit}" width="${width * .004}" height="10" class="marker"><title>${t("预算上限", "Budget limit")}</title></rect>`}
    </svg>
  </div>`;
}

export function renderHero(audit: AuditState, locale: Locale) {
  const t = localeText(locale);
  const { report, always, total } = audit;
  const names = {
    conflict: t("冲突", "Conflict"), budget: t("预算", "Budget"), scope: t("作用域", "Scope"),
    clarity: t("清晰度", "Clarity"), hygiene: t("结构规范", "Hygiene"),
  };
  const over = always.over || total.over;
  return html`<section class="glass card score">
    <div class="row">${heading("pulse", t("规则健康度", "Rule health"))}
      <span class="live"><i></i>${t("实时审计", "Live audit")}</span></div>
    <div class="score-body">${scoreRing(audit, locale)}
      <div class="dimensions">${report.categories.map(item => html`<div class="dimension ${item.category}">
        <span>${names[item.category]}</span><progress max="100" value="${item.score}" aria-label="${names[item.category]}"></progress>
        <b>${item.score}</b></div>`)}</div>
    </div>
  </section>
  <section class="glass card heat">
    <div class="row">${heading("chart", t("Token 预算热力图", "Token budget heatmap"))}
      <span class="badge ${over ? "error" : "success"}">${icon(over ? "bolt" : "check")}${over ? t("超出预算", "Over budget") : t("预算内", "On budget")}</span>
    </div>
    ${budgetBar(t("常驻上下文", "Always-on"), always, locale)}
    ${budgetBar(t("全部规则", "Total"), total, locale)}
    <div class="legend strip">${total.segments.map(item => html`<button data-action="file" data-value="${item.index}"
      title="${item.path} · ${number(item.tokens)} tokens"><i class="${item.level}"></i>${item.path.split("/").at(-1)} <b>${number(item.tokens)}</b></button>`)}</div>
  </section>`;
}

const formatMarks: Record<AgentFormat, string> = {
  "agents-md": "A", "claude-md": "CL", "cursor-mdc": "CU", copilot: "GH", windsurf: "W",
  cline: "CR", "gemini-md": "G", antigravity: "AG", trae: "T", kiro: "K",
  workbuddy: "WB", hermes: "HO", "deepseek-dsh": "DS", "qwen-code": "QW", qoder: "QL",
  comate: "BC", junie: "JB", augment: "AC", "kilo-code": "KC", zed: "Z", goose: "GO",
  crush: "X", "amazon-q": "AQ", "skill-md": "S",
};

export function fileTabs(state: Workbench, audit: AuditState) {
  return html`${audit.workspace.docs.map((doc, index) =>
    pill("file", index, html`<b class="format-mark" aria-label="${doc.format}">${formatMarks[doc.format]}</b>${doc.path.split("/").at(-1)} <small>${number(doc.tokens.total)} t</small>`,
      state.selected === index, doc.path + " · " + doc.format))}`;
}

export function fileMeta(state: Workbench, audit: AuditState) {
  const doc = audit.workspace.docs[state.selected];
  if (!doc) return html``;
  return html`<span class="badge info">${doc.format}</span><code>${doc.path}</code><span>${number(doc.tokens.total)} tokens</span>`;
}

export function codeLayer(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return html`<span class="line-numbers">${lines.map((_, i) => i + 1).join("\n")}</span><code>${lines.map(line => {
    if (/^#{1,6} /.test(line)) return html`<span class="md-title">${line}</span>\n`;
    const bullet = /^(\s*[-*] )/.exec(line)?.[0] ?? "";
    return html`<span class="md-bullet">${bullet}</span>${line.slice(bullet.length).split(/(\x60[^\x60]*\x60)/g)
      .map((part, i) => i % 2 ? html`<span class="md-literal">${part}</span>` : part)}\n`;
  })}</code>`;
}

function editor(state: Workbench, audit: AuditState) {
  const t = localeText(state.locale);
  const file = state.files[state.selected];
  return html`<section class="glass card editor" id="editor">
    <div class="row"><div id="editor-heading">${heading("editor", t("规则编辑器", "Rule editor"), state.files.length)}</div>
      <div class="actions">
        <button class="subtle" data-action="add">${icon("add")}${t("添加文件", "Add file")}</button>
        ${iconButton("remove", "trash", t("删除当前文件", "Delete current file"), !file)}
      </div>
    </div>
    <div class="strip" id="file-tabs">${fileTabs(state, audit)}</div>
    <div class="codebox">
      ${file ? html`<pre aria-hidden="true" id="highlight">${codeLayer(file.content)}</pre>
        <textarea id="rule" aria-label="${t("编辑规则", "Edit rule")} ${file.path}" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>`
        : empty(t("添加或拖入规则文件开始审计", "Add or drop rules to begin auditing"))}
    </div>
    <div id="file-meta">${fileMeta(state, audit)}</div>
    <button class="drop" data-action="upload">${icon("upload")}${t("拖入或选择 .md / .mdc 文件", "Drop or choose .md / .mdc files")}</button>
    <input id="upload" type="file" accept=".md,.mdc" multiple hidden />
  </section>`;
}

function location(data: SourceLocation) {
  return html`<button class="location" data-action="jump" data-value="${data.file}" data-line="${data.line}"
    title="${data.file} · L${data.line}">${data.file}<b>L${data.line}</b></button>`;
}

function conflictSide(data: RuleConflict["left"], locale: Locale) {
  return html`<div>${location(data)}<strong>${polarity(locale, data.polarity)} <code>${data.value}</code></strong></div>`;
}

export function renderReview(state: Workbench, audit: AuditState) {
  const { conflict, conflictIndex, report, findings } = audit;
  const { summary, conflicts } = report;
  const { locale, filter } = state;
  const t = localeText(locale);
  const zh = locale === "zh";
  const labels = { all: t("全部", "All"), error: t("错误", "Error"), warning: t("警告", "Warning"), info: t("提示", "Info") };
  const counts = { all: summary.totalFindings, error: summary.errors, warning: summary.warnings, info: summary.infos };
  return html`<section class="glass card spotlight ${conflict ? "risk" : ""}">
    <div class="row">${heading(conflict ? "bolt" : "check", t("冲突焦点", "Conflict spotlight"), conflicts.length)}
      ${conflict && html`<div class="actions"><code>${conflict.key}</code>
        ${conflicts.length > 1 && html`${iconButton("prev-conflict", "left", t("上一组", "Previous"))}
          ${conflictIndex + 1}/${conflicts.length}${iconButton("next-conflict", "right", t("下一组", "Next"))}`}</div>`}
    </div>
    ${conflict ? html`<div class="pair">${conflictSide(conflict.left, locale)}
      <span>${icon("convert")}</span>${conflictSide(conflict.right, locale)}</div>`
      : empty(t("未发现相互冲突的指令", "No conflicting directives"))}
  </section>
  <section class="glass card findings">
    <div class="row">${heading("list", t("审计发现", "Findings"), summary.totalFindings)}
      <div class="segmented filters">${(["all", "error", "warning", "info"] as const).map(key =>
        pill("filter", key, html`<i class="${key}"></i>${labels[key]} ${counts[key]}`, filter === key, labels[key]))}</div>
    </div>
    <div class="issues">${findings.length ? findings.map((item, i) => html`<article>
      <div class="row">
        <div class="issue-title"><span class="badge ${item.severity}">${labels[item.severity]}</span>
          <h3>${zh ? item.titleZh : item.title}</h3><small>${item.ruleId}</small></div>
        <button class="text-button" data-action="fix" data-value="${i}" title="${zh ? item.fixZh : item.fix}">
          ${icon("copy")}${t("复制修复", "Copy fix")}</button>
      </div>
      <p>${zh ? item.messageZh : item.message}</p>
      <p class="advice">${icon("right")}${zh ? item.recommendationZh : item.recommendation}</p>
      <div class="locations">${location(item.location)}${item.related.map(location)}</div>
    </article>`) : empty(t("当前筛选下没有发现项", "No findings for this filter"))}</div>
  </section>`;
}

export function renderAudit(state: Workbench, audit: AuditState) {
  return html`<div class="hero" id="hero">${renderHero(audit, state.locale)}</div>
    <div class="workbench">${editor(state, audit)}<div class="review" id="review">${renderReview(state, audit)}</div></div>`;
}
