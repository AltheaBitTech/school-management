import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Unicode body fonts (Noto Sans, SIL OFL 1.1) so generated PDFs can print the
 * rupee sign and other non-Latin-1 characters. Files ship in `fonts/` next to
 * this module (copied to dist/common/pdf/fonts by nest-cli assets and included
 * in the Vercel function bundle through vercel.json includeFiles).
 *
 * When the files cannot be read the PDFs fall back to Helvetica and amounts
 * are printed with an "INR" prefix.
 */
export interface PdfFontNames {
  regular: string;
  bold: string;
  italic: string;
  unicode: boolean;
}

interface LoadedFonts {
  regular: Buffer;
  bold: Buffer;
  italic: Buffer;
}

const FONT_DIR = join(__dirname, 'fonts');

const UNICODE_NAMES = {
  regular: 'CampusOps-Regular',
  bold: 'CampusOps-Bold',
  italic: 'CampusOps-Italic',
} as const;

let cached: LoadedFonts | null | undefined;

function loadFonts(): LoadedFonts | null {
  if (cached !== undefined) {
    return cached;
  }
  try {
    cached = {
      regular: readFileSync(join(FONT_DIR, 'NotoSans-Regular.ttf')),
      bold: readFileSync(join(FONT_DIR, 'NotoSans-Bold.ttf')),
      italic: readFileSync(join(FONT_DIR, 'NotoSans-Italic.ttf')),
    };
  } catch (error: unknown) {
    console.error('PDF Unicode fonts could not be loaded; falling back to Helvetica', error);
    cached = null;
  }
  return cached;
}

export function hasUnicodeFonts(): boolean {
  return loadFonts() !== null;
}

interface FontRegistry {
  registerFont(name: string, src: Buffer): unknown;
}

/** Registers the Unicode fonts on a pdfkit document and returns the font names to use. */
export function registerPdfFonts(doc: FontRegistry): PdfFontNames {
  const fonts = loadFonts();
  if (!fonts) {
    return { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', unicode: false };
  }
  doc.registerFont(UNICODE_NAMES.regular, fonts.regular);
  doc.registerFont(UNICODE_NAMES.bold, fonts.bold);
  doc.registerFont(UNICODE_NAMES.italic, fonts.italic);
  return { ...UNICODE_NAMES, unicode: true };
}
