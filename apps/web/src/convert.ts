import { AGENT_FORMATS, type AgentFormat } from "@agent-atlas/core";
import { TEMPLATE_CATALOG } from "@agent-atlas/templates";
import { conversionState, templateState, type Workbench } from "./model.js";
import { empty, heading, html, icon, localeText, number, pill, switchButton } from "./ui.js";

const clients: Record<AgentFormat, [string, string]> = {
  "agents-md": ["A", "Codex / AGENTS.md"],
  "claude-md": ["CL", "Claude Code"],
  "cursor-mdc": ["CU", "Cursor .mdc"],
  copilot: ["CP", "GitHub Copilot"],
  windsurf: ["WS", "Windsurf"],
  cline: ["CR", "Cline / Roo"],
  "gemini-md": ["G", "Gemini CLI"],
  antigravity: ["AG", "Antigravity"],
  trae: ["T", "Trae"],
  kiro: ["K", "Kiro"],
  workbuddy: ["WB", "WorkBuddy / CodeBuddy"],
  hermes: ["HO", "Hermes / OpenClaw"],
  "deepseek-dsh": ["DS", "DeepSeek (dsh)"],
  "qwen-code": ["QW", "Qwen Code"],
  qoder: ["QL", "Qoder / Lingma"],
  comate: ["BC", "Baidu Comate"],
  junie: ["JB", "JetBrains Junie"],
  augment: ["AC", "Augment Code"],
  "kilo-code": ["KC", "Kilo Code"],
  zed: ["Z", "Zed"],
  goose: ["GO", "Goose"],
  crush: ["X", "Crush"],
  "amazon-q": ["AQ", "Amazon Q"],
  "skill-md": ["SK", "SKILL.md"],
};

export function templatePreview(state: Workbench) {
  const file = templateState(state);
  const t = localeText(state.locale);
  return html`<div class="row"><strong>AGENTS.md</strong><small>${number(file?.tokens ?? 0)} tokens</small></div>
    ${file ? html`<pre class="output">${file.content}</pre>` : empty(t("选择模板生成规则", "Select templates to generate rules"))}
    <div class="actions">
      <button class="primary" data-action="apply" ${file ? "" : "disabled"} title="${t("追加至工作区 AGENTS.md", "Append to AGENTS.md")}">
        ${icon("add")}${t("应用到工作区", "Apply to workspace")}</button>
      <button class="subtle" data-action="copy-template" ${file ? "" : "disabled"}>${icon("copy")}${t("复制输出", "Copy output")}</button>
    </div>`;
}

function composer(state: Workbench) {
  const t = localeText(state.locale);
  const names = { projectName: t("项目名称", "Project name"), packageManager: t("包管理器", "Package manager"),
    testCommand: t("测试命令", "Test command") };
  return html`<section class="glass card composer">
    ${heading("layers", t("技术栈模板组合器", "Template composer"), state.templates.length)}
    <div class="template-grid">${TEMPLATE_CATALOG.map(item =>
      pill("template", item.id, html`${icon(state.templates.includes(item.id) ? "check" : "add")}${t(item.nameZh, item.name)}`,
        state.templates.includes(item.id), t(item.descriptionZh, item.description)))}</div>
    <div class="form-grid">${(["projectName", "packageManager", "testCommand"] as const).map(name =>
      html`<label>${names[name]}<input name="${name}" value="${state.params[name]}" placeholder="${t("使用模板默认值", "Template default")}" /></label>`)}</div>
    <div id="template-preview">${templatePreview(state)}</div>
  </section>`;
}

export function renderConvert(state: Workbench) {
  const { mode, targets, locale, merge, header, files } = state;
  const { output, current, index, notes, tokens } = conversionState(state);
  const t = localeText(locale);
  const sync = mode === "sync";
  return html`<section class="glass card">
    <div class="row">${heading("grid", t("目标客户端", "Target clients"), targets.length)}
      <div class="actions">
        <div class="segmented">
          ${pill("mode", "sync", t("单一来源同步", "Single-source sync"), sync)}
          ${pill("mode", "convert", t("转换工作区", "Convert workspace"), !sync)}
        </div>
        ${switchButton("merge", t("合并", "Merge"), merge)}
        ${switchButton("header", t("同步标头", "Sync header"), sync && header, !sync)}
      </div>
    </div>
    <div class="target-tools" role="group" aria-label="${t("快速选择目标端", "Quick target selection")}">
      <span class="target-tools-hint">${t("快捷选择", "Quick select")}</span>
      <button class="subtle target-tool" data-action="target-set" data-value="all">${t("全选 (24)", "All (24)")}</button>
      <button class="subtle target-tool" data-action="target-set" data-value="common">${t("常用 4 端", "Common 4")}</button>
      <button class="subtle target-tool" data-action="target-set" data-value="cn">${t("国内主力", "CN Stack")}</button>
      <button class="subtle target-tool" data-action="target-set" data-value="none">${t("清空", "Clear")}</button>
    </div>
    <div class="bento">${AGENT_FORMATS.map(format => {
      const [mark, label] = clients[format.id];
      return pill("target", format.id, html`<span class="monogram">${mark}</span>
        <span class="client"><strong>${label}</strong><small>${format.defaultPath}</small></span>
        <span class="choice">${icon("check")}</span>`, targets.includes(format.id),
        t(format.labelZh, format.label) + " · " + format.defaultPath);
    })}</div>
  </section>
  <div class="two-up">
    <section class="glass card preview">
      <div class="row">${heading("file", t("输出预览", "Output preview"), output.length)}<small>Σ ${number(tokens)} tokens</small></div>
      ${sync && files.length > 0 && html`<label class="source">${t("来源", "Source")}
        <select id="canonical">${files.map((file, i) => html`<option value="${i}" ${state.selected === i ? "selected" : ""}>${file.path}</option>`)}</select>
      </label>`}
      ${current ? html`<div class="strip" id="preview-tabs">${output.map((file, i) => pill("preview", i, file.path, index === i))}</div>
        <div class="row"><span class="badge info">${current.format} · ${number(current.tokens)} tokens</span>
          <div class="actions">
            <button class="subtle" data-action="copy-output">${icon("copy")}${t("复制", "Copy")}</button>
            <button class="primary" data-action="download">${icon("download")}${t("下载", "Download")}</button>
          </div>
        </div>
        <pre class="output">${current.content}</pre>
        ${notes.length > 0 && html`<details><summary>${t("转换提示", "Conversion notes")} (${notes.length})</summary>
          ${notes.map(note => html`<p>${note.file} · ${t(note.messageZh, note.message)}</p>`)}</details>`}`
        : empty(files.length ? t("请选择目标客户端", "Choose a client above") : t("请先添加规则文件", "Add a rule file first"))}
    </section>
    ${composer(state)}
  </div>`;
}
