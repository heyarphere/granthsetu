export const PDF_WORKER_URL = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

let warmed = false;

/**
 * Best-effort warm fetch of the PDF.js worker so the reader can open saved
 * offline PDFs even if the user saved a book before visiting the reader once.
 */
export function warmPdfWorker(): void {
  if (warmed || typeof window === 'undefined' || !navigator.onLine) return;
  warmed = true;
  void fetch(PDF_WORKER_URL).catch(() => {
    warmed = false;
  });
}
