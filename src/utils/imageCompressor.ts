/**
 * Utility for client-side image compression targeting AVIF with fallbacks.
 */

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  targetSizeKB?: number;
}

const DEFAULT_OPTIONS: CompressionOptions = {
  maxWidth: 1600,
  maxHeight: 1600,
  quality: 0.8,
  targetSizeKB: 500,
};

/**
 * Compresses an image file and returns a DataURL.
 * Tries AVIF first, then WebP, then JPEG.
 */
export async function compressImage(
  file: File,
  options: CompressionOptions = {}
): Promise<string> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Resize if needed
        if (width > opts.maxWidth! || height > opts.maxHeight!) {
          const ratio = Math.min(opts.maxWidth! / width, opts.maxHeight! / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context not available'));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        // Encoding priority: avif -> webp -> jpeg
        const formats = ['image/avif', 'image/webp', 'image/jpeg'];
        
        const attemptEncoding = (index: number, currentQuality: number): string => {
          if (index >= formats.length) return canvas.toDataURL('image/jpeg', 0.7);

          const format = formats[index];
          const dataUrl = canvas.toDataURL(format, currentQuality);
          
          // Check if browser actually supported the format
          if (!dataUrl.startsWith(`data:${format}`)) {
            return attemptEncoding(index + 1, opts.quality!);
          }

          // Check size if we have a target
          if (opts.targetSizeKB) {
            const sizeInBytes = Math.round((dataUrl.length * 3) / 4);
            const sizeInKB = sizeInBytes / 1024;
            
            if (sizeInKB > opts.targetSizeKB && currentQuality > 0.2) {
              return attemptEncoding(index, currentQuality - 0.15);
            }
          }

          return dataUrl;
        };

        try {
          const result = attemptEncoding(0, opts.quality!);
          resolve(result);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Image load error'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}
