import { useState, type ReactNode } from "react";
import {
    Link,
    useNavigate,
    useParams,
    useSearchParams,
} from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
    ChevronLeft,
    ChevronRight,
    Coins,
    Filter,
    Plus,
    ScaleBalanced,
    TrendDown,
    TrendUp,
    Users,
    Wallet,
    X,
} from "../components/icons";
import {
    Empty,
    ErrorState,
    Loading,
    Modal,
    SectionHeader,
} from "../components/ui";
import { DateInput } from "../components/DateInput";
import { OptionSelect } from "../components/OptionSelect";
import { PaymentVoucherForm } from "../components/PaymentVoucherForm";
import { RecordForm } from "../components/RecordForm";
import { RecordDetails } from "../components/Records";
import { shortDate } from "../components/BankStatements";
import { api, managementApi, params } from "../lib/api";
import {
    CASH_TYPES,
    moneyIn,
    showsCashBalances,
    todayIso,
    useCashSummary,
    type CashAccountBalance,
    type CashSummary,
} from "../lib/cash";
import { useSession } from "../lib/session";
import type { RecordData } from "../lib/types";

type BookEntry = {
    key: string;
    entry_date: string;
    office_change: string;
    amanat_change: string;
    office_balance: string;
    amanat_balance: string;
    total_balance: string;
    held: string | null;
    cash_entry_id: number | null;
    voucher_id: number | null;
    label: string;
    details: string | null;
    notes: string | null;
    entered_by: string | null;
};

type Book = {
    account: {
        id: number;
        name: string;
        company_name: string | null;
        city_name: string | null;
        currency: string;
        status: boolean;
    };
    person_name: string | null;
    summary: Record<string, string>;
    entries: BookEntry[];
};

/** What can be entered, in the words staff use, grouped by where the money goes. */
const ENTRY_CHOICES: {
    title: string;
    choices: {
        label: string;
        hint: string;
        type?: string;
        direction?: "received" | "paid";
    }[];
}[] = [
    {
        title: "Office cash",
        choices: [
            {
                label: "Received from Party",
                hint: "A party gave cash. Also goes to its khata.",
                direction: "received",
            },
            {
                label: "Paid to Party",
                hint: "Cash given to a party. Also goes to its khata.",
                direction: "paid",
            },
            {
                label: "Office Expense",
                hint: "Paid from the office, such as rent, tea or fuel.",
                type: CASH_TYPES.officeExpense,
            },
        ],
    },
    {
        title: "Amanat with people",
        choices: [
            {
                label: "Amanat Given",
                hint: "Cash handed to a person. It stays in their name.",
                type: CASH_TYPES.amanatGiven,
            },
            {
                label: "Amanat Spent",
                hint: "The person told you what they spent it on.",
                type: CASH_TYPES.amanatSpent,
            },
            {
                label: "Amanat Returned",
                hint: "The person gave leftover cash back to the office.",
                type: CASH_TYPES.amanatReturned,
            },
        ],
    },
    {
        title: "Bank and other cash accounts",
        choices: [
            {
                label: "Withdrawn from Bank",
                hint: "Cash brought from the bank to the office.",
                type: CASH_TYPES.bankWithdrawal,
            },
            {
                label: "Deposited in Bank",
                hint: "Office cash put into a bank account.",
                type: CASH_TYPES.bankDeposit,
            },
            {
                label: "Transfer Between Cash",
                hint: "From one cash account to another, such as Pindi to Sost.",
                type: CASH_TYPES.transfer,
            },
        ],
    },
];

function Amount({ value, currency }: { value: string; currency: string }) {
    return (
        <span className={value.startsWith("-") ? "negative-amount" : ""}>
            {moneyIn(currency, value)}
        </span>
    );
}

/** A change with its sign, or nothing when the entry didn't touch this side. */
function Change({ value }: { value: string }) {
    if (Number(value) === 0) return null;
    const out = value.startsWith("-");
    return (
        <span className={out ? "negative-amount" : "cash-in-amount"}>
            {out ? "−" : "+"}
            {moneyIn("", value.replace("-", "")).replace(/^PKR\s*/, "")}
        </span>
    );
}

/**
 * Cash in Hand: what is in the office and what people hold as amanat, kept apart from bank balances and per company.
 * Opening a cash account shows its book.
 */
export function CashPage() {
    const { accountId } = useParams();
    const { session } = useSession();
    if (!showsCashBalances(session)) {
        return (
            <>
                <SectionHeader
                    title="Cash in Hand"
                    icon={<Coins size={22} />}
                />
                <Empty
                    title="Cash balances are hidden for you"
                    description="Ask an administrator if you need to see them."
                />
            </>
        );
    }
    return accountId ? (
        <CashBook key={accountId} accountId={Number(accountId)} />
    ) : (
        <CashOverview />
    );
}

/** The "New Cash Entry" button: first what happened, then only the fields that needs. */
function NewCashEntry({ accountId }: { accountId?: number }) {
    const { session } = useSession();
    const [step, setStep] = useState<
        null | "choose" | { type: string } | { direction: "received" | "paid" }
    >(null);
    const [dirty, setDirty] = useState(false);
    const canEnter = !!session.entities["cash-entries"]?.capabilities.create;
    const canPay = session.permissions.includes("ledgers.create");
    if (!canEnter && !canPay) return null;
    const close = () => {
        setStep(null);
        setDirty(false);
    };
    const groups = ENTRY_CHOICES.map((group) => ({
        ...group,
        choices: group.choices.filter((choice) =>
            choice.type ? canEnter : canPay,
        ),
    })).filter((group) => group.choices.length > 0);
    return (
        <>
            <button
                type="button"
                className="btn primary"
                onClick={() => setStep("choose")}
            >
                <Plus size={15} aria-hidden="true" /> New Cash Entry
            </button>
            {step === "choose" && (
                <Modal
                    open
                    wide
                    onClose={close}
                    title="New Cash Entry"
                    description="What happened with the cash?"
                >
                    <div className="cash-choices">
                        {groups.map((group) => (
                            <section key={group.title}>
                                <h3>{group.title}</h3>
                                <div className="cash-choice-list">
                                    {group.choices.map((choice) => (
                                        <button
                                            key={choice.label}
                                            type="button"
                                            className="cash-choice"
                                            onClick={() =>
                                                setStep(
                                                    choice.type
                                                        ? { type: choice.type }
                                                        : {
                                                              direction:
                                                                  choice.direction!,
                                                          },
                                                )
                                            }
                                        >
                                            <strong>{choice.label}</strong>
                                            <span>{choice.hint}</span>
                                        </button>
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                </Modal>
            )}
            {step !== null && typeof step === "object" && "type" in step && (
                <Modal
                    open
                    wide
                    title="New Cash Entry"
                    onClose={() => {
                        if (
                            !dirty ||
                            window.confirm("Discard unsaved changes?")
                        )
                            close();
                    }}
                >
                    <RecordForm
                        entity="cash-entries"
                        defaults={{
                            type: step.type,
                            entry_date: todayIso(),
                            cash_account_id: accountId ?? null,
                        }}
                        onDirty={setDirty}
                        onDone={(saved) => {
                            if (
                                saved ||
                                !dirty ||
                                window.confirm("Discard unsaved changes?")
                            )
                                close();
                        }}
                    />
                </Modal>
            )}
            {step !== null &&
                typeof step === "object" &&
                "direction" in step && (
                    <PaymentVoucherForm
                        openedFrom="party"
                        prefill={{
                            direction: step.direction,
                            cashAccountId: accountId ?? null,
                        }}
                        onClose={close}
                    />
                )}
        </>
    );
}

function CashOverview() {
    const { session } = useSession();
    const summary = useCashSummary();
    const data = summary.data?.data;
    const canAddAccount =
        !!session.entities["cash-accounts"]?.capabilities.create;
    return (
        <>
            <SectionHeader
                title="Cash in Hand"
                icon={<Coins size={22} />}
                actions={
                    data && data.accounts.length > 0 ? (
                        <NewCashEntry
                            accountId={
                                data.accounts.length === 1
                                    ? data.accounts[0].id
                                    : undefined
                            }
                        />
                    ) : undefined
                }
            />
            <nav className="cash-links" aria-label="Cash lists">
                <Link className="company-ledger-link" to="/cash-accounts">
                    Cash Accounts
                </Link>
                {session.entities["cash-entries"]?.capabilities.view && (
                    <Link className="company-ledger-link" to="/cash-entries">
                        All Cash Entries
                    </Link>
                )}
                {session.entities["expense-categories"]?.capabilities.view && (
                    <Link
                        className="company-ledger-link"
                        to="/expense-categories"
                    >
                        Expense Categories
                    </Link>
                )}
            </nav>
            {summary.error ? (
                <ErrorState error={summary.error} />
            ) : !data ? (
                <Loading />
            ) : data.accounts.length === 0 ? (
                <Empty
                    title="No cash accounts yet"
                    description="Add one for each place you keep cash, such as Pindi Cash, with its company and the cash it starts with."
                    action={
                        canAddAccount ? (
                            <Link className="btn primary" to="/cash-accounts">
                                <Plus size={15} aria-hidden="true" /> Add Cash
                                Account
                            </Link>
                        ) : undefined
                    }
                />
            ) : (
                <div className="cash-sections">
                    <AccountTable accounts={data.accounts} />
                    <AmanatTable accounts={data.accounts} />
                    <CompanyTable data={data} />
                </div>
            )}
        </>
    );
}

function CashTable({
    title,
    note,
    headings,
    children,
}: {
    title: string;
    note: string;
    /** Column headings; the ones in `numeric` are amounts. */
    headings: { label: string; numeric?: boolean }[];
    children: ReactNode;
}) {
    return (
        <section className="record-table-panel cash-table" aria-label={title}>
            <header>
                <h2>{title}</h2>
                <p>{note}</p>
            </header>
            <div className="view-all-table-wrap record-table-wrap">
                <table className="view-all-table record-table company-ledger-table">
                    <thead>
                        <tr>
                            {headings.map((heading) => (
                                <th
                                    key={heading.label}
                                    className={
                                        heading.numeric ? "numeric" : undefined
                                    }
                                >
                                    {heading.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>{children}</tbody>
                </table>
            </div>
        </section>
    );
}

function AccountTable({ accounts }: { accounts: CashAccountBalance[] }) {
    const navigate = useNavigate();
    return (
        <CashTable
            title="Cash Accounts"
            note="Click an account to open its cash book."
            headings={[
                { label: "Cash Account" },
                { label: "Company" },
                { label: "City" },
                { label: "Office Cash", numeric: true },
                { label: "Amanat", numeric: true },
                { label: "Cash in Hand", numeric: true },
            ]}
        >
            {accounts.map((account) => (
                <tr
                    key={account.id}
                    className="view-all-row"
                    onClick={() => navigate(`/cash/${account.id}`)}
                >
                    <td data-label="Cash Account">
                        <span className="company-ledger-name">
                            <Link
                                to={`/cash/${account.id}`}
                                onClick={(event) => event.stopPropagation()}
                            >
                                {account.name}
                            </Link>
                        </span>
                    </td>
                    <td data-label="Company">{account.company_name ?? "—"}</td>
                    <td data-label="City">{account.city_name ?? "—"}</td>
                    {(["office", "amanat", "total"] as const).map((key) => (
                        <td
                            key={key}
                            data-label={
                                {
                                    office: "Office Cash",
                                    amanat: "Amanat",
                                    total: "Cash in Hand",
                                }[key]
                            }
                            className="numeric"
                        >
                            <Amount
                                value={account[key]}
                                currency={account.currency}
                            />
                        </td>
                    ))}
                </tr>
            ))}
        </CashTable>
    );
}

function AmanatTable({ accounts }: { accounts: CashAccountBalance[] }) {
    const navigate = useNavigate();
    const rows = accounts.flatMap((account) =>
        account.holders.map((holder) => ({ account, holder })),
    );
    return (
        <CashTable
            title="Amanat"
            note="Cash people are holding until they return it or tell you what they spent. Click a person to see their history."
            headings={[
                { label: "Person" },
                { label: "Cash Account" },
                { label: "Company" },
                { label: "Holding", numeric: true },
            ]}
        >
            {rows.length === 0 && (
                <tr>
                    <td colSpan={4}>
                        <p className="muted">Nobody is holding amanat.</p>
                    </td>
                </tr>
            )}
            {rows.map(({ account, holder }) => {
                const path = `/cash/${account.id}?person_id=${holder.person_id}`;
                return (
                    <tr
                        key={`${account.id}-${holder.person_id}`}
                        className="view-all-row"
                        onClick={() => navigate(path)}
                    >
                        <td data-label="Person">
                            <span className="company-ledger-name">
                                <Link
                                    to={path}
                                    onClick={(event) => event.stopPropagation()}
                                >
                                    {holder.person_name ?? "—"}
                                </Link>
                            </span>
                        </td>
                        <td data-label="Cash Account">{account.name}</td>
                        <td data-label="Company">
                            {account.company_name ?? "—"}
                        </td>
                        <td data-label="Holding" className="numeric">
                            <Amount
                                value={holder.amount}
                                currency={account.currency}
                            />
                        </td>
                    </tr>
                );
            })}
        </CashTable>
    );
}

function CompanyTable({ data }: { data: CashSummary }) {
    return (
        <CashTable
            title="Company Totals"
            note="Cash in Hand is office cash plus amanat. Bank balances are shown beside it and never added to it."
            headings={[
                { label: "Company" },
                { label: "Office Cash", numeric: true },
                { label: "Amanat", numeric: true },
                { label: "Cash in Hand", numeric: true },
                ...(data.bank_balances_shown
                    ? [{ label: "Bank Balance", numeric: true }]
                    : []),
            ]}
        >
            {data.companies.map((row) => (
                <tr key={`${row.company_id}-${row.currency}`}>
                    <td data-label="Company">{row.company_name}</td>
                    {(
                        [
                            ["Office Cash", row.office],
                            ["Amanat", row.amanat],
                            ["Cash in Hand", row.cash],
                        ] as const
                    ).map(([label, value]) => (
                        <td key={label} data-label={label} className="numeric">
                            {row.cash_accounts ? (
                                <Amount value={value} currency={row.currency} />
                            ) : (
                                "—"
                            )}
                        </td>
                    ))}
                    {data.bank_balances_shown && (
                        <td data-label="Bank Balance" className="numeric">
                            {row.bank !== null && row.bank_accounts ? (
                                <Amount
                                    value={row.bank}
                                    currency={row.currency}
                                />
                            ) : (
                                "—"
                            )}
                        </td>
                    )}
                </tr>
            ))}
        </CashTable>
    );
}

function CashBook({ accountId }: { accountId: number }) {
    const { session } = useSession();
    const [search, setSearch] = useSearchParams();
    const [opened, setOpened] = useState<BookEntry | null>(null);
    const filters = {
        from: search.get("from") ?? "",
        to: search.get("to") ?? "",
        person_id: search.get("person_id") ?? "",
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
    const book = useQuery({
        queryKey: ["cash", "book", accountId, filters],
        queryFn: () =>
            api<{
                data: Book;
                meta: { current_page: number; last_page: number };
            }>(
                `/api/v1/cash/accounts/${accountId}/book?${params({
                    from: filters.from || undefined,
                    to: filters.to || undefined,
                    person_id: filters.person_id || undefined,
                    page: filters.page > 1 ? filters.page : undefined,
                    order: "desc",
                })}`,
            ),
        placeholderData: keepPreviousData,
    });
    const account = useCashSummary().data?.data.accounts.find(
        (item) => item.id === accountId,
    );
    const data = book.data?.data;
    const meta = book.data?.meta;
    const currency = data?.account.currency ?? "PKR";
    const personId = Number(filters.person_id) || null;
    // Keeps the last answer on screen while a filter loads, so the columns follow the answer and not the filter.
    const forPerson = !!data && data.person_name !== null;
    const people = (account?.holders ?? []).map((holder) => ({
        value: holder.person_id,
        label: holder.person_name ?? `Person #${holder.person_id}`,
    }));
    if (
        personId &&
        data?.person_name &&
        !people.some((option) => option.value === personId)
    )
        people.push({ value: personId, label: data.person_name });
    const filtering = !!(filters.from || filters.to || filters.person_id);
    const summary = data?.summary ?? {};
    const before = filters.from
        ? `Before ${shortDate(filters.from)}`
        : "Opening Balance";
    const tiles = forPerson
        ? ([
              ["opening", "Amanat Given", summary.given, Wallet],
              ["debit", "Spent", summary.spent, TrendDown],
              ["credit", "Returned", summary.returned, TrendUp],
              ["closing", "Still Holding", summary.held, ScaleBalanced],
          ] as const)
        : ([
              ["opening", before, summary.opening_total, Wallet],
              ["office", "Office Cash", summary.closing_office, Coins],
              ["amanat", "Amanat with People", summary.closing_amanat, Users],
              [
                  "closing",
                  "Total Cash in Hand",
                  summary.closing_total,
                  ScaleBalanced,
              ],
          ] as const);
    const canOpen = (entry: BookEntry) =>
        !!entry.cash_entry_id ||
        (!!entry.voucher_id && session.permissions.includes("ledgers.update"));
    const columns = forPerson ? 5 : 8;
    return (
        <>
            <SectionHeader
                title={data?.account.name ?? "Cash Book"}
                icon={<Coins size={22} />}
                backTo="/cash"
                actions={
                    data?.account.status ? (
                        <NewCashEntry accountId={accountId} />
                    ) : undefined
                }
            />
            {book.error ? (
                <ErrorState error={book.error} />
            ) : !data ? (
                <Loading />
            ) : (
                <div className="ledger-company">
                    <section className="ledger-totals" aria-label="Cash totals">
                        {tiles.map(([kind, label, value, Icon]) => (
                            <div key={label} className={`ledger-total ${kind}`}>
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
                                    className={`ledger-total-value${value?.startsWith("-") ? " negative" : ""}`}
                                >
                                    <span className="ledger-total-currency">
                                        {currency}
                                    </span>
                                    {moneyIn("", value).replace(/^PKR\s*/, "")}
                                </strong>
                                <span className="ledger-total-scope">
                                    {forPerson
                                        ? data.person_name
                                        : [
                                              data.account.company_name,
                                              data.account.city_name,
                                          ]
                                              .filter(Boolean)
                                              .join(" · ")}
                                </span>
                            </div>
                        ))}
                    </section>
                    <section
                        className="record-table-panel"
                        aria-label="Cash book"
                    >
                        <div
                            className="ledger-filters"
                            role="group"
                            aria-label="Cash book filters"
                        >
                            <span className="ledger-filters-label">
                                <Filter size={13} aria-hidden="true" /> Filters
                            </span>
                            <div className="ledger-filter-mode">
                                <OptionSelect
                                    id="cash-book-person"
                                    label="Person holding amanat"
                                    value={personId}
                                    options={people}
                                    placeholder="All entries"
                                    searchPlaceholder="Search people…"
                                    clearable
                                    onChange={(value) =>
                                        updateParams({
                                            person_id: value
                                                ? String(value)
                                                : "",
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
                                            from: "",
                                            to: "",
                                            person_id: "",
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
                            aria-label="Cash book entries"
                        >
                            <table className="view-all-table record-table company-ledger-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Entry</th>
                                        <th>Details</th>
                                        {!forPerson && (
                                            <th className="numeric">Office</th>
                                        )}
                                        <th className="numeric">Amanat</th>
                                        {forPerson ? (
                                            <th className="numeric">Holding</th>
                                        ) : (
                                            <>
                                                <th className="numeric">
                                                    Office Balance
                                                </th>
                                                <th className="numeric">
                                                    Amanat Balance
                                                </th>
                                                <th className="numeric">
                                                    Total
                                                </th>
                                            </>
                                        )}
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.entries.length === 0 && (
                                        <tr>
                                            <td colSpan={columns}>
                                                <p className="muted">
                                                    {filtering
                                                        ? "No cash entries match these filters."
                                                        : "No cash entries yet."}
                                                </p>
                                            </td>
                                        </tr>
                                    )}
                                    {data.entries.map((entry) => (
                                        <tr
                                            key={entry.key}
                                            className={
                                                canOpen(entry)
                                                    ? "view-all-row"
                                                    : undefined
                                            }
                                            onClick={
                                                canOpen(entry)
                                                    ? () => setOpened(entry)
                                                    : undefined
                                            }
                                        >
                                            <td
                                                data-label="Date"
                                                className="record-nowrap-cell"
                                            >
                                                {shortDate(entry.entry_date)}
                                            </td>
                                            <td data-label="Entry">
                                                {canOpen(entry) ? (
                                                    <button
                                                        type="button"
                                                        className="text-button"
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            setOpened(entry);
                                                        }}
                                                    >
                                                        {entry.label}
                                                    </button>
                                                ) : (
                                                    entry.label
                                                )}
                                            </td>
                                            <td data-label="Details">
                                                {[entry.details, entry.notes]
                                                    .filter(Boolean)
                                                    .join(" · ") || "—"}
                                            </td>
                                            {!forPerson && (
                                                <td
                                                    data-label="Office"
                                                    className="numeric"
                                                >
                                                    <Change
                                                        value={
                                                            entry.office_change
                                                        }
                                                    />
                                                </td>
                                            )}
                                            <td
                                                data-label="Amanat"
                                                className="numeric"
                                            >
                                                <Change
                                                    value={entry.amanat_change}
                                                />
                                            </td>
                                            {(forPerson
                                                ? ([
                                                      [
                                                          "Holding",
                                                          entry.held ?? "0.00",
                                                      ],
                                                  ] as const)
                                                : ([
                                                      [
                                                          "Office Balance",
                                                          entry.office_balance,
                                                      ],
                                                      [
                                                          "Amanat Balance",
                                                          entry.amanat_balance,
                                                      ],
                                                      [
                                                          "Total",
                                                          entry.total_balance,
                                                      ],
                                                  ] as const)
                                            ).map(([label, value]) => (
                                                <td
                                                    key={label}
                                                    data-label={label}
                                                    className="numeric"
                                                >
                                                    <Amount
                                                        value={value}
                                                        currency={currency}
                                                    />
                                                </td>
                                            ))}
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
            {opened?.cash_entry_id && (
                <CashEntryModal
                    id={opened.cash_entry_id}
                    title={opened.label}
                    onClose={() => setOpened(null)}
                />
            )}
            {opened?.voucher_id && (
                <PaymentVoucherForm
                    voucherId={opened.voucher_id}
                    openedFrom="party"
                    onClose={() => setOpened(null)}
                />
            )}
        </>
    );
}

/** One saved entry with its Edit and Delete buttons, opened from the book. */
function CashEntryModal({
    id,
    title,
    onClose,
}: {
    id: number;
    title: string;
    onClose: () => void;
}) {
    const record = useQuery({
        queryKey: ["record", "cash-entries", String(id)],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/cash-entries/${id}`),
    });
    return (
        <Modal open wide onClose={onClose} title={title}>
            {record.error ? (
                <ErrorState error={record.error} />
            ) : !record.data ? (
                <Loading />
            ) : (
                <RecordDetails
                    entity="cash-entries"
                    record={record.data.data}
                    onClose={onClose}
                />
            )}
        </Modal>
    );
}
