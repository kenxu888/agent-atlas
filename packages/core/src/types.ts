export type Locale = "zh" | "en";
export type Severity = "error" | "warning" | "info";
export type AgentFormat =
  | "agents-md" | "claude-md" | "cursor-mdc" | "copilot" | "windsurf"
  | "cline" | "gemini-md" | "antigravity" | "trae" | "kiro"
  | "workbuddy" | "hermes" | "deepseek-dsh" | "qwen-code" | "qoder"
  | "comate" | "junie" | "augment" | "kilo-code" | "zed"
  | "goose" | "crush" | "amazon-q" | "skill-md";
export type RuleTriggerMode = "always" | "glob" | "manual" | "model-decision";
export type DirectiveCategory =
  | "package-manager" | "language" | "test-framework" | "style" | "git"
  | "security" | "build" | "architecture" | "custom";

export interface AgentFormatMetadata {
  id: AgentFormat;
  label: string;
  labelZh: string;
  defaultPath: string;
  supportsFrontmatter: boolean;
  supportsGlobs: boolean;
  defaultTrigger: RuleTriggerMode;
}

export interface RuleFileInput {
  path: string;
  content: string;
  format?: AgentFormat;
}

export interface SourceLocation {
  file: string;
  line: number;
}

export interface FrontmatterField {
  key: string;
  value: unknown;
  line: number;
}

export interface ParsedFrontmatter {
  raw: string;
  data: Record<string, unknown>;
  lineMap: Map<string, number>;
  startLine: number;
  endLine: number;
  bodyStartLine: number;
  diagnostics: ParseDiagnostic[];
}

export interface ParseDiagnostic extends SourceLocation {
  severity: "error" | "warning";
  message: string;
}

export interface RuleSection {
  heading: string;
  level: number;
  startLine: number;
  endLine: number;
  body: string;
  tokenCount: number;
  bulletCount: number;
}

export interface ExtractedDirective extends SourceLocation {
  id: string;
  category: DirectiveCategory;
  key: string;
  value: string;
  polarity: "require" | "forbid" | "prefer";
  raw: string;
  format: AgentFormat;
}

export interface FileReference {
  raw: string;
  normalized: string;
  line: number;
}

export interface TokenBreakdown {
  total: number;
  frontmatter: number;
  body: number;
  codeBlocks: number;
  cjkChars: number;
  asciiWords: number;
  lineCount: number;
  charCount: number;
  byteCount: number;
}

export interface NormalizedRuleDoc {
  id: string;
  path: string;
  directory: string;
  format: AgentFormat;
  title: string;
  description?: string;
  skillName?: string;
  trigger: RuleTriggerMode;
  globs: string[];
  frontmatter?: ParsedFrontmatter;
  body: string;
  bodyStartLine: number;
  sections: RuleSection[];
  directives: ExtractedDirective[];
  fileRefs: FileReference[];
  tokens: TokenBreakdown;
  diagnostics: ParseDiagnostic[];
}

export interface NormalizedRuleWorkspace {
  docs: NormalizedRuleDoc[];
  totalTokens: number;
  alwaysOnTokens: number;
  formatCounts: Record<string, number>;
  diagnostics: ParseDiagnostic[];
}

export interface ConvertRuleOptions {
  target: AgentFormat;
  merge?: boolean;
  defaultGlobs?: string[];
  defaultTrigger?: RuleTriggerMode;
  includeHeaderComment?: boolean;
  /** Keep recovery comments for round trips and splitting merged files. Defaults to true. */
  preserveMetadata?: boolean;
  locale?: Locale;
}

export interface ConvertedFile {
  path: string;
  format: AgentFormat;
  content: string;
  tokens: number;
}

export interface ConversionNote {
  severity: "info" | "warning";
  file?: string;
  message: string;
  messageZh: string;
}

export interface ConvertRuleResult {
  target: AgentFormat;
  files: ConvertedFile[];
  notes: ConversionNote[];
  totalTokens: number;
}
