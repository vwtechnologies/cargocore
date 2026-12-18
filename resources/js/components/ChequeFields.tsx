import { useQuery } from "@tanstack/react-query";
import { api, params } from "../lib/api";
import type { PageResult, RecordData } from "../lib/types";

/** A two- or three-way switch for a short fixed choice, such as Received / Issued or Crossed / Open. */
export function SegmentedChoice({
    id,
    label,
    options,
    value,
    onChange,
    allowEmpty = false,
    disabled = false,
}: {
    id: string;
    label: string;
    options: readonly string[];
    value: unknown;
    onChange: (value: string | null) => void;
    allowEmpty?: boolean;
    disabled?: boolean;
}) {
    return (
        <div
            id={id}
            className="segmented-choice"
            role="radiogroup"
            aria-label={label}
        >
            {options.map((option) => {
                const current = value === option;
                return (
                    <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={current}
                        className={current ? "current" : ""}
                        disabled={disabled}
                        onClick={() =>
                            onChange(current && allowEmpty ? null : option)
                        }
                    >
                        {option}
                    </button>
                );
            })}
        </div>
    );
}

/** One bank account as the lookup lists it, so the cheque form can copy its title and number and compare banks. */
export function useBankAccount(id: unknown) {
    return useQuery({
        queryKey: ["cheque-bank-account", id],
        queryFn: () =>
            api<PageResult>(
                `/api/v1/bank-accounts?${params({ context: "lookup", id, include_inactive: 1 })}`,
            ).then((page) => (page.data[0] as RecordData | undefined) ?? null),
        enabled: !!id,
        staleTime: 60_000,
    });
}

/** The party's khatas (business role in a company) to pick from. */
export function ChequeKhataSelect({
    id,
    partyId,
    value,
    onChange,
    disabled = false,
}: {
    id: string;
    partyId: unknown;
    value: unknown;
    onChange: (value: number | null) => void;
    disabled?: boolean;
}) {
    const khatas = useQuery({
        queryKey: ["cheque-khatas", partyId],
        queryFn: () =>
            api<{ data: { id: number; name: string }[] }>(
                `/api/v1/cheques/khatas/${partyId}`,
            ),
        enabled: !!partyId,
    });
    const options = khatas.data?.data ?? [];
    return (
        <select
            id={id}
            value={value ? String(value) : ""}
            disabled={disabled || !partyId || khatas.isPending}
            onChange={(event) =>
                onChange(event.target.value ? Number(event.target.value) : null)
            }
        >
            <option value="">
                {!partyId
                    ? "Select the party first"
                    : khatas.isPending
                      ? "Loading…"
                      : options.length === 0
                        ? "The party has no khata"
                        : "Select khata"}
            </option>
            {options.map((khata) => (
                <option key={khata.id} value={khata.id}>
                    {khata.name}
                </option>
            ))}
        </select>
    );
}

/** Whether a cheque goes through clearing or moves within the same bank, from the cheque's bank and the account it goes into. */
export function clearingTypeFor(
    chequeBankId: unknown,
    account: RecordData | null | undefined,
): "Clearing" | "Same bank" | null {
    if (!chequeBankId || !account?.bank_id) return null;
    return Number(account.bank_id) === Number(chequeBankId)
        ? "Same bank"
        : "Clearing";
}

/** The note under "Deposit into" saying how the money will arrive. */
export function ClearingHint({ type }: { type: string | null }) {
    if (!type) return null;
    return (
        <p
            className={`cheque-clearing-hint ${type === "Same bank" ? "same" : "clearing"}`}
        >
            {type === "Same bank"
                ? "Same bank: the money moves the same day."
                : "This cheque will go through clearing: expect the money about 1 working day after deposit."}
        </p>
    );
}
