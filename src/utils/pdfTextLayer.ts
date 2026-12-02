import {
  beginText,
  endText,
  PDFHexString,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
  PDFString,
  type PDFPage,
  type PDFName,
} from "pdf-lib";
import bidiFactory from "bidi-js";
import selectionFontUrl from "../assets/pdf-text.ttf?inline";

export interface PdfTextLine {
  text: string;
  /** PDF points, in the PDF's bottom-left coordinate system. */
  x: number;
  baseline: number;
  width: number;
  size: number;
}

function hexCid(value: number) {
  return value.toString(16).padStart(4, "0");
}

/** PDF ToUnicode destinations use UTF-16BE, including surrogate pairs. */
function unicodeHex(character: string) {
  let hex = "";
  for (let index = 0; index < character.length; index++)
    hex += character.charCodeAt(index).toString(16).padStart(4, "0");
  return hex;
}

/**
 * The artwork paints the visible glyphs. For the invisible text, each unique
 * Unicode grapheme gets its own CID and ToUnicode entry. All nonspace CIDs share
 * the simple outline of our tiny embedded TrueType font. Embedding the font
 * also lets PDFKit select text independently of fonts installed on the device.
 */
function embedTextAlphabet(page: PDFPage, characters: string[]): PDFName {
  const context = page.doc.context;
  const encodedFont = selectionFontUrl.slice(selectionFontUrl.indexOf(",") + 1);
  const bytes = Uint8Array.from(atob(encodedFont), (byte) => byte.charCodeAt(0));
  const program = context.register(context.flateStream(bytes, { Length1: bytes.length }));
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: "CloakExportText-Regular",
      Flags: 4,
      FontBBox: [0, -200, 500, 800],
      ItalicAngle: 0,
      Ascent: 800,
      Descent: -200,
      CapHeight: 750,
      StemV: 80,
      FontFile2: program,
    }),
  );
  const cidToGid = new Uint8Array((characters.length + 1) * 2);
  characters.forEach((char, i) => {
    cidToGid[(i + 1) * 2 + 1] = char === " " ? 1 : 2;
  });
  const descendant = context.register(
    context.obj({
      Type: "Font",
      Subtype: "CIDFontType2",
      BaseFont: "CloakExportText-Regular",
      CIDSystemInfo: {
        Registry: PDFString.of("Adobe"),
        Ordering: PDFString.of("Identity"),
        Supplement: 0,
      },
      FontDescriptor: descriptor,
      DW: 500,
      CIDToGIDMap: context.register(context.flateStream(cidToGid)),
    }),
  );
  const mappings = characters.map((char, index) => `<${hexCid(index + 1)}> <${unicodeHex(char)}>`);
  const cmap = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /CloakText-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <ffff>",
    "endcodespacerange",
  ];
  // PDF CMap operators accept at most 100 mappings per block.
  for (let start = 0; start < mappings.length; start += 100) {
    const block = mappings.slice(start, start + 100);
    cmap.push(`${block.length} beginbfchar`, ...block, "endbfchar");
  }
  cmap.push("endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end");
  const font = context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: "CloakExportText-Regular",
      Encoding: "Identity-H",
      DescendantFonts: [descendant],
      ToUnicode: context.register(context.flateStream(cmap.join("\n"))),
    }),
  );
  return page.node.newFontDictionary("ResumeText", font);
}

const bidi = bidiFactory();
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** PDF text operators place glyphs in visual sequence. Readers restore RTL
 * reading order when extracting; emit a visual run once, preserving clusters. */
function visualCharacters(text: string): string[] {
  const clusters = Array.from(graphemes.segment(text));
  const levels = bidi.getEmbeddingLevels(text);
  if (!levels.levels.some((level) => level % 2 === 1))
    return clusters.map(({ segment }) => segment);
  const byOffset: number[] = [];
  clusters.forEach(({ segment, index }, id) => {
    for (let offset = index; offset < index + segment.length; offset++) byOffset[offset] = id;
  });
  const visualOrder = new Set(
    bidi.getReorderedIndices(text, levels).map((index) => byOffset[index]),
  );
  return Array.from(visualOrder, (index) => clusters[index].segment);
}

export function addPdfTextLayer(page: PDFPage, lines: PdfTextLine[]) {
  const runs = lines.map((line) => ({ line, characters: visualCharacters(line.text) }));
  const alphabet = [...new Set(runs.flatMap((run) => run.characters))];
  const glyphs = new Map<string, { font: PDFName; code: string }>();
  for (let start = 0; start < alphabet.length; start += 65535) {
    const characters = alphabet.slice(start, start + 65535);
    const font = embedTextAlphabet(page, characters);
    characters.forEach((char, index) => glyphs.set(char, { font, code: hexCid(index + 1) }));
  }
  for (const { line, characters } of runs) {
    const scale = line.width / (characters.length * line.size * 0.5);
    page.pushOperators(
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setTextMatrix(scale, 0, 0, 1, line.x, line.baseline),
    );
    let activeFont: PDFName | undefined;
    let codes = "";
    for (const char of characters) {
      const { font, code } = glyphs.get(char)!;
      if (font !== activeFont) {
        if (codes) page.pushOperators(showText(PDFHexString.of(codes)));
        page.pushOperators(setFontAndSize(font, line.size));
        codes = "";
        activeFont = font;
      }
      codes += code;
    }
    page.pushOperators(showText(PDFHexString.of(codes)), endText());
  }
}
