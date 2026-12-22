/** Save text as a file. */
export function saveTextFile(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save CSV text as a file (the BOM is already part of the text). */
export const downloadCsv = (filename: string, text: string) => saveTextFile(filename, text, 'text/csv;charset=utf-8');
