import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { api, money, params } from "../lib/api";
import { ApiError } from "../lib/types";
import { useSession } from "../lib/session";
import { ErrorState, Pagination, Spinner, useDebounced } from "./ui";
import {
    PaymentVoucherForm,
    type LedgerControls,
    type StatementRow,
} from "./PaymentVoucherForm";
import { Check, Search } from "./icons";

type LinkedEntry = {
    id: number;
    voucher_id: number | null;
    party_name: string | null;
    company_name: string | null;
    role_name: string | null;
    amount: string;
    bank_comment: string | null;
    party_comment: string | null;
};

type Transaction = {
    id: number;
    transaction_date: string;
    description: string | null;
    reference: string | null;
    flow: "in" | "out";
    amount: string;
    balance: string | null;
    assigned: string;
    remaining: string;
    status: "unassigned" | "partial" | "assigned";
    entries: LinkedEntry[];
};

type TransactionPage = {
    data: Transaction[];
    meta: {
        current_page: number;
        last_page: number;
        total: number;
        counts: { unassigned: number; partial: number; assigned: number };
        can_assign: boolean;
    };
};

type UnmatchedEntry = LinkedEntry & { entry_date: string; flow: "in" | "out" };

type Reconciliation = {
    through: string;
    statement_balance: string | null;
    ledger_balance: string | null;
    difference: string | null;
    statement_in: string;
    statement_out: string;
    ledger_in: string;
    ledger_out: string;
    unassigned_rows: number;
    unassigned_amount: string;
    entries_not_on_statement: number;
    entries_not_on_statement_amount: string;
    controls: LedgerControls;
    can_close: boolean;
};

type Tab = "unassigned" | "partial" | "assigned" | "all" | "not-on-statement";

/** The voucher form to open: assigning a statement row, or an existing voucher. */
type Opening =
    | { kind: "assign"; row: StatementRow }
    | { kind: "voucher"; voucherId: number };

function shortDate(value: string): string {
    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
}

function khata(entry: LinkedEntry): string {
    return [entry.party_name, entry.company_name, entry.role_name]
        .filter(Boolean)
        .join(" · ");
}

/**
 * The account's bank statement rows as one list: each row is unassigned until someone picks the party, khata and
 * comments for it. Clicking an open row starts a payment for it; double-clicking an assigned row opens its payment.
 * Ledger entries through the account that no statement row shows yet are listed apart, and the balance can be
 * reconciled against the statement up to a date.
 */
export function BankTransactions({ accountId }: { accountId: number }) {
    const { session } = useSession();
    const [tab, setTab] = useState<Tab>("unassigned");
    const [search, setSearch] = useState("");
    const [flow, setFlow] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [page, setPage] = useState(1);
    const [opening, setOpening] = useState<Opening | null>(null);
    const term = useDebounced(search.trim());

    const filters = { search: term, flow, from, to };
    const transactions = useQuery({
        queryKey: ["bank-transactions", accountId, tab, filters, page],
        queryFn: () =>
            api<TransactionPage>(
                `/api/v1/bank-accounts/${accountId}/transactions?${params({
                    status: tab,
                    ...filters,
                    page,
                })}`,
            ),
        enabled: tab !== "not-on-statement",
        placeholderData: (previous) => previous,
    });
    const unmatched = useQuery({
        queryKey: ["bank-unmatched", accountId],
        queryFn: () =>
            api<{ data: UnmatchedEntry[] }>(
                `/api/v1/bank-accounts/${accountId}/unmatched-entries`,
            ),
    });
    const counts = transactions.data?.meta.counts;
    const canAssign =
        transactions.data?.meta.can_assign ??
        session.permissions.includes("ledgers.create");

    function openRow(row: Transaction) {
        if (canAssign && row.status !== "assigned") {
            setOpening({
                kind: "assign",
                row: {
                    id: row.id,
                    transaction_date: row.transaction_date,
                    description: row.description,
                    reference: row.reference,
                    flow: row.flow,
                    amount: row.amount,
                    unassigned: row.remaining,
                },
            });
        }
    }

    function openVoucher(voucherId: number | null) {
        if (
            (canAssign || session.permissions.includes("ledgers.update")) &&
            voucherId !== null
        ) {
            setOpening({ kind: "voucher", voucherId });
        }
    }

    const tabs: [Tab, string, number | undefined][] = [
        ["unassigned", "Unassigned", counts?.unassigned],
        ["partial", "Partly assigned", counts?.partial],
        ["assigned", "Assigned", counts?.assigned],
        ["all", "All rows", undefined],
        ["not-on-statement", "Not on statement", unmatched.data?.data.length],
    ];

    return (
        <>
            <Reconcile accountId={accountId} />
            <section
                className="company-card bank-transactions-card"
                aria-label="Bank transactions"
            >
                <div className="company-card-header">
                    <div className="company-card-header-left">
                        <h2 className="company-card-title">Transactions</h2>
                        <span className="company-sub-count-badge">
                            {(counts?.unassigned ?? 0) +
                                (counts?.partial ?? 0) +
                                (counts?.assigned ?? 0)}
                        </span>
                    </div>
                    <span className="muted bank-transactions-hint">
                        {canAssign
                            ? "Click an unassigned row to assign it to a party. Double-click an assigned row to edit it."
                            : "Rows are assigned to parties by staff who may add ledger entries."}
                    </span>
                </div>
                <div className="statement-category-bar">
                    <div
                        className="ledger-roles"
                        role="group"
                        aria-label="Transaction status"
                    >
                        {tabs.map(([key, label, count]) => (
                            <button
                                key={key}
                                type="button"
                                className="ledger-role"
                                aria-pressed={tab === key}
                                onClick={() => {
                                    setTab(key);
                                    setPage(1);
                                }}
                            >
                                {label}
                                {count !== undefined ? ` · ${count}` : ""}
                            </button>
                        ))}
                    </div>
                    {tab !== "not-on-statement" && (
                        <div className="bank-transactions-filters">
                            <label className="bank-transactions-search">
                                <Search size={14} aria-hidden="true" />
                                <input
                                    type="search"
                                    aria-label="Search transactions"
                                    placeholder="Description, reference or amount"
                                    value={search}
                                    onChange={(event) => {
                                        setSearch(event.target.value);
                                        setPage(1);
                                    }}
                                />
                            </label>
                            <select
                                aria-label="Money in or out"
                                value={flow}
                                onChange={(event) => {
                                    setFlow(event.target.value);
                                    setPage(1);
                                }}
                            >
                                <option value="">In and out</option>
                                <option value="in">Money in</option>
                                <option value="out">Money out</option>
                            </select>
                            <input
                                type="date"
                                aria-label="From date"
                                value={from}
                                onChange={(event) => {
                                    setFrom(event.target.value);
                                    setPage(1);
                                }}
                            />
                            <input
                                type="date"
                                aria-label="To date"
                                value={to}
                                onChange={(event) => {
                                    setTo(event.target.value);
                                    setPage(1);
                                }}
                            />
                        </div>
                    )}
                </div>
                {tab === "not-on-statement" ? (
                    <UnmatchedTable
                        query={unmatched}
                        canOpen={canAssign}
                        onOpen={openVoucher}
                    />
                ) : transactions.error ? (
                    <ErrorState
                        error={transactions.error}
                        retry={() => void transactions.refetch()}
                    />
                ) : !transactions.data ? (
                    <p className="muted bank-statements-empty">
                        Loading transactions…
                    </p>
                ) : transactions.data.data.length === 0 ? (
                    <p className="muted bank-statements-empty">
                        {tab === "unassigned"
                            ? "Every statement row is assigned."
                            : "No statement rows match."}
                    </p>
                ) : (
                    <>
                        <div className="table-scroll bank-transactions-table">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Description</th>
                                        <th className="numeric">In</th>
                                        <th className="numeric">Out</th>
                                        <th>Assigned To</th>
                                        <th className="numeric">Left</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {transactions.data.data.map((row) => (
                                        <tr
                                            key={row.id}
                                            className={`status-${row.status}${canAssign ? " clickable" : ""}`}
                                            tabIndex={canAssign ? 0 : undefined}
                                            onClick={() => openRow(row)}
                                            onDoubleClick={() =>
                                                row.status === "assigned" &&
                                                openVoucher(
                                                    row.entries[0]
                                                        ?.voucher_id ?? null,
                                                )
                                            }
                                            onKeyDown={(event) => {
                                                if (event.key !== "Enter")
                                                    return;
                                                if (row.status === "assigned") {
                                                    openVoucher(
                                                        row.entries[0]
                                                            ?.voucher_id ??
                                                            null,
                                                    );
                                                } else {
                                                    openRow(row);
                                                }
                                            }}
                                        >
                                            <td>
                                                {shortDate(
                                                    row.transaction_date,
                                                )}
                                            </td>
                                            <td>
                                                <span className="bank-transaction-description">
                                                    {row.description || "—"}
                                                </span>
                                                {row.reference && (
                                                    <small className="muted">
                                                        {row.reference}
                                                    </small>
                                                )}
                                            </td>
                                            <td className="numeric amount-credit">
                                                {row.flow === "in"
                                                    ? money(row.amount)
                                                    : ""}
                                            </td>
                                            <td className="numeric amount-debit">
                                                {row.flow === "out"
                                                    ? money(row.amount)
                                                    : ""}
                                            </td>
                                            <td>
                                                {row.entries.length === 0 ? (
                                                    <span className="category-badge bank-transaction-open">
                                                        Unassigned
                                                    </span>
                                                ) : (
                                                    <ul className="bank-transaction-entries">
                                                        {row.entries.map(
                                                            (entry) => (
                                                                <li
                                                                    key={
                                                                        entry.id
                                                                    }
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        className="link-button"
                                                                        disabled={
                                                                            !canAssign
                                                                        }
                                                                        title={
                                                                            entry.party_comment ??
                                                                            undefined
                                                                        }
                                                                        onClick={(
                                                                            event,
                                                                        ) => {
                                                                            event.stopPropagation();
                                                                            openVoucher(
                                                                                entry.voucher_id,
                                                                            );
                                                                        }}
                                                                    >
                                                                        {khata(
                                                                            entry,
                                                                        )}
                                                                    </button>{" "}
                                                                    <span className="muted">
                                                                        {money(
                                                                            entry.amount,
                                                                        )}
                                                                    </span>
                                                                </li>
                                                            ),
                                                        )}
                                                    </ul>
                                                )}
                                            </td>
                                            <td className="numeric">
                                                {row.status === "assigned"
                                                    ? "—"
                                                    : money(row.remaining)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {transactions.data.meta.last_page > 1 && (
                            <Pagination
                                page={transactions.data.meta.current_page}
                                last={transactions.data.meta.last_page}
                                total={transactions.data.meta.total}
                                onChange={setPage}
                            />
                        )}
                    </>
                )}
            </section>
            {opening && (
                <PaymentVoucherForm
                    openedFrom="bank"
                    voucherId={
                        opening.kind === "voucher" ? opening.voucherId : null
                    }
                    prefill={
                        opening.kind === "assign"
                            ? {
                                  bankAccountId: accountId,
                                  statementRow: opening.row,
                              }
                            : undefined
                    }
                    onClose={() => setOpening(null)}
                />
            )}
        </>
    );
}

function UnmatchedTable({
    query,
    canOpen,
    onOpen,
}: {
    query: ReturnType<typeof useQuery<{ data: UnmatchedEntry[] }>>;
    canOpen: boolean;
    onOpen: (voucherId: number | null) => void;
}) {
    if (query.error) {
        return (
            <ErrorState
                error={query.error}
                retry={() => void query.refetch()}
            />
        );
    }
    if (!query.data) {
        return <p className="muted bank-statements-empty">Loading entries…</p>;
    }
    if (query.data.data.length === 0) {
        return (
            <p className="muted bank-statements-empty">
                Every ledger entry through this account is on a statement.
            </p>
        );
    }
    return (
        <div className="table-scroll bank-transactions-table">
            <table>
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>Party · Khata</th>
                        <th>Bank Comment</th>
                        <th className="numeric">In</th>
                        <th className="numeric">Out</th>
                    </tr>
                </thead>
                <tbody>
                    {query.data.data.map((entry) => (
                        <tr
                            key={entry.id}
                            className={canOpen ? "clickable" : undefined}
                            tabIndex={canOpen ? 0 : undefined}
                            onDoubleClick={() => onOpen(entry.voucher_id)}
                            onKeyDown={(event) =>
                                event.key === "Enter" &&
                                onOpen(entry.voucher_id)
                            }
                        >
                            <td>{shortDate(entry.entry_date)}</td>
                            <td>{khata(entry)}</td>
                            <td>{entry.bank_comment || "—"}</td>
                            <td className="numeric amount-credit">
                                {entry.flow === "in" ? money(entry.amount) : ""}
                            </td>
                            <td className="numeric amount-debit">
                                {entry.flow === "out"
                                    ? money(entry.amount)
                                    : ""}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="muted bank-transactions-note">
                These entries name this account but no statement row shows them
                yet. They are matched on their own when a statement with the
                same date and amount is imported.
            </p>
        </div>
    );
}

/** The statement balance against the ledger balance up to a date, with the books' closing date. */
function Reconcile({ accountId }: { accountId: number }) {
    const [through, setThrough] = useState("");
    const reconciliation = useQuery({
        queryKey: ["bank-reconciliation", accountId, through],
        queryFn: () =>
            api<{ data: Reconciliation }>(
                `/api/v1/bank-accounts/${accountId}/reconciliation?${params({ through })}`,
            ),
        placeholderData: (previous) => previous,
    });
    const data = reconciliation.data?.data;
    if (reconciliation.error) {
        return (
            <ErrorState
                error={reconciliation.error}
                retry={() => void reconciliation.refetch()}
            />
        );
    }
    if (!data) return null;
    const balanced = data.difference !== null && Number(data.difference) === 0;

    return (
        <section
            className="company-card bank-reconcile-card"
            aria-label="Reconciliation"
        >
            <div className="company-card-header">
                <div className="company-card-header-left">
                    <h2 className="company-card-title">Reconciliation</h2>
                    {data.difference !== null && (
                        <span
                            className={`category-badge ${balanced ? "company" : "cheque"}`}
                        >
                            {balanced ? "Balanced" : "Not balanced"}
                        </span>
                    )}
                </div>
                <label className="bank-reconcile-through">
                    Up to
                    <input
                        type="date"
                        value={through || data.through}
                        max={data.controls.today}
                        onChange={(event) => setThrough(event.target.value)}
                    />
                </label>
            </div>
            <div className="company-card-body">
                {data.statement_balance === null ? (
                    <p className="muted">
                        Import a statement with an opening balance to reconcile
                        this account.
                    </p>
                ) : (
                    <dl className="bank-reconcile-figures">
                        <div>
                            <dt>Bank statement balance</dt>
                            <dd>{money(data.statement_balance)}</dd>
                        </div>
                        <div>
                            <dt>Ledger balance</dt>
                            <dd>{money(data.ledger_balance)}</dd>
                        </div>
                        <div>
                            <dt>Difference</dt>
                            <dd className={balanced ? "" : "negative"}>
                                {money(data.difference)}
                            </dd>
                        </div>
                        <div>
                            <dt>Unassigned statement rows</dt>
                            <dd>
                                {data.unassigned_rows} ·{" "}
                                {money(data.unassigned_amount)}
                            </dd>
                        </div>
                        <div>
                            <dt>Entries not on statement</dt>
                            <dd>
                                {data.entries_not_on_statement} ·{" "}
                                {money(data.entries_not_on_statement_amount)}
                            </dd>
                        </div>
                    </dl>
                )}
                <ClosingDate
                    key={data.controls.version}
                    controls={data.controls}
                    canClose={data.can_close}
                />
            </div>
        </section>
    );
}

/**
 * The manual closing date and how many days back entries may be added freely. Older or closed dates take only
 * entries that match an unassigned bank statement row.
 */
function ClosingDate({
    controls,
    canClose,
}: {
    controls: LedgerControls;
    canClose: boolean;
}) {
    const cache = useQueryClient();
    const [closedThrough, setClosedThrough] = useState(
        controls.closed_through ?? "",
    );
    const [days, setDays] = useState(String(controls.backdate_days));
    const [errors, setErrors] = useState<string[]>([]);
    const changed =
        closedThrough !== (controls.closed_through ?? "") ||
        days !== String(controls.backdate_days);
    const save = useMutation({
        mutationFn: () =>
            api("/api/v1/ledgers/controls", {
                method: "PUT",
                body: JSON.stringify({
                    closed_through: closedThrough || null,
                    backdate_days: Number(days),
                    version: controls.version,
                }),
            }),
        onSuccess: () => {
            toast.success("Closing date saved");
            setErrors([]);
            ["bank-reconciliation", "ledger-voucher-setup"].forEach(
                (key) => void cache.invalidateQueries({ queryKey: [key] }),
            );
        },
        onError: (error) =>
            setErrors(
                error instanceof ApiError && Object.keys(error.errors).length
                    ? Object.values(error.errors).flat()
                    : [error.message],
            ),
    });

    const summary = `${
        controls.closed_through
            ? `Books closed through ${shortDate(controls.closed_through)}. `
            : ""
    }Entries dated before ${shortDate(controls.open_from)} must match an unassigned bank statement row. This applies to every bank account and ledger.`;

    if (!canClose) {
        return <p className="muted bank-reconcile-controls">{summary}</p>;
    }
    return (
        <form
            className="bank-reconcile-controls"
            onSubmit={(event) => {
                event.preventDefault();
                if (changed && !save.isPending) save.mutate();
            }}
        >
            <div className="field">
                <label htmlFor="ledger-closed-through">Closing Date</label>
                <input
                    id="ledger-closed-through"
                    type="date"
                    max={controls.today}
                    value={closedThrough}
                    onChange={(event) => setClosedThrough(event.target.value)}
                />
            </div>
            <div className="field">
                <label htmlFor="ledger-backdate-days">Backdate Days</label>
                <input
                    id="ledger-backdate-days"
                    type="number"
                    min={0}
                    max={60}
                    value={days}
                    onChange={(event) => setDays(event.target.value)}
                />
            </div>
            <button
                type="submit"
                className="btn secondary small"
                disabled={!changed || save.isPending}
            >
                {save.isPending ? (
                    <Spinner />
                ) : (
                    <Check size={14} aria-hidden="true" />
                )}
                Save
            </button>
            <p className="muted">{summary}</p>
            {errors.length > 0 && (
                <p className="field-error" role="alert">
                    {errors.join(" ")}
                </p>
            )}
        </form>
    );
}
