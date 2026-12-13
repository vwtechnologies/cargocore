import { BankTransactions } from "../components/BankTransactions";
import { useMemo, useState } from "react";
import {
    Link,
    useNavigate,
    useParams,
    useSearchParams,
} from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, dateTime, display, money } from "../lib/api";
import type { RecordData } from "../lib/types";
import {
    accountCategoryKeys,
    bankAccountCategories,
    CategoryBadges,
} from "../components/BankAccountSummary";
import {
    BankStatementsSection,
    categoryLabel,
    ImportStatementModal,
    shortDate,
} from "../components/BankStatements";
import { useSession } from "../lib/session";
import {
    BalanceBreakdown,
    BalanceHero,
    BalanceIssues,
    BalanceStatusBadge,
    useAccountBalance,
    type AccountBalanceSummary,
} from "../components/AccountBalance";
import {
    Empty,
    ErrorState,
    Loading,
    Pagination,
    SectionHeader,
} from "../components/ui";
import {
    ChevronRight,
    CreditCard,
    ExternalLink,
    FileText,
    Search,
    Upload,
} from "../components/icons";

/** One bank account as listed by the statements overview, with its statement counts. */
export type StatementAccount = RecordData & {
    id: number;
    account_title: string | null;
    short_title: string | null;
    account_number: string | null;
    iban: string | null;
    bank_name: string | null;
    branch_name: string | null;
    person_name?: string | null;
    statements_count: number;
    /** How many of the account's statements were imported under each category. */
    statement_categories?: Record<string, number>;
    statements_max_period_to: string | null;
    statements_max_created_at: string | null;
    balance?: AccountBalanceSummary;
};

/** Adds up calculated balances exactly, in cents; accounts without a balance are left out. */
export function totalBalance(accounts: StatementAccount[]): {
    total: string;
    counted: number;
} {
    let cents = 0n;
    let counted = 0;
    for (const account of accounts) {
        const value = account.balance?.calculated_balance;
        if (!value) {
            continue;
        }
        const negative = value.startsWith("-");
        const [whole, fraction = ""] = value.replace("-", "").split(".");
        const amount =
            BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
        cents += negative ? -amount : amount;
        counted++;
    }
    const negative = cents < 0n;
    const absolute = negative ? -cents : cents;
    return {
        total: `${negative ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`,
        counted,
    };
}

export type StatementCategory =
    "all" | (typeof bankAccountCategories)[number][0] | "none";

/** Category filters above the table: every category, then accounts without one. */
export const statementCategories: [StatementCategory, string][] = [
    ["all", "All Accounts"],
    ["is_our_account", "Our Accounts"],
    ["is_cheque", "Cheque"],
    ["is_beneficiary", "Beneficiary"],
    ["is_employee", "Employee"],
    ["is_company", "Company"],
    ["is_other", "Other"],
    ["none", "No Category"],
];

const pageSize = 25;

function inCategory(account: StatementAccount, category: StatementCategory) {
    if (category === "all") {
        return true;
    }
    if (category === "none") {
        return !bankAccountCategories.some(([flag]) => account[flag] === true);
    }
    return account[category] === true;
}

/** Accounts matching the search text (title, number, IBAN, bank or branch) and the chosen category. */
export function filterStatementAccounts(
    accounts: StatementAccount[],
    search: string,
    category: StatementCategory,
): StatementAccount[] {
    const term = search.trim().toLowerCase();
    return accounts.filter(
        (account) =>
            inCategory(account, category) &&
            (!term ||
                [
                    account.account_title,
                    account.short_title,
                    account.account_number,
                    account.iban,
                    account.bank_name,
                    account.branch_name,
                    account.person_name,
                ].some((value) => value?.toLowerCase().includes(term))),
    );
}

/** How many of the searched accounts fall in each category, for the filter buttons. */
export function countStatementCategories(
    accounts: StatementAccount[],
    search: string,
): Record<StatementCategory, number> {
    return Object.fromEntries(
        statementCategories.map(([key]) => [
            key,
            filterStatementAccounts(accounts, search, key).length,
        ]),
    ) as Record<StatementCategory, number>;
}

function useStatementAccounts() {
    return useQuery({
        queryKey: ["bank-statements-accounts"],
        queryFn: () =>
            api<{ data: StatementAccount[] }>(
                "/api/v1/bank-statements/accounts",
            ),
    });
}

/** Bank statements by account: the account register, or one account's statements. */
/** The account's statement count; with a category chosen, only the statements imported under that category. */
function StatementCount({
    account,
    category,
}: {
    account: StatementAccount;
    category: string | null;
}) {
    const count = category
        ? (account.statement_categories?.[category] ?? 0)
        : account.statements_count;
    return (
        <span
            className={count ? "statement-count" : "statement-count none"}
            title={
                category
                    ? `${count} of ${account.statements_count} statements imported as ${categoryLabel(category)}`
                    : undefined
            }
        >
            {count}
        </span>
    );
}

export function BankStatementsPage() {
    const { accountId } = useParams();
    return accountId ? (
        <AccountStatements accountId={Number(accountId)} />
    ) : (
        <StatementAccountsOverview />
    );
}

function StatementAccountsOverview() {
    const navigate = useNavigate();
    const accounts = useStatementAccounts();
    const [searchParams, setSearchParams] = useSearchParams();
    const category = (statementCategories.find(
        ([key]) => key === searchParams.get("category"),
    )?.[0] ?? "all") as StatementCategory;
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [importing, setImporting] = useState(false);
    const { session } = useSession();
    const canImport = session.permissions.includes("bank-statements.create");
    const all = useMemo(() => accounts.data?.data ?? [], [accounts.data]);
    const counts = useMemo(
        () => countStatementCategories(all, search),
        [all, search],
    );
    const filtered = useMemo(
        () => filterStatementAccounts(all, search, category),
        [all, search, category],
    );
    const last = Math.max(1, Math.ceil(filtered.length / pageSize));
    const current = Math.min(page, last);
    const rows = filtered.slice((current - 1) * pageSize, current * pageSize);
    const total = useMemo(() => totalBalance(filtered), [filtered]);
    const isCategoryKey = category !== "all" && category !== "none";
    const open = (account: StatementAccount) =>
        navigate(
            `/bank-statements/${account.id}${isCategoryKey ? `?category=${category}` : ""}`,
        );

    function chooseCategory(next: StatementCategory) {
        setPage(1);
        setSearchParams(next === "all" ? {} : { category: next }, {
            replace: true,
        });
    }

    return (
        <>
            <SectionHeader
                title="Bank Statements"
                icon={<FileText size={22} />}
                actions={
                    canImport ? (
                        <button
                            type="button"
                            className="btn primary"
                            onClick={() => setImporting(true)}
                        >
                            <Upload size={15} aria-hidden="true" /> Import
                            Statement
                        </button>
                    ) : undefined
                }
            />
            {importing && (
                <ImportStatementModal
                    onClose={() => setImporting(false)}
                    onImported={(accountId) => {
                        setImporting(false);
                        navigate(`/bank-statements/${accountId}`);
                    }}
                />
            )}
            <section className="panel statement-register">
                <div className="table-toolbar statement-register-toolbar">
                    <div className="search-input">
                        <Search size={16} />
                        <input
                            value={search}
                            onChange={(event) => {
                                setSearch(event.target.value);
                                setPage(1);
                            }}
                            placeholder="Search title, person, account number, IBAN or bank…"
                            aria-label="Search bank accounts"
                        />
                    </div>
                    <div
                        className="statement-category-tabs"
                        role="group"
                        aria-label="Account category"
                    >
                        {statementCategories.map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={category === key}
                                onClick={() => chooseCategory(key)}
                            >
                                {label}
                                <span>{counts[key]}</span>
                            </button>
                        ))}
                    </div>
                </div>
                {accounts.error ? (
                    <ErrorState
                        error={accounts.error}
                        retry={() => void accounts.refetch()}
                    />
                ) : accounts.isPending ? (
                    <Loading />
                ) : !filtered.length ? (
                    <Empty
                        title={
                            all.length
                                ? "No matching accounts"
                                : "No bank accounts yet"
                        }
                        description={
                            all.length
                                ? "Try another search or category."
                                : "Add a bank account first, then import its statements here."
                        }
                    />
                ) : (
                    <>
                        <div className="table-scroll statement-register-table">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Account Title</th>
                                        <th>Account Number</th>
                                        <th>IBAN</th>
                                        <th>Bank / Branch</th>
                                        <th>Categories</th>
                                        <th className="numeric">Statements</th>
                                        <th className="numeric">
                                            Current Balance
                                        </th>
                                        <th>Balance As Of</th>
                                        <th>Last Import</th>
                                        <th aria-label="Open" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((account) => (
                                        <tr
                                            key={account.id}
                                            tabIndex={0}
                                            aria-label={`Open statements for ${display(account.account_title)}`}
                                            onClick={() => open(account)}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter") {
                                                    open(account);
                                                }
                                            }}
                                        >
                                            <td>
                                                <strong>
                                                    {display(
                                                        account.account_title,
                                                    )}
                                                </strong>
                                                {account.person_name && (
                                                    <small className="muted block">
                                                        {account.person_name}
                                                    </small>
                                                )}
                                            </td>
                                            <td className="code-value nowrap">
                                                {display(
                                                    account.account_number,
                                                )}
                                            </td>
                                            <td className="code-value nowrap">
                                                {display(account.iban)}
                                            </td>
                                            <td>
                                                {display(account.bank_name)}
                                                {account.branch_name && (
                                                    <small className="muted block">
                                                        {account.branch_name}
                                                    </small>
                                                )}
                                            </td>
                                            <td>
                                                <CategoryBadges
                                                    keys={accountCategoryKeys(
                                                        account,
                                                    )}
                                                />
                                            </td>
                                            <td className="numeric">
                                                <StatementCount
                                                    account={account}
                                                    category={
                                                        isCategoryKey
                                                            ? category
                                                            : null
                                                    }
                                                />
                                            </td>
                                            <td className="numeric nowrap">
                                                <strong className="register-balance">
                                                    {money(
                                                        account.balance
                                                            ?.calculated_balance,
                                                    )}
                                                </strong>
                                                {account.balance && (
                                                    <span className="block">
                                                        <BalanceStatusBadge
                                                            status={
                                                                account.balance
                                                                    .status
                                                            }
                                                        />
                                                    </span>
                                                )}
                                            </td>
                                            <td className="nowrap">
                                                {shortDate(
                                                    account.balance?.as_of ??
                                                        account.statements_max_period_to,
                                                )}
                                            </td>
                                            <td className="nowrap">
                                                {account.statements_max_created_at
                                                    ? dateTime(
                                                          account.statements_max_created_at,
                                                      )
                                                    : "—"}
                                            </td>
                                            <td className="statement-open">
                                                <ChevronRight
                                                    size={15}
                                                    aria-hidden="true"
                                                />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="statement-register-foot">
                            <span className="muted">
                                Showing {(current - 1) * pageSize + 1}–
                                {(current - 1) * pageSize + rows.length} of{" "}
                                {filtered.length} account
                                {filtered.length === 1 ? "" : "s"}
                                {total.counted > 0 && (
                                    <>
                                        {" "}
                                        · Total balance{" "}
                                        <strong className="register-total">
                                            {money(total.total)}
                                        </strong>{" "}
                                        across {total.counted} account
                                        {total.counted === 1 ? "" : "s"}
                                    </>
                                )}
                            </span>
                            {last > 1 && (
                                <Pagination
                                    page={current}
                                    last={last}
                                    total={filtered.length}
                                    onChange={setPage}
                                />
                            )}
                        </div>
                    </>
                )}
            </section>
        </>
    );
}

function AccountStatements({ accountId }: { accountId: number }) {
    const { session } = useSession();
    const accounts = useStatementAccounts();
    const account = accounts.data?.data.find((item) => item.id === accountId);

    return (
        <>
            <SectionHeader
                title={
                    account ? display(account.account_title) : "Bank Statements"
                }
                icon={<CreditCard size={22} />}
                backTo="/bank-statements"
                actions={
                    account &&
                    session.permissions.includes("person-accounts.view") && (
                        <Link
                            className="btn secondary"
                            to={`/bank-accounts/${account.id}`}
                        >
                            <ExternalLink size={14} aria-hidden="true" /> Open
                            Bank Account
                        </Link>
                    )
                }
            />
            {accounts.error ? (
                <ErrorState
                    error={accounts.error}
                    retry={() => void accounts.refetch()}
                />
            ) : accounts.isPending ? (
                <Loading />
            ) : !account ? (
                <Empty
                    title="Bank account not found"
                    description="It may have been removed, or you do not have access to it."
                />
            ) : (
                <div className="statement-account-page">
                    <div className="statement-account-top">
                        <AccountBalanceCard account={account} />
                        <section
                            className="statement-account-details"
                            aria-label="Account details"
                        >
                            <div className="statement-account-details-head">
                                <h2>Account Details</h2>
                                <CategoryBadges
                                    keys={accountCategoryKeys(account)}
                                    empty="No category selected"
                                />
                            </div>
                            <dl>
                                <div>
                                    <dt>Account Number</dt>
                                    <dd className="code-value">
                                        {display(account.account_number)}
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
                                    <dd>{display(account.bank_name)}</dd>
                                </div>
                                <div>
                                    <dt>Branch</dt>
                                    <dd>{display(account.branch_name)}</dd>
                                </div>
                                <div>
                                    <dt>Latest Period End</dt>
                                    <dd>
                                        {shortDate(
                                            account.statements_max_period_to,
                                        )}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Last Import</dt>
                                    <dd>
                                        {account.statements_max_created_at
                                            ? dateTime(
                                                  account.statements_max_created_at,
                                              )
                                            : "—"}
                                    </dd>
                                </div>
                            </dl>
                        </section>
                    </div>
                    <AccountBalanceWorking account={account} />
                    <BankTransactions accountId={account.id} />
                    <BankStatementsSection
                        key={account.id}
                        account={account}
                        downloadOnRowClick
                        showBalance={false}
                    />
                </div>
            )}
        </>
    );
}

/** The current balance, prominently, beside the account details. */
function AccountBalanceCard({ account }: { account: StatementAccount }) {
    const balance = useAccountBalance(account);
    const data = balance.data?.data;
    return (
        <section
            className="statement-balance-card"
            aria-label="Current balance"
        >
            {data ? (
                <BalanceHero data={data} />
            ) : balance.error ? (
                <p className="muted">The balance could not be loaded.</p>
            ) : (
                <p className="muted">Working out the balance…</p>
            )}
        </section>
    );
}

/** How the balance is worked out, and anything that makes it unreliable. */
function AccountBalanceWorking({ account }: { account: StatementAccount }) {
    const data = useAccountBalance(account).data?.data;
    if (!data || data.status === "no-statements") {
        return null;
    }
    return (
        <section
            className="statement-balance-working"
            aria-label="How the balance is worked out"
        >
            <div className="statement-balance-working-head">
                <h2>How the balance is worked out</h2>
                <BalanceIssues data={data} inline />
            </div>
            <BalanceBreakdown data={data} />
        </section>
    );
}
