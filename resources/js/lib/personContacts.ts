import type { SearchableOption } from "../components/SearchableSelect";

/** One saved contact of a person in Personal Info, as the bank officer endpoints return it. */
export type PersonContact = {
    id: number;
    label: string | null;
    mobile: string | null;
    phone: string | null;
    other_number: string | null;
    email: string | null;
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
