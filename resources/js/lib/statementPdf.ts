/** Everything printed on a formatted bank statement PDF. */
export type StatementPdfData = {
    company: string;
    generatedBy: string;
    generatedAt: Date;
    account: {
        title: string;
        number: string | null;
        iban: string | null;
        bank: string | null;
        branch: string | null;
    };
    statement: {
        period_from: string;
        period_to: string;
        categories: string;
        original_name: string;
        imported_by_name: string | null;
        created_at: string;
        opening_balance: string | null;
        closing_balance: string | null;
        total_debit: string;
        total_credit: string;
        line_count: number;
        notes: string | null;
    };
    lines: {
        line_number: number;
        transaction_date: string;
        value_date: string | null;
        description: string;
        reference: string | null;
        debit: string | null;
        credit: string | null;
        balance: string | null;
    }[];
};

type Colours = { brand: string; tint: string };

const ink = "#10241a";
const text = "#243a30";
const muted = "#566960";
const line = "#dfe7e2";
const zebra = "#f6f9f7";
const debitColour = "#9a3d3d";
const contentWidth = 523;

/** "2026-10-05" → "05 Oct 2026"; empty → "—". */
export function pdfDate(value: string | null | undefined): string {
    if (!value) {
        return "—";
    }
    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

/** "1234567.5" → "1,234,567.50"; "-20" → "(20.00)"; empty → "". */
export function pdfAmount(value: string | null | undefined): string {
    if (value === null || value === undefined || value === "") {
        return "";
    }
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
    if (!match) {
        return String(value);
    }
    const formatted = `${match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(match[3] ?? "").padEnd(2, "0")}`;
    return match[1] ? `(${formatted})` : formatted;
}

function dateTimeText(value: Date | string): string {
    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(typeof value === "string" ? new Date(value) : value);
}

/** A safe download name such as "ABCD statement 2026-10-01 to 2026-10-31.pdf". */
export function statementPdfName(data: StatementPdfData): string {
    const title = data.account.title
        .replace(/[\\/:*?"<>|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return `${title || "Bank"} statement ${data.statement.period_from.slice(0, 10)} to ${data.statement.period_to.slice(0, 10)}.pdf`;
}

function details(rows: [string, string][]) {
    return {
        table: {
            widths: [78, "*"],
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

type StatementLine = StatementPdfData["lines"][number];

/** The pdfmake document for one statement: letterhead, account details, balance summary, transactions and totals. */
export function statementDocument(
    data: StatementPdfData,
    colours: Colours = { brand: "#004828", tint: "#e6f3ec" },
) {
    const { account, statement, lines, company } = data;
    const period = `${pdfDate(statement.period_from)} – ${pdfDate(statement.period_to)}`;
    const headerCell = (value: string, alignment = "left") => ({
        text: value,
        bold: true,
        color: "#ffffff",
        fontSize: 7.5,
        alignment,
    });
    const hasValueDate = lines.some((row) => row.value_date);
    const hasReference = lines.some((row) => row.reference);
    const leading: {
        label: string;
        width: number | string;
        cell: (row: StatementLine) => Record<string, unknown>;
    }[] = [
        {
            label: "Date",
            width: 50,
            cell: (row) => ({
                text: pdfDate(row.transaction_date),
                noWrap: true,
            }),
        },
        ...(hasValueDate
            ? [
                  {
                      label: "Value Date",
                      width: 50,
                      cell: (row: StatementLine) => ({
                          text: row.value_date ? pdfDate(row.value_date) : "",
                          noWrap: true,
                          color: muted,
                      }),
                  },
              ]
            : []),
        {
            label: "Description",
            width: "*",
            cell: (row) => ({ text: row.description }),
        },
        ...(hasReference
            ? [
                  {
                      label: "Reference",
                      width: 58,
                      cell: (row: StatementLine) => ({
                          text: row.reference ?? "",
                          color: muted,
                      }),
                  },
              ]
            : []),
    ];
    const transactionRows = lines.map((row) => [
        ...leading.map((column) => column.cell(row)),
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
        { text: "Total", bold: true, colSpan: leading.length },
        ...leading.slice(1).map(() => ({})),
        {
            text: pdfAmount(statement.total_debit),
            bold: true,
            alignment: "right",
            color: debitColour,
            noWrap: true,
        },
        {
            text: pdfAmount(statement.total_credit),
            bold: true,
            alignment: "right",
            color: colours.brand,
            noWrap: true,
        },
        {
            text: pdfAmount(statement.closing_balance),
            bold: true,
            alignment: "right",
            noWrap: true,
        },
    ];

    return {
        pageSize: "A4",
        pageMargins: [36, 46, 36, 50],
        info: {
            title: `${account.title} bank statement ${period}`,
            author: company,
            subject: "Bank statement",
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
                          { text: company, bold: true, color: colours.brand },
                          {
                              text: `${account.title} · ${period}`,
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
                            text: `Generated by ${data.generatedBy} on ${dateTimeText(data.generatedAt)} · Source file: ${statement.original_name}`,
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
                                text: company,
                                fontSize: 17,
                                bold: true,
                                color: colours.brand,
                            },
                            {
                                text: "Bank Account Statement",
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
                                text: "STATEMENT PERIOD",
                                fontSize: 6.5,
                                color: muted,
                                characterSpacing: 0.5,
                                alignment: "right",
                            },
                            {
                                text: period,
                                fontSize: 11,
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
                                ["Account Title", account.title],
                                ["Account Number", account.number ?? ""],
                                ["IBAN", account.iban ?? ""],
                                ["Bank", account.bank ?? ""],
                                ["Branch", account.branch ?? ""],
                            ]),
                            details([
                                ["Statement Period", period],
                                ["Categories", statement.categories],
                                ["Transactions", String(statement.line_count)],
                                [
                                    "Imported By",
                                    statement.imported_by_name ?? "",
                                ],
                                [
                                    "Imported On",
                                    dateTimeText(statement.created_at),
                                ],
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
                                pdfAmount(statement.opening_balance) || "—",
                            ),
                            summaryCell(
                                "Total Debits",
                                pdfAmount(statement.total_debit),
                                debitColour,
                            ),
                            summaryCell(
                                "Total Credits",
                                pdfAmount(statement.total_credit),
                                colours.brand,
                            ),
                            summaryCell(
                                "Closing Balance",
                                pdfAmount(statement.closing_balance) || "—",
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
                    {
                        text: "Transactions",
                        fontSize: 11,
                        bold: true,
                        color: ink,
                    },
                    {
                        text: "Amounts in PKR · Withdrawals in Debit, deposits in Credit",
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
                        ...leading.map((column) => column.width),
                        62,
                        62,
                        66,
                    ],
                    body: [
                        [
                            ...leading.map((column) =>
                                headerCell(column.label),
                            ),
                            headerCell("Debit", "right"),
                            headerCell("Credit", "right"),
                            headerCell("Balance", "right"),
                        ],
                        ...transactionRows,
                        totalRow,
                    ],
                },
                layout: {
                    fillColor: (row: number) =>
                        row === 0
                            ? colours.brand
                            : row === lines.length + 1
                              ? colours.tint
                              : row % 2 === 0
                                ? zebra
                                : null,
                    hLineWidth: (index: number) =>
                        index === lines.length + 1 ? 0.75 : 0,
                    hLineColor: () => colours.brand,
                    vLineWidth: () => 0,
                    paddingLeft: () => 5,
                    paddingRight: () => 5,
                    paddingTop: () => 4,
                    paddingBottom: () => 4,
                },
            },
            ...(statement.notes
                ? [
                      {
                          margin: [0, 14, 0, 0],
                          stack: [
                              {
                                  text: "Notes",
                                  bold: true,
                                  color: ink,
                                  margin: [0, 0, 0, 3],
                              },
                              { text: statement.notes, color: text },
                          ],
                      },
                  ]
                : []),
            {
                text: `End of statement · ${lines.length} transaction${lines.length === 1 ? "" : "s"}`,
                alignment: "center",
                fontSize: 7.5,
                color: muted,
                margin: [0, 18, 0, 0],
            },
        ],
    };
}

/** The live brand colours from the appearance settings, so the PDF matches the system theme. */
function themeColours(): Colours {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => {
        const value = style.getPropertyValue(name).trim();
        return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    };
    return {
        brand: read("--brand", "#004828"),
        tint: read("--brand-tint", "#e6f3ec"),
    };
}

/** Builds the statement PDF in the browser and downloads it. pdfmake loads only when first needed. */
export async function downloadStatementPdf(
    data: StatementPdfData,
): Promise<void> {
    const [{ default: pdfMake }, { default: vfs }] = await Promise.all([
        import("pdfmake/build/pdfmake"),
        import("pdfmake/build/vfs_fonts"),
    ]);
    pdfMake.addVirtualFileSystem(vfs);
    await pdfMake
        .createPdf(statementDocument(data, themeColours()))
        .download(statementPdfName(data));
}
