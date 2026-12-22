import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { marked } from "marked";
import { TEMPLATES } from "./templates.js";

const TYPE_NAME = /^[a-z][a-z0-9-]*$/;
const FILENAME_TYPE = /_([a-zA-Z][a-zA-Z0-9-]*)\.slide\.md$/;
const TYPE_COMMENT = /<!--\s*type:\s*([^>]*?)\s*-->/gi;
const DIRECTIVE_COMMENT = /<!--\s*(?:template|type):\s*[^>]*?-->/gi;
const KINDS = new Set(["heading", "paragraph", "list", "code", "image", "video", "blockquote", "table"]);
const VIDEO_EXT = /\.(?:mp4|webm)(?:[?#]|$)/i;

export class BlueprintError extends Error {
  constructor(violations) {
    super(violations.join("\n"));
    this.violations = violations;
  }
}

export function pageTypeFromFilename(filePath) {
  const match = path.basename(String(filePath ?? "")).match(FILENAME_TYPE);
  if (!match) return null;
  const name = match[1].toLowerCase();
  return TYPE_NAME.test(name) ? name : null;
}

export function readPageType(markdown, slideNumber) {
  const comments = [];
  const body = String(markdown ?? "").replace(TYPE_COMMENT, (_, raw) => {
    comments.push(String(raw).trim());
    return "";
  });
  if (!comments[0]) return { type: null, body };
  const name = comments[0].toLowerCase();
  if (!TYPE_NAME.test(name)) {
    throw new Error(`Slide ${slideNumber} uses invalid page type "${name}".`);
  }
  return { type: name, body };
}

export function measureMarkdown(markdown) {
  const source = String(markdown ?? "").replace(DIRECTIVE_COMMENT, "");
  const seen = walkBlocks(marked.lexer(source), false);
  return {
    kinds: [...seen.kinds],
    chars: Array.from(seen.text).length,
    items: seen.items
  };
}

function walkBlocks(tokens, inside) {
  let text = "";
  let items = 0;
  const kinds = new Set();
  for (const token of tokens ?? []) {
    if (token.type === "space" || token.type === "hr" || token.type === "html") continue;
    if (token.type === "heading") {
      if (!inside) kinds.add("heading");
      text += inlineText(token.tokens);
    } else if (token.type === "paragraph") {
      const inline = inlineParts(token.tokens);
      if (!inside) {
        if (inline.textual || (!inline.kinds.has("image") && !inline.kinds.has("video"))) kinds.add("paragraph");
        for (const kind of inline.kinds) kinds.add(kind);
      }
      text += inline.text;
    } else if (token.type === "text") {
      text += token.tokens?.length ? inlineText(token.tokens) : (token.text ?? "");
    } else if (token.type === "list") {
      if (!inside) {
        kinds.add("list");
        items += token.items?.length ?? 0;
      }
      for (const item of token.items ?? []) {
        const inner = walkBlocks(item.tokens, true);
        text += inner.text;
      }
    } else if (token.type === "code") {
      if (!inside) kinds.add("code");
      text += token.text ?? "";
    } else if (token.type === "blockquote") {
      if (!inside) kinds.add("blockquote");
      const inner = walkBlocks(token.tokens, true);
      text += inner.text;
    } else if (token.type === "table") {
      if (!inside) kinds.add("table");
      for (const cell of token.header ?? []) text += inlineText(cell.tokens);
      for (const row of token.rows ?? []) {
        for (const cell of row) text += inlineText(cell.tokens);
      }
    }
  }
  return { text, kinds, items };
}

function inlineParts(tokens) {
  let text = "";
  const kinds = new Set();
  let textual = false;
  for (const token of tokens ?? []) {
    if (token.type === "image") {
      kinds.add(VIDEO_EXT.test(String(token.href ?? "")) ? "video" : "image");
      text += token.text ?? "";
      continue;
    }
    const piece = token.tokens?.length ? inlineText(token.tokens) : (token.text ?? "");
    if (piece.trim()) textual = true;
    text += piece;
  }
  return { text, kinds, textual };
}

function inlineText(tokens) {
  return inlineParts(tokens).text;
}

export async function loadBlueprint(root, extraTemplates = {}) {
  const file = path.join(root, "blueprint.yml");
  try {
    await fs.access(file);
  } catch {
    return null;
  }
  const realRoot = await fs.realpath(root);
  const real = await fs.realpath(file);
  const relative = path.relative(realRoot, real);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("blueprint.yml resolves outside the presentation directory.");
  }
  let parsed;
  try {
    parsed = parseYaml(await fs.readFile(real, "utf8"));
  } catch {
    throw new Error("blueprint.yml is not valid YAML.");
  }
  return normalizeBlueprint(parsed, extraTemplates);
}

export function normalizeBlueprint(parsed, extraTemplates = {}) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("blueprint.yml must contain a YAML object.");
  }
  if (!Array.isArray(parsed.pages) || parsed.pages.length === 0) {
    throw new Error("blueprint.yml must define a non-empty \"pages\" list.");
  }
  if (!parsed.types || typeof parsed.types !== "object" || Array.isArray(parsed.types)) {
    throw new Error("blueprint.yml must define a \"types\" map.");
  }

  const rawTypes = {};
  for (const [name, rules] of Object.entries(parsed.types)) {
    if (!TYPE_NAME.test(name)) {
      throw new Error(`blueprint.yml type "${name}" is not a valid type name.`);
    }
    rawTypes[name] = normalizeRules(rules, `type "${name}"`, extraTemplates);
  }

  const types = {};
  for (const name of Object.keys(rawTypes)) {
    types[name] = resolveTypeRules(name, rawTypes, types, []);
  }

  const pages = parsed.pages.map((step, index) => normalizePage(step, index, types));

  return { pages, types };
}

function normalizePage(step, index, types) {
  const where = `page ${index + 1}`;
  if (!step || typeof step !== "object" || Array.isArray(step)) {
    throw new Error(`blueprint.yml ${where} must be a mapping.`);
  }
  const hasType = step.type != null && String(step.type) !== "";
  const hasAny = step.any != null;
  if (hasType && hasAny) throw new Error(`blueprint.yml ${where} cannot set both type and any.`);
  const repeat = normalizeRepeat(step.repeat, where);
  const extra = overrides(step, where);
  if (hasAny) {
    if (!Array.isArray(step.any) || step.any.length === 0) {
      throw new Error(`blueprint.yml ${where} has an invalid any list.`);
    }
    const any = step.any.map((item) => {
      const type = String(item ?? "");
      if (!TYPE_NAME.test(type) || !types[type]) {
        throw new Error(`blueprint.yml ${where} uses unknown type "${type}".`);
      }
      return type;
    });
    return { type: null, any, repeat, ...extra };
  }
  const type = String(step.type ?? "");
  if (!TYPE_NAME.test(type)) throw new Error(`blueprint.yml ${where} has an invalid type "${type}".`);
  if (!types[type]) throw new Error(`blueprint.yml ${where} uses unknown type "${type}".`);
  return { type, any: null, repeat, ...extra };
}

const EXPLICIT_TEMPLATE = Symbol("flipbook.explicitTemplate");

function normalizeRules(rules, where, extraTemplates = {}) {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) {
    throw new Error(`blueprint.yml ${where} must be a mapping.`);
  }
  const hasTemplate = Object.hasOwn(rules, "template");
  const template = rules.template == null ? null : String(rules.template).trim().toLowerCase();
  if (template && !TEMPLATES[template] && !extraTemplates[template]) {
    throw new Error(`blueprint.yml ${where} uses unknown template "${template}".`);
  }
  const result = {
    template,
    ...overrides(rules, where)
  };
  if (hasTemplate) Object.defineProperty(result, EXPLICIT_TEMPLATE, { value: true, enumerable: false });
  if (rules.like != null) {
    const like = typeof rules.like === "string" ? rules.like.trim() : "";
    if (!TYPE_NAME.test(like)) {
      throw new Error(`blueprint.yml ${where} has an invalid like "${rules.like}".`);
    }
    result.like = like;
  }
  return result;
}

function resolveTypeRules(name, rawTypes, resolved, stack) {
  if (Object.hasOwn(resolved, name)) return resolved[name];
  if (stack.includes(name)) {
    throw new Error(`blueprint.yml type "${name}" has a cyclic "like" reference (${[...stack, name].join(" -> ")}).`);
  }
  const raw = rawTypes[name];
  if (!raw.like) {
    resolved[name] = raw;
    return raw;
  }
  if (!Object.hasOwn(rawTypes, raw.like)) {
    throw new Error(`blueprint.yml type "${name}" uses unknown like type "${raw.like}".`);
  }
  const parent = resolveTypeRules(raw.like, rawTypes, resolved, [...stack, name]);
  const merged = {
    ...parent,
    ...raw,
    template: raw[EXPLICIT_TEMPLATE] ? raw.template : parent.template
  };
  for (const field of ["require", "allow", "forbid"]) {
    if (merged[field]) merged[field] = [...merged[field]];
  }
  resolved[name] = merged;
  return merged;
}

function overrides(source, where) {
  const result = {};
  if (source.max_chars != null) result.max_chars = normalizeCount(source.max_chars, where, "max_chars");
  if (source.max_items != null) result.max_items = normalizeCount(source.max_items, where, "max_items");
  if (source.require != null) result.require = normalizeKinds(source.require, where, "require");
  if (source.allow != null) result.allow = normalizeKinds(source.allow, where, "allow");
  if (source.forbid != null) result.forbid = normalizeKinds(source.forbid, where, "forbid");
  return result;
}

function normalizeCount(value, where, field) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`blueprint.yml ${where} has an invalid ${field}.`);
  }
  return value;
}

function normalizeKinds(value, where, field) {
  if (!Array.isArray(value) || value.some((kind) => !KINDS.has(kind))) {
    throw new Error(`blueprint.yml ${where} has an invalid ${field} list.`);
  }
  return [...value];
}

function normalizeRepeat(value, where) {
  if (value == null) return { min: 1, max: 1 };
  if (Number.isInteger(value) && value >= 1) return { min: value, max: value };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const min = value.min ?? 0;
    const max = value.max;
    if (Number.isInteger(min) && min >= 0 && Number.isInteger(max) && max >= min) {
      return { min, max };
    }
  }
  throw new Error(`blueprint.yml ${where} has an invalid repeat.`);
}

/**
 * Evaluates a blueprint that hasn't been saved against a loaded presentation. Never throws.
 * Returns `{ errors }` when the blueprint itself is invalid (bad YAML, no pages, an undefined
 * type, or a template that is neither built in nor in the deck's or group's templates), and
 * `{ violations }` otherwise. `blueprintSource` is YAML text or an already parsed object.
 */
export function evaluateDraftBlueprint(presentation, blueprintSource) {
  let blueprint;
  try {
    const parsed = typeof blueprintSource === "string" ? parseYaml(blueprintSource) : blueprintSource;
    blueprint = normalizeBlueprint(parsed, presentation?.templates ?? {});
  } catch (error) {
    const message = error?.name === "YAMLParseError" ? `blueprint.yml is not valid YAML: ${String(error.message).split("\n")[0]}` : String(error?.message ?? error);
    return { errors: [message] };
  }
  try {
    // Copies, as the loader saw them before a blueprint assigned templates.
    const slides = (presentation?.slides ?? []).map((slide) => {
      const basis = slide[DRAFT_BASIS] ?? { markdown: "", template: slide.template, templateExplicit: true };
      return { ...slide, markdown: basis.markdown, template: basis.template, templateExplicit: basis.templateExplicit };
    });
    return { violations: evaluateBlueprintDetailed({ ...presentation, slides }, blueprint) };
  } catch (error) {
    return { errors: [String(error?.message ?? error)] };
  }
}

/** Blueprint violations as strings: exactly what `flipbook check` prints. */
export function evaluateBlueprint(deck, blueprint) {
  return evaluateBlueprintDetailed(deck, blueprint).map((violation) => violation.message);
}

const violation = (source, code, message) => ({ source, code, message });

/**
 * Blueprint violations as `{ source, code, message }`. `source` is the slide's source (a manifest
 * path, or "slide N" in a single file), or "deck" when the deck ends early. Applies each blueprint
 * type's template to slides that don't set one, like the loader does.
 *
 * Sequence violations (ORDER, MISSING_TYPE) come first. Every slide whose type the blueprint
 * defines is then checked against its rules, even when the sequence failed: slides the closest
 * match placed on a page use that page's limits, the others their type's.
 */
export function evaluateBlueprintDetailed(deck, blueprint) {
  const sequence = matchPages(deck.slides, blueprint.pages);
  const violations = sequence.ok ? [] : [...sequence.violations];
  const steps = new Map(sequence.pairs.map(({ slide, step }) => [slide, step]));
  for (const slide of deck.slides) {
    const rules = slide.type && Object.hasOwn(blueprint.types, slide.type) ? blueprint.types[slide.type] : null;
    if (rules) checkSlide(slide, steps.get(slide) ?? {}, rules, violations);
  }
  return violations;
}

function checkSlide(slide, step, rules, violations) {
  if (rules.template) {
    if (slide.templateExplicit && slide.template !== rules.template) {
      violations.push(violation(slide.source, "TEMPLATE", `${slide.source}: template is ${slide.template}; blueprint type ${slide.type} requires ${rules.template}.`));
    } else if (!slide.templateExplicit) {
      slide.template = rules.template;
    }
  }
  const maxChars = step.max_chars ?? rules.max_chars;
  const allow = step.allow ?? rules.allow;
  const forbid = step.forbid ?? rules.forbid;
  const maxItems = step.max_items ?? rules.max_items;
  const require = step.require ?? rules.require;
  const measured = measureMarkdown(slide.markdown ?? "");
  if (maxChars != null && measured.chars > maxChars) {
    violations.push(violation(slide.source, "MAX_CHARS", `${slide.source}: visible text is ${measured.chars} characters; maximum is ${maxChars}.`));
  }
  if (maxItems != null && measured.items > maxItems) {
    violations.push(violation(slide.source, "MAX_ITEMS", `${slide.source}: lists have ${measured.items} items; maximum is ${maxItems}.`));
  }
  for (const kind of require ?? []) {
    if (!measured.kinds.includes(kind)) violations.push(violation(slide.source, "REQUIRED", `${slide.source}: ${kind} is required.`));
  }
  for (const kind of measured.kinds) {
    if ((allow && !allow.includes(kind)) || (forbid && forbid.includes(kind))) {
      violations.push(violation(slide.source, "NOT_ALLOWED", `${slide.source}: ${kind} is not allowed.`));
    }
  }
}

/** `{ ok, pairs, violations }`: on failure, `pairs` are the slides the closest match placed. */
function matchPages(slides, pages) {
  return walk(slides, pages, 0, 0, []);
}

function stepLabel(step) {
  return step.any ? `one of ${step.any.join(", ")}` : step.type;
}

function slideMatches(slide, step) {
  return step.any ? step.any.includes(slide.type) : slide.type === step.type;
}

function walk(slides, pages, slideIndex, stepIndex, pairs) {
  if (stepIndex === pages.length) {
    if (slideIndex === slides.length) return { ok: true, pairs };
    return {
      ok: false,
      pairs,
      violations: slides.slice(slideIndex).map((slide) => {
        const found = slide.type ? `type ${slide.type}` : "no page type";
        return violation(slide.source, "ORDER", `${slide.source}: unexpected slide (${found}) after the blueprint pages.`);
      })
    };
  }

  const step = pages[stepIndex];
  let closest = null;
  for (let count = step.repeat.min; count <= step.repeat.max; count += 1) {
    const slice = slides.slice(slideIndex, slideIndex + count);
    if (slice.length !== count || slice.some((slide) => !slideMatches(slide, step))) continue;
    const next = walk(slides, pages, slideIndex + count, stepIndex + 1, pairs.concat(slice.map((slide) => ({ slide, step }))));
    if (next.ok) return next;
    if (!closest || next.violations.length < closest.violations.length) closest = next;
  }
  if (closest) return closest;

  const here = slides[slideIndex];
  const label = stepLabel(step);
  if (!here) return { ok: false, pairs, violations: [violation("deck", "ORDER", `blueprint.yml: expected ${label} but the deck ended.`)] };
  if (!here.type) return { ok: false, pairs, violations: [violation(here.source, "MISSING_TYPE", `${here.source}: slide has no page type. Expected ${label}.`)] };
  const run = slides.slice(slideIndex).findIndex((slide) => !slideMatches(slide, step));
  const count = run === -1 ? slides.length - slideIndex : run;
  if (slideMatches(here, step) && count < step.repeat.min) {
    return { ok: false, pairs, violations: [violation(here.source, "ORDER", `${here.source}: expected at least ${step.repeat.min} ${label} slide(s), found ${count}.`)] };
  }
  return { ok: false, pairs, violations: [violation(here.source, "ORDER", `${here.source}: expected ${label}, found ${here.type}.`)] };
}

/**
 * Loads the deck's blueprint (its own blueprint.yml wins over the group's) and checks the deck.
 * By default a violation throws BlueprintError; with `{ blueprint: "evaluate" }` the structured
 * violations are left on `deck.violations` instead.
 */
// What a slide was before any blueprint touched it, kept off the enumerable shape (so it never
// reaches JSON) for evaluateDraftBlueprint.
const DRAFT_BASIS = Symbol("flipbook.draftBasis");

export async function applyBlueprint(deck, options = {}) {
  for (const slide of deck.slides) {
    Object.defineProperty(slide, DRAFT_BASIS, {
      value: { markdown: slide.markdown ?? "", template: slide.template, templateExplicit: Boolean(slide.templateExplicit) },
      enumerable: false
    });
  }
  let blueprint = await loadBlueprint(deck.root, deck.templates ?? {});
  if (!blueprint && deck.groupBlueprint) {
    blueprint = normalizeBlueprint(deck.groupBlueprint, deck.templates ?? {});
  }
  const violations = blueprint ? evaluateBlueprintDetailed(deck, blueprint) : [];
  if (options.blueprint === "evaluate") deck.violations = violations;
  else if (violations.length) throw new BlueprintError(violations.map((item) => item.message));
  for (const slide of deck.slides) {
    const record = deck.templates?.[slide.template];
    slide.layout = slide.layout ?? record?.layout ?? null;
    slide.role = record?.role ?? (slide.template === "cover" ? "cover" : null);
    slide.density = record?.density ?? null;
    slide.showCounter = Boolean(deck.chrome) && (slide.role !== "cover" && slide.template !== "cover" && slide.type !== "cover");
    delete slide.markdown;
    delete slide.templateExplicit;
  }
  deck.blueprint = blueprint;
  delete deck.groupBlueprint;
  return deck;
}
