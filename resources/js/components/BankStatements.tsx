import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useSearchParams } from "react-router-dom";
import { api, dateTime, display, money } from "../lib/api";
import {
    autoMap,
    buildLines,
    detectDateFormat,
    detectHeaderRow,
    downloadText,
    emptyMapping,
    exampleCsv,
    parseCsv,
    statementFields,
    statedPeriod,
    suggestPeriod,
    sumAmounts,
    type ColumnMapping,
    type DateFormat,
    type StatementField,
} from "../lib/bankStatements";
import { useSession } from "../lib/session";
import { ApiError, type RecordData } from "../lib/types";
import {
    accountCategoryKeys,
    bankAccountCategories,
    CategoryBadges,
    CategoryFilter,
} from "./BankAccountSummary";
import { Confirm, ErrorState, Modal, Spinner } from "./ui";
import { ReferenceSelect } from "./ReferenceSelect";
import { AccountBalancePanel, balanceQueryKey } from "./AccountBalance";
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Check,
    Download,
    Eye,
    FileText,
    Landmark,
    Trash2,
    Upload,
} from "./icons";

type Statement = {
    id: number;
    period_from: string;
    period_to: string;
    category: string | null;
    original_name: string;
    mime_type: string;
    size: number;
    line_count: number;
    total_debit: string;
    total_credit: string;
    opening_balance: string | null;
    closing_balance: string | null;
    notes: string | null;
    version: number;
    created_at: string;
    imported_by_name: string | null;
    person_id: number | null;
    person_classification_id: number | null;
    person_name: string | null;
    business_role_name: string | null;
};

/** A business role of a person: one company and one role, such as "Al Noor Traders · Supplier". */
type BusinessRoleOption = {
    id: number;
    company_id: number;
    company_name: string | null;
    business_type_id: number;
    business_type_name: string | null;
    name: string;
};

type ImportOptions = {
    person: { id: number; name: string; display_name: string };
    accounts: RecordData[];
    roles: BusinessRoleOption[];
};

type StatementLineRow = {
    id: number;
    line_number: number;
    transaction_date: string;
    value_date: string | null;
    description: string;
    reference: string | null;
    debit: string | null;
    credit: string | null;
    balance: string | null;
};

const statementUrl = (accountId: unknown, statementId?: number) =>
    `/api/v1/bank-accounts/${String(accountId)}/statements${statementId ? `/${statementId}` : ""}`;

export function shortDate(value: string | null | undefined): string {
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

/** "15 days" for a statement period, both ends included. */
function periodDays(statement: Statement): string {
    const days =
        Math.round(
            (Date.parse(`${statement.period_to.slice(0, 10)}T00:00:00Z`) -
                Date.parse(`${statement.period_from.slice(0, 10)}T00:00:00Z`)) /
                86_400_000,
        ) + 1;
    return days === 1 ? "1 day" : `${days} days`;
}

/** The label of an account category key, such as "Cheque" for `is_cheque`. */
export function categoryLabel(key: string | null | undefined): string {
    return (
        bankAccountCategories.find(([item]) => item === key)?.[1] ??
        "No category"
    );
}

function fileSize(bytes: number): string {
    return bytes >= 1048576
        ? `${(bytes / 1048576).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Readable file type for the chosen statement file. */
function fileKind(file: File): string {
    return file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
        ? "PDF document"
        : "CSV file";
}

function downloadExample() {
    downloadText("bank-statement-example.csv", exampleCsv);
}

/**
 * Imported statements for one bank account, with import, view, download and delete.
 * With downloadOnRowClick, clicking anywhere on a statement row downloads its original file.
 * With showBalance off, the page shows the account's balance itself and this card lists only statements.
 */
export function BankStatementsSection({
    account,
    downloadOnRowClick = false,
    showBalance = true,
}: {
    account: RecordData;
    downloadOnRowClick?: boolean;
    showBalance?: boolean;
}) {
    const { session } = useSession();
    const can = (action: string) =>
        session.permissions.includes(`bank-statements.${action}`);
    const cache = useQueryClient();
    const [importing, setImporting] = useState(false);
    const [viewing, setViewing] = useState<Statement | null>(null);
    const [deleting, setDeleting] = useState<Statement | null>(null);
    const refresh = () => {
        void cache.invalidateQueries({
            queryKey: ["bank-statements", account.id],
        });
        void cache.invalidateQueries({
            queryKey: ["bank-statements-accounts"],
        });
        void cache.invalidateQueries({
            queryKey: balanceQueryKey(account.id),
        });
    };
    const download = useStatementPdf(account);
    const statements = useQuery({
        queryKey: ["bank-statements", account.id],
        queryFn: () => api<{ data: Statement[] }>(statementUrl(account.id)),
    });
    const remove = useMutation({
        mutationFn: (statement: Statement) =>
            api(statementUrl(account.id, statement.id), {
                method: "DELETE",
                body: JSON.stringify({ version: statement.version }),
            }),
        onSuccess: () => {
            setDeleting(null);
            refresh();
            toast.success("Bank statement deleted");
        },
        onError: (error) => toast.error(error.message),
    });
    const [searchParams, setSearchParams] = useSearchParams();
    const category = bankAccountCategories.some(
        ([key]) => key === searchParams.get("category"),
    )
        ? (searchParams.get("category") as string)
        : "";
    /** Kept in the URL, so the overview can open an account already filtered to a category. */
    const setCategory = (next: string) =>
        setSearchParams(
            (current) => {
                const params = new URLSearchParams(current);
                if (next) {
                    params.set("category", next);
                } else {
                    params.delete("category");
                }
                return params;
            },
            { replace: true },
        );
    const all = statements.data?.data ?? [];
    const rows = category
        ? all.filter((statement) => statement.category === category)
        : all;
    const categoryCounts = [
        ...new Set(all.map((statement) => statement.category)),
    ].map((key) => ({
        key,
        count: all.filter((statement) => statement.category === key).length,
    }));
    const cents = (values: string[]) =>
        values.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0);
    const shownDebit = cents(rows.map((statement) => statement.total_debit));
    const shownCredit = cents(rows.map((statement) => statement.total_credit));
    return (
        <section
            className="company-card bank-statements-card"
            aria-label="Bank statements"
        >
            <div className="company-card-header">
                <div className="company-card-header-left">
                    <h2 className="company-card-title">Bank Statements</h2>
                    <span className="company-sub-count-badge">
                        {all.length}
                    </span>
                </div>
                <div className="company-card-actions">
                    <button
                        type="button"
                        className="btn secondary small"
                        onClick={downloadExample}
                    >
                        <Download size={14} aria-hidden="true" /> Example CSV
                    </button>
                    {can("create") && (
                        <button
                            type="button"
                            className="btn primary small"
                            onClick={() => setImporting(true)}
                        >
                            <Upload size={14} aria-hidden="true" /> Import
                            Statement
                        </button>
                    )}
                </div>
            </div>
            <div className="company-card-body">
                {showBalance && <AccountBalancePanel account={account} />}
                {statements.error ? (
                    <ErrorState
                        error={statements.error}
                        retry={() => void statements.refetch()}
                    />
                ) : statements.isPending ? (
                    <p className="muted">Loading statements…</p>
                ) : !all.length ? (
                    <p className="muted bank-statements-empty">
                        No statements imported for this account yet.
                        {can("create") &&
                            " Use Import Statement to add a CSV or PDF statement."}
                    </p>
                ) : (
                    <>
                        {categoryCounts.some((item) => item.key) && (
                            <div className="statement-category-bar">
                                <CategoryFilter
                                    counts={categoryCounts}
                                    value={category}
                                    onChange={setCategory}
                                    noun={["statement", "statements"]}
                                />
                                <span className="statement-category-totals">
                                    {category
                                        ? categoryLabel(category)
                                        : "All categories"}
                                    {" · "}
                                    <span className="amount-debit">
                                        Debits{" "}
                                        {money((shownDebit / 100).toFixed(2))}
                                    </span>
                                    {" · "}
                                    <span className="amount-credit">
                                        Credits{" "}
                                        {money((shownCredit / 100).toFixed(2))}
                                    </span>
                                </span>
                            </div>
                        )}
                        <div
                            className={`table-scroll bank-statements-table${downloadOnRowClick ? " rows-download" : ""}`}
                        >
                            <table>
                                <thead>
                                    <tr>
                                        <th>Period</th>
                                        <th>Business Role / Category</th>
                                        <th>File</th>
                                        <th className="numeric">Rows</th>
                                        <th className="numeric">Debits</th>
                                        <th className="numeric">Credits</th>
                                        <th className="numeric">
                                            Closing Balance
                                        </th>
                                        <th>Imported</th>
                                        <th aria-label="Actions" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((statement) => (
                                        <tr
                                            key={statement.id}
                                            title={
                                                downloadOnRowClick
                                                    ? "Download statement PDF"
                                                    : undefined
                                            }
                                            onClick={
                                                downloadOnRowClick
                                                    ? () =>
                                                          void download(
                                                              statement,
                                                          )
                                                    : undefined
                                            }
                                        >
                                            <td data-label="Period">
                                                <span className="statement-period">
                                                    {shortDate(
                                                        statement.period_from,
                                                    )}{" "}
                                                    –{" "}
                                                    {shortDate(
                                                        statement.period_to,
                                                    )}
                                                </span>
                                                <small className="muted block">
                                                    {periodDays(statement)}
                                                </small>
                                            </td>
                                            <td data-label="Business Role / Category">
                                                <span className="statement-role">
                                                    {statement.business_role_name ??
                                                        "No business role"}
                                                </span>
                                                <CategoryBadges
                                                    keys={
                                                        statement.category
                                                            ? [
                                                                  statement.category,
                                                              ]
                                                            : []
                                                    }
                                                    empty="No category"
                                                />
                                            </td>
                                            <td data-label="File">
                                                <span className="statement-file">
                                                    <FileText
                                                        size={14}
                                                        aria-hidden="true"
                                                    />
                                                    <span>
                                                        {
                                                            statement.original_name
                                                        }
                                                        <small>
                                                            {statement.mime_type ===
                                                            "application/pdf"
                                                                ? "PDF"
                                                                : "CSV"}{" "}
                                                            ·{" "}
                                                            {fileSize(
                                                                statement.size,
                                                            )}
                                                        </small>
                                                    </span>
                                                </span>
                                            </td>
                                            <td
                                                data-label="Rows"
                                                className="numeric"
                                            >
                                                {statement.line_count}
                                            </td>
                                            <td
                                                data-label="Debits"
                                                className="numeric nowrap amount-debit"
                                            >
                                                {money(statement.total_debit)}
                                            </td>
                                            <td
                                                data-label="Credits"
                                                className="numeric nowrap amount-credit"
                                            >
                                                {money(statement.total_credit)}
                                            </td>
                                            <td
                                                data-label="Closing Balance"
                                                className="numeric nowrap"
                                            >
                                                <strong>
                                                    {money(
                                                        statement.closing_balance,
                                                    )}
                                                </strong>
                                            </td>
                                            <td data-label="Imported">
                                                {display(
                                                    statement.imported_by_name,
                                                )}
                                                <small className="muted block">
                                                    {dateTime(
                                                        statement.created_at,
                                                    )}
                                                </small>
                                            </td>
                                            <td className="statement-actions-cell">
                                                <div
                                                    className="statement-actions"
                                                    onClick={(event) =>
                                                        event.stopPropagation()
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        className="btn subtle small"
                                                        title="View transactions"
                                                        aria-label={`View transactions for ${statement.original_name}`}
                                                        onClick={() =>
                                                            setViewing(
                                                                statement,
                                                            )
                                                        }
                                                    >
                                                        <Eye size={14} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn subtle small"
                                                        title="Download statement PDF"
                                                        aria-label={`Download statement PDF for ${statement.original_name}`}
                                                        onClick={() =>
                                                            void download(
                                                                statement,
                                                            )
                                                        }
                                                    >
                                                        <Download size={14} />
                                                    </button>
                                                    <a
                                                        className="btn subtle small"
                                                        title="Download original uploaded file"
                                                        aria-label={`Download original file ${statement.original_name}`}
                                                        href={`${statementUrl(account.id, statement.id)}/download`}
                                                    >
                                                        <FileText size={14} />
                                                    </a>
                                                    {can("delete") && (
                                                        <button
                                                            type="button"
                                                            className="btn subtle small danger-text"
                                                            title="Delete statement"
                                                            aria-label={`Delete ${statement.original_name}`}
                                                            onClick={() =>
                                                                setDeleting(
                                                                    statement,
                                                                )
                                                            }
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>
            {importing && (
                <ImportStatementModal
                    account={account}
                    onClose={() => setImporting(false)}
                    onImported={() => {
                        setImporting(false);
                        refresh();
                    }}
                />
            )}
            {viewing && (
                <StatementLinesModal
                    account={account}
                    statement={viewing}
                    onClose={() => setViewing(null)}
                />
            )}
            <Confirm
                open={!!deleting}
                title="Delete Bank Statement?"
                description={`Delete the statement ${deleting?.original_name ?? ""} for ${shortDate(deleting?.period_from)} – ${shortDate(deleting?.period_to)}? Its imported transactions are removed from this account.`}
                busy={remove.isPending}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && remove.mutate(deleting)}
            />
        </section>
    );
}

type StatementDetail = Statement & { lines: StatementLineRow[] };

const statementDetailQuery = (accountId: unknown, statementId: number) => ({
    queryKey: ["bank-statement", statementId],
    queryFn: () =>
        api<{ data: StatementDetail }>(statementUrl(accountId, statementId)),
});

/** Returns a function that builds and downloads the formatted PDF for a statement of this account. */
function useStatementPdf(account: RecordData) {
    const { session, company } = useSession();
    const cache = useQueryClient();
    const companyName =
        [...session.portal_companies, ...session.companies].find(
            (item) => String(item.id) === company,
        )?.name ??
        session.companies[0]?.name ??
        "CargoCore ERP";
    return async (statement: Statement) => {
        const toastId = toast.loading("Preparing statement PDF…");
        try {
            const [detail, { downloadStatementPdf }] = await Promise.all([
                cache.fetchQuery(
                    statementDetailQuery(account.id, statement.id),
                ),
                import("../lib/statementPdf"),
            ]);
            await downloadStatementPdf({
                company: companyName,
                generatedBy: session.user.name,
                generatedAt: new Date(),
                account: {
                    title: display(account.account_title),
                    number: (account.account_number as string | null) ?? null,
                    iban: (account.iban as string | null) ?? null,
                    bank: (account.bank_name as string | null) ?? null,
                    branch: (account.branch_name as string | null) ?? null,
                },
                statement: {
                    ...detail.data,
                    categories: detail.data.category
                        ? categoryLabel(detail.data.category)
                        : "—",
                },
                lines: detail.data.lines,
            });
            toast.success("Statement PDF downloaded", { id: toastId });
        } catch (error) {
            toast.error(
                `The PDF could not be created: ${error instanceof Error ? error.message : String(error)}`,
                { id: toastId },
            );
        }
    };
}

function StatementLinesModal({
    account,
    statement,
    onClose,
}: {
    account: RecordData;
    statement: Statement;
    onClose: () => void;
}) {
    const detail = useQuery(statementDetailQuery(account.id, statement.id));
    const downloadPdf = useStatementPdf(account);
    const data = detail.data?.data;
    return (
        <Modal
            open
            wide
            onClose={onClose}
            title={`Statement ${shortDate(statement.period_from)} – ${shortDate(statement.period_to)}`}
            description={`${display(account.account_title)} · ${statement.original_name}`}
        >
            <div className="statement-modal-body">
                <dl className="statement-totals">
                    <div>
                        <dt>Opening Balance</dt>
                        <dd>{money(statement.opening_balance)}</dd>
                    </div>
                    <div>
                        <dt>Total Debits</dt>
                        <dd>{money(statement.total_debit)}</dd>
                    </div>
                    <div>
                        <dt>Total Credits</dt>
                        <dd>{money(statement.total_credit)}</dd>
                    </div>
                    <div>
                        <dt>Closing Balance</dt>
                        <dd>{money(statement.closing_balance)}</dd>
                    </div>
                    <div>
                        <dt>Category</dt>
                        <dd>
                            <CategoryBadges
                                keys={
                                    statement.category
                                        ? [statement.category]
                                        : []
                                }
                                empty="No category"
                            />
                        </dd>
                    </div>
                    <div>
                        <dt>Transactions</dt>
                        <dd>{statement.line_count}</dd>
                    </div>
                </dl>
                {statement.notes && (
                    <p className="statement-notes">{statement.notes}</p>
                )}
                {detail.error ? (
                    <ErrorState error={detail.error} />
                ) : !data ? (
                    <p className="muted">
                        <Spinner /> Loading transactions…
                    </p>
                ) : (
                    <TransactionTable lines={data.lines} />
                )}
            </div>
            <div className="modal-actions">
                <a
                    className="btn secondary"
                    href={`${statementUrl(account.id, statement.id)}/download`}
                >
                    <FileText size={15} aria-hidden="true" /> Original{" "}
                    {statement.mime_type === "application/pdf" ? "PDF" : "CSV"}
                </a>
                <button
                    type="button"
                    className="btn secondary"
                    onClick={() => void downloadPdf(statement)}
                >
                    <Download size={15} aria-hidden="true" /> Statement PDF
                </button>
                <button type="button" className="btn primary" onClick={onClose}>
                    Close
                </button>
            </div>
        </Modal>
    );
}

function TransactionTable({
    lines,
    limit,
}: {
    lines: {
        line_number?: number;
        sourceRow?: number;
        transaction_date: string;
        value_date: string | null;
        description: string;
        reference: string | null;
        debit: string | null;
        credit: string | null;
        balance: string | null;
    }[];
    limit?: number;
}) {
    const shown = limit ? lines.slice(0, limit) : lines;
    return (
        <div className="table-scroll statement-lines">
            <table>
                <thead>
                    <tr>
                        <th className="numeric">#</th>
                        <th>Date</th>
                        <th>Value Date</th>
                        <th>Description</th>
                        <th>Reference</th>
                        <th className="numeric">Debit</th>
                        <th className="numeric">Credit</th>
                        <th className="numeric">Balance</th>
                    </tr>
                </thead>
                <tbody>
                    {shown.map((line, index) => (
                        <tr key={line.line_number ?? line.sourceRow ?? index}>
                            <td className="numeric muted">
                                {line.line_number ?? line.sourceRow}
                            </td>
                            <td className="nowrap">
                                {shortDate(line.transaction_date)}
                            </td>
                            <td className="nowrap">
                                {shortDate(line.value_date)}
                            </td>
                            <td>{line.description}</td>
                            <td className="code-value">
                                {display(line.reference)}
                            </td>
                            <td className="numeric nowrap">
                                {line.debit ? money(line.debit) : ""}
                            </td>
                            <td className="numeric nowrap">
                                {line.credit ? money(line.credit) : ""}
                            </td>
                            <td className="numeric nowrap">
                                {money(line.balance)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {limit && lines.length > limit && (
                <p className="muted statement-more">
                    Showing the first {limit} of {lines.length} transactions.
                </p>
            )}
        </div>
    );
}

/**
 * Imports one statement. The user first chooses the person, then one of that person's bank accounts,
 * then the person's business role the statement is for, so ledgers can be kept per person and role.
 * Opened from a bank account, the person and account come from that account and only the role is chosen.
 */
/** A person and company fixed in advance, as when importing from that person's ledger in the company. */
export type StatementOwner = {
    personId: number;
    personName: string;
    companyId: number;
    companyName: string;
    roleId?: number | null;
};

export function ImportStatementModal({
    account: fixedAccount,
    owner,
    onClose,
    onImported,
}: {
    account?: RecordData;
    owner?: StatementOwner;
    onClose: () => void;
    onImported: (accountId: number) => void;
}) {
    const cache = useQueryClient();
    const [personId, setPersonId] = useState<number | null>(
        owner
            ? owner.personId
            : fixedAccount?.person_id
              ? Number(fixedAccount.person_id)
              : null,
    );
    const [accountId, setAccountId] = useState<number | null>(
        fixedAccount ? Number(fixedAccount.id) : null,
    );
    const [roleId, setRoleId] = useState<number | null>(owner?.roleId ?? null);
    const options = useQuery({
        queryKey: ["bank-statement-import-options", personId],
        queryFn: () =>
            api<{ data: ImportOptions }>(
                `/api/v1/bank-statements/people/${personId}/import-options`,
            ),
        enabled: personId !== null,
    });
    const personAccounts = options.data?.data.accounts ?? [];
    const roles = useMemo(
        () =>
            (options.data?.data.roles ?? []).filter(
                (role) => !owner || role.company_id === owner.companyId,
            ),
        [options.data, owner],
    );
    const account =
        fixedAccount ??
        personAccounts.find((item) => Number(item.id) === accountId) ??
        null;
    const existingQuery = useQuery({
        queryKey: ["bank-statements", accountId],
        queryFn: () => api<{ data: Statement[] }>(statementUrl(accountId)),
        enabled: accountId !== null,
    });
    const existing = useMemo(
        () => existingQuery.data?.data ?? [],
        [existingQuery.data],
    );
    const accountCategories = bankAccountCategories.filter(
        ([key]) => account?.[key] === true,
    );
    useEffect(() => {
        if (!options.data) {
            return;
        }
        if (
            !fixedAccount &&
            accountId === null &&
            options.data.data.accounts.length === 1
        ) {
            setAccountId(Number(options.data.data.accounts[0].id));
        }
        if (roleId === null && roles.length === 1) {
            setRoleId(roles[0].id);
        }
    }, [options.data, roles, fixedAccount, accountId, roleId]);
    useEffect(() => {
        const available = bankAccountCategories.filter(
            ([key]) => account?.[key] === true,
        );
        setCategory(available.length === 1 ? available[0][0] : "");
    }, [account]);

    function choosePerson(value: unknown) {
        setPersonId(value ? Number(value) : null);
        setAccountId(null);
        setRoleId(null);
    }

    const [step, setStep] = useState<"details" | "mapping">("details");
    const [file, setFile] = useState<File | null>(null);
    const [reading, setReading] = useState(false);
    const [readError, setReadError] = useState("");
    const [dragging, setDragging] = useState(false);
    const [rows, setRows] = useState<string[][]>([]);
    const [headerRow, setHeaderRow] = useState(0);
    const [mapping, setMapping] = useState<ColumnMapping>(emptyMapping);
    const [dateFormat, setDateFormat] = useState<DateFormat>("DMY");
    const [periodFrom, setPeriodFrom] = useState("");
    const [periodTo, setPeriodTo] = useState("");
    const [periodSource, setPeriodSource] = useState<
        "stated" | "transactions" | null
    >(null);
    const [category, setCategory] = useState("");
    const [notes, setNotes] = useState("");
    const [skipProblems, setSkipProblems] = useState(false);
    const [errors, setErrors] = useState<string[]>([]);
    const headers = rows[headerRow] ?? [];
    const dataRows = useMemo(
        () => rows.slice(headerRow + 1),
        [rows, headerRow],
    );
    const columnCount = Math.max(0, ...rows.map((row) => row.length));
    const built = useMemo(
        () =>
            buildLines(
                dataRows,
                mapping,
                dateFormat,
                { from: periodFrom, to: periodTo },
                headerRow + 2,
            ),
        [dataRows, mapping, dateFormat, periodFrom, periodTo, headerRow],
    );
    const overlapping = existing.filter(
        (statement) =>
            periodFrom &&
            periodTo &&
            statement.period_from.slice(0, 10) <= periodTo &&
            statement.period_to.slice(0, 10) >= periodFrom,
    );

    /** Reads the file's rows and takes the period from the file: its stated period, else its first and last transactions. */
    function applyRows(next: string[][], text: string[]) {
        const header = detectHeaderRow(next);
        const nextMapping = autoMap(
            next[header] ?? [],
            next.slice(header + 1, header + 40),
        );
        const format = detectDateFormat(
            nextMapping.transaction_date === null
                ? []
                : next
                      .slice(header + 1)
                      .map((row) => row[nextMapping.transaction_date!] ?? ""),
        );
        setRows(next);
        setHeaderRow(header);
        setMapping(nextMapping);
        setDateFormat(format);
        const headingLine = text.indexOf((next[header] ?? []).join(" "));
        const stated = statedPeriod(
            headingLine === -1 ? text : text.slice(0, headingLine),
            format,
        );
        const suggested =
            stated ??
            suggestPeriod(next.slice(header + 1), nextMapping, format);
        if (suggested) {
            setPeriodFrom(suggested.from);
            setPeriodTo(suggested.to);
        }
        setPeriodSource(
            suggested ? (stated ? "stated" : "transactions") : null,
        );
    }

    async function chooseFile(chosen: File | null) {
        setFile(chosen);
        setRows([]);
        setReadError("");
        setErrors([]);
        if (!chosen) {
            return;
        }
        if (chosen.size > 10 * 1024 * 1024) {
            setReadError("The file is larger than 10 MB.");
            return;
        }
        const isPdf =
            chosen.type === "application/pdf" ||
            chosen.name.toLowerCase().endsWith(".pdf");
        setReading(true);
        try {
            const read = isPdf
                ? await (
                      await import("../lib/pdfStatement")
                  ).readPdfStatement(chosen)
                : null;
            const next = read ? read.rows : parseCsv(await chosen.text());
            if (next.length < 2) {
                setReadError(
                    isPdf
                        ? "No statement table was found in this PDF. Scanned PDFs have no readable text; export the statement as CSV from online banking instead."
                        : "The CSV file has no transaction rows.",
                );
                return;
            }
            applyRows(
                next,
                read ? read.text : next.map((row) => row.join(" ")),
            );
        } catch (error) {
            setReadError(
                `The file could not be read: ${error instanceof Error ? error.message : String(error)}`,
            );
        } finally {
            setReading(false);
        }
    }

    const ownerProblem =
        fixedAccount && !fixedAccount.person_id
            ? "Link a person to this bank account first: edit the bank account and choose its Linked Person."
            : personId === null
              ? "Select the person."
              : options.isPending
                ? "Loading the person's accounts and business roles…"
                : options.error
                  ? options.error.message
                  : !account
                    ? personAccounts.length
                        ? "Select the person's bank account."
                        : "This person has no bank account yet. Add one on the person's Bank Accounts first."
                    : !roles.length
                      ? owner
                          ? `This person has no active business role in ${owner.companyName}. Add one under the person's Company Associations first.`
                          : "This person has no active business role. Add one under the person's Company Associations first."
                      : roleId === null
                        ? "Select the business role this statement is for."
                        : "";
    const detailsProblem = ownerProblem
        ? ownerProblem
        : !file
          ? "Choose the statement file."
          : readError ||
            (reading ? "Reading the file…" : "") ||
            (!periodFrom || !periodTo
                ? "Enter the statement period."
                : periodTo < periodFrom
                  ? "Period To must be on or after Period From."
                  : overlapping.length
                    ? "Change the period so it does not overlap a statement already imported."
                    : accountCategories.length && !category
                      ? "Select the account category (type of money) this statement is for."
                      : "");
    const amountsMapped =
        mapping.debit !== null ||
        mapping.credit !== null ||
        mapping.amount !== null;
    const mappingProblem =
        mapping.transaction_date === null
            ? "Choose the column that holds the transaction date."
            : mapping.description === null
              ? "Choose the column that holds the description."
              : !amountsMapped
                ? "Choose the Debit and Credit columns, or a single Amount column."
                : !built.lines.length
                  ? "No transactions can be imported with this mapping."
                  : built.problems.length && !skipProblems
                    ? "Review the rows below, then tick the box to skip them."
                    : "";

    const save = useMutation({
        mutationFn: () => {
            const form = new FormData();
            form.append("person_id", String(personId));
            form.append("person_classification_id", String(roleId));
            form.append("file", file!);
            form.append("period_from", periodFrom);
            form.append("period_to", periodTo);
            if (category) {
                form.append("category", category);
            }
            form.append("notes", notes.trim());
            form.append(
                "column_mapping",
                JSON.stringify({
                    header_row: headerRow + 1,
                    date_format: dateFormat,
                    columns: Object.fromEntries(
                        Object.entries(mapping)
                            .filter(([, column]) => column !== null)
                            .map(([field, column]) => [
                                field,
                                headers[column!] || `Column ${column! + 1}`,
                            ]),
                    ),
                }),
            );
            form.append(
                "lines",
                JSON.stringify(
                    built.lines.map(({ sourceRow, ...line }) => {
                        void sourceRow;
                        return line;
                    }),
                ),
            );
            return api(statementUrl(accountId), {
                method: "POST",
                body: form,
            });
        },
        onSuccess: () => {
            toast.success(
                `Imported ${built.lines.length} transaction${built.lines.length === 1 ? "" : "s"}`,
            );
            void cache.invalidateQueries({
                queryKey: ["bank-statements", accountId],
            });
            void cache.invalidateQueries({
                queryKey: ["bank-statements-accounts"],
            });
            void cache.invalidateQueries({
                queryKey: balanceQueryKey(accountId),
            });
            onImported(accountId!);
        },
        onError: (error) => {
            if (error instanceof ApiError && Object.keys(error.errors).length) {
                setErrors(Object.values(error.errors).flat().slice(0, 12));
            } else {
                setErrors([error.message]);
            }
        },
    });

    function setColumn(field: StatementField, value: string) {
        const column = value === "" ? null : Number(value);
        setMapping((current) => {
            const next = { ...current, [field]: column };
            if ((field === "debit" || field === "credit") && column !== null) {
                next.amount = null;
                next.dr_cr = null;
            }
            if (field === "amount" && column !== null) {
                next.debit = null;
                next.credit = null;
            }
            return next;
        });
    }

    const columnLabel = (column: number) =>
        `Column ${column + 1}${headers[column] ? `: ${headers[column]}` : ""}`;
    const sample = (column: number | null) =>
        column === null
            ? ""
            : (dataRows.find((row) => (row[column] ?? "") !== "")?.[column] ??
              "");

    return (
        <Modal
            open
            wide
            onClose={() => !save.isPending && onClose()}
            title="Import Bank Statement"
            description={
                step === "details"
                    ? owner
                        ? `Step 1 of 2 · Choose the bank account and ${owner.personName}'s business role in ${owner.companyName}, then the statement file, its period and its account category.`
                        : "Step 1 of 2 · Choose the person, their bank account and business role, then the statement file, its period and its account category."
                    : "Step 2 of 2 · Check which file column goes into each field. Columns were matched automatically; change any that are wrong."
            }
        >
            <div className="statement-import">
                {step === "details" ? (
                    <div className="form-grid">
                        <div className="field">
                            <label htmlFor="statement-person">
                                Person <span className="required">*</span>
                            </label>
                            {owner ? (
                                <div className="statement-fixed-value">
                                    {owner.personName}
                                </div>
                            ) : fixedAccount ? (
                                <div className="statement-fixed-value">
                                    {fixedAccount.person_id
                                        ? display(fixedAccount.person_name)
                                        : "No person linked"}
                                </div>
                            ) : (
                                <ReferenceSelect
                                    id="statement-person"
                                    label="Person"
                                    entity="people"
                                    showCode={false}
                                    value={personId}
                                    onChange={choosePerson}
                                />
                            )}
                        </div>
                        <div className="field">
                            <label htmlFor="statement-bank-account">
                                Bank Account <span className="required">*</span>
                            </label>
                            {fixedAccount ? (
                                <div className="statement-fixed-value">
                                    {display(fixedAccount.account_title)}
                                </div>
                            ) : (
                                <select
                                    id="statement-bank-account"
                                    value={accountId ?? ""}
                                    disabled={
                                        personId === null ||
                                        !personAccounts.length
                                    }
                                    onChange={(event) =>
                                        setAccountId(
                                            event.target.value
                                                ? Number(event.target.value)
                                                : null,
                                        )
                                    }
                                >
                                    <option value="">
                                        {personId === null
                                            ? "Select the person first"
                                            : options.isPending
                                              ? "Loading…"
                                              : personAccounts.length
                                                ? "Select a bank account"
                                                : "No bank account for this person"}
                                    </option>
                                    {personAccounts.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {display(item.account_title)}
                                            {item.account_number
                                                ? ` · ${String(item.account_number)}`
                                                : ""}
                                            {item.bank_name
                                                ? ` · ${String(item.bank_name)}`
                                                : ""}
                                            {item.status === false
                                                ? " (inactive)"
                                                : ""}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                        <fieldset className="field statement-categories">
                            <legend>
                                Account Category
                                {accountCategories.length > 0 && (
                                    <span className="required"> *</span>
                                )}
                            </legend>
                            {!account ? (
                                <span className="muted">
                                    Select the bank account first.
                                </span>
                            ) : accountCategories.length ? (
                                <>
                                    <div
                                        className="statement-category-choice"
                                        role="radiogroup"
                                        aria-label="Account category"
                                    >
                                        {accountCategories.map(
                                            ([key, label]) => (
                                                <label
                                                    key={key}
                                                    className={`category-badge ${key.replace("is_", "")}`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="statement-category"
                                                        value={key}
                                                        checked={
                                                            category === key
                                                        }
                                                        onChange={() =>
                                                            setCategory(key)
                                                        }
                                                    />
                                                    {label}
                                                </label>
                                            ),
                                        )}
                                    </div>
                                    <small className="muted">
                                        The type of money in this statement.
                                    </small>
                                </>
                            ) : (
                                <span className="muted">
                                    This account has no categories linked.
                                </span>
                            )}
                        </fieldset>
                        {owner && (
                            <div className="field span-two">
                                <label>Company</label>
                                <div className="statement-fixed-value">
                                    {owner.companyName}
                                </div>
                            </div>
                        )}
                        <div className="field span-two">
                            <label htmlFor="statement-business-role">
                                Business Role{" "}
                                <span className="required">*</span>
                            </label>
                            <select
                                id="statement-business-role"
                                value={roleId ?? ""}
                                disabled={personId === null || !roles.length}
                                onChange={(event) =>
                                    setRoleId(
                                        event.target.value
                                            ? Number(event.target.value)
                                            : null,
                                    )
                                }
                            >
                                <option value="">
                                    {personId === null
                                        ? "Select the person first"
                                        : options.isPending
                                          ? "Loading…"
                                          : roles.length
                                            ? owner
                                                ? "Select the business role"
                                                : "Select the company and role"
                                            : owner
                                              ? "No active business role in this company"
                                              : "No active business role for this person"}
                                </option>
                                {roles.map((role) => (
                                    <option key={role.id} value={role.id}>
                                        {owner
                                            ? (role.business_type_name ??
                                              role.name)
                                            : role.name}
                                    </option>
                                ))}
                            </select>
                            <small className="field-hint">
                                The person's ledger for this company and role is
                                kept from this statement.
                            </small>
                        </div>
                        {ownerProblem &&
                        personId !== null &&
                        !options.isPending ? (
                            <p
                                className="statement-warning span-two"
                                role="status"
                            >
                                <AlertCircle size={15} aria-hidden="true" />{" "}
                                {ownerProblem}
                            </p>
                        ) : null}
                        {fixedAccount && !fixedAccount.person_id ? (
                            <p
                                className="statement-warning span-two"
                                role="status"
                            >
                                <AlertCircle size={15} aria-hidden="true" />{" "}
                                {ownerProblem}
                            </p>
                        ) : null}
                        {account && (
                            <>
                                <div className="field span-two">
                                    <label>Account Details</label>
                                    <div className="statement-account">
                                        <div className="statement-account-head">
                                            <span
                                                className="statement-account-icon"
                                                aria-hidden="true"
                                            >
                                                <Landmark size={18} />
                                            </span>
                                            <div className="statement-account-name">
                                                <strong>
                                                    {display(
                                                        account.account_title,
                                                    )}
                                                </strong>
                                                {account.short_title ? (
                                                    <small>
                                                        {String(
                                                            account.short_title,
                                                        )}
                                                    </small>
                                                ) : null}
                                            </div>
                                            <CategoryBadges
                                                keys={accountCategoryKeys(
                                                    account,
                                                )}
                                                empty="No category"
                                            />
                                        </div>
                                        <dl className="statement-account-facts">
                                            <div>
                                                <dt>Account Number</dt>
                                                <dd className="code-value">
                                                    {display(
                                                        account.account_number,
                                                    )}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>IBAN</dt>
                                                <dd className="code-value">
                                                    {display(account.iban)}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Bank</dt>
                                                <dd>
                                                    {display(account.bank_name)}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Branch</dt>
                                                <dd>
                                                    {display(
                                                        account.branch_name,
                                                    )}
                                                </dd>
                                            </div>
                                        </dl>
                                    </div>
                                </div>
                                <div className="field span-two">
                                    <label htmlFor="statement-file">
                                        Statement File{" "}
                                        <span className="required">*</span>
                                    </label>
                                    <div
                                        className={`statement-file-drop${dragging ? " dragging" : ""}${file ? " has-file" : ""}${readError ? " has-error" : ""}`}
                                        onDragOver={(event) => {
                                            event.preventDefault();
                                            setDragging(true);
                                        }}
                                        onDragLeave={() => setDragging(false)}
                                        onDrop={(event) => {
                                            event.preventDefault();
                                            setDragging(false);
                                            void chooseFile(
                                                event.dataTransfer.files?.[0] ??
                                                    null,
                                            );
                                        }}
                                    >
                                        <input
                                            id="statement-file"
                                            className="visually-hidden"
                                            type="file"
                                            accept=".csv,.txt,.pdf,text/csv,application/pdf"
                                            onChange={(event) => {
                                                void chooseFile(
                                                    event.target.files?.[0] ??
                                                        null,
                                                );
                                                event.target.value = "";
                                            }}
                                        />
                                        <span
                                            className="statement-file-icon"
                                            aria-hidden="true"
                                        >
                                            {file ? (
                                                <FileText size={20} />
                                            ) : (
                                                <Upload size={20} />
                                            )}
                                        </span>
                                        {file ? (
                                            <div className="statement-file-text">
                                                <strong>{file.name}</strong>
                                                <small>
                                                    {fileKind(file)} ·{" "}
                                                    {fileSize(file.size)}
                                                </small>
                                                {reading ? (
                                                    <span className="muted">
                                                        <Spinner /> Reading the
                                                        file…
                                                    </span>
                                                ) : readError ? (
                                                    <span className="field-error">
                                                        {readError}
                                                    </span>
                                                ) : rows.length ? (
                                                    <span className="statement-file-ok">
                                                        <Check size={12} /> Read{" "}
                                                        {dataRows.length}{" "}
                                                        transaction row
                                                        {dataRows.length === 1
                                                            ? ""
                                                            : "s"}{" "}
                                                        in {columnCount} columns
                                                    </span>
                                                ) : null}
                                            </div>
                                        ) : (
                                            <div className="statement-file-text">
                                                <strong>
                                                    Drag the statement file
                                                    here, or choose it from your
                                                    computer
                                                </strong>
                                                <small>
                                                    A CSV or PDF exported from
                                                    online banking · up to 10 MB
                                                </small>
                                            </div>
                                        )}
                                        <label
                                            htmlFor="statement-file"
                                            className={`btn ${file ? "secondary" : "primary"} statement-file-button`}
                                        >
                                            {file
                                                ? "Change file"
                                                : "Choose file"}
                                        </label>
                                    </div>
                                    {(!file || readError) && (
                                        <div className="statement-template-hint">
                                            <span>
                                                <strong>No CSV yet?</strong>{" "}
                                                Download the example to see the
                                                columns the import expects:
                                                date, description, debit, credit
                                                and balance.
                                            </span>
                                            <button
                                                type="button"
                                                className="btn secondary"
                                                onClick={downloadExample}
                                            >
                                                <Download
                                                    size={14}
                                                    aria-hidden="true"
                                                />{" "}
                                                Example CSV
                                            </button>
                                        </div>
                                    )}
                                </div>
                                <div className="field">
                                    <label htmlFor="statement-from">
                                        Period From{" "}
                                        <span className="required">*</span>
                                    </label>
                                    <input
                                        id="statement-from"
                                        type="date"
                                        value={periodFrom}
                                        onChange={(event) => {
                                            setPeriodFrom(event.target.value);
                                            setPeriodSource(null);
                                        }}
                                    />
                                </div>
                                <div className="field">
                                    <label htmlFor="statement-to">
                                        Period To{" "}
                                        <span className="required">*</span>
                                    </label>
                                    <input
                                        id="statement-to"
                                        type="date"
                                        value={periodTo}
                                        min={periodFrom || undefined}
                                        onChange={(event) => {
                                            setPeriodTo(event.target.value);
                                            setPeriodSource(null);
                                        }}
                                    />
                                </div>
                                <p className="field-hint statement-period-source">
                                    {periodSource === "stated"
                                        ? "Period taken from the statement file's heading. Change it if it is wrong."
                                        : periodSource === "transactions"
                                          ? "Period taken from the first and last transaction dates in the file. Change it if the statement covers a longer period."
                                          : file
                                            ? "Enter the period this statement covers."
                                            : "Filled in from the statement file once you attach it."}
                                </p>
                                {overlapping.length > 0 && (
                                    <p
                                        className="statement-warning span-two"
                                        role="status"
                                    >
                                        <AlertCircle
                                            size={15}
                                            aria-hidden="true"
                                        />{" "}
                                        This period overlaps{" "}
                                        {overlapping
                                            .map(
                                                (statement) =>
                                                    `${shortDate(statement.period_from)} – ${shortDate(statement.period_to)}`,
                                            )
                                            .join(", ")}{" "}
                                        already imported for this account. Its
                                        transactions would be counted twice in
                                        the balance, so delete that statement
                                        first or change the period.
                                    </p>
                                )}
                                <div className="field span-two">
                                    <label htmlFor="statement-notes">
                                        Notes
                                    </label>
                                    <textarea
                                        id="statement-notes"
                                        rows={2}
                                        maxLength={1000}
                                        value={notes}
                                        onChange={(event) =>
                                            setNotes(event.target.value)
                                        }
                                    />
                                </div>
                            </>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="form-grid statement-mapping-options">
                            <div className="field">
                                <label htmlFor="statement-header-row">
                                    Heading Row
                                </label>
                                <select
                                    id="statement-header-row"
                                    value={headerRow}
                                    onChange={(event) => {
                                        const next = Number(event.target.value);
                                        setHeaderRow(next);
                                        setMapping(
                                            autoMap(
                                                rows[next] ?? [],
                                                rows.slice(next + 1, next + 40),
                                            ),
                                        );
                                    }}
                                >
                                    {rows.slice(0, 30).map((row, index) => (
                                        <option key={index} value={index}>
                                            Row {index + 1}:{" "}
                                            {row
                                                .filter(Boolean)
                                                .join(" | ")
                                                .slice(0, 80)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="field">
                                <label htmlFor="statement-date-format">
                                    Date Format in File
                                </label>
                                <select
                                    id="statement-date-format"
                                    value={dateFormat}
                                    onChange={(event) =>
                                        setDateFormat(
                                            event.target.value as DateFormat,
                                        )
                                    }
                                >
                                    <option value="DMY">
                                        Day / Month / Year
                                    </option>
                                    <option value="MDY">
                                        Month / Day / Year
                                    </option>
                                    <option value="YMD">
                                        Year / Month / Day
                                    </option>
                                </select>
                            </div>
                        </div>
                        <div className="table-scroll statement-mapping">
                            <table>
                                <thead>
                                    <tr>
                                        <th>System Field</th>
                                        <th>Column in Your File</th>
                                        <th>Sample Value</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {statementFields.map((field) => (
                                        <tr key={field.key}>
                                            <td>
                                                <label
                                                    htmlFor={`map-${field.key}`}
                                                >
                                                    <strong>
                                                        {field.label}
                                                        {field.required && (
                                                            <span className="required">
                                                                {" "}
                                                                *
                                                            </span>
                                                        )}
                                                    </strong>
                                                </label>
                                                <small className="muted block">
                                                    {field.hint}
                                                </small>
                                            </td>
                                            <td>
                                                <select
                                                    id={`map-${field.key}`}
                                                    value={
                                                        mapping[field.key] ?? ""
                                                    }
                                                    disabled={
                                                        field.key === "dr_cr" &&
                                                        mapping.amount === null
                                                    }
                                                    onChange={(event) =>
                                                        setColumn(
                                                            field.key,
                                                            event.target.value,
                                                        )
                                                    }
                                                >
                                                    <option value="">
                                                        — Not in file —
                                                    </option>
                                                    {Array.from(
                                                        { length: columnCount },
                                                        (_, column) => (
                                                            <option
                                                                key={column}
                                                                value={column}
                                                            >
                                                                {columnLabel(
                                                                    column,
                                                                )}
                                                            </option>
                                                        ),
                                                    )}
                                                </select>
                                            </td>
                                            <td className="statement-sample">
                                                {sample(mapping[field.key]) || (
                                                    <span className="muted">
                                                        —
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="statement-preview-head">
                            <h3>Preview</h3>
                            <span>
                                {built.lines.length} transaction
                                {built.lines.length === 1 ? "" : "s"} · Debits{" "}
                                {money(
                                    sumAmounts(
                                        built.lines.map((line) => line.debit),
                                    ),
                                )}{" "}
                                · Credits{" "}
                                {money(
                                    sumAmounts(
                                        built.lines.map((line) => line.credit),
                                    ),
                                )}
                            </span>
                        </div>
                        {built.summaryRows.length > 0 && (
                            <p className="muted statement-summary-rows">
                                Left out {built.summaryRows.length} undated
                                balance row
                                {built.summaryRows.length === 1
                                    ? ""
                                    : "s"} (row{" "}
                                {built.summaryRows.slice(0, 6).join(", ")}
                                {built.summaryRows.length > 6 ? ", …" : ""}),
                                such as opening or closing balance lines.
                            </p>
                        )}
                        {built.problems.length > 0 && (
                            <div className="statement-problems" role="alert">
                                <strong>
                                    {built.problems.length} row
                                    {built.problems.length === 1
                                        ? ""
                                        : "s"}{" "}
                                    cannot be imported
                                </strong>
                                <ul>
                                    {built.problems
                                        .slice(0, 8)
                                        .map((problem) => (
                                            <li key={problem.sourceRow}>
                                                Row {problem.sourceRow}:{" "}
                                                {problem.message}
                                            </li>
                                        ))}
                                    {built.problems.length > 8 && (
                                        <li>
                                            …and {built.problems.length - 8}{" "}
                                            more.
                                        </li>
                                    )}
                                </ul>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={skipProblems}
                                        onChange={(event) =>
                                            setSkipProblems(
                                                event.target.checked,
                                            )
                                        }
                                    />
                                    Skip these rows and import the rest
                                </label>
                            </div>
                        )}
                        <TransactionTable lines={built.lines} limit={50} />
                    </>
                )}
                {errors.length > 0 && (
                    <div className="statement-problems" role="alert">
                        <strong>The statement was not imported</strong>
                        <ul>
                            {errors.map((error) => (
                                <li key={error}>{error}</li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
            <div className="modal-actions statement-import-actions">
                <span className="muted statement-step-hint">
                    {step === "details" ? detailsProblem : mappingProblem}
                </span>
                {step === "details" ? (
                    <>
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={onClose}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="btn primary"
                            disabled={!!detailsProblem}
                            onClick={() => {
                                setErrors([]);
                                setStep("mapping");
                            }}
                        >
                            Map Columns{" "}
                            <ArrowRight size={14} aria-hidden="true" />
                        </button>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            className="btn secondary"
                            disabled={save.isPending}
                            onClick={() => setStep("details")}
                        >
                            <ArrowLeft size={14} aria-hidden="true" /> Back
                        </button>
                        <button
                            type="button"
                            className="btn primary"
                            disabled={!!mappingProblem || save.isPending}
                            onClick={() => {
                                setErrors([]);
                                save.mutate();
                            }}
                        >
                            {save.isPending ? (
                                <Spinner />
                            ) : (
                                <Upload size={14} aria-hidden="true" />
                            )}
                            Import {built.lines.length} Transaction
                            {built.lines.length === 1 ? "" : "s"}
                        </button>
                    </>
                )}
            </div>
        </Modal>
    );
}
