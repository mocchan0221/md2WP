export interface FrontmatterData {
  title?: string;
  slug?: string;
  categories: string[];
  tags: string[];
  eyecatch?: string;
  author?: string;
  date?: string;
  excerpt?: string;
  status?: string;
  extra: Record<string, unknown>;
  raw: Record<string, unknown>;
  parseError?: string;
}

export interface ParsedDocument {
  frontmatter: FrontmatterData;
  body: string;
  /** 0-based line index in the original document where the Markdown body begins */
  bodyStartLine: number;
  hasFrontmatter: boolean;
}

export type ImageReferenceSource = 'markdown' | 'html' | 'reference' | 'frontmatter';

export interface ImageReference {
  rawPath: string;
  source: ImageReferenceSource;
  /** Absolute local path when not remote */
  resolvedPath?: string;
  isRemote: boolean;
  /** 1-based line number in the original document */
  line?: number;
}

export type PreflightSeverity = 'error' | 'warning' | 'info';

export interface PreflightIssue {
  severity: PreflightSeverity;
  code: string;
  message: string;
  line?: number;
  detail?: string;
}

export interface ResolvedImageMapping {
  rawPath: string;
  resolvedPath: string;
  /** Path written inside content.md and meta.json, e.g. "./images/01.png" */
  bundleRelativePath: string;
  /** Entry path inside the ZIP archive, e.g. "images/01.png" */
  zipEntryPath: string;
  isEyecatch: boolean;
}

export interface PreflightOptions {
  requiredFields: string[];
  recommendedFields: string[];
}

export interface PreflightResult {
  ok: boolean;
  errors: PreflightIssue[];
  warnings: PreflightIssue[];
  infos: PreflightIssue[];
  issues: PreflightIssue[];
  imageMappings: ResolvedImageMapping[];
  eyecatchMapping?: ResolvedImageMapping;
  /** Lookup from rawPath (normalized) -> bundleRelativePath */
  rawPathToBundlePath: Map<string, string>;
}

export interface MetaJson {
  schemaVersion: '1.0';
  title: string;
  slug: string;
  status: string;
  categories: string[];
  tags: string[];
  eyecatch: string | null;
  author: string | null;
  date: string | null;
  excerpt: string | null;
  images: string[];
  exportedAt: string;
  sourceFile: string;
  extra?: Record<string, unknown>;
}

export interface BundleExportResult {
  zipPath: string;
  meta: MetaJson;
  imageCount: number;
  byteLength: number;
  preflight: PreflightResult;
}

export type HighlightThemeName = 'theme' | 'github' | 'github-dark' | 'atom-one-dark' | 'vs';

export type ThemePresetName = 'pictlab' | 'default';

export type ViewportMode = 'desktop' | 'tablet' | 'mobile';

export interface LoadedCssFile {
  path: string;
  content: string;
  source: 'setting' | 'workspace' | 'default';
}

export interface ThemeBundle {
  cssFiles: LoadedCssFile[];
  templatePath: string;
  templateContent: string;
  templateSource: 'setting' | 'workspace' | 'default';
  missingCssPaths: string[];
  missingTemplatePath?: string;
}
