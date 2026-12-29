import { diffState, type Workbench } from "./model.js";
import { empty, heading, html, icon, localeText, number, polarity } from "./ui.js";

function signed(value: number) {
  return (value > 0 ? "+" : "") + number(value);
}

function deltaCard(name: string, before: number, after: number, delta: number) {
  return html`<section class="glass card delta">
    ${heading("chart", name)}
    <div class="row"><strong>${number(before)} ${icon("right")} ${number(after)}</strong>
      <span class="badge ${delta > 0 ? "error" : delta < 0 ? "success" : "info"}">${signed(delta)} tokens</span></div>
  </section>`;
}

export function renderDiff(state: Workbench) {
  const report = diffState(state);
  const t = localeText(state.locale);
  const { addedFiles, removedFiles, modifiedFiles, hasBudgetRegression: regression } = report;
  const groups = [
    { name: t("新增文件", "Added"), status: "success", paths: addedFiles },
    { name: t("移除文件", "Removed"), status: "error", paths: removedFiles },
    { name: t("修改文件", "Modified"), status: "info", paths: modifiedFiles.map(item => item.path) },
  ];
  const changes = [
    ...report.addedDirectives.map(item => ({ item, add: true })),
    ...report.removedDirectives.map(item => ({ item, add: false })),
  ];
  return html`<section class="glass card">
    <div class="row">
      ${heading("diff", state.demo ? t("示例 · 拆分前后", "Demo · Before bloat → After split") : t("基线快照 → 当前工作区", "Baseline → Current workspace"))}
      <div class="actions">
        <button class="subtle" data-action="demo">${icon("layers")}${state.demo ? t("返回工作区", "Back to workspace") : t("示例 · 膨胀 → 拆分", "Demo · Before bloat → After split")}</button>
        <button class="primary" data-action="capture" ${state.demo ? "disabled" : ""}>${icon("camera")}${t("保存为基线", "Capture baseline")}</button>
      </div>
    </div>
    <div class="regression">
      <span class="badge ${regression ? "error" : "success"}">${icon(regression ? "bolt" : "check")}
        ${regression ? t("预算回归", "Budget regression") : t("无预算回归", "No budget regression")}</span>
      <small>${t("常驻增加超过 500 或总量增加超过 1,500 tokens 时触发", "Triggered by an increase above 500 always-on or 1,500 total tokens")}</small>
    </div>
  </section>
  <div class="two-up">
    ${deltaCard(t("常驻 Token", "Always-on tokens"), report.beforeAlwaysOnTokens, report.afterAlwaysOnTokens, report.alwaysOnTokenDelta)}
    ${deltaCard(t("全部 Token", "Total tokens"), report.beforeTotalTokens, report.afterTotalTokens, report.totalTokenDelta)}
  </div>
  <div class="three-up">${groups.map(group => html`<section class="glass card file-changes">
    ${heading("file", group.name, group.paths.length)}
    ${group.paths.length ? group.paths.map(path => {
      const item = modifiedFiles.find(change => change.path === path);
      return html`<article>
        <div class="row"><code>${path}</code><b class="${group.status}">${item ? signed(item.tokenDelta) + " t" : group.status === "success" ? "+" : "−"}</b></div>
        ${item?.triggerChanged && html`<p>${t("触发方式已更改", "Trigger changed")}</p>`}
        ${item && [...item.globsAdded, ...item.sectionsAdded].map(value => html`<p class="success">+ ${value}</p>`)}
        ${item && [...item.globsRemoved, ...item.sectionsRemoved].map(value => html`<p class="error">− ${value}</p>`)}
      </article>`;
    }) : empty(t("无变化", "No changes"))}
  </section>`)}</div>
  <section class="glass card directives">
    ${heading("list", t("指令差异", "Directive changes"), changes.length)}
    ${changes.length ? changes.map(({ item, add }) => html`<article>
      <span class="badge ${add ? "success" : "error"}">${add ? "+" : "−"}</span>
      <code>${item.file} · L${item.line}</code><small>${item.key}</small>
      <b>${polarity(state.locale, item.polarity)} ${item.value}</b></article>`)
      : empty(t("编辑规则后可在此查看指令变化", "Edit a rule to see directive changes here"))}
  </section>`;
}
