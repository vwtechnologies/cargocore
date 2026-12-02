import { detectHeaderRow } from "./bankStatements";

/** One piece of text on a PDF page, with its left and right edges in page units. */
export type PdfText = { text: string; x: number; right: number; y: number };

/**
 * Reads a text-based PDF statement in the browser and returns its table as rows of cells, and every
 * line of text on the first page (for the statement period in its heading).
 * Scanned (image-only) PDFs have no text to read, so they return no rows.
 */
export async function readPdfStatement(
    file: File,
): Promise<{ rows: string[][]; text: string[] }> {
    const [pdfjs, worker] = await Promise.all([
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?worker&url"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
    });
    const document = await task.promise;
    const pages: PdfText[][] = [];
    try {
        for (let number = 1; number <= document.numPages; number++) {
            const page = await document.getPage(number);
            const content = await page.getTextContent();
            const items: PdfText[] = [];
            for (const item of content.items) {
                if (!("str" in item) || !item.str.trim()) {
                    continue;
                }
                const x = item.transform[4];
                items.push({
                    text: item.str.trim(),
                    x,
                    right: x + item.width,
                    y: item.transform[5],
                });
            }
            pages.push(items);
            page.cleanup();
        }
    } finally {
        await task.destroy();
    }
    return {
        rows: pdfTextToRows(pages),
        text: lines(pages[0] ?? []).map((line) =>
            line.map((item) => item.text).join(" "),
        ),
    };
}

/** Groups text pieces into lines (same height on the page), left to right. */
function lines(items: PdfText[]): PdfText[][] {
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const grouped: PdfText[][] = [];
    for (const item of sorted) {
        const line = grouped[grouped.length - 1];
        if (line && Math.abs(line[0].y - item.y) <= 3) {
            line.push(item);
        } else {
            grouped.push([item]);
        }
    }
    return grouped.map((line) => line.sort((a, b) => a.x - b.x));
}

/** Joins pieces separated by less than a small gap, so "Opening" "deposit" stay one cell. */
function segments(line: PdfText[]): PdfText[] {
    const merged: PdfText[] = [];
    for (const item of line) {
        const previous = merged[merged.length - 1];
        if (previous && item.x - previous.right < 6) {
            previous.text = `${previous.text}${item.x - previous.right > 1 ? " " : ""}${item.text}`;
            previous.right = Math.max(previous.right, item.right);
        } else {
            merged.push({ ...item });
        }
    }
    return merged;
}

/**
 * Lines the PDF text up under the statement's column headings. The heading row found on a page
 * sets the column edges for that page; heading rows repeated on later pages are not data.
 */
export function pdfTextToRows(pages: PdfText[][]): string[][] {
    const pageLines = pages.map((items) => lines(items).map(segments));
    const all = pageLines.flat();
    const headerIndex = detectHeaderRow(
        all.map((line) => line.map((segment) => segment.text)),
    );
    if (!all.length) {
        return [];
    }
    const headerKey = (line: PdfText[]) =>
        line.map((segment) => segment.text.toLowerCase()).join("|");
    const header = all[headerIndex];
    const key = headerKey(header);
    if (header.length < 2) {
        return all.map((line) => line.map((segment) => segment.text));
    }
    let anchors = header;
    const rows: string[][] = [header.map((segment) => segment.text)];
    let started = false;
    for (const line of pageLines.flat()) {
        if (line === header) {
            started = true;
            continue;
        }
        if (!started) {
            continue;
        }
        if (headerKey(line) === key) {
            anchors = line;
            continue;
        }
        const cells = anchors.map(() => "");
        for (const segment of line) {
            const column = columnFor(segment, anchors);
            cells[column] = cells[column]
                ? `${cells[column]} ${segment.text}`
                : segment.text;
        }
        rows.push(cells);
    }
    return rows;
}

/** The heading whose span overlaps the text most, or whose edge is nearest when none overlaps. */
function columnFor(segment: PdfText, anchors: PdfText[]): number {
    let best = 0;
    let bestScore = -Infinity;
    anchors.forEach((anchor, index) => {
        const overlap =
            Math.min(segment.right, anchor.right) -
            Math.max(segment.x, anchor.x);
        const distance = Math.min(
            Math.abs(segment.x - anchor.x),
            Math.abs(segment.right - anchor.right),
        );
        const score = overlap > 0 ? overlap + 1000 : -distance;
        if (score > bestScore) {
            best = index;
            bestScore = score;
        }
    });
    return best;
}
