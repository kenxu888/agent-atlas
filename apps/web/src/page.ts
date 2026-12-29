import { renderAtlas } from "./atlas.js";
import { renderAudit } from "./audit.js";
import { renderConvert } from "./convert.js";
import { renderDiff } from "./diff.js";
import { auditState, type Source, type View, type Workbench } from "./model.js";
import { presets } from "./presets.js";
import { html, icon, iconButton, localeText, pill } from "./ui.js";

const compass = html`<svg class="compass" viewBox="0 0 56 56" aria-hidden="true">
  <defs>
    <linearGradient id="prism" x2=".74" y2="1">
      <stop stop-color="#78f8ff"/><stop offset=".46" stop-color="#1987fb"/><stop offset="1" stop-color="#6143f0"/>
    </linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2=".8">
      <stop stop-color="#fff"/><stop offset="1" stop-color="#92eaff"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="52" height="52" rx="17" fill="url(#prism)" stroke="#ffffffaa" stroke-width="1.6"/>
  <path d="M4 26 Q24 33 51 13 Q46 2 36 3 H19 Q2 3 4 26" fill="#ffffff36"/>
  <circle cx="28" cy="28" r="18.7" fill="none" stroke="#fff8" stroke-dasharray="1 4" stroke-width="2.5"/>
  <path d="M12 43 31 7 44 43 28 35Z" fill="url(#glass)"/>
  <path d="M31 7 28 30 12 43Z" fill="white"/>
  <path d="M28 30 44 43 28 35 12 43Z" fill="#5779ff"/>
</svg>`;

export function renderHeader(state: Workbench) {
  const { locale, theme, source, view } = state;
  const t = localeText(locale);
  const tabs: Record<View, string> = {
    audit: t("审计与预算", "Audit & Budget"), convert: t("10 端转换与模板", "Convert & Templates"),
    atlas: t("作用域拓扑与模拟", "Scope Atlas"), diff: t("差异对比", "Diff"),
  };
  const sources: Source[] = Object.keys(presets) as Source[];
  if (source === "local" || state.drafts.has("local")) sources.unshift("local");
  const light = theme === "light";
  const themeName = light ? t("浅色珠光", "Light Pearlescent") : t("深色蓝宝石", "Dark Sapphire");
  return html`<header class="glass">
    <div class="brand">${compass}<div><h1>Agent Atlas</h1><small>${t("智能体规则工作台", "Agent rule workbench")}</small></div></div>
    <nav class="segmented" aria-label="${t("视图", "Views")}">${(Object.keys(tabs) as View[]).map(key =>
      pill("view", key, html`${icon(key)}${tabs[key]}`, key === view, tabs[key]))}</nav>
    <div class="controls">
      <label class="preset">${icon("layers")}<select id="preset" aria-label="${t("载入工作区", "Load workspace")}">
        ${sources.map(key => html`<option value="${key}" ${source === key ? "selected" : ""}>
          ${key === "local" ? t("本地仓库", "Local repository") : presets[key][locale]}</option>`)}
      </select>${icon("down")}</label>
      <button class="language" data-action="language" title="${t("切换为英文", "Switch to Chinese")}" lang="zh-CN">
        <span class="${locale === "zh" ? "chosen" : ""}">中</span> / <span class="${locale === "en" ? "chosen" : ""}">EN</span>
      </button>
      <button class="theme" data-action="theme" aria-label="${themeName}" aria-pressed="${String(!light)}" title="${light ? t("切换为深色蓝宝石", "Switch to Dark Sapphire") : t("切换为浅色珠光", "Switch to Light Pearlescent")}">
        ${icon(light ? "sun" : "moon")}<span>${themeName}</span></button>
    </div>
  </header>`;
}

export function renderView(state: Workbench) {
  switch (state.view) {
    case "audit": return renderAudit(state, auditState(state));
    case "convert": return renderConvert(state);
    case "atlas": return renderAtlas(state);
    case "diff": return renderDiff(state);
  }
}

export function renderPage(state: Workbench) {
  const t = localeText(state.locale);
  return html`${renderHeader(state)}
    <main>${renderView(state)}</main>
    <footer>
      <span>${icon("lock")}${t("100% 本地浏览器离线运行 · 零数据上传", "100% Local & Offline · Zero Data Uploaded")}</span>
      <a href="https://github.com/kenxu888/agent-atlas" target="_blank" rel="noopener noreferrer">${icon("git")}GitHub (kenxu888/agent-atlas)${icon("link")}</a>
      <a href="https://linux.do/" target="_blank" rel="noopener noreferrer">LINUX DO${icon("link")}</a>
    </footer>
    <dialog id="dialog" class="glass card" aria-labelledby="dialog-title"></dialog>`;
}

export function renderDialog(state: Workbench, remove: boolean) {
  const t = localeText(state.locale);
  return html`<div class="row"><h2 id="dialog-title">${remove ? t("删除当前文件？", "Delete current file?") : t("添加规则文件", "Add a rule file")}</h2>
    ${iconButton("cancel", "close", t("取消", "Cancel"))}</div>
    ${remove ? html`<p>${state.files[state.selected]?.path}</p><p>${t("仅从浏览器中的工作区移除。", "This only removes the file from this browser workspace.")}</p>`
      : html`<label>${t("仓库相对路径", "Repository-relative path")}
        <input id="filename" placeholder="apps/web/AGENTS.md" spellcheck="false" autofocus /></label><p role="alert" id="file-error"></p>`}
    <div class="actions">
      <button class="subtle" data-action="cancel">${t("取消", "Cancel")}</button>
      <button class="primary" data-action="${remove ? "delete" : "create"}">${remove ? t("删除", "Delete") : t("添加", "Add")}</button>
    </div>`;
}
