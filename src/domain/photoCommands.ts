import type { RenderingPhoto } from '../../types.ts';

// Photo edits are commands addressed by id and applied to the editor's current list,
// never a full array copied before an await. Completed uploads append only their own
// photos; a removed id is remembered so it can never come back.

export type PhotoCommand =
  | { type: 'add'; photos: RenderingPhoto[] }
  | { type: 'caption'; id: string; description: string }
  | { type: 'remove'; id: string };

export function applyPhotoCommand(photos: RenderingPhoto[], command: PhotoCommand, removed: ReadonlySet<string> = new Set()): RenderingPhoto[] {
  switch (command.type) {
    case 'add': {
      const present = new Set(photos.map(photo => photo.id));
      const added = command.photos.filter(photo => !present.has(photo.id) && !removed.has(photo.id));
      return added.length ? [...photos, ...added] : photos;
    }
    case 'caption':
      return photos.some(photo => photo.id === command.id)
        ? photos.map(photo => photo.id === command.id ? { ...photo, description: command.description } : photo)
        : photos;
    case 'remove':
      return photos.some(photo => photo.id === command.id) ? photos.filter(photo => photo.id !== command.id) : photos;
  }
}

export const MAX_PHOTO_INPUT_BYTES = 8 * 1024 * 1024;

export type FileCheck = 'ok' | 'not-image' | 'too-large';
export function checkPhotoFile(file: { type: string; size: number }): FileCheck {
  if (!file.type.startsWith('image/')) return 'not-image';
  if (file.size > MAX_PHOTO_INPUT_BYTES) return 'too-large';
  return 'ok';
}

export type FileOutcome = { name: string; result: 'added' | 'not-image' | 'too-large' | 'failed' | 'discarded' };

const reasons: Record<Exclude<FileOutcome['result'], 'added'>, string> = {
  'not-image': 'non è un’immagine',
  'too-large': 'supera 8 MB',
  failed: 'non è stato possibile elaborarlo',
  discarded: 'il documento è cambiato durante il caricamento',
};

/** One message for a batch, with the outcome of each file. Success only when every file was added. */
export function uploadSummary(outcomes: FileOutcome[]): { tone: 'success' | 'partial' | 'error'; message: string } {
  const added = outcomes.filter(outcome => outcome.result === 'added').length;
  const problems = outcomes.filter(outcome => outcome.result !== 'added')
    .map(outcome => `«${outcome.name}» ${reasons[outcome.result as keyof typeof reasons]}`);
  if (!outcomes.length) return { tone: 'error', message: 'Nessun file selezionato.' };
  if (!added) return { tone: 'error', message: `Nessuna immagine caricata: ${problems.join('; ')}.` };
  const head = added === 1 ? '1 immagine caricata' : `${added} immagini caricate`;
  if (!problems.length) return { tone: 'success', message: `${head} e ${added === 1 ? 'ottimizzata' : 'ottimizzate'}.` };
  return { tone: 'partial', message: `${head}. Non caricat${problems.length === 1 ? 'o' : 'i'}: ${problems.join('; ')}.` };
}
