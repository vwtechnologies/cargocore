import { describe, expect, it } from "vitest";
import {
    pdfAmount,
    pdfDate,
    statementDocument,
    statementPdfName,
    type StatementPdfData,
} from "../../resources/js/lib/statementPdf";

const data: StatementPdfData = {
    company: "United Trade Express",
    generatedBy: "Ahmed Raza",
    generatedAt: new Date("2026-11-30T10:00:00Z"),
    account: {
        title: "ABCD / Main",
        number: "0123",
        iban: null,
        bank: "National Bank",
        branch: null,
    },
    statement: {
        period_from: "2026-10-01",
        period_to: "2026-10-31",
        categories: "Our Account",
        original_name: "october.csv",
        imported_by_name: "Ahmed Raza",
        created_at: "2026-11-01T09:00:00Z",
        opening_balance: "0.00",
        closing_balance: "3799.50",
        total_debit: "1200.50",
        total_credit: "5000.00",
        line_count: 2,
        notes: "Checked",
    },
    lines: [
        {
            line_number: 1,
            transaction_date: "2026-10-01",
            value_date: null,
            description: "Opening deposit",
            reference: null,
            debit: null,
            credit: "5000.00",
            balance: "5000.00",
        },
        {
            line_number: 2,
            transaction_date: "2026-10-05",
            value_date: "2026-10-06",
            description: "Cheque 1001",
            reference: "1001",
            debit: "1200.50",
            credit: null,
            balance: "3799.50",
        },
    ],
};

describe("formatted statement PDF", () => {
    it("formats amounts, dates and the file name", () => {
        expect(pdfAmount("1234567.5")).toBe("1,234,567.50");
        expect(pdfAmount("-20")).toBe("(20.00)");
        expect(pdfAmount(null)).toBe("");
        expect(pdfDate("2026-10-05")).toBe("05 Oct 2026");
        expect(pdfDate(null)).toBe("—");
        expect(statementPdfName(data)).toBe(
            "ABCD Main statement 2026-10-01 to 2026-10-31.pdf",
        );
    });

    it("lays out a heading row, every transaction and a totals row", () => {
        const document = statementDocument(data);
        const table = document.content.find(
            (block) =>
                "table" in block &&
                (block.table as { headerRows?: number }).headerRows === 1,
        ) as { table: { body: { text?: string }[][] } };
        const body = table.table.body;
        expect(body).toHaveLength(4);
        expect(body[0].map((cell) => cell.text)).toEqual([
            "Date",
            "Value Date",
            "Description",
            "Reference",
            "Debit",
            "Credit",
            "Balance",
        ]);
        expect(body[2].map((cell) => cell.text)).toEqual([
            "05 Oct 2026",
            "06 Oct 2026",
            "Cheque 1001",
            "1001",
            "1,200.50",
            "",
            "3,799.50",
        ]);
        expect(body[3][0].text).toBe("Total");
        expect(body[3][4].text).toBe("1,200.50");
        expect(document.footer(2, 3).stack[1].columns[1].text).toBe(
            "Page 2 of 3",
        );
        expect(document.header(1)).toBeNull();
    });

    it("leaves out value date and reference columns no transaction uses", () => {
        const document = statementDocument({
            ...data,
            lines: data.lines.map((line) => ({
                ...line,
                value_date: null,
                reference: null,
            })),
        });
        const table = document.content.find(
            (block) =>
                "table" in block &&
                (block.table as { headerRows?: number }).headerRows === 1,
        ) as {
            table: {
                widths: unknown[];
                body: { text?: string; colSpan?: number }[][];
            };
        };
        expect(table.table.body[0].map((cell) => cell.text)).toEqual([
            "Date",
            "Description",
            "Debit",
            "Credit",
            "Balance",
        ]);
        expect(table.table.widths).toHaveLength(5);
        expect(table.table.body[3]).toHaveLength(5);
        expect(table.table.body[3][0].colSpan).toBe(2);
        expect(table.table.body[3][2].text).toBe("1,200.50");
    });
});
