/**
 * PDF through Typst (PB6): the Typst exporter's source, compiled by the
 * `export_typst_pdf` command (Typst next to the app, in its resources or on
 * PATH; fonts from the workspace's fonts/ folder and the app's own). Without
 * Typst, the error says so; printing from the Publish view's pages is the
 * other way to a PDF.
 */
import { invoke } from '@tauri-apps/api/core';
import type { DocumentModel } from './ast';
import type { Exporter, ExportResult } from './exporter';
import { TypstExporter } from './typst-exporter';
import { getWorkspaceDir } from '$lib/fs';

export class PdfExporter implements Exporter {
  readonly name = 'pdf';
  readonly label = 'PDF (Typst)';
  readonly extensions = ['pdf'];

  async export(model: DocumentModel): Promise<ExportResult> {
    const typ = new TypstExporter().export(model);
    const workspace = await getWorkspaceDir();
    try {
      const bytes = await invoke<number[]>('export_typst_pdf', { workspace, source: typ.content as string });
      return { content: Uint8Array.from(bytes), extension: 'pdf', mime: 'application/pdf' };
    } catch (e) {
      throw new Error(`فشل التصدير إلى PDF: ${e}`);
    }
  }
}
