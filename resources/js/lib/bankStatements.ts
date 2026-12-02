/**
 * Reads bank statement files in the browser: splits CSV text into cells, finds the header row,
 * guesses which column holds each system field, and turns the rows into clean transactions
 * (ISO dates, plain amounts with two decimals) that the server checks and stores.
 */

export type StatementField =
    | "transaction_date"
    | "value_date"
    | "description"
    | "reference"
    | "debit"
    | "credit"
    | "amount"
    | "dr_cr"
    | "balance";

export type ColumnMapping = Record<StatementField, number | null>;

export type DateFormat = "DMY" | "MDY" | "YMD";

export type StatementLine = {
    transaction_date: string;
    value_date: string | null;
    description: string;
    reference: string | null;
    debit: string | null;
    credit: string | null;
    balance: string | null;
};

export type BuiltLine = StatementLine & { sourceRow: number };

export type RowProblem = { sourceRow: number; message: string };

export const statementFields: {
    key: StatementField;
    label: string;
    hint: string;
    required?: boolean;
}[] = [
    {
        key: "transaction_date",
        label: "Transaction Date",
        hint: "Date the transaction was posted",
        required: true,
    },
    {
        key: "value_date",
        label: "Value Date",
        hint: "Optional value / effective date",
    },
    {
        key: "description",
        label: "Description",
        hint: "Narration or particulars",
        required: true,
    },
    {
        key: "reference",
        label: "Reference / Cheque No.",
        hint: "Cheque, instrument or reference number",
    },
    { key: "debit", label: "Debit", hint: "Money paid out (withdrawal)" },
    { key: "credit", label: "Credit", hint: "Money received (deposit)" },
    {
        key: "amount",
        label: "Amount (single column)",
        hint: "Use when one column holds both; negative = debit",
    },
    {
        key: "dr_cr",
        label: "Dr / Cr Indicator",
        hint: "Column saying Dr or Cr for the amount",
    },
    { key: "balance", label: "Balance", hint: "Running balance after the row" },
];

/** Header names commonly used by banks for each field, compared after normalising. */
const synonyms: Record<StatementField, string[]> = {
    transaction_date: [
        "date",
        "transaction date",
        "txn date",
        "trans date",
        "tran date",
        "posting date",
        "post date",
        "booking date",
        "entry date",
        "book date",
    ],
    value_date: ["value date", "val date", "effective date", "value dt"],
    description: [
        "description",
        "narration",
        "particulars",
        "details",
        "transaction details",
        "transaction description",
        "remarks",
        "memo",
        "transaction",
        "narrative",
    ],
    reference: [
        "reference",
        "ref",
        "ref no",
        "reference no",
        "reference number",
        "cheque no",
        "cheque number",
        "chq no",
        "check no",
        "instrument no",
        "instrument number",
        "doc no",
        "transaction id",
    ],
    debit: [
        "debit",
        "debits",
        "dr",
        "withdrawal",
        "withdrawals",
        "debit amount",
        "withdrawal amount",
        "paid out",
        "money out",
        "payments",
    ],
    credit: [
        "credit",
        "credits",
        "cr",
        "deposit",
        "deposits",
        "credit amount",
        "deposit amount",
        "paid in",
        "money in",
        "receipts",
    ],
    amount: ["amount", "transaction amount", "amt", "net amount"],
    dr_cr: ["dr cr", "cr dr", "type", "debit credit", "dc", "transaction type"],
    balance: [
        "balance",
        "running balance",
        "closing balance",
        "available balance",
        "ledger balance",
        "bal",
    ],
};

export function normaliseHeader(value: string): string {
    return value
        .toLowerCase()
        .replace(/\(.*?\)/g, " ")
        .replace(/\b(pkr|rs|amount in)\b/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .replace(/\bnumber\b/g, "no")
        .trim();
}

/** Splits CSV text into rows of cells. Handles quotes, a UTF-8 BOM and comma, semicolon or tab delimiters. */
export function parseCsv(text: string): string[][] {
    const source = text.replace(/^﻿/, "");
    const sample = source.split(/\r?\n/).slice(0, 10).join("\n");
    const delimiter = [",", ";", "\t"]
        .map((candidate) => ({
            candidate,
            count: sample.split(candidate).length,
        }))
        .sort((a, b) => b.count - a.count)[0].candidate;
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < source.length; index++) {
        const char = source[index];
        if (quoted) {
            if (char === '"' && source[index + 1] === '"') {
                cell += '"';
                index++;
            } else if (char === '"') {
                quoted = false;
            } else {
                cell += char;
            }
        } else if (char === '"' && cell.trim() === "") {
            quoted = true;
            cell = "";
        } else if (char === delimiter) {
            row.push(cell.trim());
            cell = "";
        } else if (char === "\n" || char === "\r") {
            if (char === "\r" && source[index + 1] === "\n") {
                index++;
            }
            row.push(cell.trim());
            rows.push(row);
            row = [];
            cell = "";
        } else {
            cell += char;
        }
    }
    if (cell !== "" || row.length) {
        row.push(cell.trim());
        rows.push(row);
    }
    return rows.filter((cells) => cells.some((value) => value !== ""));
}

function fieldForHeader(header: string): StatementField | null {
    const name = normaliseHeader(header);
    if (!name) {
        return null;
    }
    for (const field of Object.keys(synonyms) as StatementField[]) {
        if (synonyms[field].includes(name)) {
            return field;
        }
    }
    for (const field of Object.keys(synonyms) as StatementField[]) {
        if (
            synonyms[field].some(
                (synonym) =>
                    synonym.length > 3 &&
                    (name.startsWith(`${synonym} `) ||
                        name.endsWith(` ${synonym}`)),
            )
        ) {
            return field;
        }
    }
    return null;
}

/** The first row (within the first 30) that looks like column headings, else the first row. */
export function detectHeaderRow(rows: string[][]): number {
    let best = 0;
    let bestScore = 0;
    rows.slice(0, 30).forEach((cells, index) => {
        const fields = new Set(
            cells.map(fieldForHeader).filter((field) => field !== null),
        );
        if (fields.size > bestScore) {
            best = index;
            bestScore = fields.size;
        }
    });
    return bestScore >= 2 ? best : 0;
}

export function emptyMapping(): ColumnMapping {
    return {
        transaction_date: null,
        value_date: null,
        description: null,
        reference: null,
        debit: null,
        credit: null,
        amount: null,
        dr_cr: null,
        balance: null,
    };
}

/** Guesses the source column for each field from the headings, then from the values for anything left. */
export function autoMap(headers: string[], samples: string[][]): ColumnMapping {
    const mapping = emptyMapping();
    headers.forEach((header, column) => {
        const field = fieldForHeader(header);
        if (field && mapping[field] === null) {
            mapping[field] = column;
        }
    });
    const used = () => new Set(Object.values(mapping));
    const values = (column: number) =>
        samples.map((row) => row[column] ?? "").filter((value) => value !== "");
    if (mapping.transaction_date === null) {
        const column = headers.findIndex(
            (_, index) =>
                !used().has(index) &&
                values(index).length > 0 &&
                values(index).every(
                    (value) => parseDate(value, "DMY") !== null,
                ),
        );
        mapping.transaction_date = column === -1 ? null : column;
    }
    if (mapping.description === null) {
        let longest = -1;
        let length = 0;
        headers.forEach((_, column) => {
            if (used().has(column)) {
                return;
            }
            const average =
                values(column).reduce((sum, value) => sum + value.length, 0) /
                Math.max(1, values(column).length);
            if (
                average > length &&
                values(column).some((value) => parseAmount(value) === null)
            ) {
                longest = column;
                length = average;
            }
        });
        mapping.description = longest === -1 ? null : longest;
    }
    if (mapping.debit !== null || mapping.credit !== null) {
        mapping.amount = null;
    }
    if (mapping.amount === null) {
        mapping.dr_cr = null;
    }
    return mapping;
}

const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
];

/** Picks the day / month order that fits every sample date; banks in Pakistan mostly use day first. */
export function detectDateFormat(values: string[]): DateFormat {
    const formats: DateFormat[] = ["DMY", "MDY", "YMD"];
    const filled = values.filter((value) => value.trim() !== "");
    const fits = formats.filter((format) =>
        filled.every((value) => parseDate(value, format) !== null),
    );
    return fits[0] ?? "DMY";
}

/** Returns the date as YYYY-MM-DD, or null when it cannot be read in the given order. */
export function parseDate(value: string, format: DateFormat): string | null {
    const text = value
        .trim()
        .replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s*[ap]m)?$/i, "");
    if (!text) {
        return null;
    }
    const parts = text.split(/[\s/.\-,]+/).filter(Boolean);
    if (parts.length !== 3) {
        return null;
    }
    let day: number;
    let month: number;
    let year: number;
    const named = parts.findIndex((part) => /^[a-z]{3,}$/i.test(part));
    if (named !== -1) {
        month = months.indexOf(parts[named].slice(0, 3).toLowerCase()) + 1;
        const rest = parts.filter((_, index) => index !== named);
        if (rest[0].length === 4) {
            [year, day] = [Number(rest[0]), Number(rest[1])];
        } else {
            [day, year] = [Number(rest[0]), Number(rest[1])];
        }
        if (year < 100) {
            year += 2000;
        }
    } else {
        if (!parts.every((part) => /^\d+$/.test(part))) {
            return null;
        }
        const numbers = parts.map(Number);
        if (parts[0].length === 4) {
            [year, month, day] = numbers;
        } else if (format === "YMD") {
            return null;
        } else if (format === "MDY") {
            [month, day, year] = numbers;
        } else {
            [day, month, year] = numbers;
        }
        if (parts[2].length === 2 && parts[0].length !== 4) {
            year = 2000 + year;
        } else if (parts[0].length !== 4 && parts[2].length !== 4) {
            return null;
        }
    }
    if (
        !month ||
        month > 12 ||
        !day ||
        day > 31 ||
        year < 1900 ||
        year > 2200
    ) {
        return null;
    }
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDate() !== day) {
        return null;
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Reads an amount such as "1,234.50", "(500)", "PKR 2,000 Dr" or "-75". Returns the signed value with
 * two decimals plus any Dr / Cr marker, null for an empty cell, or "invalid" when it is not a number.
 */
export function parseAmount(
    value: string,
): { amount: string; side: "dr" | "cr" | null } | null | "invalid" {
    let text = value.trim();
    if (text === "" || text === "-" || text === "—") {
        return null;
    }
    let side: "dr" | "cr" | null = null;
    const marker = /\s*\b(dr|cr)\.?$/i.exec(text);
    if (marker) {
        side = marker[1].toLowerCase() as "dr" | "cr";
        text = text.slice(0, marker.index).trim();
    }
    text = text.replace(/^(pkr|rs\.?)\s*/i, "").replace(/\s*(pkr)$/i, "");
    let negative = false;
    if (/^\(.*\)$/.test(text)) {
        negative = true;
        text = text.slice(1, -1).trim();
    }
    if (text.startsWith("-")) {
        negative = !negative;
        text = text.slice(1).trim();
    } else if (text.endsWith("-")) {
        negative = !negative;
        text = text.slice(0, -1).trim();
    }
    text = text.replace(/^(pkr|rs\.?)\s*/i, "").replace(/[,\s]/g, "");
    const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
    if (
        !match ||
        (match[2] && match[2].length > 2 && /[1-9]/.test(match[2].slice(2)))
    ) {
        return "invalid";
    }
    const whole = match[1].replace(/^0+(?=\d)/, "");
    if (whole.length > 17) {
        return "invalid";
    }
    const fraction = (match[2] ?? "").slice(0, 2).padEnd(2, "0");
    const isZero = /^0+$/.test(whole) && fraction === "00";
    return {
        amount: `${negative && !isZero ? "-" : ""}${whole}.${fraction}`,
        side,
    };
}

const debitWords = /^(dr|d|debit|withdrawal|wd|out|payment)\.?$/i;
const creditWords = /^(cr|c|credit|deposit|dep|in|receipt)\.?$/i;

/**
 * Turns source rows into transactions. A row with only a description continues the previous
 * transaction's narration, and an undated row with only a balance (such as "Closing balance") is a
 * summary row that is left out; other rows that cannot be read are reported as problems.
 */
export function buildLines(
    rows: string[][],
    mapping: ColumnMapping,
    dateFormat: DateFormat,
    period: { from: string; to: string },
    firstSourceRow = 1,
): { lines: BuiltLine[]; problems: RowProblem[]; summaryRows: number[] } {
    const lines: BuiltLine[] = [];
    const problems: RowProblem[] = [];
    const summaryRows: number[] = [];
    const cell = (row: string[], field: StatementField) =>
        mapping[field] === null ? "" : (row[mapping[field]!] ?? "").trim();
    rows.forEach((row, index) => {
        const sourceRow = firstSourceRow + index;
        const fail = (message: string) => problems.push({ sourceRow, message });
        const dateText = cell(row, "transaction_date");
        const description = cell(row, "description").replace(/\s+/g, " ");
        const amountCells = (
            ["debit", "credit", "amount", "balance"] as StatementField[]
        ).map((field) => cell(row, field));
        if (!dateText && !amountCells.some(Boolean)) {
            if (description && lines.length) {
                const previous = lines[lines.length - 1];
                previous.description = `${previous.description} ${description}`
                    .trim()
                    .slice(0, 1000);
            }
            return;
        }
        if (!dateText && !amountCells.slice(0, 3).some(Boolean)) {
            summaryRows.push(sourceRow);
            return;
        }
        const transactionDate = parseDate(dateText, dateFormat);
        if (!transactionDate) {
            fail(
                dateText
                    ? `“${dateText}” is not a valid date.`
                    : "The transaction date is missing.",
            );
            return;
        }
        if (period.from && transactionDate < period.from) {
            fail(`${transactionDate} is before the statement period.`);
            return;
        }
        if (period.to && transactionDate > period.to) {
            fail(`${transactionDate} is after the statement period.`);
            return;
        }
        const valueText = cell(row, "value_date");
        const valueDate = valueText ? parseDate(valueText, dateFormat) : null;
        if (valueText && !valueDate) {
            fail(`Value date “${valueText}” is not a valid date.`);
            return;
        }
        let debit: string | null = null;
        let credit: string | null = null;
        const read = (field: StatementField) => {
            const parsed = parseAmount(cell(row, field));
            if (parsed === "invalid") {
                fail(
                    `“${cell(row, field)}” in ${label(field)} is not a valid amount.`,
                );
            }
            return parsed;
        };
        const place = (amount: string, side: "dr" | "cr") => {
            const positive = amount.replace(/^-/, "");
            if (/^0+\.00$/.test(positive)) {
                return;
            }
            if (side === "dr") {
                debit = positive;
            } else {
                credit = positive;
            }
        };
        if (mapping.debit !== null || mapping.credit !== null) {
            const debitValue = mapping.debit === null ? null : read("debit");
            const creditValue = mapping.credit === null ? null : read("credit");
            if (debitValue === "invalid" || creditValue === "invalid") {
                return;
            }
            if (debitValue) {
                place(
                    debitValue.amount,
                    debitValue.amount.startsWith("-") ? "cr" : "dr",
                );
            }
            if (creditValue) {
                place(
                    creditValue.amount,
                    creditValue.amount.startsWith("-") ? "dr" : "cr",
                );
            }
        } else if (mapping.amount !== null) {
            const amountValue = read("amount");
            if (amountValue === "invalid") {
                return;
            }
            if (amountValue) {
                const indicator = cell(row, "dr_cr");
                const side = debitWords.test(indicator)
                    ? "dr"
                    : creditWords.test(indicator)
                      ? "cr"
                      : (amountValue.side ??
                        (amountValue.amount.startsWith("-") ? "dr" : "cr"));
                place(amountValue.amount, side);
            }
        }
        if (debit === null && credit === null) {
            fail("No debit or credit amount.");
            return;
        }
        const balanceValue = mapping.balance === null ? null : read("balance");
        if (balanceValue === "invalid") {
            return;
        }
        if (!description) {
            fail("The description is missing.");
            return;
        }
        const reference = cell(row, "reference").slice(0, 100);
        lines.push({
            sourceRow,
            transaction_date: transactionDate,
            value_date: valueDate,
            description: description.slice(0, 1000),
            reference: reference || null,
            debit,
            credit,
            balance: balanceValue
                ? balanceValue.side === "dr" &&
                  !balanceValue.amount.startsWith("-")
                    ? `-${balanceValue.amount}`
                    : balanceValue.amount
                : null,
        });
    });
    return { lines, problems, summaryRows };
}

function label(field: StatementField): string {
    return statementFields.find((item) => item.key === field)?.label ?? field;
}

/** Earliest and latest transaction dates found with the given mapping, ignoring the period. */
export function suggestPeriod(
    rows: string[][],
    mapping: ColumnMapping,
    dateFormat: DateFormat,
): { from: string; to: string } | null {
    if (mapping.transaction_date === null) {
        return null;
    }
    const dates = rows
        .map((row) =>
            parseDate(row[mapping.transaction_date!] ?? "", dateFormat),
        )
        .filter((date): date is string => date !== null)
        .sort();
    return dates.length
        ? { from: dates[0], to: dates[dates.length - 1] }
        : null;
}

const datePattern =
    /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-]+[a-z]{3,9}\.?[\s,-]+\d{2,4}|[a-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})\b/gi;

/**
 * The period a statement states in its heading, such as "Statement Period: 01/10/2026 to 31/10/2026"
 * or "From 01-Oct-2026 To 31-Oct-2026". Looks at the text lines above the transactions.
 */
export function statedPeriod(
    lines: string[],
    dateFormat: DateFormat,
): { from: string; to: string } | null {
    for (const line of lines.slice(0, 40)) {
        if (!/period|from|between|duration|statement/i.test(line)) {
            continue;
        }
        const dates = [...line.matchAll(datePattern)]
            .map((match) => parseDate(match[1], dateFormat))
            .filter((date): date is string => date !== null);
        if (dates.length >= 2) {
            const [first, second] = dates;
            return first <= second
                ? { from: first, to: second }
                : { from: second, to: first };
        }
    }
    return null;
}

/** Adds two-decimal amounts exactly using whole cents. */
export function sumAmounts(values: (string | null)[]): string {
    const cents = values.reduce((total, value) => {
        if (!value) {
            return total;
        }
        const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
        const amount =
            BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
        return total + (value.startsWith("-") ? -amount : amount);
    }, 0n);
    const absolute = cents < 0n ? -cents : cents;
    return `${cents < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export const exampleCsv = [
    "Transaction Date,Value Date,Description,Reference / Cheque No.,Debit,Credit,Balance",
    '01/10/2026,01/10/2026,Opening deposit,,,"250,000.00","250,000.00"',
    '03/10/2026,03/10/2026,Cheque paid to supplier,100245,"45,500.00",,"204,500.00"',
    '07/10/2026,08/10/2026,Online transfer received - Invoice 1182,IBFT 778812,,"80,000.00","284,500.00"',
    '15/10/2026,15/10/2026,Bank charges,,350.00,,"284,150.00"',
    '31/10/2026,31/10/2026,Profit credited,,,"1,215.75","285,365.75"',
    "",
].join("\r\n");

/** Saves text as a file through the browser's download prompt. */
export function downloadText(name: string, text: string, type = "text/csv") {
    const url = URL.createObjectURL(
        new Blob(["﻿", text], { type: `${type};charset=utf-8` }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
