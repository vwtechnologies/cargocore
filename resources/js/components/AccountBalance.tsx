import { useQuery } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import type { RecordData } from "../lib/types";
import { shortDate } from "./BankStatements";
import { AlertCircle, Check } from "./icons";

export type BalanceStatus =
    | "reconciled"
    | "mismatch"
    | "review"
    | "unverified"
    | "no-opening"
    | "no-statements";

/** An account's balance worked out from its opening balance and imported statements. */
export type AccountBalanceSummary = {
    status: BalanceStatus;
    opening: {
        amount: string | null;
        date: string | null;
        source: "account" | "statement" | null;
    };
    total_credit: string;
    total_debit: string;
    calculated_balance: string | null;
    bank_balance: string | null;
    difference: string | null;
    as_of: string | null;
    statements_counted: number;
    issues: {
        type: "gap" | "overlap" | "carry" | "rows";
        message: string;
        rows?: {
            statement_id: number;
            period: string;
            line_number: number;
            date: string;
            expected: string;
            actual: string;
        }[];
    }[];
};

export const balanceStatusLabels: Record<
    BalanceStatus,
    { label: string; tone: "good" | "bad" | "warn" | "muted"; hint: string }
> = {
    reconciled: {
        label: "Matches bank",
        tone: "good",
        hint: "The calculated balance equals the closing balance on the latest statement.",
    },
    mismatch: {
        label: "Differs from bank",
        tone: "bad",
        hint: "The calculated balance is not the closing balance on the latest statement.",
    },
    review: {
        label: "Needs review",
        tone: "warn",
        hint: "The balance matches, but some statements are missing, overlap or do not follow on.",
    },
    unverified: {
        label: "Not checked",
        tone: "muted",
        hint: "The latest statement has no balance column to check against.",
    },
    "no-opening": {
        label: "No opening balance",
        tone: "warn",
        hint: "Add an opening balance to the bank account, or import a statement with a balance column.",
    },
    "no-statements": {
        label: "No statements",
        tone: "muted",
        hint: "Import a statement to work out the balance.",
    },
};

export function BalanceStatusBadge({ status }: { status: BalanceStatus }) {
    const { label, tone, hint } = balanceStatusLabels[status];
    return (
        <span className={`balance-status ${tone}`} title={hint}>
            {tone === "good" ? (
                <Check size={11} aria-hidden="true" />
            ) : tone === "muted" ? null : (
                <AlertCircle size={11} aria-hidden="true" />
            )}
            {label}
        </span>
    );
}

export const balanceQueryKey = (accountId: unknown) => [
    "bank-account-balance",
    accountId,
];

/** Loads an account's balance; the key includes its opening balance so editing it refetches. */
export function useAccountBalance(account: RecordData) {
    return useQuery({
        queryKey: [
            ...balanceQueryKey(account.id),
            account.opening_balance,
            account.opening_balance_date,
        ],
        queryFn: () =>
            api<{ data: AccountBalanceSummary }>(
                `/api/v1/bank-accounts/${String(account.id)}/balance`,
            ),
    });
}

/** The headline figure: current balance, its status and the date it runs to. */
export function BalanceHero({ data }: { data: AccountBalanceSummary }) {
    const status = balanceStatusLabels[data.status];
    return (
        <div className={`balance-hero ${status.tone}`}>
            <span className="balance-hero-label">Current Balance</span>
            <strong className="balance-hero-amount">
                {money(data.calculated_balance)}
            </strong>
            <div className="balance-hero-meta">
                <BalanceStatusBadge status={data.status} />
                {data.as_of && (
                    <span>
                        as of {shortDate(data.as_of)} ·{" "}
                        {data.statements_counted === 1
                            ? "1 statement"
                            : `${data.statements_counted} statements`}
                    </span>
                )}
            </div>
            {data.status !== "reconciled" && (
                <p className="balance-hero-hint">{status.hint}</p>
            )}
        </div>
    );
}

/** Opening + credits − debits = calculated, set beside the bank's own closing balance. */
export function BalanceBreakdown({ data }: { data: AccountBalanceSummary }) {
    const openingNote =
        data.opening.source === "account"
            ? data.opening.date
                ? `${shortDate(data.opening.date)} · bank account`
                : "From the bank account"
            : data.opening.source === "statement"
              ? `${shortDate(data.opening.date)} · first statement`
              : "Not set";
    const differs = data.difference !== null && Number(data.difference) !== 0;

    return (
        <div className="balance-breakdown">
            <dl className="balance-breakdown-sum">
                <div>
                    <dt>Opening Balance</dt>
                    <dd>{money(data.opening.amount)}</dd>
                    <small>{openingNote}</small>
                </div>
                <div>
                    <dt>
                        <span className="balance-op">+</span> Credits
                    </dt>
                    <dd className="credit">{money(data.total_credit)}</dd>
                    <small>Money in</small>
                </div>
                <div>
                    <dt>
                        <span className="balance-op">−</span> Debits
                    </dt>
                    <dd className="debit">{money(data.total_debit)}</dd>
                    <small>Money out</small>
                </div>
                <div className="total">
                    <dt>
                        <span className="balance-op">=</span> Calculated
                    </dt>
                    <dd>{money(data.calculated_balance)}</dd>
                    <small>Our working</small>
                </div>
            </dl>
            <dl className="balance-breakdown-check">
                <div>
                    <dt>Bank&apos;s Closing Balance</dt>
                    <dd>{money(data.bank_balance)}</dd>
                    <small>
                        {data.as_of
                            ? `Statement ending ${shortDate(data.as_of)}`
                            : "No statements yet"}
                    </small>
                </div>
                <div className={differs ? "difference bad" : "difference"}>
                    <dt>Difference</dt>
                    <dd>{money(data.difference)}</dd>
                    <small>
                        {data.difference === null
                            ? "Nothing to compare"
                            : differs
                              ? "Bank minus calculated"
                              : "No difference"}
                    </small>
                </div>
            </dl>
        </div>
    );
}

/** Gaps, overlaps and rows that do not add up, which make the balance unreliable. */
export function BalanceIssues({
    data,
    inline = false,
}: {
    data: AccountBalanceSummary;
    inline?: boolean;
}) {
    if (!data.issues.length) {
        return null;
    }
    if (inline) {
        const messages = data.issues.map((issue) => issue.message).join(" · ");
        return (
            <div
                className="balance-issues inline"
                role="status"
                title={messages}
            >
                <AlertCircle size={13} aria-hidden="true" />
                <strong>Check before relying on the balance:</strong>
                <span>{messages}</span>
            </div>
        );
    }
    return (
        <div className="balance-issues" role="status">
            <strong>
                <AlertCircle size={14} aria-hidden="true" /> Check these before
                relying on the balance
            </strong>
            <ul>
                {data.issues.map((issue, index) => (
                    <li key={index}>
                        {issue.message}
                        {issue.rows && issue.rows.length > 0 && (
                            <ul>
                                {issue.rows.map((row) => (
                                    <li
                                        key={`${row.statement_id}-${row.line_number}`}
                                    >
                                        Statement {row.period}, row{" "}
                                        {row.line_number} ({shortDate(row.date)}
                                        ): bank shows {money(row.actual)},
                                        expected {money(row.expected)}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The whole balance block, for places that show it above an account's statements. */
export function AccountBalancePanel({ account }: { account: RecordData }) {
    const balance = useAccountBalance(account);
    const data = balance.data?.data;
    if (!data) {
        return balance.error ? (
            <p className="muted">The balance could not be loaded.</p>
        ) : null;
    }
    return (
        <div className="account-balance">
            <BalanceHero data={data} />
            <BalanceBreakdown data={data} />
            <BalanceIssues data={data} />
        </div>
    );
}
