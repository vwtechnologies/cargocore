import { dateTime } from "./api";
import { formatCnic } from "./cnic";
import {
    loadPdfMake,
    pdfAmount,
    pdfDate,
    themeColours,
    type Colours,
} from "./statementPdf";

/** Everything printed on a person's ledger statement for one company. */
export type LedgerPdfData = {
    issuer: string;
    generatedBy: string;
    generatedAt: Date;
    person: { name: string; cnic: string | null; employeeTypes: string[] };
    company: { name: string; ntn: string | null };
    /** "All business roles", or the one role the ledger is narrowed to. */
    scope: string;
    roles: string[];
    summary: {
        opening_balance: string;
        total_debit: string;
        total_credit: string;
        closing_balance: string;
    };
    /** The filters the ledger was narrowed by on screen, so the statement says what it covers. */
    filters?: { description: string; from: string | null; to: string | null };
    entries: {
        transaction_date: string;
        entry_type?: "credit" | "debit";
        party_name?: string | null;
        particulars?: string;
        payment_mode_label?: string;
        notes?: string | null;
        description: string;
        reference: string | null;
        business_role_name: string | null;
        debit: string | null;
        credit: string | null;
        balance: string;
    }[];
};

const ink = "#10241a";
const text = "#243a30";
const muted = "#566960";
const line = "#dfe7e2";
const zebra = "#f6f9f7";
const debitColour = "#9a3d3d";
const contentWidth = 523;

/** "Nasir ledger - Zeta Freight 2026-12-02.pdf", without characters file systems reject. */
export function ledgerPdfName(data: LedgerPdfData): string {
    const clean = (value: string) =>
        value
            .replace(/[\\/:*?"<>|]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    const day = data.generatedAt.toISOString().slice(0, 10);
    return `${clean(data.person.name) || "Person"} ledger - ${clean(data.company.name) || "Company"} ${day}.pdf`;
}

function details(rows: [string, string][]) {
    return {
        table: {
            widths: [82, "*"],
            body: rows.map(([label, value]) => [
                {
                    text: label,
                    color: muted,
                    fontSize: 7.5,
                    margin: [0, 1, 0, 0],
                },
                { text: value || "—", color: ink, bold: true },
            ]),
        },
        layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingLeft: () => 0,
            paddingRight: () => 6,
            paddingTop: () => 2.5,
            paddingBottom: () => 2.5,
        },
    };
}

function summaryCell(label: string, value: string, colour = ink) {
    return {
        stack: [
            {
                text: label.toUpperCase(),
                fontSize: 6.5,
                color: muted,
                characterSpacing: 0.4,
            },
            {
                text: value,
                fontSize: 11,
                bold: true,
                color: colour,
                margin: [0, 3, 0, 0],
            },
        ],
    };
}

/** The pdfmake document: letterhead, person and company details, totals, then every ledger row oldest first. */
export function ledgerDocument(
    data: LedgerPdfData,
    colours: Colours = { brand: "#004828", tint: "#e6f3ec" },
) {
    const { person, company, summary, entries } = data;
    const showRole = data.roles.length > 1;
    const first = entries[0]?.transaction_date;
    const last = entries[entries.length - 1]?.transaction_date;
    const from = data.filters?.from ?? null;
    const to = data.filters?.to ?? null;
    const period =
        from || to
            ? `${from ? pdfDate(from) : "Start"} – ${to ? pdfDate(to) : "Today"}`
            : first
              ? `${pdfDate(first)} – ${pdfDate(last)}`
              : "—";
    const headerCell = (value: string, alignment = "left") => ({
        text: value,
        bold: true,
        color: "#ffffff",
        fontSize: 7.5,
        alignment,
    });
    const columns: {
        label: string;
        width: number | string;
        cell: (
            row: LedgerPdfData["entries"][number],
        ) => Record<string, unknown>;
    }[] = [
        {
            label: "Date",
            width: 50,
            cell: (row) => ({
                text: pdfDate(row.transaction_date),
                noWrap: true,
            }),
        },
        {
            label: "Type",
            width: 40,
            cell: (row) => ({
                text: row.entry_type === "debit" ? "Paid" : "Received",
                color: row.entry_type === "debit" ? debitColour : colours.brand,
                bold: true,
            }),
        },
        {
            label: "Particulars",
            width: "*",
            cell: (row) =>
                row.particulars === undefined
                    ? { text: row.description }
                    : {
                          stack: [
                              {
                                  text: row.particulars,
                              },
                              ...(row.notes
                                  ? [
                                        {
                                            text: row.notes,
                                            color: muted,
                                            fontSize: 6.5,
                                        },
                                    ]
                                  : []),
                          ],
                      },
        },
        {
            label: "Mode",
            width: 38,
            cell: (row) => ({
                text: row.payment_mode_label ?? row.reference ?? "",
                color: muted,
            }),
        },
        ...(showRole
            ? [
                  {
                      label: "Role",
                      width: 48,
                      cell: (row: LedgerPdfData["entries"][number]) => ({
                          text: row.business_role_name ?? "",
                      }),
                  },
              ]
            : []),
    ];
    const blank = columns.slice(1).map(() => ({}));
    const openingRow = [
        {
            text: from ? `Balance before ${pdfDate(from)}` : "Opening balance",
            italics: true,
            color: muted,
            colSpan: columns.length,
        },
        ...blank,
        { text: "" },
        { text: "" },
        {
            text: pdfAmount(summary.opening_balance),
            alignment: "right",
            noWrap: true,
            bold: true,
        },
    ];
    const rows = entries.map((row) => [
        ...columns.map((column) => column.cell(row)),
        {
            text: pdfAmount(row.debit),
            alignment: "right",
            color: debitColour,
            noWrap: true,
        },
        {
            text: pdfAmount(row.credit),
            alignment: "right",
            color: colours.brand,
            noWrap: true,
        },
        { text: pdfAmount(row.balance), alignment: "right", noWrap: true },
    ]);
    const totalRow = [
        { text: "Total", bold: true, colSpan: columns.length },
        ...blank,
        {
            text: pdfAmount(summary.total_debit),
            bold: true,
            alignment: "right",
            color: debitColour,
            noWrap: true,
        },
        {
            text: pdfAmount(summary.total_credit),
            bold: true,
            alignment: "right",
            color: colours.brand,
            noWrap: true,
        },
        {
            text: pdfAmount(summary.closing_balance),
            bold: true,
            alignment: "right",
            noWrap: true,
        },
    ];
    const lastRow = entries.length + 2;

    return {
        pageSize: "A4",
        pageMargins: [36, 46, 36, 50],
        info: {
            title: `${person.name} ledger · ${company.name}`,
            author: data.issuer,
            subject: "Ledger statement",
            creator: "CargoCore ERP",
        },
        defaultStyle: {
            font: "Roboto",
            fontSize: 8.5,
            color: text,
            lineHeight: 1.15,
        },
        header: (page: number) =>
            page === 1
                ? null
                : {
                      margin: [36, 20, 36, 0],
                      columns: [
                          {
                              text: data.issuer,
                              bold: true,
                              color: colours.brand,
                          },
                          {
                              text: `${person.name} · ${company.name}`,
                              alignment: "right",
                              color: muted,
                          },
                      ],
                      fontSize: 7.5,
                  },
        footer: (page: number, pages: number) => ({
            margin: [36, 16, 36, 0],
            stack: [
                {
                    canvas: [
                        {
                            type: "line",
                            x1: 0,
                            y1: 0,
                            x2: contentWidth,
                            y2: 0,
                            lineWidth: 0.5,
                            lineColor: line,
                        },
                    ],
                },
                {
                    margin: [0, 6, 0, 0],
                    fontSize: 7,
                    color: muted,
                    columns: [
                        {
                            text: `Generated by ${data.generatedBy} on ${dateTime(data.generatedAt)}`,
                        },
                        {
                            text: `Page ${page} of ${pages}`,
                            alignment: "right",
                            width: "auto",
                        },
                    ],
                },
            ],
        }),
        content: [
            {
                columns: [
                    {
                        stack: [
                            {
                                text: data.issuer,
                                fontSize: 17,
                                bold: true,
                                color: colours.brand,
                            },
                            {
                                text: "Ledger Statement",
                                fontSize: 10,
                                color: muted,
                                margin: [0, 3, 0, 0],
                            },
                        ],
                    },
                    {
                        width: "auto",
                        stack: [
                            {
                                text: "CLOSING BALANCE",
                                fontSize: 6.5,
                                color: muted,
                                characterSpacing: 0.5,
                                alignment: "right",
                            },
                            {
                                text: `PKR ${pdfAmount(summary.closing_balance)}`,
                                fontSize: 13,
                                bold: true,
                                color: ink,
                                alignment: "right",
                                margin: [0, 3, 0, 0],
                            },
                        ],
                    },
                ],
            },
            {
                canvas: [
                    {
                        type: "rect",
                        x: 0,
                        y: 0,
                        w: contentWidth,
                        h: 2.5,
                        color: colours.brand,
                    },
                ],
                margin: [0, 12, 0, 14],
            },
            {
                table: {
                    widths: ["*", "*"],
                    body: [
                        [
                            details([
                                ["Person", person.name],
                                ["CNIC", formatCnic(person.cnic)],
                                [
                                    "Employee Types",
                                    person.employeeTypes.join(", "),
                                ],
                            ]),
                            details([
                                ["Company", company.name],
                                ["NTN", company.ntn ?? ""],
                                ["Business Roles", data.scope],
                                ["Period", period],
                                ...(data.filters?.description
                                    ? ([
                                          ["Filters", data.filters.description],
                                      ] as [string, string][])
                                    : []),
                                ["Entries", String(entries.length)],
                            ]),
                        ],
                    ],
                },
                layout: {
                    hLineWidth: () => 0.75,
                    vLineWidth: (index: number) => (index === 1 ? 0.5 : 0.75),
                    hLineColor: () => line,
                    vLineColor: () => line,
                    paddingLeft: () => 12,
                    paddingRight: () => 12,
                    paddingTop: () => 9,
                    paddingBottom: () => 9,
                },
            },
            {
                margin: [0, 12, 0, 16],
                table: {
                    widths: ["*", "*", "*", "*"],
                    body: [
                        [
                            summaryCell(
                                "Opening Balance",
                                pdfAmount(summary.opening_balance),
                            ),
                            summaryCell(
                                "Total Debit",
                                pdfAmount(summary.total_debit),
                                debitColour,
                            ),
                            summaryCell(
                                "Total Credit",
                                pdfAmount(summary.total_credit),
                                colours.brand,
                            ),
                            summaryCell(
                                "Closing Balance",
                                pdfAmount(summary.closing_balance),
                            ),
                        ],
                    ],
                },
                layout: {
                    fillColor: () => colours.tint,
                    hLineWidth: () => 0,
                    vLineWidth: (
                        index: number,
                        node: { table: { widths: unknown[] } },
                    ) =>
                        index === 0 || index === node.table.widths.length
                            ? 0
                            : 1.5,
                    vLineColor: () => "#ffffff",
                    paddingLeft: () => 12,
                    paddingRight: () => 12,
                    paddingTop: () => 9,
                    paddingBottom: () => 9,
                },
            },
            {
                columns: [
                    { text: "Ledger", fontSize: 11, bold: true, color: ink },
                    {
                        text: "Amounts in PKR · Balance is the opening balance plus money received (credits) less money paid (debits)",
                        alignment: "right",
                        fontSize: 7,
                        color: muted,
                        margin: [0, 3, 0, 0],
                    },
                ],
                margin: [0, 0, 0, 6],
            },
            {
                table: {
                    headerRows: 1,
                    dontBreakRows: true,
                    widths: [
                        ...columns.map((column) => column.width),
                        58,
                        58,
                        64,
                    ],
                    body: [
                        [
                            ...columns.map((column) =>
                                headerCell(column.label),
                            ),
                            headerCell("Debit", "right"),
                            headerCell("Credit", "right"),
                            headerCell("Balance", "right"),
                        ],
                        openingRow,
                        ...rows,
                        totalRow,
                    ],
                },
                layout: {
                    fillColor: (row: number) =>
                        row === 0
                            ? colours.brand
                            : row === lastRow
                              ? colours.tint
                              : row % 2 === 0
                                ? zebra
                                : null,
                    hLineWidth: (index: number) =>
                        index === lastRow ? 0.75 : 0,
                    hLineColor: () => colours.brand,
                    vLineWidth: () => 0,
                    paddingLeft: () => 5,
                    paddingRight: () => 5,
                    paddingTop: () => 4,
                    paddingBottom: () => 4,
                },
            },
            {
                text: `End of ledger · ${entries.length} entr${entries.length === 1 ? "y" : "ies"}`,
                alignment: "center",
                fontSize: 7.5,
                color: muted,
                margin: [0, 18, 0, 0],
            },
        ],
    };
}

/** Builds the ledger PDF in the browser, in the system's theme colours, and downloads it. */
export async function downloadLedgerPdf(data: LedgerPdfData): Promise<void> {
    const pdfMake = await loadPdfMake();
    await pdfMake
        .createPdf(ledgerDocument(data, themeColours()))
        .download(ledgerPdfName(data));
}
