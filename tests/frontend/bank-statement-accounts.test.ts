import { describe, expect, it } from "vitest";
import {
    countStatementCategories,
    filterStatementAccounts,
    type StatementAccount,
} from "../../resources/js/pages/BankStatementsPage";

const account = (
    id: number,
    title: string,
    flags: Record<string, boolean> = {},
): StatementAccount => ({
    id,
    account_title: title,
    short_title: null,
    account_number: `00${id}`,
    iban: null,
    bank_name: "Meezan Bank",
    branch_name: null,
    statements_count: 0,
    statements_max_period_to: null,
    statements_max_created_at: null,
    ...flags,
});

describe("bank statement account register", () => {
    const accounts = [
        account(1, "Main Current", { is_our_account: true, is_cheque: true }),
        {
            ...account(2, "Payroll", { is_employee: true }),
            person_name: "Nasir (Bilal, Ijaz)",
        },
        account(3, "Loose Account"),
    ];
    const ids = (list: StatementAccount[]) => list.map((item) => item.id);

    it("filters by category, including accounts with no category", () => {
        expect(ids(filterStatementAccounts(accounts, "", "all"))).toEqual([
            1, 2, 3,
        ]);
        expect(ids(filterStatementAccounts(accounts, "", "is_cheque"))).toEqual(
            [1],
        );
        expect(ids(filterStatementAccounts(accounts, "", "none"))).toEqual([3]);
    });

    it("searches title, person, number or bank and counts each category", () => {
        expect(
            ids(filterStatementAccounts(accounts, "payroll", "all")),
        ).toEqual([2]);
        expect(ids(filterStatementAccounts(accounts, "ijaz", "all"))).toEqual([
            2,
        ]);
        expect(ids(filterStatementAccounts(accounts, "003", "all"))).toEqual([
            3,
        ]);
        expect(countStatementCategories(accounts, "")).toMatchObject({
            all: 3,
            is_our_account: 1,
            is_cheque: 1,
            is_employee: 1,
            is_company: 0,
            none: 1,
        });
        expect(countStatementCategories(accounts, "main").all).toBe(1);
    });
});

describe("totalBalance", () => {
    it("adds calculated balances exactly and skips accounts without one", async () => {
        const { totalBalance } =
            await import("../../resources/js/pages/BankStatementsPage");
        const withBalance = (id: number, value: string | null) =>
            ({
                ...account(id, `Account ${id}`),
                balance: { calculated_balance: value },
            }) as unknown as StatementAccount;
        expect(
            totalBalance([
                withBalance(1, "0.10"),
                withBalance(2, "0.20"),
                withBalance(3, "-1000.5"),
                withBalance(4, null),
                account(5, "No statements"),
            ]),
        ).toEqual({ total: "-1000.20", counted: 3 });
    });
});
