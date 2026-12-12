import pdfMake from 'pdfmake/build/pdfmake.js';
import fonts from 'pdfmake/build/vfs_fonts.js';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';

pdfMake.addVirtualFileSystem(fonts);

function pdfBlocks(root: HTMLElement): Content[] {
  const blocks: Content[] = [];
  const groceries = root.hasAttribute('data-grocery-output');

  function visit(element: Element) {
    const tag = element.tagName;
    if (tag === 'ARTICLE' || tag === 'SECTION') {
      Array.from(element.children).forEach(visit);
      return;
    }
    if (tag === 'OL' || tag === 'UL') {
      Array.from(element.children).forEach((item, index) => {
        const text = item.textContent?.trim() ?? '';
        if (!text) return;
        if (item.classList.contains('ingredient-section')) {
          blocks.push({ text, style: 'section' });
          return;
        }
        const prefix = tag === 'OL' ? `${index + 1}.` : groceries ? '[ ]' : '•';
        blocks.push({ text: `${prefix}  ${text}`, margin: [10, 0, 0, 4] });
      });
      return;
    }
    const text = element.textContent?.trim() ?? '';
    if (!text) return;
    const url = element.querySelector('a')?.getAttribute('href');
    const link = url && /^https?:\/\//i.test(url) ? url : undefined;
    const headlineLevel = /^H[1-3]$/.test(tag) ? Number(tag.slice(1)) : undefined;
    blocks.push({ text, style: tag.toLowerCase(), link, headlineLevel, pageBreak: element.hasAttribute('data-print-page') ? 'before' : undefined });
  }

  visit(root);
  return blocks;
}

export async function createPrintablePdf(root: HTMLElement, filename: string): Promise<File> {
  const definition: TDocumentDefinitions = {
    info: { title: root.querySelector('h1')?.textContent?.trim() || 'Fork It', creator: 'Fork It' },
    pageSize: 'LETTER',
    pageMargins: [42, 42, 42, 42],
    pageBreakBefore: (node, page) => Boolean(node.headlineLevel && !page.getFollowingNodesOnPage().length),
    defaultStyle: { fontSize: 11, lineHeight: 1.15 },
    styles: {
      h1: { fontSize: 22, bold: true, margin: [0, 0, 0, 10] },
      h2: { fontSize: 15, bold: true, margin: [0, 13, 0, 5] },
      h3: { fontSize: 12, bold: true, margin: [0, 10, 0, 4] },
      section: { bold: true, margin: [10, 6, 0, 4] },
      p: { margin: [0, 0, 0, 6] },
      small: { fontSize: 9, margin: [0, 0, 0, 4] }
    },
    content: pdfBlocks(root)
  };
  const blob = await pdfMake.createPdf(definition).getBlob();
  return new File([blob], filename, { type: 'application/pdf' });
}
