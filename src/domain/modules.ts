import type { CustomModule, QuoteModuleInstance } from '../../types';

export function findTemplateInstance(items: QuoteModuleInstance[], templateId: string) {
  return items.find(item => item.templateId === templateId);
}

export function instantiateTemplate(template: CustomModule, id: string): QuoteModuleInstance {
  return { id, templateId: template.id, title: template.title, content: template.content };
}

export function confirmModule(
  items: QuoteModuleInstance[], draft: QuoteModuleInstance, isNew: boolean
): QuoteModuleInstance[] {
  return isNew ? [...items, draft] : items.map(item => item.id === draft.id ? draft : item);
}
