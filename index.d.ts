// Type declarations for @flipbook-md/core. The runtime is plain ESM JavaScript (D1);
// these types describe the public entry in index.js.

export type Align = "start" | "center" | "end";
export type Canvas = "midnight" | "light" | "paper" | "forest";
export type TemplateRole = "cover" | "toc" | "topics" | "media" | "quote" | "callout" | "timeline" | "content";
export type TemplateLayout = "poster" | "list" | "topics" | "media" | "quote" | "callout" | "timeline" | "content" | "full-bleed" | "two-column";
export type TemplateDensity = "short" | "medium";
export type BlockKind = "heading" | "paragraph" | "list" | "image" | "video" | "code" | "quote" | "table" | (string & {});

export interface TemplateArea {
  column: string;
  row: string;
}

export interface BuiltInTemplate {
  name: string;
  area: TemplateArea | null;
}

export interface Placement {
  name: string;
  column: number;
  row: number;
  width: number;
  height: number;
  align: Align;
  role: TemplateRole | null;
  layout: TemplateLayout | null;
  density: TemplateDensity | null;
  area: TemplateArea;
}

export type TemplateMap = Record<string, Placement>;

export interface CounterChrome {
  corner: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  line: "solid" | "dashed" | "dotted";
  lineAlign: "top" | "middle" | "bottom";
  lineLength: string;
  ornament: unknown;
  [key: string]: unknown;
}

export interface BandChrome {
  kind: "line" | "shapes";
  [key: string]: unknown;
}

export interface Chrome {
  counter: CounterChrome;
  header: BandChrome | null;
  footer: BandChrome | null;
}

export interface BlueprintRules {
  like?: string;
  template?: string | null;
  max_chars?: number;
  max_items?: number;
  require?: BlockKind[];
  allow?: BlockKind[];
  forbid?: BlockKind[];
}

export interface BlueprintPage extends BlueprintRules {
  type: string | null;
  any: string[] | null;
  repeat: { min: number; max: number };
}

export interface Blueprint {
  pages: BlueprintPage[];
  types: Record<string, BlueprintRules>;
}

export interface Group {
  name: string;
  description: string;
  themes: string[];
  style: string;
  canvas: Canvas;
  chrome: Chrome | null;
  chromeSource: unknown;
  templates: TemplateMap;
  blueprint: unknown;
}

export interface Slide {
  index: number;
  source: string;
  title: string;
  template: string;
  templateExplicit: boolean;
  type: string | null;
  markdown: string;
  notes: string;
  notesHtml: string;
  html: string;
  layout?: TemplateLayout | null;
  className?: string | null;
  role?: TemplateRole | null;
  density?: TemplateDensity | null;
  showCounter?: boolean;
}

export interface Transition {
  type: "none" | "fade" | "slide";
  duration: number;
}

export interface Playback {
  interval?: number;
  transition: Transition;
}

export interface PresentationWarning {
  code: string;
  message: string;
}

export interface Presentation {
  title: string;
  theme: string;
  themeCss: string;
  root: string;
  sourcePath?: string;
  templates: TemplateMap;
  slides: Slide[];
  group?: string;
  style?: string;
  chrome?: Chrome;
  groupBlueprint?: unknown;
  blueprint?: Blueprint | null;
  playback?: Playback;
  warnings?: PresentationWarning[];
}

export interface Preset {
  width: number;
  height: number;
  label: string;
  use: string;
  scale?: number;
}

export type PresetName = "instagram" | "x" | "linkedin" | "linkedin-square" | "linkedin-landscape" | "youtube" | "tiktok";

export interface ClippedElement {
  selector: string;
  text: string;
  overflowPx: number;
}

export interface ClippedSlide {
  slide: number;
  elements: ClippedElement[];
}

export interface MediaRect {
  slide: number;
  kind: "img" | "video" | string;
  src: string;
  alt: string;
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius?: number;
  /** The computed CSS object-fit, which the video export follows. */
  objectFit?: string;
}

export interface ExportResult {
  format: "carousel" | "video";
  count: number;
  preset: string;
  width: number;
  height: number;
  outputDir: string;
  outputFile?: string;
  /** Names of the files written in `outputDir`. */
  files: string[];
  slides?: number;
  duration?: number;
  fps?: number;
  transition?: string;
  transitionDuration?: number;
  audio?: boolean;
  clipped?: ClippedSlide[];
  layout?: MediaRect[];
}

export interface Configuration {
  export: {
    format?: unknown;
    duration?: unknown;
    preset?: unknown;
    fps?: unknown;
    output?: unknown;
    transition?: unknown;
    transitionDuration?: unknown;
    namePattern?: unknown;
    audio?: unknown;
  };
  presentation: {
    interval?: unknown;
    transition?: unknown;
    transitionDuration?: unknown;
    namePattern?: unknown;
    audio?: unknown;
  };
}

export interface ExportOptions {
  format: "carousel" | "video";
  preset: string;
  outputDir: string;
  duration: number | null;
  fps: number;
  transition: Transition["type"];
  transitionDuration: number;
  namePattern: string;
  audio: boolean;
}

export interface Measured {
  chars: number;
  items: number;
  kinds: BlockKind[];
}

export interface ServerInstance {
  server: import("node:http").Server;
  host: string;
  port: number;
  url: string;
  /** Stops the server and drops open connections. */
  close(): Promise<void>;
}

export interface ExportProgress {
  done: number;
  total: number;
}
export interface ExportHooks {
  /** Fires after each slide is captured. */
  onProgress?: (progress: ExportProgress) => void;
  /** Aborting stops Chromium and ffmpeg; the export resolves with `{ cancelled: true }`. */
  signal?: AbortSignal;
}
export interface ExportCancelledResult {
  cancelled: true;
  outputDir: string;
  /** Files already written (PNG export); a cancelled video leaves none. */
  files: string[];
}
export interface ExportDependencies {
  ok: boolean;
  missing: ("chromium" | "ffmpeg")[];
  /** The command that installs what is missing, or null. */
  installCommand: string | null;
}

// attachments
export function localAssetUrl(root: string, fromDir: string, raw: string): Promise<string | null>;
export function rewriteAttachmentHtml(html: string, root: string, fromDir: string): Promise<string>;
export function inlinePresentationFiles(html: string, root: string): Promise<string>;

// blueprint
export class BlueprintError extends Error {
  constructor(violations: string[]);
  violations: string[];
}
export function pageTypeFromFilename(filePath: string): string | null;
export function readPageType(markdown: string, slideNumber: number): { type: string | null; body: string };
export function measureMarkdown(markdown: string): Measured;
export function loadBlueprint(root: string, extraTemplates?: TemplateMap): Promise<Blueprint | null>;
export function normalizeBlueprint(parsed: unknown, extraTemplates?: TemplateMap): Blueprint;
export type ViolationCode = "ORDER" | "MISSING_TYPE" | "TEMPLATE" | "MAX_CHARS" | "MAX_ITEMS" | "REQUIRED" | "NOT_ALLOWED";
export interface Violation {
  /** The slide's source (manifest path, or "slide N" in a single file), or "deck". */
  source: string;
  code: ViolationCode;
  /** Exactly the line `flipbook check` prints. */
  message: string;
}
export function evaluateBlueprint(deck: Presentation, blueprint: Blueprint): string[];
export function evaluateBlueprintDetailed(deck: Presentation, blueprint: Blueprint): Violation[];
export interface LoadOptions {
  /** "evaluate" leaves violations on the deck instead of throwing BlueprintError. Default "throw". */
  blueprint?: "throw" | "evaluate";
  /** Absolute file path → text read instead of the file (and a type that replaces a filename type). */
  overrides?: Map<string, { text: string; type?: string | null }>;
}
export function applyBlueprint<T extends Presentation>(deck: T, options?: LoadOptions): Promise<T>;

// chrome
export function parseChrome(value: unknown): Chrome | null;
export function mergeChrome(base: unknown, override: unknown): unknown;
export function showsPageCounter(slide: Slide): boolean;
export function counterNumbers(slides: Slide[]): Array<string | null>;
export function bandHtml(band: BandChrome | null | undefined, edge: "header" | "footer"): string;
export function counterHtml(counter: CounterChrome, number: string, ornament: string): string;
export function shapeSvg(name: string): string;
export function layoutCss(hostSelector: string): string;
export function chromeCss(): string;
export function exportChromeCss(preset: Preset, chrome: Chrome | null | undefined): string;
export function surfaceCss(presentation: Presentation, hostSelector: string, preset?: Preset): string;
export function playerOrnament(ornament: unknown): string;
export function exportOrnament(ornament: unknown, root: string): Promise<string>;

// create (US-2)
export interface CreateDeckOptions {
  /** 1-60 characters: lowercase letters, digits and dashes. */
  name: string;
  /** 1-120 characters. */
  title: string;
  kind: "folder" | "single";
  /** A media kit (template group) name, or null for a blank deck. */
  group?: string | null;
}
export function createDeck(dir: string, options: CreateDeckOptions): Promise<{ path: string }>;

// import (US-18, D23, D25)
export interface DroppedContent {
  kind: "image" | "html" | "linked-image" | "relative-image";
  reason: "type" | "size" | "limit" | "not-embedded" | "not-uploaded" | "removed";
  count: number;
  /** An image format ("EMF") or a dropped href. */
  detail?: string;
}
export interface SourceToSlidesOptions {
  /** Fallback title when the document has no "#" heading and no frontmatter title. */
  title?: string;
  /** Source image href → stored path, or null to drop it silently. Other local images are dropped and counted. */
  images?: Record<string, string | null>;
}
export interface SourceSlides {
  title: string;
  slides: Array<{ markdown: string }>;
  /** Sections after the cover: "#"/"##" headings and "---" breaks with content. */
  sections: number;
  chars: number;
  dropped: DroppedContent[];
}
export function sourceToSlides(markdown: string, options?: SourceToSlidesOptions): SourceSlides;
export interface ImportDeckOptions {
  /** 1-60 characters: lowercase letters, digits and dashes. */
  name: string;
  /** 1-120 characters; the deck title in presentation.yml. */
  title: string;
  group?: string | null;
  markdown: string;
  /** `fileName` is the href the Markdown uses for the image. */
  images?: Array<{ fileName: string; bytes: Uint8Array; alt?: string }>;
}
export function importDeck(dir: string, options: ImportDeckOptions): Promise<{ path: string; slides: number; assets: string[]; dropped: DroppedContent[] }>;

// configuration
export function parseTransition(type: unknown, duration: unknown, where: string): Transition;
export function loadConfiguration(root: string): Promise<Configuration>;
export function playbackFromConfiguration(config: Configuration): Playback;
export function resolveExportOptions(config: Configuration, cli?: Partial<{
  format: string;
  preset: string;
  outputDir: string;
  duration: number | string;
  fps: number | string;
  transition: string;
  transitionDuration: number | string;
  namePattern: string;
}>): ExportOptions;

// export
export const PRESETS: Record<PresetName, Preset>;
export function renderSlideDocument(
  presentation: Presentation,
  index: number,
  options?: { draft?: SlideDraft | null; assetBase?: string | null; preset?: PresetName }
): Promise<string>;
export function renderExportDocument(presentation: Presentation, slide: Slide, index: number, preset: Preset): Promise<string>;
type CarouselOptions = { preset?: string; outputDir?: string; namePattern?: string; onProgress?: ExportHooks["onProgress"] };
type VideoOptions = {
  preset?: string;
  outputDir?: string;
  duration?: number;
  fps?: number;
  transition?: string;
  transitionDuration?: number;
  audio?: boolean;
  onProgress?: ExportHooks["onProgress"];
};
/** Without a `signal` the export can't be cancelled, so it always returns an ExportResult. */
export function exportCarousel(presentation: Presentation, options?: CarouselOptions & { signal?: undefined }): Promise<ExportResult>;
export function exportCarousel(presentation: Presentation, options: CarouselOptions & { signal: AbortSignal }): Promise<ExportResult | ExportCancelledResult>;
export function exportVideo(presentation: Presentation, options?: VideoOptions & { signal?: undefined }): Promise<ExportResult>;
export function exportVideo(presentation: Presentation, options: VideoOptions & { signal: AbortSignal }): Promise<ExportResult | ExportCancelledResult>;
/** Chromium for every export; ffmpeg too for video. */
export interface SampleSlide {
  markdown: string;
  template?: string;
  role?: string;
}
export const SAMPLE_SLIDES: SampleSlide[];
/**
 * One script-free HTML document with sample slides (cover, content, quote, media, callout) in a
 * grid. Theme url()s resolve inside `assetRoot` (default: the built-in themes folder); other local
 * references are dropped.
 */
export function renderSampleDocument(options?: {
  themeCss?: string;
  templates?: TemplateMap;
  chrome?: unknown;
  canvas?: string;
  slides?: SampleSlide[];
  assetRoot?: string | null;
  preset?: string;
  /** Show this deck's first `count` slides (default 5) with `themeCss` instead of the samples. */
  presentation?: Presentation | null;
  count?: number;
  /** A parsed group file: one placeholder slide per blueprint page step, with its templates, chrome and canvas. */
  group?: unknown;
}): Promise<string>;
export function checkExportDependencies(format?: "png" | "carousel" | "video"): Promise<ExportDependencies>;
export function fileSlug(value: string, fallback?: string): string;
export function validateNamePattern(pattern: string): string;

// groups
export function loadGroup(name: string): Promise<Group>;
export function normalizeGroup(parsed: unknown, key: string): Group;

// presentation
export function renderDraftSlide(presentation: Presentation, index: number, draft: SlideDraft): Promise<Slide>;
export function extractNotes(markdown: string, frontmatterNotes?: unknown): { body: string; notes: string };
export function loadSingleFile(filePath: string, options?: LoadOptions): Promise<Presentation>;
export function loadDirectoryProject(projectPath: string, options?: LoadOptions): Promise<Presentation>;
export function discoverPresentation(inputPath?: string, options?: LoadOptions): Promise<Presentation>;

// slides (US-3)
export interface SlideDraft {
  /** The body without directive comments, LF line endings. */
  markdown: string;
  template: string | null;
  type: string | null;
  notes: string;
  /** The frontmatter title; null means the first # heading is the title. */
  title: string | null;
  /** Directive comments core doesn't model (eyebrow…), passed through. */
  directives: Record<string, string>;
}
export type FieldLocation = "frontmatter" | "comment" | "filename" | null;
export interface SlideLocations {
  template: FieldLocation;
  type: FieldLocation;
  title: FieldLocation;
  notes: FieldLocation;
  directives: Record<string, FieldLocation>;
}
/** Folder decks: the manifest path ("slides/02_point.slide.md"). Single-file decks: "#<0-based index>". */
export type SlideId = string;
export function readSlide(
  deckPath: string,
  slideId: SlideId
): Promise<{ draft: SlideDraft; locations: SlideLocations; hash: string; file: string; index: number }>;
export function updateSlide(
  deckPath: string,
  slideId: SlideId,
  draft: SlideDraft,
  baseHash: string
): Promise<{ slideId: SlideId; hashes: Record<string, string> }>;
/**
 * Loads a deck without throwing BlueprintError, optionally with one unsaved draft applied in
 * memory. `violations` are the deck's blueprint violations (empty without a blueprint).
 */
export function loadPresentation(
  inputPath: string,
  options?: { blueprint?: "evaluate"; draft?: { slideId: SlideId; draft: SlideDraft } | null }
): Promise<{ presentation: Presentation; violations: Violation[] }>;
/**
 * Structure changes. `baseHash` is the hash of `presentation.yml` (folder decks) or of the
 * single file. Folder reorders change only the manifest order; single-file reorders keep each
 * chunk's bytes. Single-file slide IDs are positions, so they change after any structure write.
 */
export function insertSlide(
  deckPath: string,
  afterSlideId: SlideId | null,
  draft: SlideDraft,
  baseHash: string
): Promise<{ slideId: SlideId; hashes: Record<string, string> }>;
/** Throws LastSlideError for a deck's only slide. */
export function removeSlide(deckPath: string, slideId: SlideId, baseHash: string): Promise<{ hashes: Record<string, string> }>;
/** `slideIds` must be a permutation of the deck's slides, or it throws ValidationError. */
export function reorderSlides(deckPath: string, slideIds: SlideId[], baseHash: string): Promise<{ hashes: Record<string, string> }>;
/**
 * A single-file deck's text as `glue[0] cores[0] glue[1] … cores[n-1] glue[n]`, split the way
 * the slide writer splits it: `---` lines outside notes comments, after the frontmatter. Cores
 * are the slides without surrounding whitespace; glue holds the frontmatter, blank lines and `---`.
 */
export interface ChunkLayout {
  cores: string[];
  glue: string[];
}
export function chunkLayout(text: string): ChunkLayout;
/** The inverse of chunkLayout: `joinLayout(chunkLayout(text)) === text`. */
export function joinLayout(layout: ChunkLayout): string;

// server
/**
 * `source` may be a function, called per request, so saved edits show after a player reload.
 * `startSlide` (1-based) opens the player there; `?slide=N` does the same per tab.
 */
export function startServer(
  source: Presentation | (() => Presentation | Promise<Presentation>),
  options?: { host?: string; port?: number; startSlide?: number | null }
): Promise<ServerInstance>;

// templates
export const DEFAULT_TEMPLATE: "flow";
export const TEMPLATES: Record<"flow" | "cover" | "summary", BuiltInTemplate>;
export function lookupTemplate(name: string, extra?: TemplateMap): BuiltInTemplate | Placement | null;
export function resolveSlideTemplate(frontmatterValue: unknown, markdown: string, slideNumber: number, extra?: TemplateMap): { template: string; explicit: boolean; body: string };
export function resolveSlideClass(frontmatterValue: unknown, markdown: string, slideNumber: number): { className: string | null; body: string };
export function resolveSlideLayout(frontmatterValue: unknown, markdown: string, slideNumber: number): { layout: TemplateLayout | null; body: string };
export function flipbookHome(): string;
export function libraryRoot(): string;
export function templateLibraryDirs(): string[];
export function themeLibraryDirs(): string[];
export function parsePlacement(name: string, value: unknown): Placement;
export function parseTemplatesDocument(parsed: unknown): TemplateMap;
export function loadDeckTemplates(root: string): Promise<TemplateMap>;
export function deckTemplateCss(hostSelector: string, templates?: TemplateMap): string;
export function addSavedTemplate(
  fields: { name: string; column: number; row: number; width: number; height: number; align: Align },
  deckDir?: string
): Promise<{ libraryFile: string; deckFile: string | null; placement: Placement }>;
export function templateAreaCss(hostSelector: string): string;

// theme
export function assetMime(filePath: string): string | null;
export function presentationFileUrl(root: string, absolutePath: string): string | null;
export function scopeThemeCss(css: string): string;
export function themeAssetPath(value: string): string | null;
export function rewriteThemeUrls(css: string): string;
export function resolveThemeAsset(root: string, relative: string): Promise<string | null>;
export function inlineThemeAssets(css: string, root: string): Promise<string>;
export function cssForStyleTag(css: string): string;
export function loadNamedTheme(name: string): Promise<string>;
export function loadThemeCss(directory: string): Promise<string>;

// writer (US-2)
export class FileConflictError extends Error {
  constructor(file: string, currentHash: string | null);
  code: "FILE_CONFLICT";
  path: string;
  /** The hash on disk now, or null when the file does not exist. */
  currentHash: string | null;
}
export class BuiltInReadOnlyError extends Error {
  constructor(file: string);
  code: "BUILTIN_READ_ONLY";
  path: string;
}
export class ValidationError extends Error {
  constructor(message: string, options?: { code?: string; path?: string; field?: string; fields?: Array<{ path: string; message: string }> });
  /** The first field at fault, e.g. "template". */
  field?: string;
  code: "VALIDATION_FAILED" | "PATH_OUTSIDE_ROOT" | "KIT_INVALID" | (string & {});
  path?: string;
  fields?: Array<{ path: string; message: string }>;
}
export class DeckExistsError extends Error {
  constructor(file: string);
  code: "DECK_EXISTS";
  path: string;
}
export class LastSlideError extends Error {
  constructor(file: string);
  code: "LAST_SLIDE";
  path: string;
}
export class KitNotFoundError extends Error {
  constructor(kit: string);
  code: "KIT_NOT_FOUND";
  kit: string;
}
export function hashBytes(bytes: Uint8Array | string): string;
export function readFileWithHash(file: string): Promise<{ text: string; hash: string }>;
export function atomicWrite(
  file: string,
  data: string | Uint8Array,
  options: { baseHash: string | null; roots: string[] }
): Promise<{ hash: string }>;

/** Creates a file that must not exist yet; FileConflictError (currentHash null) when the name is taken. */
export function atomicCreate(file: string, data: string | Uint8Array, options: { roots: string[] }): Promise<{ hash: string }>;
/** Deletes a file inside one of `roots` (a symlink is removed, not followed). */
export function removeFile(file: string, options: { roots: string[] }): Promise<void>;

// Deck images (US-16).
export const MAX_ASSET_BYTES: number;
export const MAX_VIDEO_BYTES: number;
export const ASSET_TYPES: Readonly<Record<".png" | ".jpg" | ".jpeg" | ".gif" | ".webp" | ".svg" | ".mp4" | ".webm", string>>;
export type AssetErrorCode = "ASSET_TOO_LARGE" | "ASSET_TYPE" | "ASSET_CONTENT_MISMATCH" | "ASSET_NOT_FOUND";
export class AssetError extends Error {
  constructor(code: AssetErrorCode, message: string, details?: Record<string, unknown>);
  code: AssetErrorCode;
  fileName?: string;
  path?: string;
}
export function checkAsset(fileName: string, data: Uint8Array): { ext: string; mime: string };
export function assetsDir(deckPath: string): Promise<string>;
export function assetBaseName(fileName: string): string;
export function writeDeckAsset(deckPath: string, fileName: string, data: Uint8Array): Promise<{ path: string; hash: string; bytes: number }>;
export interface DeckAssetFile {
  /** Relative to the deck root: "assets/cover.png". */
  path: string;
  bytes: number;
  mime: string;
  width: number | null;
  height: number | null;
}
export function imageSize(ext: string, data: Uint8Array): { width: number; height: number } | null;
export function listDeckAssets(deckPath: string): Promise<DeckAssetFile[]>;
/** Local images a loaded deck uses; `source` "theme" (index null) for the deck's presentation.css. */
export function assetReferences(presentation: Presentation): Promise<Array<{ source: string; index: number | null; path: string }>>;
export function removeDeckAsset(deckPath: string, assetPath: string): Promise<void>;

/**
 * Evaluates an unsaved blueprint (YAML text or parsed object) against a loaded presentation.
 * Never throws: `{ errors }` when the blueprint is invalid, `{ violations }` otherwise.
 */
/** A group's source under a new name: name, `<from>_` template keys and blueprint template references. */
export function renamedGroupSource(source: string, from: string, to: string): string;
/** Copies a built-in or library group into the library as `toName`. Throws KitExistsError on a clash. */
export function copyGroup(fromRef: { name: string; scope: "builtin" | "library" }, toName: string): Promise<{ hash: string; path: string; source: string }>;
/** Renames a library group (new file written before the old one is removed). */
export function renameGroup(ref: { name: string; scope: "library" | "builtin" }, toName: string, baseHash: string): Promise<{ hash: string; path: string; source: string }>;
/** The deck paths (folders or .slide.md files) whose `group:` is `name`. */
export function findDecksUsingGroup(name: string, deckPaths: string[]): Promise<string[]>;

// duplicate (US-20, D26, D27)
export interface DuplicateDeckOptions {
  /** 1-60 lowercase letters, digits or dashes; the copy's folder name or `<name>.slide.md`. */
  name: string;
  /** 1-120 characters; the only field that differs from the original. */
  title: string;
}
/**
 * Duplicates a deck beside itself. Folder decks leave out `dist/`, hidden entries and symlinks
 * (listed in `skipped`); a single-file deck shares its folder's `assets/`. Throws DeckExistsError,
 * or ValidationError with code VALIDATION_FAILED, DECK_NOT_FOUND or DECK_LOAD_FAILED.
 */
export function duplicateDeck(deckPath: string, options: DuplicateDeckOptions): Promise<{ path: string; skipped: string[] }>;
/**
 * Copies a theme, template, blueprint or group into the library as `toName`. Without `scope`, the
 * library is tried first, then the built-ins. Throws KitNotFoundError, KitExistsError,
 * KitInvalidError, or ValidationError (bad name, or deck scope).
 */
export function copyKit(
  fromRef: { kind: KitKind; name: string; scope?: "library" | "builtin" },
  toName: string
): Promise<{ ref: KitRef; hash: string; path: string; source: string }>;

export function evaluateDraftBlueprint(presentation: Presentation, blueprintSource: string | unknown): { errors: string[]; violations?: undefined } | { violations: Violation[]; errors?: undefined };

// kits
export type KitKind = "theme" | "template" | "blueprint" | "group";
export interface KitRef {
  kind: KitKind;
  /** Ignored for deck scope (each kind has one deck file). */
  name: string;
  scope: "library" | "deck" | "builtin";
  /** The deck folder, for deck scope. */
  deckDir?: string;
}
export interface KitRead {
  source: string;
  /** The normalizer's output, or null when the file doesn't validate. */
  parsed: unknown;
  hash: string;
  builtIn: boolean;
  path: string;
  /** The validation message when `parsed` is null. */
  invalid: string | null;
}
export function resolveKitPath(ref: KitRef): string;
export function parseKit(ref: KitRef, source: string): Promise<unknown>;
export function readKit(ref: KitRef): Promise<KitRead>;
/**
 * `source` replaces the file; `patch` is an RFC 7386 merge patch applied through the yaml
 * Document API (comments, key order and quoting survive; new keys go last; null deletes). A deck
 * `templates.yml` patch addresses the template named by `ref.name` (null removes it) and creates
 * the file when missing. `baseHash` null creates. Throws KitExistsError, KitInvalidError,
 * ReservedNameError, BuiltInReadOnlyError, FileConflictError, KitNotFoundError, ValidationError.
 */
export function writeKit(
  ref: KitRef,
  change: { source: string } | { patch: Record<string, unknown> | null },
  baseHash: string | null
): Promise<{ hash: string; path: string }>;
export function sampleThemeCss(css: string, root: string | null): Promise<string>;
export class KitExistsError extends Error {
  code: "KIT_EXISTS";
  path: string;
}
export class KitInvalidError extends Error {
  code: "KIT_INVALID";
  path?: string;
}
export class ReservedNameError extends Error {
  code: "RESERVED_NAME";
  field: "name";
}

// Source map extraction (US-38).
export type SourceMapBlockKind = "heading" | "paragraph" | "list_item" | "blockquote" | "code";
export interface SourceMapBlock {
  line: number;
  endLine: number;
  kind: SourceMapBlockKind;
  text: string;
}
export interface ExtractSlideSourceMapOptions {
  lineOffset?: number;
  slideIndex?: number;
}
export function extractSlideSourceMap(markdown: string, options?: ExtractSlideSourceMapOptions): SourceMapBlock[];
