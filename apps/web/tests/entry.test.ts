import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "../src/entry.js";
import { auditState, conversionState, createWorkbench, diffState } from "../src/index.js";

// Event targets for the Node test environment. Markup itself is exercised in render.test.ts.
class ElementDouble {
  dataset: Record<string, string> = {};
  innerHTML = "";
  outerHTML = "";
  textContent = "";
  value = "";
  name = "";
  scrollLeft = 0;
  scrollTop = 0;
  selectionStart = 0;
  selectionEnd = 0;
  listeners = new Map<string, (event: unknown) => void>();
  constructor(readonly id: string) {}
  addEventListener(name: string, listener: (event: unknown) => void) { this.listeners.set(name, listener); }
  dispatch(name: string, target: ElementDouble) { this.listeners.get(name)!({ target }); }
  closest() { return this; }
  querySelectorAll() { return []; }
  querySelector(selector: string) { return selector === "header" ? new ElementDouble("header") : null; }
  focus() {}
  showModal() {}
  close() {}
  setSelectionRange(start: number, end: number) { this.selectionStart = start; this.selectionEnd = end; }
}
class Textarea extends ElementDouble {}
class Select extends ElementDouble {}
class Input extends ElementDouble {}

function browser(storage?: Pick<Storage, "getItem" | "setItem">) {
  const app = new ElementDouble("app");
  const root = new ElementDouble("html");
  const rule = new Textarea("rule");
  const inputs = [new Select("preset"), new Input("filename"), new Input("path"), new Input("upload")];
  const elements = new Map([app, root, rule, ...inputs].map(element => [element.id, element]));
  const get = (id: string) => {
    if (!elements.has(id)) elements.set(id, new ElementDouble(id));
    return elements.get(id)!;
  };
  vi.stubGlobal("document", {
    getElementById: (id: string) => id === "rule" && !app.innerHTML.includes('id="rule"') ? null : get(id),
    documentElement: root,
  });
  vi.stubGlobal("HTMLTextAreaElement", Textarea);
  vi.stubGlobal("HTMLSelectElement", Select);
  vi.stubGlobal("HTMLInputElement", Input);
  vi.stubGlobal("HTMLElement", ElementDouble);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("getComputedStyle", () => ({ lineHeight: "23px" }));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.useFakeTimers();
  const click = (action: string, value = "", line = "") => {
    const control = new ElementDouble("button");
    control.dataset = { action, value, line };
    app.dispatch("click", control);
  };
  return { app, rule, root, get, click, writeText };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("browser preferences", () => {
  it("restores only theme and locale across mounts, alongside an injected repository", () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
    };
    const first = browser(storage);
    vi.stubGlobal("__AGENT_ATLAS_INITIAL__", { files: [{ path: "AGENTS.md", content: "Local draft" }] });
    mount();
    expect(entries.size).toBe(0);
    first.click("theme");
    first.click("language");
    expect(Object.fromEntries(entries)).toEqual({ "agent-atlas:theme": "dark", "agent-atlas:locale": "en" });
    const refreshed = browser(storage);
    mount();
    expect(refreshed.root).toMatchObject({ lang: "en", dataset: { theme: "dark" } });
    expect(refreshed.app.innerHTML).toContain("Dark Sapphire");
    expect(refreshed.rule.value).toBe("Local draft");
    refreshed.click("language");
    refreshed.click("theme");
    expect(Object.fromEntries(entries)).toEqual({ "agent-atlas:theme": "light", "agent-atlas:locale": "zh" });
  });

  it("falls back to light and Chinese for invalid values", () => {
    const { root } = browser({ getItem: () => "unknown", setItem: vi.fn() });
    mount();
    expect(root).toMatchObject({ lang: "zh-CN", dataset: { theme: "light" } });
  });

  it("retains working switches when reads and writes throw", () => {
    const blocked = () => { throw new Error("Storage unavailable"); };
    const { root, click } = browser({ getItem: blocked, setItem: blocked });
    mount();
    expect(root).toMatchObject({ lang: "zh-CN", dataset: { theme: "light" } });
    click("theme");
    click("language");
    expect(root).toMatchObject({ lang: "en", dataset: { theme: "dark" } });
  });

  it("handles a throwing storage getter before either method can be called", () => {
    const { root, click } = browser();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true, get() { throw new Error("Storage access denied"); },
    });
    mount();
    click("theme");
    click("language");
    expect(root).toMatchObject({ lang: "en", dataset: { theme: "dark" } });
  });
});

describe("browser event binding", () => {
  it("mounts the injected repo and re-audits without replacing the native input", () => {
    const { app, get, rule } = browser();
    vi.stubGlobal("__AGENT_ATLAS_INITIAL__", { files: [{ path: "AGENTS.md", content: "Use npm test." }] });
    mount();
    expect(rule.value).toBe("Use npm test.");
    const page = app.innerHTML;
    rule.value = "Use npm.\nUse pnpm.\n<img>";
    rule.selectionStart = 6;
    app.dispatch("input", rule);
    expect(get("review").innerHTML).toContain("AA-CONF-001");
    expect(get("highlight").innerHTML).toContain("&lt;img&gt;");
    expect(get("hero").innerHTML).toContain("预算热力图");
    expect(rule.selectionStart).toBe(6);
    expect(app.innerHTML).toBe(page);
  });

  it("navigates to the conflicting line and copies the displayed localized fix", () => {
    const { click, rule, root, writeText } = browser();
    const state = createWorkbench();
    mount(state);
    click("language");
    click("filter", "error");
    click("fix", "0");
    expect(writeText).toHaveBeenCalledWith(auditState(state).findings[0]!.fix);
    expect(root).toMatchObject({ lang: "en" });
    const side = auditState(state).conflict!.right;
    click("jump", side.file, String(side.line));
    expect(rule.value.slice(rule.selectionStart, rule.selectionEnd)).toContain(side.value);
    expect(state.files[state.selected]!.path).toBe(side.file);
  });

  it("handles new files, deletion and baseline capture from controls", () => {
    const { click, get } = browser();
    const state = createWorkbench({ files: [] });
    mount(state);
    click("add");
    get("filename").value = "src/AGENTS.md";
    click("create");
    expect(diffState(state).addedFiles).toEqual(["src/AGENTS.md"]);
    click("view", "diff");
    click("capture");
    expect(diffState(state).addedFiles).toEqual([]);
    click("view", "audit");
    click("remove");
    click("delete");
    expect(diffState(state).removedFiles).toEqual(["src/AGENTS.md"]);
  });

  it("imports only Markdown and MDC files and detects the new client", async () => {
    const { app, get } = browser();
    const state = createWorkbench({ files: [] });
    mount(state);
    const upload = get("upload");
    Object.assign(upload, { files: [
      { name: "ui.mdc", text: async () => "Use pnpm." },
      { name: "AGENTS.md", text: async () => "Use npm." },
      { name: "skip.txt", text: async () => "ignore" },
    ] });
    app.dispatch("change", upload);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.files.map(file => file.path)).toEqual(["ui.mdc", "AGENTS.md"]);
    expect(auditState(state).workspace.docs[0]!.format).toBe("cursor-mdc");
  });

  it("updates conversion, template inputs, path simulation and Mermaid copy through delegated handlers", () => {
    const { click, app, get, writeText } = browser();
    const state = createWorkbench();
    mount(state);
    click("view", "convert");
    click("target", "kiro");
    expect(state.targets).toContain("kiro");
    click("target-set", "all");
    expect(state.targets).toHaveLength(24);
    click("target-set", "common");
    expect(state.targets).toEqual(["agents-md", "claude-md", "cursor-mdc", "copilot"]);
    click("target-set", "cn");
    expect(state.targets).toEqual(["workbuddy", "deepseek-dsh", "qwen-code", "qoder", "trae", "comate"]);
    expect(conversionState(state).output).toHaveLength(6);
    expect(conversionState(state).current?.format).toBe("workbuddy");
    expect(conversionState(state).current?.content).toContain("Workspace rules");
    click("target-set", "none");
    expect(state.targets).toEqual([]);
    const project = new Input("");
    project.name = "projectName";
    project.value = "<Local>";
    app.dispatch("input", project);
    expect(get("template-preview").innerHTML).toContain("&lt;Local&gt;");
    click("view", "atlas");
    get("path").value = "Dockerfile";
    app.dispatch("input", get("path"));
    expect(get("simulation").innerHTML).toContain("当前路径没有活动冲突");
    click("mermaid");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("flowchart TD"));
  });
});
