import type { CSSProperties, ReactNode } from "react";
import { display, money } from "../lib/api";
import type { RecordData } from "../lib/types";

export const bankAccountCategories = [
    ["is_our_account", "Our Account"],
    ["is_cheque", "Cheque"],
    ["is_beneficiary", "Beneficiary"],
    ["is_employee", "Employee"],
    ["is_company", "Company"],
    ["is_other", "Other"],
] as const;

/** The category flags set on a bank account, in the standard order. */
export function accountCategoryKeys(record: RecordData): string[] {
    return bankAccountCategories
        .filter(([key]) => record[key] === true)
        .map(([key]) => key);
}

/** Coloured badges for bank account categories, one colour per category so they stand out in lists. */
export function CategoryBadges({
    keys,
    empty = "—",
}: {
    keys: string[];
    empty?: string;
}) {
    const chosen = bankAccountCategories.filter(([key]) => keys.includes(key));
    if (!chosen.length) {
        return <span className="muted">{empty}</span>;
    }
    return (
        <span className="category-badges">
            {chosen.map(([key, label]) => (
                <span
                    key={key}
                    className={`category-badge ${key.replace("is_", "")}`}
                >
                    {label}
                </span>
            ))}
        </span>
    );
}

/** Each category's colour, matching its badge. */
const categoryColours: Record<string, string> = {
    is_our_account: "var(--brand)",
    is_cheque: "#8a5a00",
    is_beneficiary: "#6b3fa0",
    is_employee: "#1f5fa8",
    is_company: "#0f766e",
    is_other: "#5b6470",
};

/**
 * Filter buttons for the account category (type of money) of statements: "All categories", then each category
 * that has rows or statements; the count shows on hover. Categories with nothing in them are left out.
 */
export function CategoryFilter({
    counts,
    value,
    onChange,
    noun,
}: {
    counts: { key: string | null; count: number }[];
    value: string;
    onChange: (key: string) => void;
    noun: [string, string];
}) {
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    const shown = bankAccountCategories.filter(([key]) =>
        counts.some((item) => item.key === key && item.count > 0),
    );
    const countOf = (key: string) =>
        counts.find((item) => item.key === key)?.count ?? 0;
    const label = (count: number) =>
        `${count} ${count === 1 ? noun[0] : noun[1]}`;
    return (
        <div
            className="ledger-roles category-filter"
            role="group"
            aria-label="Account category"
        >
            <button
                type="button"
                className="ledger-role"
                aria-pressed={value === ""}
                title={`Show every category · ${label(total)}`}
                onClick={() => onChange("")}
            >
                All categories
            </button>
            {shown.map(([key, name]) => (
                <button
                    key={key}
                    type="button"
                    className="ledger-role"
                    style={{ "--tag": categoryColours[key] } as CSSProperties}
                    aria-pressed={value === key}
                    title={`Show ${name} only · ${label(countOf(key))}`}
                    onClick={() => onChange(key)}
                >
                    {name}
                </button>
            ))}
        </div>
    );
}

function withCode(name: unknown, code: unknown): string {
    const label = display(name);
    return code ? `${label} (${String(code)})` : label;
}

/** Read-only view of one record from the unified bank account register. */
export function BankAccountSummary({ record }: { record: RecordData }) {
    const rows: [string, ReactNode, string?][] = [
        [
            "Country / City",
            `${display(record.country_name)} / ${display(record.city_name)}`,
        ],
        ["Bank", withCode(record.bank_name, record.bank_code)],
        ["Branch", withCode(record.branch_name, record.branch_code)],
        ["Account Number", display(record.account_number), "code-value"],
        ["IBAN", display(record.iban), "code-value"],
        ["Account Title", display(record.account_title)],
        ["Short Title", display(record.short_title)],
        ["Account Type", display(record.account_type)],
        ["Status", record.status === false ? "Inactive" : "Active"],
        ["Account Holder", display(record.account_holder_name)],
        [
            "Holder CNIC / NIC",
            display(record.account_holder_cnic),
            "code-value",
        ],
        ["Authorized Signatory", display(record.authorized_signatory_name)],
        [
            "Signatory CNIC",
            display(record.authorized_signatory_cnic),
            "code-value",
        ],
        ["Account Address", display(record.address)],
        ["Account Mobile Number", display(record.mobile_number), "code-value"],
        ["Linked Person", display(record.person_name)],
        ["Opening Balance Date", display(record.opening_balance_date)],
        ["Opening Balance", money(record.opening_balance)],
    ];
    return (
        <div className="bank-account-summary">
            <div className="bank-account-categories">
                <CategoryBadges
                    keys={accountCategoryKeys(record)}
                    empty="No category selected"
                />
            </div>
            {!!record.company_id && (
                <section
                    className="bank-account-company"
                    aria-label="Account company"
                >
                    <dl className="detail-grid">
                        <div>
                            <dt>Company</dt>
                            <dd>{display(record.company_name)}</dd>
                        </div>
                        <div>
                            <dt>Address Used for Banking</dt>
                            <dd>
                                {record.company_address_title ? (
                                    <>
                                        <strong>
                                            {String(
                                                record.company_address_title,
                                            )}
                                        </strong>
                                        <br />
                                        {display(record.company_address)}
                                    </>
                                ) : (
                                    "—"
                                )}
                            </dd>
                        </div>
                    </dl>
                </section>
            )}
            <dl className="detail-grid">
                {rows.map(([label, value, className]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd className={className}>{value}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
