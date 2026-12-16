// "Download PDF" — used by the editor's PDF toolbar and by the separate PDF window (PdfWindowPage).
// Asks where to save (the browser's save dialog where it has one — Chrome/Edge; Maziar shows its own save panel
// for the download), otherwise a normal download.
export async function savePdf(pdfUrl: string, baseName: string) {
  if (!pdfUrl) return;
  const name = (baseName || 'numenor').trim().replace(/\s+/g, '-').replace(/[/\\:*?"<>|]+/g, '') || 'numenor';
  const picker = (window as unknown as {
    showSaveFilePicker?: (options: unknown) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
  }).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: `${name}.pdf`,
        types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
      });
      const blob = await (await fetch(pdfUrl)).blob();
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      // Picker unavailable in this context (e.g. cross-origin iframe): fall back to a normal download.
    }
  }
  const link = document.createElement('a');
  link.href = pdfUrl;
  link.download = `${name}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
