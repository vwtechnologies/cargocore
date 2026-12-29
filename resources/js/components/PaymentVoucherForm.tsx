import { useEffect, useMemo, useState } from "react";
import {
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { api, formatDate, money } from "../lib/api";
import { ApiError } from "../lib/types";
import { Confirm, Loading, ErrorState, Modal, Spinner } from "./ui";
import { useSession } from "../lib/session";
import { ReferenceSelect } from "./ReferenceSelect";
import { OptionSelect, type SelectOption } from "./OptionSelect";
import { AlertCircle, Check, Plus, Trash2 } from "./icons";
import { DateInput } from "./DateInput";

export type VoucherDirection = "received" | "paid" | "transfer";
export type PaymentMode = "cash" | "bank" | "cheque" | "card";

/** Which side the form was opened from: splitting a line combines that side. */
export type OpenedFrom = "bank" | "party";

/** A bank statement row a voucher line is (or will be) assigned to. */
export type StatementRow = {
    id: number;
    transaction_date: string;
    description: string | null;
    reference: string | null;
    flow: "in" | "out";
    amount: string;
    unassigned: string;
};

type VoucherLine = {
    id: number;
    party_person_id: number;
    party_name: string | null;
    company_id: number | null;
    company_code: string | null;
    company_name: string | null;
    person_classification_id: number | null;
    role_name: string | null;
    person_bank_account_id: number | null;
    bank_label: string | null;
    party_bank_account_id: number | null;
    party_bank_label: string | null;
    cash_account_id: number | null;
    cash_account_name: string | null;
    payment_mode: PaymentMode;
    amount: string;
    bank_comment: string | null;
    party_comment: string | null;
    bank_statement_line_id: number | null;
    party_statement_line_id: number | null;
    bank_statement_line: StatementRow | null;
    party_statement_line: StatementRow | null;
};

export type Voucher = {
    id: number;
    entry_date: string;
    direction: VoucherDirection;
    combine_bank: boolean;
    combine_party: boolean;
    version: number;
    restriction: string | null;
    created_by: string | null;
    updated_by: string | null;
    total: string;
    lines: VoucherLine[];
};

export type LedgerControls = {
    closed_through: string | null;
    backdate_days: number;
    open_from: string;
    today: string;
    version: number;
};

type BankAccountOption = {
    id: number;
    person_id: number;
    person_name: string | null;
    account_title: string | null;
    account_number: string | null;
    bank_name: string | null;
    bank_short_name: string | null;
    branch_name: string | null;
    label: string | null;
};

type BankAccountsResponse = {
    payment_modes: { key: PaymentMode; label: string }[];
    controls: LedgerControls;
    bank_accounts: BankAccountOption[];
    /** The cash accounts a cash payment can go through. */
    cash_accounts: {
        id: number;
        name: string;
        company_id: number;
        company_name: string | null;
    }[];
};

type PartyOptions = {
    bank_accounts: {
        id: number;
        account_title: string | null;
        account_number: string | null;
        bank_name: string | null;
        bank_short_name: string | null;
        branch_name: string | null;
    }[];
    companies: {
        id: number;
        code: string | null;
        name: string | null;
        roles: { id: number; name: string }[];
    }[];
};

/** A khata option: the business role, tagged with its company's code (the full name shows on hover and is searchable). */
function khataOption(
    roleId: number,
    roleName: string | null,
    company: { id: number | null; code: string | null; name: string | null },
): SelectOption {
    const companyName = company.name ?? "Unavailable company";
    return {
        value: roleId,
        label: roleName ?? "Unavailable role",
        tag: {
            label: company.code || companyName,
            colourId: company.id,
            title: companyName,
        },
        keywords: companyName,
    };
}

type FormLine = {
    key: number;
    id: number | null;
    party_person_id: number | null;
    person_classification_id: number | null;
    person_bank_account_id: number | null;
    party_bank_account_id: number | null;
    cash_account_id: number | null;
    payment_mode: PaymentMode;
    amount: string;
    bank_comment: string;
    party_comment: string;
    bank_statement_line_id: number | null;
    party_statement_line_id: number | null;
};

/** What a new voucher starts with, such as a bank statement row being assigned. */
export type VoucherPrefill = {
    direction?: VoucherDirection;
    entryDate?: string;
    /** The bank account the money went through. */
    bankAccountId?: number | null;
    /** The statement row being assigned: locks the bank and the date. */
    statementRow?: StatementRow;
    /** The party and khata, when the form is opened from a party's ledger. */
    partyPersonId?: number | null;
    khataId?: number | null;
    /** The cash account the money went into or out of. */
    cashAccountId?: number | null;
};

const BANK_FIELDS = [
    "person_bank_account_id",
    "payment_mode",
    "cash_account_id",
] as const;

/** Every page a ledger entry shows on, refreshed after one is saved or deleted. */
const AFFECTED_QUERIES = [
    "ledger-company",
    "ledger-person",
    "ledger-voucher",
    "company-ledgers",
    "company-ledger",
    "cash",
    "bank-transactions",
    "bank-unmatched",
    "bank-reconciliation",
    "bank-balance",
];
const PARTY_FIELDS = [
    "party_person_id",
    "person_classification_id",
    "party_bank_account_id",
] as const;

let nextKey = 1;

/** Today's date in the browser's time zone, as YYYY-MM-DD. */
function today(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}

/** An amount such as "1250.5" as whole paisa, or null when it isn't a valid amount. */
function cents(value: string): number | null {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
    if (!match) return null;
    return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

function amountFromCents(value: number): string {
    const sign = value < 0 ? "-" : "";
    const abs = Math.abs(value);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function shortDate(value: string): string {
    return formatDate(value);
}

/** Whether a line accounts for a statement row, on either of its accounts. */
function onStatementRow(
    line: Pick<FormLine, "bank_statement_line_id" | "party_statement_line_id">,
    rowId: number,
): boolean {
    return (
        line.bank_statement_line_id === rowId ||
        line.party_statement_line_id === rowId
    );
}

function emptyLine(mode: PaymentMode): FormLine {
    return {
        key: nextKey++,
        id: null,
        party_person_id: null,
        person_classification_id: null,
        person_bank_account_id: null,
        party_bank_account_id: null,
        cash_account_id: null,
        payment_mode: mode,
        amount: "",
        bank_comment: "",
        party_comment: "",
        bank_statement_line_id: null,
        party_statement_line_id: null,
    };
}

/**
 * Opens the payment form: a new voucher, an existing voucher by id, or the voucher a ledger entry belongs to.
 * Existing vouchers load first so the form starts from what was saved.
 */
export function PaymentVoucherForm({
    voucherId,
    entryId,
    prefill,
    openedFrom,
    onClose,
    onSaved,
}: {
    voucherId?: number | null;
    entryId?: number | null;
    prefill?: VoucherPrefill;
    openedFrom: OpenedFrom;
    onClose: () => void;
    onSaved?: (voucher: Voucher) => void;
}) {
    const existing = voucherId ?? entryId ?? null;
    const voucher = useQuery({
        queryKey: ["ledger-voucher", voucherId ? "id" : "entry", existing],
        queryFn: () =>
            api<{ data: Voucher }>(
                voucherId
                    ? `/api/v1/ledgers/vouchers/${voucherId}`
                    : `/api/v1/ledgers/entries/${entryId}/voucher`,
            ),
        enabled: existing !== null,
        gcTime: 0,
    });
    const setup = useQuery({
        queryKey: ["ledger-voucher-setup"],
        queryFn: () =>
            api<{ data: BankAccountsResponse }>(
                "/api/v1/ledgers/bank-accounts",
            ),
    });

    const title = existing ? "Edit Payment" : "New Payment";
    if (setup.error || voucher.error) {
        return (
            <Modal open wide onClose={onClose} title={title}>
                <div className="ledger-entry">
                    <ErrorState error={setup.error ?? voucher.error} />
                </div>
            </Modal>
        );
    }
    if (!setup.data || (existing !== null && !voucher.data)) {
        return (
            <Modal open wide onClose={onClose} title={title}>
                <div className="ledger-entry">
                    <Loading />
                </div>
            </Modal>
        );
    }

    return (
        <VoucherForm
            title={title}
            setup={setup.data.data}
            voucher={voucher.data?.data ?? null}
            prefill={prefill}
            openedFrom={openedFrom}
            onClose={onClose}
            onSaved={onSaved}
        />
    );
}

function VoucherForm({
    title,
    setup,
    voucher,
    prefill,
    openedFrom,
    onClose,
    onSaved,
}: {
    title: string;
    setup: BankAccountsResponse;
    voucher: Voucher | null;
    prefill?: VoucherPrefill;
    openedFrom: OpenedFrom;
    onClose: () => void;
    onSaved?: (voucher: Voucher) => void;
}) {
    const cache = useQueryClient();
    const { session } = useSession();
    const canDelete =
        voucher !== null && session.permissions.includes("ledgers.delete");
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const row = prefill?.statementRow;
    const locked = !voucher && row !== undefined;
    const defaultMode: PaymentMode = openedFrom === "bank" ? "bank" : "cash";
    /** With a single cash account there is nothing to choose. */
    const onlyCashAccountId =
        setup.cash_accounts.length === 1 ? setup.cash_accounts[0].id : null;

    const [direction, setDirection] = useState<VoucherDirection>(
        voucher?.direction ??
            prefill?.direction ??
            (row ? (row.flow === "in" ? "received" : "paid") : "received"),
    );
    const [entryDate, setEntryDate] = useState(
        voucher?.entry_date ??
            row?.transaction_date ??
            prefill?.entryDate ??
            today(),
    );
    const [combineBank, setCombineBank] = useState(
        voucher?.combine_bank ?? false,
    );
    const [combineParty, setCombineParty] = useState(
        voucher?.combine_party ?? false,
    );
    const [lines, setLines] = useState<FormLine[]>(() => {
        if (voucher) {
            return voucher.lines.map((line) => ({
                key: nextKey++,
                id: line.id,
                party_person_id: line.party_person_id,
                person_classification_id: line.person_classification_id,
                person_bank_account_id: line.person_bank_account_id,
                party_bank_account_id: line.party_bank_account_id,
                cash_account_id: line.cash_account_id,
                payment_mode: line.payment_mode,
                amount: line.amount,
                bank_comment: line.bank_comment ?? "",
                party_comment: line.party_comment ?? "",
                bank_statement_line_id: line.bank_statement_line_id,
                party_statement_line_id: line.party_statement_line_id,
            }));
        }
        const first = emptyLine(defaultMode);
        first.person_bank_account_id = prefill?.bankAccountId ?? null;
        if (defaultMode === "cash") {
            first.cash_account_id = prefill?.cashAccountId ?? onlyCashAccountId;
        }
        first.party_person_id = prefill?.partyPersonId ?? null;
        first.person_classification_id = prefill?.khataId ?? null;
        if (row) {
            first.amount = row.unassigned;
            first.bank_comment = row.description ?? "";
            first.bank_statement_line_id = row.id;
        }
        return [first];
    });
    const [errors, setErrors] = useState<Record<string, string[]>>({});

    /** Names for people and labels for khatas the lookups no longer return, from the saved voucher. */
    const known = useMemo(() => {
        const names: Record<number, string> = {};
        const khatas: Record<number, SelectOption> = {};
        const partyBanks: Record<number, string> = {};
        const banks: Record<number, string> = {};
        const cashAccounts: Record<number, string> = {};
        voucher?.lines.forEach((line) => {
            if (line.party_name) names[line.party_person_id] = line.party_name;
            if (line.person_classification_id !== null) {
                khatas[line.person_classification_id] = khataOption(
                    line.person_classification_id,
                    line.role_name,
                    {
                        id: line.company_id,
                        code: line.company_code,
                        name: line.company_name,
                    },
                );
            }
            if (line.party_bank_account_id && line.party_bank_label) {
                partyBanks[line.party_bank_account_id] = line.party_bank_label;
            }
            if (line.person_bank_account_id && line.bank_label) {
                banks[line.person_bank_account_id] = line.bank_label;
            }
            if (line.cash_account_id && line.cash_account_name) {
                cashAccounts[line.cash_account_id] = line.cash_account_name;
            }
        });
        return { names, khatas, partyBanks, banks, cashAccounts };
    }, [voucher]);

    const transfer = direction === "transfer";
    const partyIds = [
        ...new Set(
            lines
                .map((line) => line.party_person_id)
                .filter((id): id is number => id !== null),
        ),
    ];
    const partyQueries = useQueries({
        queries: partyIds.map((id) => ({
            queryKey: ["ledger-entry-options", id],
            queryFn: () =>
                api<{ data: PartyOptions }>(
                    `/api/v1/ledgers/entry-options/people/${id}`,
                ),
        })),
    });
    const partyOptions = new Map<number, PartyOptions | undefined>(
        partyIds.map((id, index) => [id, partyQueries[index]?.data?.data]),
    );

    /** Picks the khata on its own when the party has exactly one. */
    useEffect(() => {
        setLines((current) => {
            let changed = false;
            const next = current.map((line) => {
                if (
                    line.party_person_id === null ||
                    line.person_classification_id !== null
                ) {
                    return line;
                }
                const options = partyOptions.get(line.party_person_id);
                const roles =
                    options?.companies.flatMap((company) => company.roles) ??
                    [];
                if (roles.length !== 1) return line;
                changed = true;
                return { ...line, person_classification_id: roles[0].id };
            });
            return changed ? next : current;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [partyQueries.map((query) => query.dataUpdatedAt).join(",")]);

    const controls = setup.controls;
    const restricted = entryDate !== "" && entryDate < controls.open_from;
    const closed =
        controls.closed_through !== null &&
        entryDate !== "" &&
        entryDate <= controls.closed_through;

    /** The statement row's amount still free for this voucher, so the form can show what is left. */
    const statement = useMemo(() => {
        if (row) {
            return { row, available: cents(row.unassigned) ?? 0 };
        }
        const saved = voucher?.lines.find(
            (line) => line.bank_statement_line ?? line.party_statement_line,
        );
        const savedRow =
            saved?.bank_statement_line ?? saved?.party_statement_line;
        if (!savedRow) return null;
        const mine = voucher!.lines
            .filter((line) => onStatementRow(line, savedRow.id))
            .reduce((sum, line) => sum + (cents(line.amount) ?? 0), 0);
        return {
            row: savedRow,
            available: (cents(savedRow.unassigned) ?? 0) + mine,
        };
    }, [row, voucher]);
    /** Combined bank lines share the first linked line's statement row. */
    const rowLinked =
        statement !== null &&
        lines.some((line) => onStatementRow(line, statement.row.id));
    const onRow = !statement
        ? []
        : combineBank && rowLinked
          ? lines
          : lines.filter((line) => onStatementRow(line, statement.row.id));
    /** On a transfer opened from a deposit, the statement's account is the one the money reached. */
    const rowSide: "bank" | "party" | null = !locked
        ? null
        : transfer && row?.flow === "in"
          ? "party"
          : "bank";

    /**
     * Switches between received, paid and transfer. A statement row being assigned stays on its account: as the
     * bank for a payment, and on a transfer as the account the money left (withdrawal) or reached (deposit).
     */
    function changeDirection(next: VoucherDirection) {
        const leaving = transfer && next !== "transfer";
        setDirection(next);
        if (next === "transfer") {
            setCombineParty(false);
        }
        setLines((current) =>
            current.map((line, index) => {
                let changed: FormLine = {
                    ...line,
                    payment_mode:
                        next === "transfer" ? "bank" : line.payment_mode,
                    cash_account_id:
                        next === "transfer" ? null : line.cash_account_id,
                };
                /* A transfer is posted to the holder's khata; a payment needs the party picked again. */
                if (next === "transfer") {
                    const holder =
                        holderOf(setup, line.person_bank_account_id) ??
                        holderOf(setup, line.party_bank_account_id);
                    if (holder !== null && holder !== line.party_person_id) {
                        changed = {
                            ...changed,
                            party_person_id: holder,
                            person_classification_id: null,
                        };
                    }
                } else if (leaving) {
                    changed = {
                        ...changed,
                        party_person_id: prefill?.partyPersonId ?? null,
                        person_classification_id: prefill?.khataId ?? null,
                        party_bank_account_id: null,
                        party_statement_line_id: null,
                    };
                }
                if (!locked || index !== 0 || row?.flow !== "in") {
                    return changed;
                }
                if (next === "transfer") {
                    return {
                        ...changed,
                        person_bank_account_id: null,
                        bank_statement_line_id: null,
                        party_bank_account_id: prefill?.bankAccountId ?? null,
                        party_statement_line_id: row.id,
                    };
                }
                return {
                    ...changed,
                    person_bank_account_id: prefill?.bankAccountId ?? null,
                    bank_statement_line_id: row.id,
                    party_bank_account_id: null,
                    party_statement_line_id: null,
                };
            }),
        );
    }
    const allocated = onRow.reduce(
        (sum, line) => sum + (cents(line.amount) ?? 0),
        0,
    );
    const left = statement ? statement.available - allocated : 0;
    const total = lines.reduce(
        (sum, line) => sum + (cents(line.amount) ?? 0),
        0,
    );

    /** On a transfer the "bank side" is both accounts and their holder. */
    const bankFields: readonly (keyof FormLine)[] = transfer
        ? [...BANK_FIELDS, "party_bank_account_id", "party_person_id"]
        : BANK_FIELDS;

    function update(index: number, changes: Partial<FormLine>) {
        setLines((current) =>
            current.map((line, at) => {
                const shared: Partial<FormLine> = {};
                if (at === index) {
                    return applyChanges(line, changes);
                }
                if (combineBank && index === 0) {
                    bankFields.forEach((field) => {
                        if (field in changes) {
                            Object.assign(shared, { [field]: changes[field] });
                        }
                    });
                }
                if (combineParty && index === 0) {
                    PARTY_FIELDS.forEach((field) => {
                        if (field in changes) {
                            Object.assign(shared, { [field]: changes[field] });
                        }
                    });
                }
                return Object.keys(shared).length
                    ? applyChanges(line, shared)
                    : line;
            }),
        );
    }

    /**
     * Cash goes through a cash account and everything else through a bank, so changing the mode swaps one for the
     * other. A new bank or party bank unlinks the line from its statement row; a new party clears the khata.
     */
    function applyChanges(
        line: FormLine,
        changes: Partial<FormLine>,
    ): FormLine {
        const next = { ...line, ...changes };
        if (
            "payment_mode" in changes &&
            changes.payment_mode !== line.payment_mode
        ) {
            const cash = changes.payment_mode === "cash";
            if (!cash) {
                next.cash_account_id = null;
            } else if (line.bank_statement_line_id === null) {
                next.person_bank_account_id = null;
                next.cash_account_id ??= onlyCashAccountId;
            }
        }
        if (
            "person_bank_account_id" in changes &&
            changes.person_bank_account_id !== line.person_bank_account_id
        ) {
            next.bank_statement_line_id = null;
        }
        if (
            "party_bank_account_id" in changes &&
            changes.party_bank_account_id !== line.party_bank_account_id
        ) {
            next.party_statement_line_id = null;
        }
        if (
            "party_person_id" in changes &&
            changes.party_person_id !== line.party_person_id
        ) {
            if (!("person_classification_id" in changes)) {
                next.person_classification_id = null;
            }
            if (!("party_bank_account_id" in changes)) {
                next.party_bank_account_id = null;
                next.party_statement_line_id = null;
            }
        }
        return next;
    }

    /** Copies the first line's fields onto the others when a side is combined. */
    function combine(side: OpenedFrom, on: boolean) {
        if (side === "bank") setCombineBank(on);
        else setCombineParty(on);
        if (!on) return;
        setLines((current) => {
            const first = current[0];
            const fields = side === "bank" ? bankFields : PARTY_FIELDS;
            return current.map((line, index) => {
                if (index === 0) return line;
                const shared: Partial<FormLine> = {};
                fields.forEach((field) =>
                    Object.assign(shared, { [field]: first[field] }),
                );
                return applyChanges(line, shared);
            });
        });
    }

    /** Splitting a line: the side the form was opened from is combined, and the new line takes what is left. */
    function addLine() {
        const bank = combineBank || openedFrom === "bank";
        const party = combineParty || openedFrom === "party";
        /* A split transfer starts with the same two accounts; each line is matched on the statements by itself. */
        if (!transfer) {
            if (openedFrom === "bank") setCombineBank(true);
            else setCombineParty(true);
        }
        setLines((current) => {
            const first = current[0];
            const line = emptyLine(first?.payment_mode ?? defaultMode);
            line.cash_account_id = first?.cash_account_id ?? null;
            if (first && bank) {
                line.person_bank_account_id = first.person_bank_account_id;
                line.payment_mode = first.payment_mode;
                line.bank_comment = first.bank_comment;
            }
            if (first && transfer) {
                line.person_bank_account_id = first.person_bank_account_id;
                line.party_bank_account_id = first.party_bank_account_id;
                line.party_person_id = first.party_person_id;
                line.person_classification_id = first.person_classification_id;
                line.payment_mode = "bank";
            }
            if (first && party && !transfer) {
                line.party_person_id = first.party_person_id;
                line.party_bank_account_id = first.party_bank_account_id;
                line.party_comment = first.party_comment;
            }
            const used = current.reduce(
                (sum, item) => sum + (cents(item.amount) ?? 0),
                0,
            );
            if (statement && statement.available - used > 0) {
                line.amount = amountFromCents(statement.available - used);
            }
            return [...current, line];
        });
    }

    function removeLine(index: number) {
        setLines((current) => {
            const next = current.filter((_, at) => at !== index);
            if (index === 0 && next.length && current[0]) {
                next[0] = {
                    ...next[0],
                    bank_statement_line_id:
                        next[0].bank_statement_line_id ??
                        (next[0].person_bank_account_id ===
                        current[0].person_bank_account_id
                            ? current[0].bank_statement_line_id
                            : null),
                };
            }
            return next;
        });
        if (lines.length <= 2) {
            setCombineBank(false);
            setCombineParty(false);
        }
    }

    /** A cash payment saved before cash accounts existed can stay without one. */
    const savedWithoutCashAccount = new Set(
        voucher?.lines
            .filter(
                (line) =>
                    line.payment_mode === "cash" &&
                    line.cash_account_id === null,
            )
            .map((line) => line.id),
    );
    const problem = (() => {
        if (!entryDate) return "Enter the date.";
        for (const [index, line] of lines.entries()) {
            const label = lines.length > 1 ? `line ${index + 1}` : "the line";
            if (transfer) {
                if (line.person_bank_account_id === null)
                    return `Select the account the money left on ${label}.`;
                if (line.party_bank_account_id === null)
                    return `Select the account the money reached on ${label}.`;
                if (line.person_bank_account_id === line.party_bank_account_id)
                    return `Choose two different accounts on ${label}.`;
                if (line.person_classification_id === null)
                    return `Select the holder's khata on ${label}.`;
                if (!((cents(line.amount) ?? 0) > 0))
                    return `Enter the amount on ${label}.`;
                continue;
            }
            if (line.party_person_id === null)
                return `Select the party on ${label}.`;
            if (line.person_classification_id === null)
                return `Select the khata on ${label}.`;
            if (
                line.payment_mode !== "cash" &&
                line.person_bank_account_id === null
            )
                return `Select the bank on ${label}.`;
            if (
                needsCashAccount(line) &&
                line.cash_account_id === null &&
                !savedWithoutCashAccount.has(line.id ?? 0)
            )
                return `Select the cash account on ${label}.`;
            if (!((cents(line.amount) ?? 0) > 0))
                return `Enter the amount on ${label}.`;
        }
        return null;
    })();

    const save = useMutation({
        mutationFn: () =>
            api<{ data: Voucher }>(
                voucher
                    ? `/api/v1/ledgers/vouchers/${voucher.id}`
                    : "/api/v1/ledgers/vouchers",
                {
                    method: voucher ? "PUT" : "POST",
                    body: JSON.stringify({
                        entry_date: entryDate,
                        direction,
                        combine_bank: combineBank && lines.length > 1,
                        combine_party:
                            !transfer && combineParty && lines.length > 1,
                        ...(voucher ? { version: voucher.version } : {}),
                        lines: lines.map((line) => ({
                            id: line.id,
                            party_person_id: line.party_person_id,
                            person_classification_id:
                                line.person_classification_id,
                            person_bank_account_id: line.person_bank_account_id,
                            party_bank_account_id: line.party_bank_account_id,
                            cash_account_id: line.cash_account_id,
                            payment_mode: line.payment_mode,
                            amount: line.amount.trim(),
                            bank_comment: line.bank_comment.trim() || null,
                            party_comment: line.party_comment.trim() || null,
                            bank_statement_line_id: line.bank_statement_line_id,
                            party_statement_line_id:
                                line.party_statement_line_id,
                        })),
                    }),
                },
            ),
        onSuccess: (response) => {
            toast.success(
                transfer
                    ? voucher
                        ? "Transfer updated"
                        : "Transfer saved"
                    : voucher
                      ? "Payment updated"
                      : "Payment saved",
            );
            refreshLedgers();
            onSaved?.(response.data);
            onClose();
        },
        onError: (error) => {
            setErrors(
                error instanceof ApiError && Object.keys(error.errors).length
                    ? error.errors
                    : { form: [error.message] },
            );
        },
    });

    const refreshLedgers = () =>
        AFFECTED_QUERIES.forEach(
            (key) => void cache.invalidateQueries({ queryKey: [key] }),
        );
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/ledgers/vouchers/${voucher!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: voucher!.version }),
            }),
        onSuccess: () => {
            toast.success("Entry deleted");
            refreshLedgers();
            onClose();
        },
        onError: (error) => {
            setConfirmingDelete(false);
            setErrors(
                error instanceof ApiError && Object.keys(error.errors).length
                    ? error.errors
                    : { form: [error.message] },
            );
        },
    });

    const fieldError = (key: string) =>
        errors[key] ? (
            <span className="field-error" role="alert">
                {errors[key].join(" ")}
            </span>
        ) : null;
    const lineErrorsShown = new Set(
        lines.flatMap((_, index) =>
            [
                "party_person_id",
                "person_classification_id",
                "person_bank_account_id",
                "party_bank_account_id",
                "cash_account_id",
                "payment_mode",
                "amount",
                "bank_comment",
                "party_comment",
                "bank_statement_line_id",
                "party_statement_line_id",
            ].map((field) => `lines.${index}.${field}`),
        ),
    );
    ["entry_date", "direction", "combine_bank", "combine_party"].forEach(
        (key) => lineErrorsShown.add(key),
    );
    const otherErrors = Object.entries(errors).filter(
        ([key]) => !lineErrorsShown.has(key),
    );

    return (
        <Modal
            open
            wide
            onClose={() => !save.isPending && onClose()}
            title={transfer ? `${voucher ? "Edit" : "New"} Transfer` : title}
            description={
                direction === "received"
                    ? "Money received into the bank (or as cash) from each party, posted to the party's khata."
                    : direction === "paid"
                      ? "Money paid out of the bank (or as cash) to each party, posted to the party's khata."
                      : "Money moved between two bank accounts of the same holder. It shows in the holder's khata as paid out of one account and received into the other, so the balance stays the same."
            }
        >
            <form
                className="ledger-entry payment-voucher"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (problem || save.isPending) return;
                    setErrors({});
                    save.mutate();
                }}
            >
                <div className="payment-voucher-head">
                    <fieldset className="field">
                        <legend>
                            Direction <span className="required">*</span>
                        </legend>
                        <div
                            className="statement-category-choice"
                            role="radiogroup"
                            aria-label="Direction"
                        >
                            {(
                                [
                                    ["received", "Received", "company"],
                                    ["paid", "Paid", "cheque"],
                                    ["transfer", "Transfer", "bank"],
                                ] as const
                            ).map(([key, label, tone]) => (
                                <label
                                    key={key}
                                    className={`category-badge ${tone}`}
                                >
                                    <input
                                        type="radio"
                                        name="voucher-direction"
                                        value={key}
                                        checked={direction === key}
                                        disabled={
                                            locked &&
                                            key !== "transfer" &&
                                            key !==
                                                (row?.flow === "in"
                                                    ? "received"
                                                    : "paid")
                                        }
                                        onChange={() => changeDirection(key)}
                                    />
                                    {label}
                                </label>
                            ))}
                        </div>
                        {fieldError("direction")}
                    </fieldset>
                    <div className="field">
                        <label htmlFor="voucher-date">
                            Date <span className="required">*</span>
                        </label>
                        <DateInput
                            id="voucher-date"
                            max={controls.today}
                            value={entryDate}
                            disabled={locked}
                            onChange={(value) => setEntryDate(value)}
                        />
                        {fieldError("entry_date")}
                    </div>
                    <fieldset className="field payment-voucher-combine">
                        <legend>Combine</legend>
                        <label>
                            <input
                                type="checkbox"
                                checked={combineBank}
                                disabled={lines.length < 2}
                                onChange={(event) =>
                                    combine("bank", event.target.checked)
                                }
                            />
                            {transfer
                                ? "Same accounts on every line"
                                : "Same bank on every line"}
                        </label>
                        <label hidden={transfer}>
                            <input
                                type="checkbox"
                                checked={combineParty}
                                disabled={lines.length < 2}
                                onChange={(event) =>
                                    combine("party", event.target.checked)
                                }
                            />
                            Same party on every line
                        </label>
                        {fieldError("combine_bank")}
                        {fieldError("combine_party")}
                    </fieldset>
                </div>

                {(restricted || closed) && (
                    <p className="payment-voucher-notice" role="status">
                        <AlertCircle size={14} aria-hidden="true" />
                        {closed
                            ? `The books are closed through ${shortDate(controls.closed_through!)}.`
                            : `Entries older than ${controls.backdate_days} days are backdated.`}{" "}
                        Each line must match an unassigned row in the bank
                        statement, so cash can&apos;t be entered for this date.
                    </p>
                )}

                {statement && (
                    <div className="payment-voucher-statement">
                        <div>
                            <span className="muted">Bank statement row</span>
                            <strong>
                                {shortDate(statement.row.transaction_date)} ·{" "}
                                {statement.row.description || "No description"}
                                {statement.row.reference
                                    ? ` · ${statement.row.reference}`
                                    : ""}
                            </strong>
                        </div>
                        <div>
                            <span className="muted">
                                {statement.row.flow === "in"
                                    ? "Deposit"
                                    : "Withdrawal"}
                            </span>
                            <strong>{money(statement.row.amount)}</strong>
                        </div>
                        <div>
                            <span className="muted">Left to assign</span>
                            <strong className={left < 0 ? "negative" : ""}>
                                {money(amountFromCents(left))}
                            </strong>
                        </div>
                    </div>
                )}

                <div className="payment-voucher-lines">
                    {lines.map((line, index) => (
                        <VoucherLineFields
                            key={line.key}
                            index={index}
                            count={lines.length}
                            line={line}
                            setup={setup}
                            options={
                                line.party_person_id === null
                                    ? undefined
                                    : partyOptions.get(line.party_person_id)
                            }
                            loadingOptions={
                                line.party_person_id !== null &&
                                partyOptions.get(line.party_person_id) ===
                                    undefined
                            }
                            known={known}
                            transfer={transfer}
                            bankLocked={
                                (combineBank && index > 0) ||
                                (rowSide === "bank" && index === 0)
                            }
                            partyLocked={
                                (transfer ? combineBank : combineParty) &&
                                index > 0
                            }
                            toLocked={rowSide === "party" && index === 0}
                            errors={errors}
                            onChange={(changes) => update(index, changes)}
                            onRemove={() => removeLine(index)}
                        />
                    ))}
                </div>

                <div className="payment-voucher-footer">
                    <button
                        type="button"
                        className="btn secondary"
                        disabled={lines.length >= 50}
                        onClick={addLine}
                    >
                        <Plus size={14} aria-hidden="true" />
                        Add Line
                    </button>
                    <span>
                        <span className="muted">Total</span>{" "}
                        <strong>{money(amountFromCents(total))}</strong>
                    </span>
                </div>

                {(errors.form || otherErrors.length > 0) && (
                    <div className="statement-problems" role="alert">
                        {errors.form?.join(" ")}
                        {otherErrors
                            .filter(([key]) => key !== "form")
                            .map(([key, messages]) => (
                                <p key={key}>{messages.join(" ")}</p>
                            ))}
                    </div>
                )}
                <div className="modal-actions ledger-entry-actions">
                    <span className="muted">
                        {problem ??
                            (voucher?.updated_by
                                ? `Last changed by ${voucher.updated_by}`
                                : null)}
                    </span>
                    {canDelete && (
                        <button
                            type="button"
                            className="btn danger"
                            disabled={save.isPending || remove.isPending}
                            onClick={() => setConfirmingDelete(true)}
                        >
                            <Trash2 size={14} aria-hidden="true" />
                            Delete Entry
                        </button>
                    )}
                    <button
                        type="button"
                        className="btn secondary"
                        disabled={save.isPending}
                        onClick={onClose}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="btn primary"
                        disabled={!!problem || save.isPending}
                    >
                        {save.isPending ? (
                            <Spinner />
                        ) : (
                            <Check size={14} aria-hidden="true" />
                        )}
                        {voucher
                            ? "Save Changes"
                            : transfer
                              ? "Save Transfer"
                              : "Save Payment"}
                    </button>
                </div>
            </form>
            <Confirm
                open={confirmingDelete}
                title="Delete this entry?"
                description="Every line of this entry is removed from the ledgers, and any bank statement rows it was matched to become unassigned again."
                busy={remove.isPending}
                onConfirm={() => remove.mutate()}
                onClose={() => setConfirmingDelete(false)}
            />
        </Modal>
    );
}

/** Cash goes through a cash account, unless the line already names the bank it was put into or taken from. */
function needsCashAccount(
    line: Pick<FormLine, "payment_mode" | "person_bank_account_id">,
): boolean {
    return line.payment_mode === "cash" && line.person_bank_account_id === null;
}

function VoucherLineFields({
    index,
    count,
    line,
    setup,
    options,
    loadingOptions,
    known,
    transfer,
    bankLocked,
    partyLocked,
    toLocked,
    errors,
    onChange,
    onRemove,
}: {
    index: number;
    count: number;
    line: FormLine;
    setup: BankAccountsResponse;
    options: PartyOptions | undefined;
    loadingOptions: boolean;
    known: {
        names: Record<number, string>;
        khatas: Record<number, SelectOption>;
        partyBanks: Record<number, string>;
        banks: Record<number, string>;
        cashAccounts: Record<number, string>;
    };
    transfer: boolean;
    bankLocked: boolean;
    partyLocked: boolean;
    toLocked: boolean;
    errors: Record<string, string[]>;
    onChange: (changes: Partial<FormLine>) => void;
    onRemove: () => void;
}) {
    const id = (field: string) => `voucher-line-${line.key}-${field}`;
    const error = (field: string) => {
        const messages = errors[`lines.${index}.${field}`];
        return messages ? (
            <span className="field-error" role="alert">
                {messages.join(" ")}
            </span>
        ) : null;
    };

    const khatas: SelectOption[] = (options?.companies ?? []).flatMap(
        (company) =>
            company.roles.map((role) =>
                khataOption(role.id, role.name, company),
            ),
    );
    if (
        line.person_classification_id !== null &&
        !khatas.some((item) => item.value === line.person_classification_id) &&
        known.khatas[line.person_classification_id]
    ) {
        khatas.push(known.khatas[line.person_classification_id]);
    }
    const partyBanks: SelectOption[] = (options?.bank_accounts ?? []).map(
        (account) => ({
            value: account.id,
            label: account.account_title ?? "Untitled account",
            cells: [
                account.account_number,
                account.bank_short_name || account.bank_name,
                account.branch_name,
            ],
            keywords: account.bank_name ?? undefined,
        }),
    );
    if (
        line.party_bank_account_id !== null &&
        !partyBanks.some((item) => item.value === line.party_bank_account_id) &&
        known.partyBanks[line.party_bank_account_id]
    ) {
        partyBanks.push({
            value: line.party_bank_account_id,
            label: known.partyBanks[line.party_bank_account_id],
        });
    }
    const banks: SelectOption[] = setup.bank_accounts
        .filter((account) => account.person_id !== line.party_person_id)
        .map((account) => ({
            value: account.id,
            label: account.account_title ?? "Untitled account",
            cells: [
                account.person_name,
                account.account_number,
                account.bank_short_name || account.bank_name,
                account.branch_name,
            ],
            keywords: account.bank_name ?? undefined,
        }));
    if (
        line.person_bank_account_id !== null &&
        !banks.some((item) => item.value === line.person_bank_account_id) &&
        known.banks[line.person_bank_account_id]
    ) {
        banks.push({
            value: line.person_bank_account_id,
            label: known.banks[line.person_bank_account_id],
        });
    }
    const cashAccounts: SelectOption[] = setup.cash_accounts.map((account) => ({
        value: account.id,
        label: account.name,
        cells: [account.company_name],
    }));
    if (
        line.cash_account_id !== null &&
        !cashAccounts.some((item) => item.value === line.cash_account_id) &&
        known.cashAccounts[line.cash_account_id]
    ) {
        cashAccounts.push({
            value: line.cash_account_id,
            label: known.cashAccounts[line.cash_account_id],
        });
    }
    const modes: SelectOption[] = setup.payment_modes.map((mode, at) => ({
        value: at,
        label: mode.label,
    }));
    const modeIndex = setup.payment_modes.findIndex(
        (mode) => mode.key === line.payment_mode,
    );
    const linked =
        line.bank_statement_line_id !== null ||
        line.party_statement_line_id !== null;

    if (transfer) {
        return (
            <TransferLineFields
                index={index}
                count={count}
                line={line}
                setup={setup}
                known={known}
                khatas={khatas}
                loadingOptions={loadingOptions}
                linked={linked}
                fromLocked={bankLocked}
                toLocked={toLocked || partyLocked}
                error={error}
                onChange={onChange}
                onRemove={onRemove}
            />
        );
    }

    return (
        <fieldset className="ledger-entry-side payment-voucher-line">
            <legend>
                {count > 1 ? `Line ${index + 1}` : "Payment"}
                {linked && (
                    <span className="payment-voucher-linked">On statement</span>
                )}
            </legend>
            {count > 1 && (
                <button
                    type="button"
                    className="icon-button payment-voucher-remove"
                    aria-label={`Remove line ${index + 1}`}
                    title="Remove line"
                    onClick={onRemove}
                >
                    <Trash2 size={15} />
                </button>
            )}
            <div className="form-grid payment-voucher-grid">
                <div className="field">
                    <label htmlFor={id("party")}>
                        Party <span className="required">*</span>
                    </label>
                    <ReferenceSelect
                        id={id("party")}
                        label="Party"
                        entity="people"
                        showCode={false}
                        disabled={partyLocked}
                        value={line.party_person_id}
                        knownNames={known.names}
                        onChange={(next) =>
                            onChange({
                                party_person_id: next ? Number(next) : null,
                            })
                        }
                    />
                    {error("party_person_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("khata")}>
                        Khata <span className="required">*</span>
                    </label>
                    <OptionSelect
                        id={id("khata")}
                        label="Khata"
                        placeholder={
                            line.party_person_id === null
                                ? "Select the party first"
                                : loadingOptions
                                  ? "Loading…"
                                  : khatas.length
                                    ? "Select company and business role"
                                    : "The party has no active khata"
                        }
                        searchPlaceholder="Search khatas…"
                        disabled={
                            partyLocked ||
                            line.party_person_id === null ||
                            !khatas.length
                        }
                        value={line.person_classification_id}
                        options={khatas}
                        onChange={(next) =>
                            onChange({ person_classification_id: next })
                        }
                    />
                    {error("person_classification_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("mode")}>
                        Mode <span className="required">*</span>
                    </label>
                    <OptionSelect
                        id={id("mode")}
                        label="Mode of payment"
                        placeholder="Select the mode"
                        searchPlaceholder="Search modes…"
                        disabled={bankLocked}
                        value={modeIndex < 0 ? null : modeIndex}
                        options={modes}
                        onChange={(next) =>
                            next !== null &&
                            onChange({
                                payment_mode: setup.payment_modes[next].key,
                            })
                        }
                    />
                    {error("payment_mode")}
                </div>
                <div className="field">
                    <label htmlFor={id("amount")}>
                        Amount (PKR) <span className="required">*</span>
                    </label>
                    <input
                        id={id("amount")}
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={line.amount}
                        onChange={(event) =>
                            onChange({
                                amount: event.target.value.replace(
                                    /[^\d.]/g,
                                    "",
                                ),
                            })
                        }
                    />
                    {error("amount")}
                </div>
                {needsCashAccount(line) ? (
                    <div className="field">
                        <label htmlFor={id("cash-account")}>
                            Cash Account <span className="required">*</span>
                        </label>
                        <OptionSelect
                            id={id("cash-account")}
                            label="Cash account"
                            placeholder={
                                cashAccounts.length
                                    ? "Select the cash account"
                                    : "No PKR cash account yet"
                            }
                            searchPlaceholder="Search cash accounts…"
                            columns={["Cash Account", "Company"]}
                            disabled={bankLocked || !cashAccounts.length}
                            value={line.cash_account_id}
                            options={cashAccounts}
                            onChange={(next) =>
                                onChange({ cash_account_id: next })
                            }
                        />
                        {!cashAccounts.length && (
                            <small className="field-hint">
                                Add one first under Cash Accounts, such as Pindi
                                Cash.
                            </small>
                        )}
                        {error("cash_account_id")}
                    </div>
                ) : (
                    <div className="field">
                        <label htmlFor={id("bank")}>
                            Bank{" "}
                            {line.payment_mode !== "cash" && (
                                <span className="required">*</span>
                            )}
                        </label>
                        <OptionSelect
                            id={id("bank")}
                            label="Bank account"
                            placeholder={
                                line.payment_mode === "cash"
                                    ? "None for cash"
                                    : "Select the bank account"
                            }
                            searchPlaceholder="Search bank accounts…"
                            columns={[
                                "Account",
                                "Holder",
                                "Account No.",
                                "Bank",
                                "Branch",
                            ]}
                            disabled={bankLocked}
                            clearable={!bankLocked}
                            value={line.person_bank_account_id}
                            options={banks}
                            onChange={(next) =>
                                onChange({ person_bank_account_id: next })
                            }
                        />
                        {error("person_bank_account_id")}
                        {error("bank_statement_line_id")}
                    </div>
                )}
                <div className="field">
                    <label htmlFor={id("party-bank")}>Party&apos;s Bank</label>
                    <OptionSelect
                        id={id("party-bank")}
                        label="Party's bank account"
                        placeholder={
                            line.party_person_id === null
                                ? "Select the party first"
                                : partyBanks.length
                                  ? "Optional"
                                  : "No active bank account"
                        }
                        searchPlaceholder="Search bank accounts…"
                        columns={["Account", "Account No.", "Bank", "Branch"]}
                        disabled={
                            partyLocked ||
                            line.party_person_id === null ||
                            !partyBanks.length
                        }
                        clearable
                        value={line.party_bank_account_id}
                        options={partyBanks}
                        onChange={(next) =>
                            onChange({ party_bank_account_id: next })
                        }
                    />
                    {error("party_bank_account_id")}
                    {error("party_statement_line_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("bank-comment")}>Bank Comment</label>
                    <input
                        id={id("bank-comment")}
                        type="text"
                        maxLength={1000}
                        placeholder="Shown on the bank side"
                        value={line.bank_comment}
                        onChange={(event) =>
                            onChange({ bank_comment: event.target.value })
                        }
                    />
                    {error("bank_comment")}
                </div>
                <div className="field">
                    <label htmlFor={id("party-comment")}>Party Comment</label>
                    <input
                        id={id("party-comment")}
                        type="text"
                        maxLength={1000}
                        placeholder="Shown in the party's ledger"
                        value={line.party_comment}
                        onChange={(event) =>
                            onChange({ party_comment: event.target.value })
                        }
                    />
                    {error("party_comment")}
                </div>
            </div>
        </fieldset>
    );
}

/** The person who holds a bank account, when the account is one the form lists. */
function holderOf(
    setup: BankAccountsResponse,
    accountId: number | null,
): number | null {
    if (accountId === null) return null;
    return (
        setup.bank_accounts.find((account) => account.id === accountId)
            ?.person_id ?? null
    );
}

/** The bank accounts a transfer can use, named with their holder; each side lists only the other side's holder's accounts. */
function transferAccounts(
    setup: BankAccountsResponse,
    known: Record<number, string>,
    selected: number | null,
    other: number | null,
): SelectOption[] {
    const holder = setup.bank_accounts.find(
        (account) => account.id === other,
    )?.person_id;
    const options: SelectOption[] = setup.bank_accounts
        .filter(
            (account) =>
                account.id !== other &&
                (holder === undefined || account.person_id === holder),
        )
        .map((account) => ({
            value: account.id,
            label: account.account_title ?? "Untitled account",
            cells: [
                account.person_name,
                account.account_number,
                account.bank_short_name || account.bank_name,
                account.branch_name,
            ],
            keywords: account.bank_name ?? undefined,
        }));
    if (
        selected !== null &&
        !options.some((item) => item.value === selected) &&
        known[selected]
    ) {
        options.push({ value: selected, label: known[selected] });
    }
    return options;
}

function TransferLineFields({
    index,
    count,
    line,
    setup,
    known,
    khatas,
    loadingOptions,
    linked,
    fromLocked,
    toLocked,
    error,
    onChange,
    onRemove,
}: {
    index: number;
    count: number;
    line: FormLine;
    setup: BankAccountsResponse;
    known: {
        banks: Record<number, string>;
        partyBanks: Record<number, string>;
    };
    /** The holder's khatas; both sides of the transfer are posted to the one picked. */
    khatas: SelectOption[];
    loadingOptions: boolean;
    linked: boolean;
    fromLocked: boolean;
    toLocked: boolean;
    error: (field: string) => React.ReactNode;
    onChange: (changes: Partial<FormLine>) => void;
    onRemove: () => void;
}) {
    const id = (field: string) => `voucher-line-${line.key}-${field}`;
    const columns = ["Account", "Holder", "Account No.", "Bank", "Branch"];
    const from = transferAccounts(
        setup,
        { ...known.partyBanks, ...known.banks },
        line.person_bank_account_id,
        line.party_bank_account_id,
    );
    const to = transferAccounts(
        setup,
        { ...known.banks, ...known.partyBanks },
        line.party_bank_account_id,
        line.person_bank_account_id,
    );

    /** Picking an account sets the holder whose khata the transfer goes to; an account of another holder clears the other side. */
    function pickAccount(
        side: "person_bank_account_id" | "party_bank_account_id",
        next: number | null,
    ) {
        const other =
            side === "person_bank_account_id"
                ? "party_bank_account_id"
                : "person_bank_account_id";
        const holder =
            holderOf(setup, next) ??
            holderOf(setup, line[other]) ??
            line.party_person_id;
        const otherHolder = holderOf(setup, line[other]);
        onChange({
            [side]: next,
            [other]:
                otherHolder !== null && otherHolder !== holder
                    ? null
                    : line[other],
            party_person_id: holder,
        });
    }

    return (
        <fieldset className="ledger-entry-side payment-voucher-line">
            <legend>
                {count > 1 ? `Line ${index + 1}` : "Transfer"}
                {linked && (
                    <span className="payment-voucher-linked">On statement</span>
                )}
            </legend>
            {count > 1 && (
                <button
                    type="button"
                    className="icon-button payment-voucher-remove"
                    aria-label={`Remove line ${index + 1}`}
                    title="Remove line"
                    onClick={onRemove}
                >
                    <Trash2 size={15} />
                </button>
            )}
            <div className="form-grid payment-voucher-grid">
                <div className="field">
                    <label htmlFor={id("bank")}>
                        From Account <span className="required">*</span>
                    </label>
                    <OptionSelect
                        id={id("bank")}
                        label="From account"
                        placeholder="The account the money left"
                        searchPlaceholder="Search bank accounts…"
                        columns={columns}
                        disabled={fromLocked}
                        clearable={!fromLocked}
                        value={line.person_bank_account_id}
                        options={from}
                        onChange={(next) =>
                            pickAccount("person_bank_account_id", next)
                        }
                    />
                    {error("person_bank_account_id")}
                    {error("bank_statement_line_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("party-bank")}>
                        To Account <span className="required">*</span>
                    </label>
                    <OptionSelect
                        id={id("party-bank")}
                        label="To account"
                        placeholder="The account the money reached"
                        searchPlaceholder="Search bank accounts…"
                        columns={columns}
                        disabled={toLocked}
                        clearable={!toLocked}
                        value={line.party_bank_account_id}
                        options={to}
                        onChange={(next) =>
                            pickAccount("party_bank_account_id", next)
                        }
                    />
                    {error("party_bank_account_id")}
                    {error("party_statement_line_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("khata")}>
                        Holder's Khata <span className="required">*</span>
                    </label>
                    <OptionSelect
                        id={id("khata")}
                        label="Holder's khata"
                        placeholder={
                            line.party_person_id === null
                                ? "Select an account first"
                                : loadingOptions
                                  ? "Loading…"
                                  : khatas.length
                                    ? "Select company and business role"
                                    : "The holder has no active khata"
                        }
                        searchPlaceholder="Search khatas…"
                        disabled={
                            line.party_person_id === null || !khatas.length
                        }
                        value={line.person_classification_id}
                        options={khatas}
                        onChange={(next) =>
                            onChange({ person_classification_id: next })
                        }
                    />
                    {error("party_person_id")}
                    {error("person_classification_id")}
                </div>
                <div className="field">
                    <label htmlFor={id("amount")}>
                        Amount (PKR) <span className="required">*</span>
                    </label>
                    <input
                        id={id("amount")}
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={line.amount}
                        onChange={(event) =>
                            onChange({
                                amount: event.target.value.replace(
                                    /[^\d.]/g,
                                    "",
                                ),
                            })
                        }
                    />
                    {error("amount")}
                </div>
                <div className="field">
                    <label htmlFor={id("bank-comment")}>Comment</label>
                    <input
                        id={id("bank-comment")}
                        type="text"
                        maxLength={1000}
                        placeholder="Optional"
                        value={line.bank_comment}
                        onChange={(event) =>
                            onChange({ bank_comment: event.target.value })
                        }
                    />
                    {error("bank_comment")}
                </div>
            </div>
        </fieldset>
    );
}
