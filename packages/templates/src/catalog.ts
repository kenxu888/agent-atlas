import type { RuleTriggerMode } from "@agent-atlas/core";

export type TemplateId =
  | "typescript" | "nodejs" | "python" | "go" | "rust"
  | "react-next" | "docker" | "openwrt" | "git-workflow" | "security-hygiene";

export type TemplateCategory = "language" | "framework" | "infra" | "workflow" | "security";

export interface RuleTemplate {
  id: TemplateId;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  category: TemplateCategory;
  defaultGlobs: string[];
  recommendedTrigger: RuleTriggerMode;
  tags: string[];
  bodyEn: string;
  bodyZh: string;
  skillName?: string;
}

export const TEMPLATE_CATALOG: readonly RuleTemplate[] = [
  {
    id: "typescript", skillName: "typescript", category: "language",
    name: "TypeScript type safety", nameZh: "TypeScript 类型安全",
    description: "Check public types and narrow untrusted inputs when editing TypeScript.",
    descriptionZh: "修改 TypeScript 时检查公开类型，在边界收窄外部输入。",
    defaultGlobs: ["**/*.ts", "**/*.tsx"], recommendedTrigger: "glob",
    tags: ["ts", "tsx", "strict", "tsc"],
    bodyEn: [
      "- Keep strict checks on in {{projectName}}. Parse external data as `unknown` and narrow it before use.",
      "- Type exported APIs explicitly. Cover new union variants exhaustively without `any` or unchecked casts.",
      "- Use the compiler installed by {{packageManager}}. Run `tsc --noEmit` and `{{testCommand}}` with an invalid-input case.",
    ].join("\n"),
    bodyZh: [
      "- 保持 {{projectName}} 的严格检查。外部数据先按 `unknown` 接收，收窄类型后再使用。",
      "- 显式标注导出接口类型，穷尽处理新增联合类型分支，禁用 `any` 和未经验证的断言。",
      "- 使用 {{packageManager}} 安装的编译器。执行 `tsc --noEmit` 与 `{{testCommand}}`，覆盖非法输入。",
    ].join("\n"),
  },
  {
    id: "nodejs", skillName: "nodejs", category: "framework",
    name: "Node.js services", nameZh: "Node.js 服务",
    description: "Review runtime compatibility, async failures and resource cleanup in Node.js.",
    descriptionZh: "检查 Node.js 运行时兼容性、异步失败和资源释放。",
    defaultGlobs: ["**/*.js", "**/*.mjs", "**/*.cjs", "**/package.json"], recommendedTrigger: "glob",
    tags: ["node", "javascript", "async", "npm"],
    bodyEn: [
      "- Check `node --version` against the engines field in {{projectName}}. Use {{packageManager}} and keep its lockfile.",
      "- Await async work, bound network waits and close streams on cancellation. Keep blocking I/O out of request handlers.",
      "- Run `{{testCommand}}`. Simulate a timeout and verify the process exits without open handles.",
    ].join("\n"),
    bodyZh: [
      "- 对照 {{projectName}} 的 engines 字段检查 `node --version`。使用 {{packageManager}} 并保留锁文件。",
      "- 等待异步任务结束，限制网络等待时间，取消时关闭流。请求处理函数内禁用阻塞式读写。",
      "- 执行 `{{testCommand}}`，模拟超时，确认进程退出时没有残留句柄。",
    ].join("\n"),
  },
  {
    id: "python", skillName: "python", category: "language",
    name: "Python environments and tests", nameZh: "Python 环境与测试",
    description: "Isolate Python dependencies and exercise failure paths with pytest.",
    descriptionZh: "隔离 Python 依赖，用 pytest 验证失败路径。",
    defaultGlobs: ["**/*.py", "**/*.pyi", "**/pyproject.toml"], recommendedTrigger: "glob",
    tags: ["py", "venv", "pytest", "pip"],
    bodyEn: [
      "- Use {{packageManager}} inside the virtual environment for {{projectName}}. Check the interpreter with `python -V`.",
      "- Annotate public functions, catch specific exceptions and use context managers for files.",
      "- Run `{{testCommand}}`. Use temporary paths and cover missing files without touching user data.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 的虚拟环境中使用 {{packageManager}}，用 `python -V` 核对解释器版本。",
      "- 标注公开函数类型，只捕获预期异常，用上下文管理器关闭文件。",
      "- 执行 `{{testCommand}}`。用临时目录测试文件缺失场景，避免读写用户数据。",
    ].join("\n"),
  },
  {
    id: "go", skillName: "go", category: "language",
    name: "Go concurrency and errors", nameZh: "Go 并发与错误处理",
    description: "Check error wrapping and goroutine lifetimes in Go modules.",
    descriptionZh: "检查 Go 模块的错误包装和协程生命周期。",
    defaultGlobs: ["**/*.go", "**/go.mod", "**/go.sum"], recommendedTrigger: "glob",
    tags: ["golang", "goroutine", "vet", "modules"],
    bodyEn: [
      "- Manage modules in {{projectName}} with {{packageManager}}. Limit module file changes to required dependencies.",
      "- Propagate context cancellation, join spawned goroutines and wrap returned errors with `%w`.",
      "- Check `gofmt -l .`, `go vet ./...` and `{{testCommand}}`. For concurrency changes run `go test -race ./...`.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 模块内使用 {{packageManager}}，模块文件只改必要依赖。",
      "- 传递上下文取消信号，等待启动的协程退出，用 `%w` 包装返回的错误。",
      "- 检查 `gofmt -l .`、`go vet ./...` 和 `{{testCommand}}`。并发改动另跑 `go test -race ./...`。",
    ].join("\n"),
  },
  {
    id: "rust", skillName: "rust", category: "language",
    name: "Rust ownership and errors", nameZh: "Rust 所有权与错误处理",
    description: "Review borrowing, fallible APIs and unsafe invariants in Rust.",
    descriptionZh: "审查 Rust 借用、可失败接口和不安全代码的不变量。",
    defaultGlobs: ["**/*.rs", "**/Cargo.toml", "**/Cargo.lock"], recommendedTrigger: "glob",
    tags: ["cargo", "clippy", "ownership"],
    bodyEn: [
      "- Use {{packageManager}} at the workspace root of {{projectName}}. Borrow inputs when ownership need not change.",
      "- Return `Result` for recoverable errors. Document the safety invariant of each unsafe block and test edge cases.",
      "- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `{{testCommand}}`.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 工作区根目录使用 {{packageManager}}。无需转移所有权时借用输入。",
      "- 可恢复错误返回 `Result`。说明每个 unsafe 块依赖的安全不变量，补齐边界测试。",
      "- 执行 `cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings` 和 `{{testCommand}}`。",
    ].join("\n"),
  },
  {
    id: "react-next", skillName: "react-next", category: "framework",
    name: "React and Next.js rendering", nameZh: "React 与 Next.js 渲染",
    description: "Verify server and client boundaries, hydration and accessible React interactions.",
    descriptionZh: "验证服务端与客户端边界、首屏水合和 React 交互可访问性。",
    defaultGlobs: ["**/*.tsx", "**/*.jsx", "**/next.config.*"], recommendedTrigger: "glob",
    tags: ["react", "nextjs", "jsx", "accessibility"],
    bodyEn: [
      "- For App Router routes in {{projectName}}, keep data access on the server. Put `use client` only on interactive entry points.",
      "- Pass serializable props. Keep the first render deterministic and test loading, error and keyboard navigation states.",
      "- Run `{{testCommand}}` and `{{packageManager}} run build`. Check the affected route for hydration warnings.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 的 App Router 路由中，数据访问留在服务端，只在交互入口标记 `use client`。",
      "- 传递可序列化属性，保持首屏渲染一致，测试加载、错误和键盘导航状态。",
      "- 执行 `{{testCommand}}` 和 `{{packageManager}} run build`，检查受影响路由的水合警告。",
    ].join("\n"),
  },
  {
    id: "docker", skillName: "docker", category: "infra",
    name: "Docker image builds", nameZh: "Docker 镜像构建",
    description: "Build reproducible, non-root images and verify Compose configuration.",
    descriptionZh: "构建可复现的非特权镜像，验证 Compose 配置。",
    defaultGlobs: ["**/Dockerfile*", "**/*compose*.yml", "**/*compose*.yaml", "**/.dockerignore"],
    recommendedTrigger: "glob", tags: ["containers", "compose", "buildkit"],
    bodyEn: [
      "- Pin the base image for {{projectName}} by digest. Install locked dependencies with {{packageManager}} in a build stage.",
      "- Copy only runtime artifacts, set a non-root user and exclude local configuration from the build context.",
      "- Run `{{testCommand}}` at the build context root. For Compose changes run `docker compose config --quiet`.",
    ].join("\n"),
    bodyZh: [
      "- 用摘要固定 {{projectName}} 的基础镜像。在构建阶段用 {{packageManager}} 按锁文件安装依赖。",
      "- 仅复制运行产物，设置非特权用户，在构建上下文中排除本地配置。",
      "- 在构建上下文根目录执行 `{{testCommand}}`。修改 Compose 时另跑 `docker compose config --quiet`。",
    ].join("\n"),
  },
  {
    id: "openwrt", skillName: "openwrt", category: "infra",
    name: "OpenWrt firmware builds", nameZh: "OpenWrt 固件构建",
    description: "Check target profiles, feed revisions and image limits before deploying OpenWrt.",
    descriptionZh: "部署 OpenWrt 前核对设备型号、软件源版本和镜像容量限制。",
    defaultGlobs: ["**/package/**/Makefile", "**/target/linux/**", "**/feeds.conf*", "**/config.buildinfo"],
    recommendedTrigger: "glob", tags: ["firmware", "feeds", "make", "router"],
    bodyEn: [
      "- Confirm the board, subtarget and profile for {{projectName}} with `./scripts/diffconfig.sh`. Install pinned feeds with {{packageManager}}.",
      "- Build in a disposable tree with `{{testCommand}}`. Check the image size against the device partition and verify checksums.",
      "- Keep a recovery image. Never flash hardware as part of a build or test.",
    ].join("\n"),
    bodyZh: [
      "- 用 `./scripts/diffconfig.sh` 核对 {{projectName}} 的板型、子目标和设备配置。用 {{packageManager}} 安装已锁定版本的软件源包。",
      "- 在临时构建树执行 `{{testCommand}}`。对照设备分区检查镜像大小，核验校验和。",
      "- 保留恢复镜像，严禁在构建或测试中刷写设备。",
    ].join("\n"),
  },
  {
    id: "git-workflow", skillName: "git-workflow", category: "workflow",
    name: "Git change review", nameZh: "Git 变更审查",
    description: "Isolate a change, inspect the staged diff and report verification before committing.",
    descriptionZh: "隔离本次改动，提交前核对暂存差异并报告验证结果。",
    defaultGlobs: [], recommendedTrigger: "always", tags: ["git", "commit", "review"],
    bodyEn: [
      "- Start with `git status --short` in {{projectName}}. Preserve unrelated edits and stage only intended hunks.",
      "- Keep dependency manifests with the lockfile generated by {{packageManager}}. Split unrelated changes into separate commits.",
      "- Check `git diff --cached --check` and run `{{testCommand}}`. Report skipped checks and avoid rewriting shared history.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 先执行 `git status --short`。保留无关编辑，只暂存预期改动块。",
      "- 依赖清单与 {{packageManager}} 生成的锁文件一同提交，无关改动拆分提交。",
      "- 检查 `git diff --cached --check` 并执行 `{{testCommand}}`。说明跳过的检查，禁止改写共享历史。",
    ].join("\n"),
  },
  {
    id: "security-hygiene", skillName: "security-hygiene", category: "security",
    name: "Security hygiene", nameZh: "安全与敏感信息防护",
    description: "Protect secrets and test denied access when changing code or dependencies.",
    descriptionZh: "修改代码或依赖时保护敏感信息，验证越权请求被拒绝。",
    defaultGlobs: [], recommendedTrigger: "always", tags: ["security", "secrets", "audit"],
    bodyEn: [
      "- Validate external input as it enters {{projectName}}. Deny access by default and test missing permissions.",
      "- Keep secrets out of fixtures and redact logs. Review dependency and install script changes from {{packageManager}}.",
      "- Check staged paths with `git diff --cached --name-only`. Run `{{testCommand}}` and investigate tracked private files.",
    ].join("\n"),
    bodyZh: [
      "- 在 {{projectName}} 边界验证外部输入。默认拒绝访问，测试权限缺失的情形。",
      "- 测试数据禁用密钥，日志须脱敏。审查 {{packageManager}} 引入的依赖和安装脚本变更。",
      "- 用 `git diff --cached --name-only` 核对暂存路径。执行 `{{testCommand}}`，排查被跟踪的私密文件。",
    ].join("\n"),
  },
];

export function getTemplate(id: string): RuleTemplate | undefined {
  return TEMPLATE_CATALOG.find(template => template.id === id);
}

export function listTemplates(filter: { category?: string; query?: string } = {}): RuleTemplate[] {
  const query = filter.query?.trim().toLowerCase();
  return TEMPLATE_CATALOG.filter(template => {
    if (filter.category && template.category !== filter.category) return false;
    const { id, name, nameZh, description, descriptionZh, tags } = template;
    return !query || [id, name, nameZh, description, descriptionZh, ...tags]
      .some(field => field.toLowerCase().includes(query));
  });
}
