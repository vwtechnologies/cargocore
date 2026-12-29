import { AlertCircle, Info } from "./icons";
import { CASH_TYPES, moneyIn, useCashSummary } from "../lib/cash";

/** The kinds of entry that take money out of the office. */
const LEAVES_OFFICE: string[] = [
    CASH_TYPES.officeExpense,
    CASH_TYPES.amanatGiven,
    CASH_TYPES.bankDeposit,
    CASH_TYPES.transfer,
];
const LEAVES_PERSON: string[] = [
    CASH_TYPES.amanatReturned,
    CASH_TYPES.amanatSpent,
];

/**
 * What the cash account or the person has now, under the amount. Going over it is only a warning, because the entry
 * that brought the money in may not be entered yet.
 */
export function CashEntryNote({
    values,
    saved,
}: {
    values: Record<string, unknown>;
    /** The entry is already counted in the balance, so it is not compared with the amount. */
    saved: boolean;
}) {
    const account = useCashSummary().data?.data.accounts.find(
        (item) => item.id === Number(values.cash_account_id),
    );
    const type = String(values.type ?? "");
    const fromPerson = LEAVES_PERSON.includes(type);
    if (!account || (fromPerson && !values.person_id)) return null;
    const holder = account.holders.find(
        (item) => item.person_id === Number(values.person_id),
    );
    const available = fromPerson ? (holder?.amount ?? "0.00") : account.office;
    const over =
        !saved &&
        (fromPerson || LEAVES_OFFICE.includes(type)) &&
        Number(values.amount) > Number(available);
    const balance = fromPerson
        ? `${holder?.person_name ?? "This person"} holds ${moneyIn(account.currency, available)} of ${account.name}.`
        : `${account.name} has ${moneyIn(account.currency, available)} in the office.`;
    return over ? (
        <p className="payment-voucher-notice" role="status">
            <AlertCircle size={14} aria-hidden="true" />
            <span>
                {balance} This entry is for more than that. You can still save
                it.
            </span>
        </p>
    ) : (
        <p className="cash-entry-balance" role="status">
            <Info size={14} aria-hidden="true" /> {balance}
        </p>
    );
}
