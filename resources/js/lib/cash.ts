import { useQuery } from "@tanstack/react-query";
import { api, money } from "./api";
import { fieldAccess } from "./fieldAccess";
import { useSession } from "./session";
import type { Field, Session } from "./types";

/** The kinds of cash entry, as saved. Cash with a party isn't one: it is a payment on the party's khata. */
export const CASH_TYPES = {
    officeExpense: "Office Expense",
    amanatGiven: "Amanat Given",
    amanatReturned: "Amanat Returned",
    amanatSpent: "Amanat Spent",
    bankWithdrawal: "Withdrawn from Bank",
    bankDeposit: "Deposited in Bank",
    transfer: "Transfer Between Cash",
} as const;

export type CashHolder = {
    person_id: number;
    person_name: string | null;
    amount: string;
};

export type CashAccountBalance = {
    id: number;
    code: string | null;
    name: string;
    company_id: number;
    company_name: string | null;
    city_name: string | null;
    currency: string;
    office: string;
    amanat: string;
    total: string;
    holders: CashHolder[];
};

export type CashCompanyTotal = {
    company_id: number;
    company_name: string;
    currency: string;
    cash_accounts: number;
    office: string;
    amanat: string;
    cash: string;
    bank: string | null;
    bank_accounts: number | null;
};

export type CashSummary = {
    accounts: CashAccountBalance[];
    companies: CashCompanyTotal[];
    bank_balances_shown: boolean;
};

/** An amount with its own currency in front, such as "CNY 1,200.00". */
export function moneyIn(currency: unknown, value: unknown): string {
    return money(value).replace(/^PKR/, String(currency || "PKR"));
}

/** Whether the user may see cash balances, matching the server's CashBook::showsBalances. */
export function showsCashBalances(session: Session): boolean {
    return (
        session.permissions.includes("cash-accounts.view") &&
        fieldAccess(session.fields, "cash-accounts", "opening_balance") !==
            "hidden" &&
        fieldAccess(session.fields, "cash-entries", "amount") !== "hidden"
    );
}

/** What every cash account has in the office and with people. */
export function useCashSummary(enabled = true) {
    const { session } = useSession();
    return useQuery({
        queryKey: ["cash", "summary"],
        queryFn: () => api<{ data: CashSummary }>("/api/v1/cash/summary"),
        enabled: enabled && showsCashBalances(session),
    });
}

type FieldChange = Pick<Field, "label"> & { required?: boolean };

/** The details each kind of entry asks for, named the way that entry reads. */
const DETAILS_BY_TYPE: Record<string, Record<string, FieldChange>> = {
    [CASH_TYPES.officeExpense]: {
        expense_category_id: { label: "Expense category", required: true },
    },
    [CASH_TYPES.amanatGiven]: {
        person_id: { label: "Given to", required: true },
    },
    [CASH_TYPES.amanatReturned]: {
        person_id: { label: "Returned by", required: true },
    },
    [CASH_TYPES.amanatSpent]: {
        person_id: { label: "Spent by", required: true },
        expense_category_id: { label: "Expense category", required: true },
    },
    [CASH_TYPES.bankWithdrawal]: {
        person_bank_account_id: { label: "From bank account", required: true },
    },
    [CASH_TYPES.bankDeposit]: {
        person_bank_account_id: { label: "To bank account", required: true },
    },
    [CASH_TYPES.transfer]: {
        cash_account_id: { label: "From cash account", required: true },
        to_cash_account_id: { label: "To cash account", required: true },
    },
};

/**
 * The fields a cash entry of this kind shows, in order. The amount received is only asked when a transfer goes to an
 * account in another currency.
 */
export function cashEntryFields(
    fields: Record<string, Field>,
    type: unknown,
    asksAmountReceived: boolean,
): [string, Field][] {
    const details = DETAILS_BY_TYPE[String(type ?? "")] ?? {};
    return [
        "type",
        "entry_date",
        "cash_account_id",
        "to_cash_account_id",
        "person_id",
        "person_bank_account_id",
        "expense_category_id",
        "amount",
        "to_amount",
        "notes",
    ]
        .filter(
            (key) =>
                key in fields &&
                (key in details ||
                    [
                        "type",
                        "entry_date",
                        "cash_account_id",
                        "amount",
                        "notes",
                    ].includes(key) ||
                    (key === "to_amount" &&
                        type === CASH_TYPES.transfer &&
                        asksAmountReceived)),
        )
        .map((key) => [
            key,
            {
                ...fields[key],
                ...details[key],
                ...(key === "to_amount" ? { required: true } : {}),
            },
        ]);
}

/** Today's date in the browser's time zone, as YYYY-MM-DD. */
export function todayIso(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}
