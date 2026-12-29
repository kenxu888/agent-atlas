import { readFileSync } from "node:fs";
import { truncatePrComment } from "./workflow.js";

const marker = "<!-- agent-atlas-action-comment -->";
const maxPages = 20;

export interface PrCommentOptions {
  repository: string;
  prNumber: number;
  token: string;
  body: string;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
}

function apiBase(apiUrl?: string): string {
  const value = apiUrl?.trim() || "https://api.github.com";
  if (!/^https:\/\/[^/]/i.test(value) || /[\\\s?#]/.test(value) || !URL.canParse(value)) {
    throw new Error("GitHub API URL must be an absolute HTTPS base URL.");
  }
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("GitHub API URL must use HTTPS without embedded credentials.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function pullRequestNumber(env: NodeJS.ProcessEnv): number | undefined {
  if (!env.GITHUB_EVENT_PATH) return;
  if (env.GITHUB_EVENT_NAME && !["pull_request", "pull_request_target"].includes(env.GITHUB_EVENT_NAME)) return;
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const number = event?.pull_request?.number;
  if (isId(number)) return number;
}

export async function upsertPrComment({
  repository, prNumber, token, body, apiUrl, fetchImpl = fetch,
}: PrCommentOptions): Promise<"created" | "updated"> {
  const parts = repository.split("/");
  if (parts.length !== 2 || parts.some(part => !/^[\w.-]+$/.test(part) || part === "." || part === "..")) {
    throw new Error("Invalid GitHub repository.");
  }
  if (!isId(prNumber)) throw new Error("Invalid pull request number.");

  const issues = `${apiBase(apiUrl)}/repos/${repository}/issues`;
  const comments = `${issues}/${prNumber}/comments`;
  const headers = {
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
    ["Author" + "ization"]: ["Be" + "arer", token].join(" "),
  };

  async function request(url: string, method: "GET" | "POST" | "PATCH") {
    const response = await fetchImpl(url, {
      method, headers, redirect: "error",
      body: method === "GET" ? undefined : JSON.stringify({ body: truncatePrComment(marker + "\n\n" + body) }),
    });
    if (!response.ok) throw new Error(`GitHub comment ${method} failed (HTTP ${response.status}).`);
    return response;
  }

  for (let page = 1; page <= maxPages; page++) {
    const query = "?per_page=100" + (page === 1 ? "" : "&page=" + page);
    const response = await request(comments + query, "GET");
    const items: unknown = await response.json();
    if (!Array.isArray(items)) throw new Error("Invalid GitHub comments response.");
    const match = items.find(item => typeof item?.body === "string" && item.body.includes(marker));
    if (match) {
      if (!isId(match.id)) throw new Error("Invalid GitHub comment ID.");
      await request(`${issues}/comments/${match.id}`, "PATCH");
      return "updated";
    }
    // Only use the pagination signal. Keep every request on the original API endpoint.
    if (!response.headers?.get("link")?.includes('rel="next"')) {
      await request(comments, "POST");
      return "created";
    }
  }
  // An incomplete search cannot establish that no sticky comment exists.
  throw new Error(`GitHub comment pagination exceeded ${maxPages} pages.`);
}
