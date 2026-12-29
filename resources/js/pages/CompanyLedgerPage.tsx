import {
    Link,
    useNavigate,
    useParams,
    useSearchParams,
} from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
    Building2,
    ChevronLeft,
    ChevronRight,
    Filter,
    ScaleBalanced,
    TrendDown,
    TrendUp,
    Wallet,
    X,
} from "../components/icons";
import { ErrorState, Loading, SectionHeader } from "../components/ui";
import { OptionSelect } from "../components/OptionSelect";
import { DateInput } from "../components/DateInput";
import { shortDate } from "../components/BankStatements";
import { api, money, params } from "../lib/api";

type Figures = {
    opening_balance: string;
    total_received: string;
    total_paid: string;
    balance: string;
    entry_count: number;
    bank_balance: string;
    bank_accounts: number;
    cash_balance: string;
    cash_accounts: number;
};

type CompanyRow = {
    id: number;
    code: string | null;
    name: string;
    parent_company_id: number | null;
    parent_link: "group" | "linked" | null;
    depth: number;
    included_in_parent: boolean;
    has_group_companies: boolean;
    own: Figures;
    consolidated: Figures;
};

type Overview = {
    companies: CompanyRow[];
    total: Figures;
    bank_balances_shown: boolean;
    cash_balances_shown: boolean;
};

type Entry = {
    id: number;
    transaction_date: string;
    entry_type: "credit" | "debit";
    particulars: string;
    payment_mode_label: string;
    bank_account_title: string | null;
    notes: string | null;
    debit: string | null;
    credit: string | null;
    amount: string;
    balance: string;
    company_name: string | null;
    khata_name: string | null;
    business_role_name: string | null;
};

type CompanyLedger = {
    company: {
        id: number;
        code: string | null;
        name: string;
        parent_link: string | null;
    };
    include_group: boolean;
    companies_included: string[];
    summary: {
        entry_count: number;
        opening_balance: string;
        total_debit: string;
        total_credit: string;
        closing_balance: string;
        filtered: boolean;
    };
    entries: Entry[];
};

const paymentModes = [
    { value: 1, key: "cash", label: "Cash" },
    { value: 2, key: "bank", label: "Bank transfer" },
    { value: 3, key: "cheque", label: "Cheque" },
    { value: 4, key: "card", label: "Card" },
];

/** An amount with a minus sign shown in red. */
function Amount({ value }: { value: string | null | undefined }) {
    return (
        <span className={value?.startsWith("-") ? "negative-amount" : ""}>
            {money(value)}
        </span>
    );
}

/**
 * Ledgers company by company. Each group company's totals roll up into its parent, so the main company shows the
 * whole group; a linked company keeps separate books and is listed under its parent without being added to it.
 */
export function CompanyLedgerPage() {
    const { id } = useParams();
    return id ? (
        <CompanyLedgerDetail companyId={Number(id)} />
    ) : (
        <CompanyLedgerOverview />
    );
}

function CompanyLedgerOverview() {
    const navigate = useNavigate();
    const overview = useQuery({
        queryKey: ["company-ledgers"],
        queryFn: () => api<{ data: Overview }>("/api/v1/ledgers/companies"),
    });
    const data = overview.data?.data;
    const bank = data?.bank_balances_shown ?? false;
    const cash = data?.cash_balances_shown ?? false;
    return (
        <>
            <SectionHeader
                title="Company Ledger"
                icon={<Building2 size={22} />}
                backTo="/ledgers"
            />
            <section
                className="record-table-panel"
                aria-label="Company balances"
            >
                <p className="company-ledger-note">
                    A group company's balance adds up into its parent company. A
                    linked company keeps its own books: its money counts for the
                    parent only once it is paid to the parent.
                </p>
                {overview.error ? (
                    <ErrorState error={overview.error} />
                ) : !data ? (
                    <Loading />
                ) : (
                    <div className="view-all-table-wrap record-table-wrap">
                        <table className="view-all-table record-table company-ledger-table">
                            <thead>
                                <tr>
                                    <th>Company</th>
                                    <th className="numeric">Opening</th>
                                    <th className="numeric">Received</th>
                                    <th className="numeric">Paid</th>
                                    <th className="numeric">Own Balance</th>
                                    {cash && (
                                        <th className="numeric">
                                            Cash in Hand
                                        </th>
                                    )}
                                    {bank && (
                                        <th className="numeric">
                                            Bank Balance
                                        </th>
                                    )}
                                    <th className="numeric">
                                        Combined Balance
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.companies.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={
                                                6 + Number(bank) + Number(cash)
                                            }
                                        >
                                            <p className="muted">
                                                No companies to show.
                                            </p>
                                        </td>
                                    </tr>
                                )}
                                {data.companies.map((row) => {
                                    const linked = row.parent_link === "linked";
                                    return (
                                        <tr
                                            key={row.id}
                                            className={`view-all-row${linked ? " company-ledger-linked" : ""}${row.depth === 0 ? " company-ledger-main" : ""}`}
                                            onClick={() =>
                                                navigate(
                                                    `/company-ledger/${row.id}`,
                                                )
                                            }
                                        >
                                            <td data-label="Company">
                                                <span
                                                    className="company-ledger-name"
                                                    style={{
                                                        paddingLeft:
                                                            row.depth * 22,
                                                    }}
                                                >
                                                    <Link
                                                        to={`/company-ledger/${row.id}`}
                                                        onClick={(event) =>
                                                            event.stopPropagation()
                                                        }
                                                    >
                                                        {row.name}
                                                    </Link>
                                                    {row.depth > 0 && (
                                                        <span
                                                            className={`view-all-badge ${linked ? "inactive" : "active"}`}
                                                        >
                                                            {linked
                                                                ? "Linked – separate"
                                                                : "Group"}
                                                        </span>
                                                    )}
                                                </span>
                                            </td>
                                            <td
                                                data-label="Opening"
                                                className="numeric"
                                            >
                                                <Amount
                                                    value={
                                                        row.own.opening_balance
                                                    }
                                                />
                                            </td>
                                            <td
                                                data-label="Received"
                                                className="numeric"
                                            >
                                                <Amount
                                                    value={
                                                        row.own.total_received
                                                    }
                                                />
                                            </td>
                                            <td
                                                data-label="Paid"
                                                className="numeric"
                                            >
                                                <Amount
                                                    value={row.own.total_paid}
                                                />
                                            </td>
                                            <td
                                                data-label="Own Balance"
                                                className="numeric"
                                            >
                                                <Amount
                                                    value={row.own.balance}
                                                />
                                            </td>
                                            {cash && (
                                                <td
                                                    data-label="Cash in Hand"
                                                    className="numeric"
                                                >
                                                    {row.own.cash_accounts ? (
                                                        <Amount
                                                            value={
                                                                row.own
                                                                    .cash_balance
                                                            }
                                                        />
                                                    ) : (
                                                        "—"
                                                    )}
                                                </td>
                                            )}
                                            {bank && (
                                                <td
                                                    data-label="Bank Balance"
                                                    className="numeric"
                                                >
                                                    {row.own.bank_accounts ? (
                                                        <Amount
                                                            value={
                                                                row.own
                                                                    .bank_balance
                                                            }
                                                        />
                                                    ) : (
                                                        "—"
                                                    )}
                                                </td>
                                            )}
                                            <td
                                                data-label="Combined Balance"
                                                className="numeric"
                                            >
                                                {row.has_group_companies ? (
                                                    <strong>
                                                        <Amount
                                                            value={
                                                                row.consolidated
                                                                    .balance
                                                            }
                                                        />
                                                    </strong>
                                                ) : (
                                                    <Amount
                                                        value={row.own.balance}
                                                    />
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            {data.companies.length > 0 && (
                                <tfoot>
                                    <tr className="company-ledger-total">
                                        <th scope="row">
                                            Total (main companies)
                                        </th>
                                        <td className="numeric">
                                            <Amount
                                                value={
                                                    data.total.opening_balance
                                                }
                                            />
                                        </td>
                                        <td className="numeric">
                                            <Amount
                                                value={
                                                    data.total.total_received
                                                }
                                            />
                                        </td>
                                        <td className="numeric">
                                            <Amount
                                                value={data.total.total_paid}
                                            />
                                        </td>
                                        <td />
                                        {cash && (
                                            <td className="numeric">
                                                <Amount
                                                    value={
                                                        data.total.cash_balance
                                                    }
                                                />
                                            </td>
                                        )}
                                        {bank && (
                                            <td className="numeric">
                                                <Amount
                                                    value={
                                                        data.total.bank_balance
                                                    }
                                                />
                                            </td>
                                        )}
                                        <td className="numeric">
                                            <strong>
                                                <Amount
                                                    value={data.total.balance}
                                                />
                                            </strong>
                                        </td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
            </section>
        </>
    );
}

function CompanyLedgerDetail({ companyId }: { companyId: number }) {
    const [search, setSearch] = useSearchParams();
    const filters = {
        include_group: search.get("include_group") === "1",
        type: search.get("type") ?? "",
        mode: search.get("mode") ?? "",
        from: search.get("from") ?? "",
        to: search.get("to") ?? "",
        page: Number(search.get("page") ?? 1) || 1,
    };
    const updateParams = (changes: Record<string, string>) => {
        const next = new URLSearchParams(search);
        Object.entries(changes).forEach(([key, value]) =>
            value ? next.set(key, value) : next.delete(key),
        );
        if (!("page" in changes)) next.delete("page");
        setSearch(next, { replace: true });
    };
    const ledger = useQuery({
        queryKey: ["company-ledger", companyId, filters],
        queryFn: () =>
            api<{
                data: CompanyLedger;
                meta: {
                    current_page: number;
                    last_page: number;
                    total: number;
                };
            }>(
                `/api/v1/ledgers/companies/${companyId}?${params({
                    include_group: filters.include_group ? 1 : undefined,
                    type: filters.type || undefined,
                    mode: filters.mode || undefined,
                    from: filters.from || undefined,
                    to: filters.to || undefined,
                    page: filters.page > 1 ? filters.page : undefined,
                })}`,
            ),
        placeholderData: keepPreviousData,
    });
    const data = ledger.data?.data;
    const meta = ledger.data?.meta;
    const filtering = Boolean(
        filters.type || filters.mode || filters.from || filters.to,
    );
    const modeOption = paymentModes.find((mode) => mode.key === filters.mode);
    const showCompany = filters.include_group;
    return (
        <>
            <SectionHeader
                title={data ? data.company.name : "Company Ledger"}
                icon={<Building2 size={22} />}
                backTo="/company-ledger"
            />
            {ledger.error ? (
                <ErrorState error={ledger.error} />
            ) : !data ? (
                <Loading />
            ) : (
                <div className="ledger-company">
                    <section
                        className="ledger-totals"
                        aria-label="Ledger totals"
                    >
                        {(
                            [
                                [
                                    "opening",
                                    filters.from
                                        ? `Balance Before ${shortDate(filters.from)}`
                                        : "Opening Balance",
                                    data.summary.opening_balance,
                                    Wallet,
                                ],
                                [
                                    "credit",
                                    "Total Received",
                                    data.summary.total_credit,
                                    TrendUp,
                                ],
                                [
                                    "debit",
                                    "Total Paid",
                                    data.summary.total_debit,
                                    TrendDown,
                                ],
                                [
                                    "closing",
                                    filters.to
                                        ? `Balance As Of ${shortDate(filters.to)}`
                                        : "Closing Balance",
                                    data.summary.closing_balance,
                                    ScaleBalanced,
                                ],
                            ] as const
                        ).map(([kind, label, value, Icon]) => (
                            <div key={kind} className={`ledger-total ${kind}`}>
                                <div className="ledger-total-head">
                                    <span
                                        className="ledger-total-icon"
                                        aria-hidden="true"
                                    >
                                        <Icon size={16} />
                                    </span>
                                    <span className="ledger-total-label">
                                        {label}
                                    </span>
                                </div>
                                <strong
                                    className={`ledger-total-value${value.startsWith("-") ? " negative" : ""}`}
                                >
                                    <span className="ledger-total-currency">
                                        PKR
                                    </span>
                                    {money(value).replace(/^PKR\s*/, "")}
                                </strong>
                                <span className="ledger-total-scope">
                                    {kind === "debit" || kind === "credit"
                                        ? `${data.summary.entry_count} ${data.summary.entry_count === 1 ? "entry" : "entries"}${filtering ? " shown" : ""} · `
                                        : ""}
                                    {data.include_group
                                        ? `${data.companies_included.length} ${data.companies_included.length === 1 ? "company" : "companies"}`
                                        : data.company.name}
                                </span>
                            </div>
                        ))}
                    </section>
                    <section className="record-table-panel" aria-label="Ledger">
                        {data.include_group && (
                            <p className="company-ledger-note">
                                Including: {data.companies_included.join(", ")}
                            </p>
                        )}
                        <div
                            className="ledger-filters"
                            role="group"
                            aria-label="Ledger filters"
                        >
                            <span className="ledger-filters-label">
                                <Filter size={13} aria-hidden="true" /> Filters
                            </span>
                            <label className="company-ledger-include">
                                <input
                                    type="checkbox"
                                    checked={filters.include_group}
                                    onChange={(event) =>
                                        updateParams({
                                            include_group: event.target.checked
                                                ? "1"
                                                : "",
                                        })
                                    }
                                />
                                Include group companies
                            </label>
                            <div
                                className="ledger-roles"
                                role="group"
                                aria-label="Transaction direction"
                            >
                                {(
                                    [
                                        ["", "All"],
                                        ["credit", "Received"],
                                        ["debit", "Paid"],
                                    ] as const
                                ).map(([value, label]) => (
                                    <button
                                        key={value || "all"}
                                        type="button"
                                        className={`ledger-role ledger-direction ${value || "all"}`}
                                        aria-pressed={filters.type === value}
                                        onClick={() =>
                                            updateParams({ type: value })
                                        }
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <div className="ledger-filter-mode">
                                <OptionSelect
                                    id="company-ledger-filter-mode"
                                    label="Mode of transaction"
                                    value={modeOption?.value ?? null}
                                    options={paymentModes}
                                    placeholder="All modes"
                                    searchPlaceholder="Search modes…"
                                    clearable
                                    onChange={(value) =>
                                        updateParams({
                                            mode:
                                                paymentModes.find(
                                                    (item) =>
                                                        item.value === value,
                                                )?.key ?? "",
                                        })
                                    }
                                />
                            </div>
                            <label className="ledger-filter-date">
                                <span>From</span>
                                <DateInput
                                    value={filters.from}
                                    max={filters.to || undefined}
                                    aria-label="From date"
                                    onChange={(value) =>
                                        updateParams({ from: value })
                                    }
                                />
                            </label>
                            <label className="ledger-filter-date">
                                <span>To</span>
                                <DateInput
                                    value={filters.to}
                                    min={filters.from || undefined}
                                    aria-label="To date"
                                    onChange={(value) =>
                                        updateParams({ to: value })
                                    }
                                />
                            </label>
                            {filtering && (
                                <button
                                    type="button"
                                    className="btn secondary ledger-filters-clear"
                                    onClick={() =>
                                        updateParams({
                                            type: "",
                                            mode: "",
                                            from: "",
                                            to: "",
                                        })
                                    }
                                >
                                    <X size={13} aria-hidden="true" /> Clear
                                </button>
                            )}
                        </div>
                        <div
                            className="view-all-table-wrap record-table-wrap"
                            role="region"
                            aria-label="Ledger entries"
                        >
                            <table className="view-all-table record-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        {showCompany && <th>Company</th>}
                                        <th>Party</th>
                                        <th>Role</th>
                                        <th>Particulars</th>
                                        <th>Mode</th>
                                        <th className="numeric">Received</th>
                                        <th className="numeric">Paid</th>
                                        <th className="numeric">Balance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.entries.length === 0 && (
                                        <tr>
                                            <td colSpan={showCompany ? 9 : 8}>
                                                <p className="muted">
                                                    {filtering
                                                        ? "No ledger entries match these filters."
                                                        : "No ledger entries yet."}
                                                </p>
                                            </td>
                                        </tr>
                                    )}
                                    {data.entries.map((entry) => (
                                        <tr key={entry.id}>
                                            <td
                                                data-label="Date"
                                                className="record-nowrap-cell"
                                            >
                                                {shortDate(
                                                    entry.transaction_date,
                                                )}
                                            </td>
                                            {showCompany && (
                                                <td data-label="Company">
                                                    {entry.company_name ?? "—"}
                                                </td>
                                            )}
                                            <td data-label="Party">
                                                {entry.khata_name ?? "—"}
                                            </td>
                                            <td data-label="Role">
                                                {entry.business_role_name ??
                                                    "—"}
                                            </td>
                                            <td data-label="Particulars">
                                                <span className="ledger-particulars">
                                                    {entry.particulars}
                                                </span>
                                                {entry.notes && (
                                                    <span className="muted">
                                                        {" "}
                                                        · {entry.notes}
                                                    </span>
                                                )}
                                            </td>
                                            <td data-label="Mode">
                                                {entry.payment_mode_label}
                                            </td>
                                            <td
                                                data-label="Received"
                                                className="numeric"
                                            >
                                                {entry.credit
                                                    ? money(entry.credit)
                                                    : ""}
                                            </td>
                                            <td
                                                data-label="Paid"
                                                className="numeric"
                                            >
                                                {entry.debit
                                                    ? money(entry.debit)
                                                    : ""}
                                            </td>
                                            <td
                                                data-label="Balance"
                                                className="numeric"
                                            >
                                                <Amount value={entry.balance} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {meta && meta.last_page > 1 && (
                            <div className="company-ledger-pages">
                                <button
                                    type="button"
                                    className="btn secondary"
                                    disabled={meta.current_page <= 1}
                                    aria-label="Previous page"
                                    onClick={() =>
                                        updateParams({
                                            page: String(meta.current_page - 1),
                                        })
                                    }
                                >
                                    <ChevronLeft size={14} />
                                </button>
                                <span>
                                    Page {meta.current_page} of {meta.last_page}
                                </span>
                                <button
                                    type="button"
                                    className="btn secondary"
                                    disabled={
                                        meta.current_page >= meta.last_page
                                    }
                                    aria-label="Next page"
                                    onClick={() =>
                                        updateParams({
                                            page: String(meta.current_page + 1),
                                        })
                                    }
                                >
                                    <ChevronRight size={14} />
                                </button>
                            </div>
                        )}
                    </section>
                </div>
            )}
        </>
    );
}
