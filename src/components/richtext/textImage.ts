import { TEXT_IMAGE_MAX_BYTES, TEXT_IMAGE_MAX_SIDE } from '../../domain/richText';

const load = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('IMAGE_UNREADABLE'));
  image.src = url;
});

/** A small JPEG that can live inside a text: the PDF prints it as it is. Rejects a file that is not an image. */
export async function imageForText(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url);
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('IMAGE_UNREADABLE');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('CANVAS_UNAVAILABLE');
    let side = Math.min(TEXT_IMAGE_MAX_SIDE, Math.max(image.naturalWidth, image.naturalHeight));
    let result = '';
    do {
      const scale = side / Math.max(image.naturalWidth, image.naturalHeight);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      // Transparent logos sit on the white of the page.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .7, .58]) {
        result = canvas.toDataURL('image/jpeg', quality);
        if (result.length * .75 <= TEXT_IMAGE_MAX_BYTES) return result;
      }
      side *= .8;
    } while (side >= 200);
    return result;
  } finally { URL.revokeObjectURL(url); }
}
