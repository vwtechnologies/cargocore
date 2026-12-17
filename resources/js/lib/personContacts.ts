import type { SearchableOption } from "../components/SearchableSelect";

/** One saved contact of a person in Personal Info, as the bank officer endpoints return it. Fields hidden for the user are left out. */
export type PersonContact = {
    id: number;
    label?: string | null;
    mobile?: string | null;
    phone?: string | null;
    other_number?: string | null;
    email?: string | null;
};

/** The value the contact picker uses for "save the typed numbers as a new contact". */
export const NEW_CONTACT = "new";

export const contactTitle = (contact: PersonContact) =>
    contact.label?.trim() || `Contact ${contact.id}`;

/** The contact's numbers and email on one line, so similar contacts can be told apart. */
export const contactDetail = (contact: PersonContact) =>
    [contact.mobile, contact.phone, contact.other_number, contact.email]
        .filter(Boolean)
        .join(" · ") || "No number or email saved";

export const contactOptions = (
    contacts: PersonContact[],
): SearchableOption[] => [
    ...contacts.map((contact) => ({
        value: contact.id,
        label: contactTitle(contact),
        sublabel: contactDetail(contact),
    })),
    {
        value: NEW_CONTACT,
        label: "+ Save as a new contact",
        sublabel: "Adds the numbers typed in this row to Personal Info",
    },
];

/** The officer row fields and the contact fields that hold the same values. */
const CONTACT_FIELDS = [
    ["contact_number", "mobile"],
    ["contact_number_2", "phone"],
    ["contact_number_3", "other_number"],
    ["email", "email"],
] as const;

type OfficerContactKey =
    "person_contact_id" | (typeof CONTACT_FIELDS)[number][0];

/**
 * Puts one of the person's contacts into an officer row, or clears the link so the row's numbers are saved as a new
 * contact. Contact fields hidden for the user are left as they are in the row.
 */
export function fillFromContact(
    contact: PersonContact | null,
    change: (key: OfficerContactKey, value: unknown) => void,
) {
    change("person_contact_id", contact?.id ?? null);
    if (!contact) return;
    for (const [rowField, contactField] of CONTACT_FIELDS) {
        if (contactField in contact)
            change(rowField, contact[contactField] ?? "");
    }
}
