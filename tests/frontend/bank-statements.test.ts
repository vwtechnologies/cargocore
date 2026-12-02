import { describe, expect, it } from "vitest";
import {
    autoMap,
    buildLines,
    detectDateFormat,
    detectHeaderRow,
    exampleCsv,
    parseAmount,
    parseCsv,
    parseDate,
    statedPeriod,
    suggestPeriod,
    sumAmounts,
} from "../../resources/js/lib/bankStatements";
import { pdfTextToRows } from "../../resources/js/lib/pdfStatement";

const period = { from: "2026-10-01", to: "2026-10-31" };

describe("bank statement CSV reading", () => {
    it("splits quoted cells, a BOM and semicolon delimiters", () => {
        expect(
            parseCsv(
                '﻿Date;Details;Amount\r\n01/10/2026;"Cash; branch ""A""";"1.000"\r\n\r\n',
            ),
        ).toEqual([
            ["Date", "Details", "Amount"],
            ["01/10/2026", 'Cash; branch "A"', "1.000"],
        ]);
    });

    it("finds the heading row below account details and maps columns by name", () => {
        const rows = parseCsv(
            [
                "Account Statement,,,,,",
                "Account No,0123456789,,,,",
                "Txn Date,Particulars,Chq No.,Withdrawal (PKR),Deposit,Running Balance",
                "02/10/2026,Fee,,10.00,,990.00",
            ].join("\n"),
        );
        const headerRow = detectHeaderRow(rows);
        expect(headerRow).toBe(2);
        expect(autoMap(rows[headerRow], rows.slice(3))).toEqual({
            transaction_date: 0,
            value_date: null,
            description: 1,
            reference: 2,
            debit: 3,
            credit: 4,
            amount: null,
            dr_cr: null,
            balance: 5,
        });
    });

    it("maps a single signed amount column with a Dr / Cr indicator", () => {
        expect(
            autoMap(["Posting Date", "Narration", "Amount", "Dr/Cr"], []),
        ).toMatchObject({
            transaction_date: 0,
            description: 1,
            amount: 2,
            dr_cr: 3,
            debit: null,
        });
    });

    it("reads dates in the common bank formats", () => {
        expect(parseDate("05/10/2026", "DMY")).toBe("2026-10-05");
        expect(parseDate("10/05/2026", "MDY")).toBe("2026-10-05");
        expect(parseDate("2026-10-05", "DMY")).toBe("2026-10-05");
        expect(parseDate("05-Oct-2026", "DMY")).toBe("2026-10-05");
        expect(parseDate("05 Oct 26", "DMY")).toBe("2026-10-05");
        expect(parseDate("05.10.26 14:30", "DMY")).toBe("2026-10-05");
        expect(parseDate("31/02/2026", "DMY")).toBeNull();
        expect(parseDate("Opening balance", "DMY")).toBeNull();
        expect(detectDateFormat(["10/05/2026", "10/25/2026"])).toBe("MDY");
        expect(detectDateFormat(["13/05/2026"])).toBe("DMY");
    });

    it("reads amounts with separators, currency, brackets and Dr / Cr", () => {
        expect(parseAmount("1,234.5")).toEqual({
            amount: "1234.50",
            side: null,
        });
        expect(parseAmount("(500)")).toEqual({ amount: "-500.00", side: null });
        expect(parseAmount("PKR 2,000 Dr")).toEqual({
            amount: "2000.00",
            side: "dr",
        });
        expect(parseAmount("75.00-")).toEqual({ amount: "-75.00", side: null });
        expect(parseAmount("")).toBeNull();
        expect(parseAmount("abc")).toBe("invalid");
        expect(parseAmount("1.235")).toBe("invalid");
        expect(sumAmounts(["1200.50", null, "0.10", "-1.00"])).toBe("1199.60");
    });

    it("builds transactions, joins wrapped narration and reports rows it cannot read", () => {
        const rows = [
            ["01/10/2026", "Opening deposit", "", "", "5,000.00", "5,000.00"],
            ["05/10/2026", "Cheque paid", "1001", "1,200.50", "", "3,799.50"],
            ["", "to supplier", "", "", "", ""],
            ["01/11/2026", "Next month", "", "1.00", "", ""],
            ["06/10/2026", "Nothing", "", "", "", ""],
            ["07/10/2026", "Bad", "", "1.2.3", "", ""],
            ["", "Closing balance", "", "", "", "3,799.50"],
        ];
        const mapping = autoMap(
            ["Date", "Description", "Reference", "Debit", "Credit", "Balance"],
            rows,
        );
        const result = buildLines(rows, mapping, "DMY", period, 2);
        expect(result.lines).toEqual([
            {
                sourceRow: 2,
                transaction_date: "2026-10-01",
                value_date: null,
                description: "Opening deposit",
                reference: null,
                debit: null,
                credit: "5000.00",
                balance: "5000.00",
            },
            {
                sourceRow: 3,
                transaction_date: "2026-10-05",
                value_date: null,
                description: "Cheque paid to supplier",
                reference: "1001",
                debit: "1200.50",
                credit: null,
                balance: "3799.50",
            },
        ]);
        expect(result.problems.map((problem) => problem.sourceRow)).toEqual([
            5, 6, 7,
        ]);
        expect(result.summaryRows).toEqual([8]);
        expect(result.problems[0].message).toContain(
            "after the statement period",
        );
        expect(suggestPeriod(rows, mapping, "DMY")).toEqual({
            from: "2026-10-01",
            to: "2026-11-01",
        });
    });

    it("splits a signed amount into debit and credit", () => {
        const rows = [
            ["02/10/2026", "Card", "-250", ""],
            ["03/10/2026", "Transfer", "900", "Dr"],
            ["04/10/2026", "Refund", "40", "CR"],
        ];
        const mapping = autoMap(["Date", "Narration", "Amount", "Dr/Cr"], rows);
        const { lines, problems } = buildLines(rows, mapping, "DMY", period);
        expect(problems).toEqual([]);
        expect(lines.map((line) => [line.debit, line.credit])).toEqual([
            ["250.00", null],
            ["900.00", null],
            [null, "40.00"],
        ]);
    });

    it("ships an example CSV that imports cleanly", () => {
        const rows = parseCsv(exampleCsv);
        const mapping = autoMap(rows[0], rows.slice(1));
        expect(
            Object.values(mapping).filter((value) => value !== null),
        ).toHaveLength(7);
        const { lines, problems } = buildLines(
            rows.slice(1),
            mapping,
            "DMY",
            period,
        );
        expect(problems).toEqual([]);
        expect(lines).toHaveLength(5);
        expect(sumAmounts(lines.map((line) => line.credit))).toBe("331215.75");
    });
});

describe("bank statement PDF table reading", () => {
    const text = (
        value: string,
        x: number,
        y: number,
        width = value.length * 5,
    ) => ({
        text: value,
        x,
        right: x + width,
        y,
    });

    it("lines values up under the headings and skips repeated headings", () => {
        const heading = (y: number) => [
            text("Date", 40, y),
            text("Description", 110, y),
            text("Debit", 330, y),
            text("Credit", 400, y),
            text("Balance", 470, y),
        ];
        const rows = pdfTextToRows([
            [
                text("Statement of Account", 40, 800),
                ...heading(700),
                text("01/10/2026", 40, 680),
                text("Opening", 110, 680, 35),
                text("deposit", 148, 680, 35),
                text("5,000.00", 405, 680),
                text("5,000.00", 475, 680),
            ],
            [
                ...heading(700),
                text("05/10/2026", 40, 680),
                text("Cheque 1001", 110, 680),
                text("1,200.50", 335, 680),
                text("3,799.50", 475, 680),
            ],
        ]);
        expect(rows).toEqual([
            ["Date", "Description", "Debit", "Credit", "Balance"],
            ["01/10/2026", "Opening deposit", "", "5,000.00", "5,000.00"],
            ["05/10/2026", "Cheque 1001", "1,200.50", "", "3,799.50"],
        ]);
    });
});

describe("statement period from the file heading", () => {
    it("reads a stated period in numeric, named-month and ISO forms", () => {
        expect(
            statedPeriod(
                ["National Bank", "Statement Period: 01/10/2026 to 31/10/2026"],
                "DMY",
            ),
        ).toEqual({ from: "2026-10-01", to: "2026-10-31" });
        expect(
            statedPeriod(["From 01-Oct-2026 To 31-Oct-2026"], "DMY"),
        ).toEqual({ from: "2026-10-01", to: "2026-10-31" });
        expect(statedPeriod(["Period 2026-11-30 - 2026-11-01"], "DMY")).toEqual(
            { from: "2026-11-01", to: "2026-11-30" },
        );
        expect(
            statedPeriod(["Statement from Oct 1, 2026 to Oct 31, 2026"], "MDY"),
        ).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    });

    it("ignores lines without a period and lines with one date", () => {
        expect(
            statedPeriod(
                [
                    "Date Description Debit Credit",
                    "01/10/2026 Deposit 05/10/2026",
                    "Statement date: 31/10/2026",
                ],
                "DMY",
            ),
        ).toBeNull();
    });
});
