import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { PageResult } from "../lib/types";
import { SearchableSelect, type SearchableOption } from "./SearchableSelect";

type SavedKind = "address" | "mobile";

const sources: Record<
    SavedKind,
    {
        contact: { key: string; label: string }[];
        account: string;
        noun: string;
        plural: string;
    }
> = {
    address: {
        contact: [{ key: "address", label: "Contact address" }],
        account: "address",
        noun: "address",
        plural: "addresses",
    },
    mobile: {
        contact: [
            { key: "mobile", label: "Contact mobile" },
            { key: "phone", label: "Contact phone" },
        ],
        account: "mobile_number",
        noun: "mobile number",
        plural: "mobile numbers",
    },
};

/**
 * Lists the addresses or mobile numbers a person has already saved, in their contacts and on their other bank
 * accounts, so one can be copied into a bank account. The field below it stays free for typing a different one.
 */
export function SavedValuePicker({
    personId,
    kind,
    value,
    accountId,
    disabled = false,
    onPick,
}: {
    personId: number | null;
    kind: SavedKind;
    value: unknown;
    accountId?: number;
    disabled?: boolean;
    onPick: (value: string) => void;
}) {
    const source = sources[kind];
    const contacts = useQuery({
        queryKey: ["saved-contacts", personId],
        queryFn: () =>
            api<PageResult>(`/api/v1/people/${personId}/contacts?per_page=100`),
        enabled: !!personId,
    });
    const accounts = useQuery({
        queryKey: ["saved-accounts", personId],
        queryFn: () =>
            api<PageResult>(`/api/v1/people/${personId}/accounts?per_page=100`),
        enabled: !!personId,
    });
    const options = useMemo(() => {
        const found = new Map<string, SearchableOption>();
        const add = (text: unknown, sublabel: string) => {
            const saved = String(text ?? "").trim();
            if (saved && !found.has(saved))
                found.set(saved, { value: saved, label: saved, sublabel });
        };
        for (const contact of contacts.data?.data ?? [])
            for (const { key, label } of source.contact)
                add(
                    contact[key],
                    contact.label ? `${label} · ${contact.label}` : label,
                );
        for (const account of accounts.data?.data ?? [])
            if (account.id !== accountId)
                add(
                    account[source.account],
                    `Bank account · ${account.account_title ?? ""}`,
                );
        return [...found.values()];
    }, [contacts.data, accounts.data, source, accountId]);

    if (!personId) return null;
    if (contacts.isPending || accounts.isPending) return null;
    if (options.length === 0)
        return (
            <p className="saved-value-hint">
                No saved {source.plural} yet. Type one below.
            </p>
        );
    const current = String(value ?? "").trim();
    return (
        <div className="saved-value-picker">
            <SearchableSelect
                compact
                ariaLabel={`Use a saved ${source.noun}`}
                placeholder={`Use a saved ${source.noun}…`}
                searchPlaceholder={`Search saved ${source.plural}…`}
                options={options}
                value={
                    options.some((o) => o.value === current) ? current : null
                }
                disabled={disabled}
                onChange={(picked) => onPick(String(picked))}
            />
            <span className="saved-value-hint">
                Or type a different {source.noun} below.
            </span>
        </div>
    );
}
