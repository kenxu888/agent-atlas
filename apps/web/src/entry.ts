import { AGENT_FORMATS, type AgentFormat } from "@agent-atlas/core";
import type { TemplateId } from "@agent-atlas/templates";
import {
  addFile, applyTemplate, atlasState, auditState, conversionState, createWorkbench, deleteFile, simulationState,
  snapshot, switchWorkspace, templateState, type Filter, type Source, type View, type Workbench,
} from "./model.js";
import { rulePath } from "./presets.js";
import { codeLayer, fileMeta, fileTabs, renderHero, renderReview } from "./audit.js";
import { pathPills, renderGraph, renderSimulation } from "./atlas.js";
import { templatePreview } from "./convert.js";
import { renderDialog, renderHeader, renderPage } from "./page.js";
import { localeText, type Fragment } from "./ui.js";

function byId<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

function fill(id: string, fragment: Fragment) {
  byId(id).innerHTML = fragment.value;
}

function toggle<T>(values: T[], item: T) {
  return values.includes(item) ? values.filter(entry => entry !== item) : [...values, item];
}

function download(filename: string, text: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.href = url;
  link.download = filename.split(/[\\/]/).at(-1) || "rules.md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    const focus = document.activeElement;
    area.className = "clipboard";
    area.value = text;
    document.body.append(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
      if (focus instanceof HTMLElement) focus.focus({ preventScroll: true });
    }
  }
}

const preferenceKeys = { theme: "agent-atlas:theme", locale: "agent-atlas:locale" } as const;

function readPreference(key: keyof typeof preferenceKeys) {
  try {
    return globalThis.localStorage.getItem(preferenceKeys[key]);
  } catch {
    return null;
  }
}

function savePreference(state: Workbench, key: keyof typeof preferenceKeys) {
  try {
    globalThis.localStorage.setItem(preferenceKeys[key], state[key]);
  } catch {
    // Restricted storage or a full quota must not prevent in-memory changes.
  }
}

export function mount(state = createWorkbench(undefined, {
  theme: readPreference("theme"), locale: readPreference("locale"),
})) {
  const app = byId("app");
  let timer: ReturnType<typeof setTimeout>;
  const t = (zh: string, en: string) => localeText(state.locale)(zh, en);
  function notice(text: string) {
    clearTimeout(timer);
    byId("notice").textContent = text;
    timer = setTimeout(() => { byId("notice").textContent = ""; }, 2400);
  }

  async function copy(text: string) {
    notice(await copyText(text) ? t("已复制到剪贴板", "Copied to clipboard") : t("无法访问剪贴板", "Clipboard unavailable"));
  }

  function syncScroll(area: HTMLTextAreaElement) {
    const highlight = byId("highlight");
    highlight.scrollTop = area.scrollTop;
    highlight.scrollLeft = area.scrollLeft;
  }

  function revealTab() {
    const strip = app.querySelector<HTMLElement>("#file-tabs, #preview-tabs, #samples");
    const active = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !active) return;
    if (active.offsetLeft < strip.scrollLeft || active.offsetWidth >= strip.clientWidth) strip.scrollLeft = active.offsetLeft;
    else if (active.offsetLeft + active.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = active.offsetLeft + active.offsetWidth - strip.clientWidth;
    }
  }

  function render() {
    const previous = document.activeElement;
    const samePage = app.dataset.view === state.view;
    const previousArea = app.querySelector<HTMLTextAreaElement>("#rule");
    const cursor = previousArea && {
      text: previousArea.value, start: previousArea.selectionStart, end: previousArea.selectionEnd,
      top: previousArea.scrollTop, left: previousArea.scrollLeft,
    };
    const oldScroll = app.querySelector(".strip[id]")?.scrollLeft;
    document.documentElement.lang = t("zh-CN", "en");
    document.documentElement.dataset.theme = state.theme;
    app.dataset.view = state.view;
    fill("app", renderPage(state));
    const area = byId<HTMLTextAreaElement>("rule");
    if (area) {
      area.value = state.files[state.selected]!.content;
      area.addEventListener("scroll", () => syncScroll(area));
      if (cursor && cursor.text === area.value) {
        area.setSelectionRange(cursor.start, cursor.end);
        area.scrollTop = cursor.top;
        area.scrollLeft = cursor.left;
        syncScroll(area);
      }
    }
    const strip = app.querySelector(".strip[id]");
    if (strip && samePage && oldScroll) strip.scrollLeft = oldScroll;
    revealTab();
    if (previous instanceof HTMLElement && previous.dataset.action) {
      const replacement = [...app.querySelectorAll<HTMLElement>("button[data-action]")].find(item =>
        item.dataset.action === previous.dataset.action && item.dataset.value === previous.dataset.value);
      replacement?.focus({ preventScroll: true });
    } else if (previous instanceof HTMLSelectElement) {
      byId(previous.id)?.focus({ preventScroll: true });
    }
  }

  // Keep the native input alive during typing (composition, selection and undo).
  function updateAudit(area: HTMLTextAreaElement) {
    state.files[state.selected]!.content = area.value;
    state.spotlight = 0;
    const data = auditState(state);
    fill("hero", renderHero(data, state.locale));
    fill("file-tabs", fileTabs(state, data));
    fill("file-meta", fileMeta(state, data));
    fill("highlight", codeLayer(area.value));
    syncScroll(area);
    fill("review", renderReview(state, data));
  }

  function jump(path: string, line: number) {
    const index = state.files.findIndex(file => file.path === path);
    if (index < 0) return;
    state.selected = index;
    state.view = "audit";
    render();
    const area = byId<HTMLTextAreaElement>("rule");
    const lines = area.value.split("\n");
    const start = lines.slice(0, line - 1).reduce((n, entry) => n + entry.length + 1, 0);
    area.focus();
    area.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    area.scrollTop = Math.max(0, line - 3) * parseFloat(getComputedStyle(area).lineHeight);
    syncScroll(area);
  }

  async function upload(list: FileList) {
    const files = state.files;
    const valid = [...list].filter(file => /\.(md|mdc)$/i.test(file.name));
    if (!valid.length) return notice(t("请使用 .md 或 .mdc 文件", "Choose .md or .mdc files"));
    try {
      const ready = await Promise.all(valid.map(async file =>
        ({ path: rulePath(file.webkitRelativePath || file.name), content: await file.text() })));
      if (files !== state.files) return notice(t("工作区已切换，请重新导入", "Workspace changed. Import again."));
      let count = 0;
      for (const { path, content } of ready) {
        if (!path) continue;
        const index = files.findIndex(file => file.path === path);
        if (index >= 0) {
          if (!confirm(t("替换工作区中的同名文件？", "Replace this file in the workspace?") + "\n" + path)) continue;
          files[index]!.content = content;
          state.selected = index;
        } else addFile(state, path, content);
        count++;
      }
      if (count) {
        state.filter = "all";
        render();
        notice(t(`已导入 ${count} 个文件`, `Imported ${count} file(s)`));
      }
    } catch {
      notice(t("读取文件失败", "Unable to read the files"));
    }
  }

  function activate(control: HTMLElement | SVGElement) {
    const { action, value = "" } = control.dataset;
    const index = Number(value);
    const dialog = byId<HTMLDialogElement>("dialog");
    switch (action) {
      case "view": state.view = value as View; state.preview = 0; break;
      case "language":
        state.locale = state.locale === "zh" ? "en" : "zh";
        savePreference(state, "locale");
        break;
      case "theme": {
        state.theme = state.theme === "light" ? "dark" : "light";
        savePreference(state, "theme");
        document.documentElement.dataset.theme = state.theme;
        app.querySelector("header")!.outerHTML = renderHeader(state).value;
        app.querySelector<HTMLElement>(".theme")?.focus({ preventScroll: true });
        return;
      }
      case "file": state.selected = index; state.preview = 0; break;
      case "jump": return jump(value, Number(control.dataset.line ?? 1));
      case "upload": return byId("upload").click();
      case "remove":
      case "add":
        fill("dialog", renderDialog(state, action === "remove"));
        return dialog.showModal();
      case "cancel": return dialog.close();
      case "create": {
        const input = byId<HTMLInputElement>("filename");
        if (!addFile(state, input.value)) {
          byId("file-error").textContent = t("请填写有效且不重复的相对路径", "Enter a unique, relative file path");
          return input.focus();
        }
        dialog.close();
        state.filter = "all";
        render();
        return byId("rule").focus();
      }
      case "delete": dialog.close(); deleteFile(state); break;
      case "filter":
      case "prev-conflict":
      case "next-conflict": {
        if (action === "filter") state.filter = value as Filter;
        else {
          const count = auditState(state).report.conflicts.length;
          state.spotlight = (state.spotlight + count + (action === "next-conflict" ? 1 : -1)) % (count || 1);
        }
        fill("review", renderReview(state, auditState(state)));
        const buttons = byId("review").querySelectorAll<HTMLElement>("button");
        [...buttons].find(item => item.dataset.action === action && (item.dataset.value ?? "") === value)?.focus({ preventScroll: true });
        return;
      }
      case "fix": {
        const finding = auditState(state).findings[index];
        if (finding) void copy(t(finding.fixZh, finding.fix));
        return;
      }
      case "mode": state.mode = value as Workbench["mode"]; state.preview = 0; break;
      case "target": state.targets = toggle(state.targets, value as AgentFormat); state.preview = 0; break;
      case "target-set":
        state.targets = value === "all" ? AGENT_FORMATS.map(format => format.id) :
          value === "common" ? ["agents-md", "claude-md", "cursor-mdc", "copilot"] :
          value === "cn" ? ["workbuddy", "deepseek-dsh", "qwen-code", "qoder", "trae", "comate"] : [];
        state.preview = 0;
        break;
      case "header":
      case "merge": state[action] = !state[action]; state.preview = 0; break;
      case "preview": state.preview = index; break;
      case "copy-output":
      case "download": {
        const file = conversionState(state).current;
        if (file) {
          if (action === "download") download(file.path, file.content);
          else void copy(file.content);
        }
        return;
      }
      case "template": state.templates = toggle(state.templates, value as TemplateId); break;
      case "copy-template": {
        const file = templateState(state);
        if (file) void copy(file.content);
        return;
      }
      case "apply":
        applyTemplate(state);
        render();
        byId<HTMLTextAreaElement>("rule").focus();
        byId("rule").scrollTop = byId("rule").scrollHeight;
        return notice(t("已追加至 AGENTS.md", "Appended to AGENTS.md"));
      case "sample":
        state.path = value;
        byId<HTMLInputElement>("path").value = value;
        fill("samples", pathPills(state));
        fill("simulation", renderSimulation(simulationState(state), state.locale));
        revealTab();
        byId("samples").querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
        return;
      case "manual":
      case "model": state[action] = !state[action]; break;
      case "mermaid": return void copy(atlasState(state).mermaid);
      case "inspect": {
        state.inspect = index;
        const previous = byId("diagram");
        const { scrollTop, scrollLeft } = previous;
        fill("graph", renderGraph(atlasState(state), state));
        byId("diagram").scrollTo(scrollLeft, scrollTop);
        app.querySelector<SVGElement>('.vertex[aria-pressed="true"]')?.focus({ preventScroll: true });
        return;
      }
      case "demo": state.demo = !state.demo; break;
      case "capture":
        state.baseline = snapshot(state.files);
        notice(t("已保存当前工作区基线", "Workspace baseline captured"));
        break;
      default: return;
    }
    render();
  }

  app.addEventListener("click", event => {
    const control = (event.target as Element).closest<HTMLElement | SVGElement>("[data-action]");
    if (control) activate(control);
  });
  app.addEventListener("keydown", event => {
    if (event.isComposing) return;
    const target = event.target as Element;
    if (event.key === "Enter" && target.id === "filename") app.querySelector<HTMLElement>('[data-action="create"]')?.click();
    if (target instanceof SVGElement && target.matches(".vertex") && [" ", "Enter"].includes(event.key)) {
      event.preventDefault();
      activate(target);
    }
  });
  app.addEventListener("input", event => {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) updateAudit(target);
    if (!(target instanceof HTMLInputElement)) return;
    if (target.id === "path") {
      state.path = target.value;
      fill("samples", pathPills(state));
      fill("simulation", renderSimulation(simulationState(state), state.locale));
    } else if (Object.hasOwn(state.params, target.name)) {
      state.params[target.name as keyof Workbench["params"]] = target.value;
      fill("template-preview", templatePreview(state));
    }
  });
  app.addEventListener("change", event => {
    const target = event.target;
    if (target instanceof HTMLSelectElement) {
      if (target.id === "preset") switchWorkspace(state, target.value as Source);
      if (target.id === "canonical") { state.selected = Number(target.value); state.preview = 0; }
      render();
    }
    if (target instanceof HTMLInputElement && target.files) {
      void upload(target.files);
      target.value = "";
    }
  });
  app.addEventListener("dragover", event => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    byId("editor")?.classList.add("dragging");
  });
  app.addEventListener("dragleave", event => {
    if (!app.contains(event.relatedTarget as Node | null)) byId("editor")?.classList.remove("dragging");
  });
  app.addEventListener("drop", event => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    if (state.view !== "audit") return;
    byId("editor").classList.remove("dragging");
    void upload(event.dataTransfer.files);
  });
  render();
}

if (typeof document !== "undefined") mount();
