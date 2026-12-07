import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, display } from "../lib/api";
import { ApiError } from "../lib/types";
import { Modal, Spinner } from "./ui";
import { ReferenceSelect } from "./ReferenceSelect";
import { OptionSelect } from "./OptionSelect";
import { Check } from "./icons";

type EntryOptions = {
    entry_types: { key: EntryType; label: string }[];
    payment_modes: { key: PaymentMode; label: string }[];
    bank_accounts: {
        id: number;
        account_title: string | null;
        account_number: string | null;
        bank_name: string | null;
    }[];
    companies: {
        id: number;
        name: string | null;
        roles: { id: number; business_type_id: number; name: string }[];
    }[];
};

type PaymentMode = "cash" | "cheque" | "card";
/** "credit": the ledger's person received the money; "debit": the ledger's person sent it. */
export type EntryType = "credit" | "debit";

/** Where a saved entry was posted, so the caller can open that ledger. */
export type PostedEntry = {
    personId: number;
    companyId: number;
    roleId: number;
};

/** "receiver" → "Receiver". */
function titleCase(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Today's date in the browser's time zone, as YYYY-MM-DD. */
function today(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}

/**
 * The ledger entry form. First whether the money was received (a credit) or sent (a debit); then the person whose
 * ledger it goes on, with their company, business role and bank account; then the other person, the amount and the
 * mode of payment. A received entry credits the receiver's ledger, a sent entry debits the sender's.
 */
export function LedgerEntryForm({
    initialPersonId = null,
    initialCompanyId = null,
    initialRoleId = null,
    onClose,
    onPosted,
}: {
    initialPersonId?: number | null;
    initialCompanyId?: number | null;
    initialRoleId?: number | null;
    onClose: () => void;
    onPosted: (entry: PostedEntry) => void;
}) {
    const cache = useQueryClient();
    const [entryType, setEntryType] = useState<EntryType>("credit");
    const [partyId, setPartyId] = useState<number | null>(null);
    const [amount, setAmount] = useState("");
    const [personId, setPersonId] = useState<number | null>(initialPersonId);
    const [accountId, setAccountId] = useState<number | null>(null);
    const [mode, setMode] = useState<PaymentMode>("cash");
    const [companyId, setCompanyId] = useState<number | null>(initialCompanyId);
    const [roleId, setRoleId] = useState<number | null>(initialRoleId);
    const [entryDate, setEntryDate] = useState(today);
    const [notes, setNotes] = useState("");
    const [errors, setErrors] = useState<Record<string, string[]>>({});

    const received = entryType === "credit";
    /** What the form calls the ledger's person and the other person, for the chosen entry type. */
    const owner = received ? "receiver" : "sender";
    const party = received ? "sender" : "receiver";
    const options = useQuery({
        queryKey: ["ledger-entry-options", personId],
        queryFn: () =>
            api<{ data: EntryOptions }>(
                `/api/v1/ledgers/entry-options/people/${personId}`,
            ),
        enabled: personId !== null,
    });
    const accounts = options.data?.data.bank_accounts ?? [];
    const companies = options.data?.data.companies ?? [];
    const company = companies.find((item) => item.id === companyId);
    const roles = company?.roles ?? [];
    const needsAccount = mode !== "cash";
    const onlyRoleId = roles.length === 1 ? roles[0].id : null;
    useEffect(() => {
        if (roleId === null && onlyRoleId !== null) setRoleId(onlyRoleId);
    }, [roleId, onlyRoleId]);

    function choosePerson(next: unknown) {
        const id = next ? Number(next) : null;
        if (id === personId) return;
        setPersonId(id);
        setAccountId(null);
        setCompanyId(null);
        setRoleId(null);
    }

    function chooseCompany(next: number | null) {
        setCompanyId(next);
        const only = companies.find((item) => item.id === next)?.roles ?? [];
        setRoleId(only.length === 1 ? only[0].id : null);
    }

    const problem =
        personId === null
            ? `Select the ${owner}.`
            : companyId === null
              ? "Select the company."
              : roleId === null
                ? "Select the business role."
                : needsAccount && accountId === null
                  ? `Select the ${owner}'s bank account for a cheque or card payment.`
                  : partyId === null
                    ? `Select the ${party}.`
                    : partyId === personId
                      ? "The receiver must be a different person from the sender."
                      : !(Number(amount) > 0)
                        ? "Enter the amount."
                        : !entryDate
                          ? "Enter the date."
                          : null;

    const save = useMutation({
        mutationFn: () =>
            api("/api/v1/ledgers/entries", {
                method: "POST",
                body: JSON.stringify({
                    entry_type: entryType,
                    entry_date: entryDate,
                    sender_person_id: received ? partyId : personId,
                    receiver_person_id: received ? personId : partyId,
                    company_id: companyId,
                    person_classification_id: roleId,
                    payment_mode: mode,
                    person_bank_account_id: accountId,
                    amount,
                    notes: notes.trim() || null,
                }),
            }),
        onSuccess: () => {
            toast.success("Ledger entry saved");
            void cache.invalidateQueries({ queryKey: ["ledger-company"] });
            void cache.invalidateQueries({ queryKey: ["ledger-person"] });
            onPosted({
                personId: personId!,
                companyId: companyId!,
                roleId: roleId!,
            });
        },
        onError: (error) => {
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

    return (
        <Modal
            open
            wide
            onClose={() => !save.isPending && onClose()}
            title="New Ledger Entry"
            description="Money received is credited to the receiver's ledger; money sent is debited from the sender's ledger, for the chosen company and business role."
        >
            <form
                className="ledger-entry"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (problem || save.isPending) return;
                    setErrors({});
                    save.mutate();
                }}
            >
                <fieldset className="field ledger-entry-type">
                    <legend>
                        Entry Type <span className="required">*</span>
                    </legend>
                    <div
                        className="statement-category-choice"
                        role="radiogroup"
                        aria-label="Entry type"
                    >
                        {(
                            [
                                ["credit", "Received (Credit)"],
                                ["debit", "Sent (Debit)"],
                            ] as const
                        ).map(([key, label]) => (
                            <label
                                key={key}
                                className={`category-badge ${key === "credit" ? "company" : "cheque"}`}
                            >
                                <input
                                    type="radio"
                                    name="ledger-entry-type"
                                    value={key}
                                    checked={entryType === key}
                                    onChange={() => setEntryType(key)}
                                />
                                {label}
                            </label>
                        ))}
                    </div>
                    <small className="muted">
                        {received
                            ? "The person below received the money. It is credited to their ledger."
                            : "The person below sent the money. It is debited from their ledger."}
                    </small>
                    {fieldError("entry_type")}
                </fieldset>
                <fieldset className="ledger-entry-side">
                    <legend>
                        {received ? "Receiver" : "Sender"} · Ledger Account
                    </legend>
                    <div className="form-grid ledger-entry-grid">
                        <div className="field">
                            <label htmlFor="ledger-entry-person">
                                {received ? "Receiver" : "Sender"}{" "}
                                <span className="required">*</span>
                            </label>
                            <ReferenceSelect
                                id="ledger-entry-person"
                                label={received ? "Receiver" : "Sender"}
                                entity="people"
                                showCode={false}
                                value={personId}
                                exclude={partyId ? [partyId] : []}
                                onChange={choosePerson}
                            />
                            {fieldError(`${owner}_person_id`)}
                        </div>
                        <div className="field">
                            <label htmlFor="ledger-entry-company">
                                Company <span className="required">*</span>
                            </label>
                            <OptionSelect
                                id="ledger-entry-company"
                                label="Company"
                                placeholder={
                                    personId === null
                                        ? `Select the ${owner} first`
                                        : options.isPending
                                          ? "Loading…"
                                          : companies.length
                                            ? "Select a company"
                                            : `The ${owner} has no active company`
                                }
                                searchPlaceholder="Search companies…"
                                disabled={
                                    personId === null || !companies.length
                                }
                                value={companyId}
                                options={companies.map((item) => ({
                                    value: item.id,
                                    label: display(item.name),
                                }))}
                                onChange={chooseCompany}
                            />
                            {fieldError("company_id")}
                        </div>
                        <div className="field">
                            <label htmlFor="ledger-entry-role">
                                Business Role{" "}
                                <span className="required">*</span>
                            </label>
                            <OptionSelect
                                id="ledger-entry-role"
                                label="Business role"
                                placeholder={
                                    companyId === null
                                        ? "Select the company first"
                                        : roles.length
                                          ? "Select a business role"
                                          : "No active business role here"
                                }
                                searchPlaceholder="Search business roles…"
                                disabled={companyId === null || !roles.length}
                                value={roleId}
                                options={roles.map((item) => ({
                                    value: item.id,
                                    label: item.name,
                                }))}
                                onChange={setRoleId}
                            />
                            {fieldError("person_classification_id")}
                        </div>
                        <div className="field">
                            <label htmlFor="ledger-entry-account">
                                Bank Account{" "}
                                {needsAccount && (
                                    <span className="required">*</span>
                                )}
                            </label>
                            <OptionSelect
                                id="ledger-entry-account"
                                label={`${titleCase(owner)} bank account`}
                                placeholder={
                                    personId === null
                                        ? `Select the ${owner} first`
                                        : options.isPending
                                          ? "Loading…"
                                          : accounts.length
                                            ? needsAccount
                                                ? "Select a bank account"
                                                : "Optional for cash"
                                            : "No active bank account"
                                }
                                searchPlaceholder="Search bank accounts…"
                                disabled={personId === null || !accounts.length}
                                clearable
                                value={accountId}
                                options={accounts.map((item) => ({
                                    value: item.id,
                                    label: display(item.account_title),
                                    detail: [
                                        item.account_number,
                                        item.bank_name,
                                    ]
                                        .filter(Boolean)
                                        .join(" · "),
                                }))}
                                onChange={setAccountId}
                            />
                            {fieldError("person_bank_account_id")}
                        </div>
                    </div>
                </fieldset>
                <fieldset className="ledger-entry-side">
                    <legend>{received ? "Received From" : "Sent To"}</legend>
                    <div className="form-grid ledger-entry-grid">
                        <div className="field">
                            <label htmlFor="ledger-entry-party">
                                {received ? "Sender" : "Receiver"}{" "}
                                <span className="required">*</span>
                            </label>
                            <ReferenceSelect
                                id="ledger-entry-party"
                                label={received ? "Sender" : "Receiver"}
                                entity="people"
                                showCode={false}
                                value={partyId}
                                exclude={personId ? [personId] : []}
                                onChange={(next) =>
                                    setPartyId(next ? Number(next) : null)
                                }
                            />
                            {fieldError(`${party}_person_id`)}
                        </div>
                        <div className="field">
                            <label htmlFor="ledger-entry-amount">
                                Amount (PKR) <span className="required">*</span>
                            </label>
                            <input
                                id="ledger-entry-amount"
                                type="number"
                                inputMode="decimal"
                                min="0.01"
                                step="0.01"
                                placeholder="0.00"
                                value={amount}
                                onChange={(event) =>
                                    setAmount(event.target.value)
                                }
                            />
                            {fieldError("amount")}
                        </div>
                        <fieldset className="field">
                            <legend>
                                Mode of Payment{" "}
                                <span className="required">*</span>
                            </legend>
                            <div
                                className="statement-category-choice"
                                role="radiogroup"
                                aria-label="Mode of payment"
                            >
                                {(
                                    options.data?.data.payment_modes ?? [
                                        { key: "cash", label: "Cash" },
                                        { key: "cheque", label: "Cheque" },
                                        { key: "card", label: "Card" },
                                    ]
                                ).map((item) => (
                                    <label
                                        key={item.key}
                                        className="category-badge"
                                    >
                                        <input
                                            type="radio"
                                            name="ledger-entry-mode"
                                            value={item.key}
                                            checked={mode === item.key}
                                            onChange={() => setMode(item.key)}
                                        />
                                        {item.label}
                                    </label>
                                ))}
                            </div>
                            {fieldError("payment_mode")}
                        </fieldset>
                    </div>
                </fieldset>
                <div className="form-grid ledger-entry-grid">
                    <div className="field">
                        <label htmlFor="ledger-entry-date">
                            Date <span className="required">*</span>
                        </label>
                        <input
                            id="ledger-entry-date"
                            type="date"
                            value={entryDate}
                            onChange={(event) =>
                                setEntryDate(event.target.value)
                            }
                        />
                        {fieldError("entry_date")}
                    </div>
                    <div className="field">
                        <label htmlFor="ledger-entry-notes">Notes</label>
                        <input
                            id="ledger-entry-notes"
                            type="text"
                            maxLength={1000}
                            placeholder="Optional"
                            value={notes}
                            onChange={(event) => setNotes(event.target.value)}
                        />
                        {fieldError("notes")}
                    </div>
                </div>
                {options.error && (
                    <p className="statement-problems" role="alert">
                        {options.error.message}
                    </p>
                )}
                {errors.form && (
                    <p className="statement-problems" role="alert">
                        {errors.form.join(" ")}
                    </p>
                )}
                <div className="modal-actions ledger-entry-actions">
                    <span className="muted">{problem}</span>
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
                        Save Entry
                    </button>
                </div>
            </form>
        </Modal>
    );
}
