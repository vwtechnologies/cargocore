import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { managementApi, params } from "../lib/api";
import { ReferenceSelect } from "./ReferenceSelect";
import { useDebounced } from "./ui";
import { Plus } from "./icons";
import {
    NEW_CONTACT,
    contactOptions,
    type PersonContact,
} from "../lib/personContacts";
import { SearchableSelect } from "./SearchableSelect";

/** The officer row values this cell reads and fills. */
export type OfficerPersonValues = {
    person_id: number | null;
    person_contact_id: number | null;
    new_person: boolean;
    name: string;
    allow_duplicate_person: boolean;
    contact_number: string;
    contact_number_2: string;
    contact_number_3: string;
    email: string;
};
type PersonMatch = {
    id: number;
    code: string | null;
    name: string;
    status: boolean;
    detail: string | null;
    matched_on: "name" | "contact";
};
type Change = (key: keyof OfficerPersonValues, value: unknown) => void;

/** Puts one of the person's contacts into the officer row, or clears the link for a new contact. */
function fillFromContact(contact: PersonContact | null, change: Change) {
    change("person_contact_id", contact?.id ?? null);
    if (!contact) return;
    change("contact_number", contact.mobile ?? "");
    change("contact_number_2", contact.phone ?? "");
    change("contact_number_3", contact.other_number ?? "");
    change("email", contact.email ?? "");
}

/**
 * The officer name in a bank's officer row. Every officer is a person in Personal Info:
 *
 * - Picking an existing person fills the row from their contact, and the officer keeps that contact up to date.
 * - Typing a new name adds the person on save. While typing, people already in Personal Info with the same name,
 *   number or email are listed, so the user can pick them instead or confirm this is someone else.
 */
export function OfficerPersonCell({
    value,
    change,
    canCreatePeople,
}: {
    value: OfficerPersonValues;
    change: Change;
    canCreatePeople: boolean;
}) {
    const [contacts, setContacts] = useState<PersonContact[]>([]);
    const typed = useDebounced(
        JSON.stringify([
            value.name.trim(),
            value.contact_number,
            value.contact_number_2,
            value.contact_number_3,
            value.email,
        ]),
    );
    const [name, ...rest] = JSON.parse(typed) as string[];
    const numbers = rest.slice(0, 3);
    const email = rest[3];
    const matches = useQuery({
        queryKey: ["officer-person-matches", typed],
        queryFn: () =>
            managementApi<{ data: PersonMatch[] }>(
                `/api/v1/bank-officer-people/matches?${params({ name, email, "numbers[0]": numbers[0], "numbers[1]": numbers[1], "numbers[2]": numbers[2] })}`,
            ),
        enabled: value.new_person && (name.length >= 3 || !!email),
    });
    const found = value.new_person ? (matches.data?.data ?? []) : [];

    async function pickPerson(personId: number | null) {
        change("person_id", personId);
        change("person_contact_id", null);
        setContacts([]);
        if (!personId) return;
        const response = await managementApi<{ data: PersonContact[] }>(
            `/api/v1/bank-officer-people/${personId}/contacts`,
        ).catch(() => null);
        const list = response?.data ?? [];
        setContacts(list);
        fillFromContact(list[0] ?? null, change);
    }
    function switchMode() {
        change("new_person", !value.new_person);
        change("name", "");
        change("allow_duplicate_person", false);
        void pickPerson(null);
    }

    return (
        <div className="officer-person-cell">
            <div className="inline-person-cell">
                {value.new_person ? (
                    <input
                        aria-label="Officer Name"
                        placeholder="New person’s full name"
                        required
                        value={value.name}
                        maxLength={255}
                        onChange={(event) => {
                            change("name", event.target.value);
                            change("allow_duplicate_person", false);
                        }}
                    />
                ) : (
                    <ReferenceSelect
                        label="Officer Name"
                        entity="people"
                        showCode={false}
                        value={value.person_id}
                        onChange={(person) =>
                            void pickPerson(person ? Number(person) : null)
                        }
                    />
                )}
            </div>
            {canCreatePeople && (
                <button
                    type="button"
                    className="officer-person-switch"
                    onClick={switchMode}
                >
                    {value.new_person ? (
                        "Select from Personal Info"
                    ) : (
                        <>
                            <Plus size={12} /> Add new person
                        </>
                    )}
                </button>
            )}
            {!value.new_person && contacts.length > 1 && (
                <SearchableSelect
                    compact
                    className="officer-person-contact"
                    ariaLabel="Officer contact"
                    searchPlaceholder="Search contacts…"
                    value={value.person_contact_id ?? NEW_CONTACT}
                    options={contactOptions(contacts)}
                    onChange={(selected) =>
                        fillFromContact(
                            contacts.find(
                                (contact) => contact.id === Number(selected),
                            ) ?? null,
                            change,
                        )
                    }
                />
            )}
            {found.length > 0 && (
                <div className="officer-person-matches" role="alert">
                    <strong>Already in Personal Info</strong>
                    {found.map((match) => (
                        <button
                            type="button"
                            key={match.id}
                            onClick={() => {
                                change("new_person", false);
                                change("name", "");
                                change("allow_duplicate_person", false);
                                void pickPerson(match.id);
                            }}
                        >
                            <span>
                                {match.name}
                                {match.code ? ` (${match.code})` : ""}
                                {match.status ? "" : " · Inactive"}
                            </span>
                            <small>
                                {match.matched_on === "name"
                                    ? "Same name"
                                    : "Same number or email"}
                                {match.detail ? ` · ${match.detail}` : ""}
                            </small>
                            <em>Use</em>
                        </button>
                    ))}
                    <label>
                        <input
                            type="checkbox"
                            checked={value.allow_duplicate_person}
                            onChange={(event) =>
                                change(
                                    "allow_duplicate_person",
                                    event.target.checked,
                                )
                            }
                        />
                        This is a different person
                    </label>
                </div>
            )}
        </div>
    );
}
