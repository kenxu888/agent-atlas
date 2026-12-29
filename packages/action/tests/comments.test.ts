/// <reference types="vitest/importMeta" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAction, upsertPrComment } from "../src/index.js";
import { cleanup, fixture, readOutputs } from "./fixtures.js";

const { it, expect, vi, afterEach } = import.meta.vitest!;
afterEach(cleanup);

const marker = "<!-- agent-atlas-action-comment -->";
const issues = "https://api.github.com/repos/demo/example/issues";
const list = issues + "/37/comments?per_page=100";
const options = { repository: "demo/example", prNumber: 37, token: String.fromCharCode(100), body: "# Result" };
const nextPage = () => Response.json([], { headers: { link: '<https://example.invalid/page>; rel="next"' } });

function api(...responses: Response[]) {
  return vi.fn<typeof fetch>(async () => {
    const response = responses.shift();
    if (!response) throw new Error("Unexpected request");
    return response;
  });
}

function eventEnv(event: object = { pull_request: { number: 37 } }) {
  const { root, env } = fixture({ "event.json": JSON.stringify(event), "AGENTS.md": "Run npm test." });
  return {
    ...env, GITHUB_EVENT_PATH: join(root, "event.json"), GITHUB_EVENT_NAME: "pull_request",
    GITHUB_REPOSITORY: options.repository, GITHUB_TOKEN: options.token,
  };
}

it("creates one marked comment and patches its issue comment ID on the next run", async () => {
  const fetchImpl = api(Response.json([{ id: 13, body: "Other feedback" }]), Response.json({ id: 84 }, { status: 201 }));
  expect(await upsertPrComment({ ...options, fetchImpl })).toBe("created");
  const [get, post] = fetchImpl.mock.calls;
  expect(get![0]).toBe(list);
  expect(get![1]?.method).toBe("GET");
  expect(get![1]?.body).toBeUndefined();
  expect(post![0]).toBe(issues + "/37/comments");
  expect(post![1]?.method).toBe("POST");
  const payload = JSON.parse(String(post![1]?.body));
  expect(payload).toEqual({ body: marker + "\n\n# Result" });
  for (const [, init] of fetchImpl.mock.calls) {
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("X-GitHub-Api-Version")).toBe("2022-11-28");
    const header = new Headers(init?.headers).get(["Author", "ization"].join(""));
    expect(header?.endsWith(" " + options.token)).toBe(true);
  }
  const next = api(Response.json([
    { body: null }, { id: 13, body: "Other feedback" }, { id: 84, body: "Earlier\n" + payload.body },
  ]), Response.json({ id: 84 }));
  expect(await upsertPrComment({ ...options, body: "Latest", fetchImpl: next })).toBe("updated");
  expect(next.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [list, "GET"], [issues + "/comments/84", "PATCH"],
  ]);
  expect(JSON.parse(String(next.mock.calls[1]![1]?.body))).toEqual({ body: marker + "\n\nLatest" });
});

it("preserves the Enterprise API path and version on every page and update", async () => {
  const base = "https://enterprise.example:8443/api/v3";
  const env = { ...eventEnv(), GITHUB_API_URL: base + "///" };
  const fetchImpl = api(nextPage(), Response.json([{ id: 93, body: marker }]), Response.json({}));
  expect(await runAction({ env, fetchImpl })).toBe(0);
  const endpoint = base + "/repos/demo/example/issues";
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [endpoint + "/37/comments?per_page=100", "GET"],
    [endpoint + "/37/comments?per_page=100&page=2", "GET"],
    [endpoint + "/comments/93", "PATCH"],
  ]);
  for (const [, init] of fetchImpl.mock.calls) {
    expect(new Headers(init?.headers).get("X-GitHub-Api-Version")).toBe("2022-11-28");
  }
});

it.each([
  "http://enterprise.example", "ftp://enterprise.example", "//enterprise.example", "https:enterprise.example",
  "https://", "https://enterprise.example/api?mode=test", "https://enterprise.example/api#section",
])("rejects invalid API base %s before sending any request", async apiUrl => {
  const fetchImpl = api();
  await expect(upsertPrComment({ ...options, apiUrl, fetchImpl })).rejects.toThrow(/HTTPS/);
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("does not fall back to the public API for an insecure GITHUB_API_URL", async () => {
  const env = { ...eventEnv(), GITHUB_API_URL: "http://enterprise.example/api/v3" };
  const fetchImpl = api();
  const log = vi.fn();
  expect(await runAction({ env, fetchImpl, log })).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/^::warning::/));
});

it("searches later pages without forwarding request headers to a URL from the response", async () => {
  const fetchImpl = api(nextPage(), Response.json([{ id: 42, body: marker }]), Response.json({}));
  await upsertPrComment({ ...options, fetchImpl });
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [list, "GET"], [list + "&page=2", "GET"], [issues + "/comments/42", "PATCH"],
  ]);
});

it("stops after 20 pages with a persistent next link and never creates a duplicate", async () => {
  const fetchImpl = api(...Array.from({ length: 20 }, nextPage));
  await expect(upsertPrComment({ ...options, fetchImpl })).rejects.toThrow(/pagination exceeded 20 pages/);
  expect(fetchImpl).toHaveBeenCalledTimes(20);
  expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  expect(fetchImpl.mock.calls.at(-1)?.[0]).toBe(list + "&page=20");
});

it("still updates a marker found on the last allowed page", async () => {
  const pages = Array.from({ length: 19 }, nextPage);
  const fetchImpl = api(...pages, Response.json([{ id: 70, body: marker }]), Response.json({}));
  expect(await upsertPrComment({ ...options, fetchImpl })).toBe("updated");
  expect(fetchImpl.mock.calls.at(-1)?.[0]).toBe(issues + "/comments/70");
  expect(fetchImpl.mock.calls.at(-1)?.[1]?.method).toBe("PATCH");
});

it("creates a comment on the configured API when the listing ends exactly at page 20", async () => {
  const apiUrl = "https://enterprise.example/api/v3/";
  const fetchImpl = api(...Array.from({ length: 19 }, nextPage), Response.json([]), Response.json({}));
  expect(await upsertPrComment({ ...options, apiUrl, fetchImpl })).toBe("created");
  expect(fetchImpl).toHaveBeenCalledTimes(21);
  expect(fetchImpl.mock.calls.at(-1)?.[0]).toBe(apiUrl + "repos/demo/example/issues/37/comments");
  expect(fetchImpl.mock.calls.at(-1)?.[1]?.method).toBe("POST");
});

it("leaves the exact 65,000 character boundary intact, including marker and separators", async () => {
  const fetchImpl = api(Response.json([]), Response.json({}));
  const body = "x".repeat(65_000 - marker.length - 2);
  await upsertPrComment({ ...options, body, fetchImpl });
  expect(JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body)).body).toBe(marker + "\n\n" + body);
});

it.each(["POST", "PATCH"])("limits %s including the marker and bilingual note without splitting Unicode", async method => {
  const items = method === "PATCH" ? [{ id: 4, body: marker }] : [];
  const fetchImpl = api(Response.json(items), Response.json({}));
  const body = (method === "PATCH" ? "a" : "") + "🌐".repeat(34_000);
  await upsertPrComment({ ...options, body, fetchImpl });
  const init = fetchImpl.mock.calls[1]![1]!;
  expect(init.method).toBe(method);
  const sent: string = JSON.parse(String(init.body)).body;
  expect(sent.length).toBeLessThanOrEqual(65_000);
  expect(sent.startsWith(marker + "\n\n" + body.slice(0, 64_000))).toBe(true);
  expect(sent).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(sent).toContain("Comment truncated");
  expect(sent).toContain("评论已截断");
});

it("keeps the complete link diagnostic in the JSON output and step summary when the PR body is truncated", async () => {
  const env = { ...eventEnv(), INPUT_FAIL_ON: "none" };
  const missing = "guide".repeat(14_000) + ".md";
  writeFileSync(join(env.GITHUB_WORKSPACE, "AGENTS.md"), "Run npm test.\n[Guide](" + missing + ")");
  const fetchImpl = api(Response.json([]), Response.json({}));
  expect(await runAction({ env, fetchImpl, log: vi.fn() })).toBe(0);
  const sent: string = JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body)).body;
  expect(sent.length).toBeLessThanOrEqual(65_000);
  expect(sent).toContain("Comment truncated");
  const report = JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!);
  expect(report.findings).toContainEqual(expect.objectContaining({
    ruleId: "AA-CLR-005", message: expect.stringContaining(missing),
  }));
  expect(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8")).toContain(missing);
});

it.each([
  ["GET", []],
  ["POST", [Response.json([])]],
  ["PATCH", [Response.json([{ id: 7, body: marker }])]],
] as const)("checks HTTP status on %s and never tries a second write", async (method, previous) => {
  const fetchImpl = api(...previous, new Response("Internal details", { status: 403 }));
  await expect(upsertPrComment({ ...options, fetchImpl })).rejects.toThrow(`GitHub comment ${method} failed (HTTP 403).`);
  expect(fetchImpl).toHaveBeenCalledTimes(previous.length + 1);
});

it("rejects invalid identifiers and malformed listings before posting", async () => {
  const fetchImpl = api(Response.json({}), Response.json([{ id: -1, body: marker }]));
  await expect(upsertPrComment({ ...options, repository: "../demo", fetchImpl })).rejects.toThrow(/repository/);
  await expect(upsertPrComment({ ...options, prNumber: 0, fetchImpl })).rejects.toThrow(/number/);
  expect(fetchImpl).not.toHaveBeenCalled();
  await expect(upsertPrComment({ ...options, fetchImpl })).rejects.toThrow(/response/);
  await expect(upsertPrComment({ ...options, fetchImpl })).rejects.toThrow(/ID/);
  expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
});

it("uses the event PR number, repository and localized step summary for the comment", async () => {
  const env = { ...eventEnv(), INPUT_LOCALE: "zh" };
  const fetchImpl = api(Response.json([{ id: 91, body: marker }]), Response.json({}));
  expect(await runAction({ env, fetchImpl })).toBe(0);
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [list, "GET"], [issues + "/comments/91", "PATCH"],
  ]);
  const text = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8").trimEnd();
  expect(text).toContain("审计报告");
  expect(JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body)).body).toBe(marker + "\n\n" + text);
});

it.each([
  ["disabled", { "INPUT_COMMENT-PR": "false" }],
  ["no access", { GITHUB_TOKEN: "" }],
  ["no repository", { GITHUB_REPOSITORY: "" }],
  ["no event path", { GITHUB_EVENT_PATH: "" }],
  ["push event", { GITHUB_EVENT_NAME: "push" }],
] as const)("skips all API requests for %s", async (_, overrides) => {
  const fetchImpl = api();
  const log = vi.fn();
  expect(await runAction({ env: { ...eventEnv(), ...overrides }, fetchImpl, log })).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

it("ignores top-level issue numbers and non-numeric PR numbers", async () => {
  const fetchImpl = api();
  for (const event of [{ number: 37 }, { pull_request: { number: "37" } }]) {
    await runAction({ env: eventEnv(event), fetchImpl });
  }
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("keeps the audit exit code on a read-only PR and does not log server details", async () => {
  const env = { ...eventEnv(), GITHUB_TOKEN: "", "INPUT_GITHUB-TOKEN": options.token };
  const fetchImpl = api(Response.json([]), new Response("Internal details", { status: 403 }));
  const log = vi.fn();
  expect(await runAction({ env, fetchImpl, log })).toBe(0);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(log.mock.calls).toEqual([["::warning::Could not publish the PR audit comment."]]);
});
