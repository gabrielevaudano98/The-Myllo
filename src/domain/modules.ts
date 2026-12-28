import { QuoteType, type CustomModule, type QuoteModuleInstance } from '../../types.ts';

/* ------------------------------------------------------------------ */
/* Destination of reusable modules (#87)                               */
/* ------------------------------------------------------------------ */

export const MODULE_QUOTE_TYPES: readonly QuoteType[] = [QuoteType.INTERNI, QuoteType.ESTERNI, QuoteType.GENERICA];
export const ALL_QUOTE_TYPES = 'ALL' as const;
export type ModuleDestinationChoice = QuoteType | typeof ALL_QUOTE_TYPES;

const quoteTypeLabels: Record<QuoteType, string> = {
  [QuoteType.INTERNI]: 'Interni',
  [QuoteType.ESTERNI]: 'Esterni',
  [QuoteType.GENERICA]: 'Generico',
};

function asQuoteType(value: unknown): QuoteType | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return (MODULE_QUOTE_TYPES as readonly string[]).includes(normalized) ? normalized as QuoteType : null;
}

/**
 * Quote types chosen in Settings, normalized for historical data (lowercase, single string,
 * duplicates, unknown values). An empty result means "Tutti i tipi". The template ID never matters:
 * system templates (`myllo-*`), custom and historical templates follow the same rule.
 */
export function moduleQuoteTypes(module: Pick<CustomModule, 'appliesTo'>): QuoteType[] {
  const raw: unknown = module.appliesTo;
  const values = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
  const types = MODULE_QUOTE_TYPES.filter(type => values.some(value => asQuoteType(value) === type));
  // Every type selected, or only unreadable values: never hide the template.
  return types.length === MODULE_QUOTE_TYPES.length ? [] : types;
}

export const appliesToAllQuoteTypes = (module: Pick<CustomModule, 'appliesTo'>) => moduleQuoteTypes(module).length === 0;

/** Single compatibility rule between a template and a quote type. */
export function isModuleCompatible(module: Pick<CustomModule, 'appliesTo'>, quoteType: unknown): boolean {
  const types = moduleQuoteTypes(module);
  if (!types.length) return true;
  const type = asQuoteType(quoteType);
  // A historical quote without a readable type cannot be matched: keep every template available.
  return type === null || types.includes(type);
}

/**
 * Templates offered in a quote: the compatible ones, plus those already linked to an instance of this
 * document so that the existing selection stays visible even after the destination changed.
 */
export function templatesForQuote(
  templates: CustomModule[] | undefined, quote: { type?: unknown; customModules?: QuoteModuleInstance[] }
): CustomModule[] {
  const linked = new Set((quote.customModules || []).map(item => item.templateId).filter(Boolean));
  return (templates || []).filter(template => isModuleCompatible(template, quote.type) || linked.has(template.id));
}

/** Toggle of the Settings selector: "Tutti i tipi" is an explicit choice that clears specific types. */
export function toggleModuleDestination(appliesTo: CustomModule['appliesTo'], choice: ModuleDestinationChoice): QuoteType[] {
  if (choice === ALL_QUOTE_TYPES) return [];
  const current = moduleQuoteTypes({ appliesTo });
  const next = current.includes(choice) ? current.filter(type => type !== choice) : [...current, choice];
  const ordered = MODULE_QUOTE_TYPES.filter(type => next.includes(type));
  return ordered.length === MODULE_QUOTE_TYPES.length ? [] : ordered;
}

export function isDestinationSelected(appliesTo: CustomModule['appliesTo'], choice: ModuleDestinationChoice): boolean {
  const types = moduleQuoteTypes({ appliesTo });
  return choice === ALL_QUOTE_TYPES ? types.length === 0 : types.includes(choice);
}

export function moduleDestinationLabel(module: Pick<CustomModule, 'appliesTo'>): string {
  const types = moduleQuoteTypes(module);
  return types.length ? types.map(type => quoteTypeLabels[type]).join(' · ') : 'Tutti i tipi';
}

/* ------------------------------------------------------------------ */
/* Clause identity: origin template, instance, copied content (#89)    */
/* ------------------------------------------------------------------ */

/** Instances linked to a template by origin ID only; legacy instances without origin never match. */
export function templateInstances(items: QuoteModuleInstance[], templateId: string) {
  return items.filter(item => item.templateId !== undefined && item.templateId === templateId);
}

export function findTemplateInstance(items: QuoteModuleInstance[], templateId: string) {
  return templateInstances(items, templateId)[0];
}

export const isTemplateSelected = (items: QuoteModuleInstance[], templateId: string) => templateInstances(items, templateId).length > 0;

/** Copies the template text into a new document instance: later template changes do not alter it. */
export function instantiateTemplate(template: CustomModule, id: string): QuoteModuleInstance {
  return { id, templateId: template.id, title: template.title, content: template.content, ...(template.place ? { place: template.place } : {}) };
}

export type TemplateTogglePlan =
  | { kind: 'add' }
  | { kind: 'remove'; instance: QuoteModuleInstance }
  | { kind: 'ambiguous'; count: number };

/** What pressing a template button would do, without comparing titles or HTML. */
export function planTemplateToggle(items: QuoteModuleInstance[], templateId: string): TemplateTogglePlan {
  const linked = templateInstances(items, templateId);
  if (!linked.length) return { kind: 'add' };
  if (linked.length === 1) return { kind: 'remove', instance: linked[0] };
  return { kind: 'ambiguous', count: linked.length };
}

/* ------------------------------------------------------------------ */
/* Where a clause is printed: before the prices or at the end          */
/* ------------------------------------------------------------------ */

export type ModulePlace = 'start' | 'end';
export const placeOf = (item: Pick<QuoteModuleInstance, 'place'>): ModulePlace => item.place === 'end' ? 'end' : 'start';

/** The order of the document: first the clauses before the prices, then those after. */
export function byPlace(items: QuoteModuleInstance[]): QuoteModuleInstance[] {
  const start = items.filter(item => placeOf(item) === 'start');
  const next = [...start, ...items.filter(item => placeOf(item) === 'end')];
  return next.every((item, index) => item === items[index]) ? items : next;
}

export function withPlace<T extends { place?: 'end' }>(item: T, place: ModulePlace): T {
  const { place: _place, ...rest } = item;
  return (place === 'end' ? { ...rest, place } : rest) as T;
}

/** Moves a clause to the end of the other list. */
export function placeInstance(items: QuoteModuleInstance[], id: string, place: ModulePlace): QuoteModuleInstance[] {
  const item = items.find(entry => entry.id === id);
  if (!item || placeOf(item) === place) return items;
  return byPlace([...items.filter(entry => entry.id !== id), withPlace(item, place)]);
}

/** Drops a clause in front of another one, or at the end of a list (`before` null). */
export function placeBefore(items: QuoteModuleInstance[], id: string, place: ModulePlace, before: string | null): QuoteModuleInstance[] {
  const item = items.find(entry => entry.id === id);
  if (!item || before === id) return items;
  const rest = items.filter(entry => entry.id !== id);
  const at = before === null ? -1 : rest.findIndex(entry => entry.id === before);
  const moved = withPlace(item, place);
  const next = byPlace(at < 0 ? [...rest, moved] : [...rest.slice(0, at), moved, ...rest.slice(at)]);
  return placeOf(item) === place && next.every((entry, index) => entry.id === items[index].id) ? items : next;
}

/** Adds one instance, or removes exactly the single linked instance (by instance ID). */
export function toggleTemplate(items: QuoteModuleInstance[], template: CustomModule, newId: string): QuoteModuleInstance[] {
  const plan = planTemplateToggle(items, template.id);
  if (plan.kind === 'add') return byPlace([...items, instantiateTemplate(template, newId)]);
  if (plan.kind === 'remove') return removeInstance(items, plan.instance.id);
  return items; // Several explicit copies: the professional removes the intended one from the list.
}

export const removeInstance = (items: QuoteModuleInstance[], id: string) => items.filter(item => item.id !== id);

/** Explicit duplication: a new instance with its own ID, same origin, placed after the original. */
export function duplicateInstance(items: QuoteModuleInstance[], id: string, newId: string): QuoteModuleInstance[] {
  const index = items.findIndex(item => item.id === id);
  if (index < 0 || items.some(item => item.id === newId)) return items;
  const copy = { ...items[index], id: newId };
  return [...items.slice(0, index + 1), copy, ...items.slice(index + 1)];
}

export function confirmModule(
  items: QuoteModuleInstance[], draft: QuoteModuleInstance, isNew: boolean
): QuoteModuleInstance[] {
  if (isNew) return items.some(item => item.id === draft.id) ? items : byPlace([...items, draft]);
  return byPlace(items.map(item => item.id === draft.id ? draft : item));
}

/* ------------------------------------------------------------------ */
/* Manual order of the clauses in a quote (#100)                       */
/* ------------------------------------------------------------------ */

export type MoveDirection = 'up' | 'down';

const moveTarget = (items: QuoteModuleInstance[], id: string, direction: MoveDirection): number => {
  const index = items.findIndex(item => item.id === id);
  if (index < 0) return -1;
  const target = direction === 'up' ? index - 1 : index + 1;
  // The texts before the prices and those after them are two lists.
  return target >= 0 && target < items.length && placeOf(items[target]) === placeOf(items[index]) ? target : -1;
};

/** False for an unknown instance, for the first item moving up and for the last item moving down. */
export const canMoveInstance = (items: QuoteModuleInstance[], id: string, direction: MoveDirection): boolean =>
  moveTarget(items, id, direction) >= 0;

/**
 * Swaps one instance with its neighbour. Addressed by instance ID only, so identical titles never
 * collide; the template library is not touched. Blocked moves return the same array.
 */
export function moveInstance(items: QuoteModuleInstance[], id: string, direction: MoveDirection): QuoteModuleInstance[] {
  const index = items.findIndex(item => item.id === id);
  const target = moveTarget(items, id, direction);
  if (index < 0 || target < 0) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
