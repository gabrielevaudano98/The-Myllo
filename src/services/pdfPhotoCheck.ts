import type { Quote } from '../../types';
import { buildPdfImageItems } from '../domain/pdfImages';
import { loadImage } from './helpers';

type PhotoSource = Pick<Quote, 'type' | 'rooms' | 'renderingPhotos'>;

/** Identity of the photos a PDF could print; empty when there are none. Changes when one is added, removed or replaced. */
export const photosKey = (quote: PhotoSource) =>
  buildPdfImageItems(quote).map(item => `${item.key}:${item.dataUrl.length}:${item.attachmentId ?? ''}`).join('|');

/** True when a photo is missing on this device or cannot be read: leaving it out needs a confirmation (#81). */
export async function hasUnprintablePhotos(quote: PhotoSource): Promise<boolean> {
  for (const item of buildPdfImageItems(quote)) {
    if (!item.available) return true;
    const image = await loadImage(item.dataUrl);
    if (!image || !image.width || !image.height) return true;
  }
  return false;
}
