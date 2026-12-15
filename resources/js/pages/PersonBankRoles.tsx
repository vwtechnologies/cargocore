import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
    EditableDetailTable,
    InlineStatus,
    type DetailColumn,
} from "../components/EditableDetailTable";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { Badge, Confirm } from "../components/ui";
import { api, managementApi } from "../lib/api";
import { titleCaseLabel } from "../lib/labels";
import {
    NEW_CONTACT,
    contactDetail,
    contactOptions,
    contactTitle,
    type PersonContact,
} from "../lib/personContacts";
import { SearchableSelect } from "../components/SearchableSelect";
import { useSession } from "../lib/session";
import { toast } from "../lib/toast";
import { isPendingAuthorization, type RecordData } from "../lib/types";

type RoleValues = {
    bank_id: number | null;
    /** The bank of a saved role, which can't change; null while adding. */
    saved_bank_name: string | null;
    bank_branch_id: number | null;
    designation: string;
    person_contact_id: number | null;
    contact_number: string;
    contact_number_2: string;
    contact_number_3: string;
    email: string;
    status: boolean;
};
type Change = (key: keyof RoleValues, value: unknown) => void;

/** Puts one of the person's contacts into the role, or clears the link so the numbers are saved as a new contact. */
function fillFromContact(contact: PersonContact | null, change: Change) {
    change("person_contact_id", contact?.id ?? null);
    if (!contact) return;
    change("contact_number", contact.mobile ?? "");
    change("contact_number_2", contact.phone ?? "");
    change("contact_number_3", contact.other_number ?? "");
    change("email", contact.email ?? "");
}

const roleValues = (
    record: RecordData | undefined,
    firstContact: PersonContact | undefined,
): RoleValues => {
    if (!record) {
        return {
            bank_id: null,
            saved_bank_name: null,
            bank_branch_id: null,
            designation: "",
            person_contact_id: firstContact?.id ?? null,
            contact_number: firstContact?.mobile ?? "",
            contact_number_2: firstContact?.phone ?? "",
            contact_number_3: firstContact?.other_number ?? "",
            email: firstContact?.email ?? "",
            status: true,
        };
    }
    return {
        bank_id: record.bank_id ? Number(record.bank_id) : null,
        saved_bank_name: String(record.bank_name ?? "—"),
        bank_branch_id: record.bank_branch_id
            ? Number(record.bank_branch_id)
            : null,
        designation: String(record.designation ?? ""),
        person_contact_id: record.person_contact_id
            ? Number(record.person_contact_id)
            : null,
        contact_number: String(record.contact_number ?? ""),
        contact_number_2: String(record.contact_number_2 ?? ""),
        contact_number_3: String(record.contact_number_3 ?? ""),
        email: String(record.email ?? ""),
        status: record.status ?? true,
    };
};

/**
 * The banks and branches where the person is an officer, edited in place. Each row is the same officer record the
 * bank's Officers table shows, so saving here updates the bank too, and the numbers stay in step with the person's
 * linked contact.
 */
export function PersonBankRoles({ person }: { person: RecordData }) {
    const { session } = useSession();
    const cache = useQueryClient();
    const capabilities = session.entities.officers?.capabilities;
    const canCreate = capabilities?.create === true;
    const canUpdate = capabilities?.update === true;
    const canDelete = capabilities?.delete === true;
    const [deleting, setDeleting] = useState<RecordData | null>(null);
    const roles = Array.isArray(person.bank_roles)
        ? (person.bank_roles as RecordData[])
        : [];
    const contacts = useQuery({
        queryKey: ["bank-officer-contacts", person.id],
        queryFn: () =>
            managementApi<{ data: PersonContact[] }>(
                `/api/v1/bank-officer-people/${person.id}/contacts`,
            ),
        enabled: canCreate || canUpdate,
    });
    const personContacts = contacts.data?.data ?? [];

    async function refresh() {
        await Promise.all([
            cache.invalidateQueries({
                queryKey: ["person-workspace", String(person.id)],
            }),
            cache.invalidateQueries({ queryKey: ["person-master"] }),
            cache.invalidateQueries({ queryKey: ["bank-officers"] }),
            cache.invalidateQueries({
                queryKey: ["bank-officer-contacts", person.id],
            }),
        ]);
    }
    async function reload(record: RecordData): Promise<RecordData> {
        const fresh = await managementApi<{ data: RecordData }>(
            `/api/v1/people/${person.id}`,
        );
        cache.setQueryData(["person-workspace", String(person.id)], fresh);
        const role = (fresh.data.bank_roles as RecordData[] | undefined)?.find(
            (item) => item.id === record.id,
        );
        if (!role) throw new Error("This bank role no longer exists.");
        return role;
    }
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/banks/${deleting!.bank_id}/officers/${deleting!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: deleting!.version }),
            }),
        onSuccess: async () => {
            setDeleting(null);
            await refresh();
            toast.success("Bank role removed");
        },
        onError: async (error) => {
            toast.error(error.message);
            setDeleting(null);
            if (isPendingAuthorization(error)) await refresh();
        },
    });

    const textColumn = (
        key: keyof RoleValues & string,
        label: string,
        width: string | undefined,
        type = "text",
        required = false,
    ): DetailColumn<RoleValues> => ({
        key,
        label: titleCaseLabel(label),
        width,
        render: (_record, value) => String(value[key] || "—"),
        editor: (value, change) => (
            <input
                aria-label={label}
                type={type}
                required={required}
                value={String(value[key] ?? "")}
                maxLength={key === "designation" || key === "email" ? 255 : 50}
                onChange={(event) => change(key, event.target.value)}
            />
        ),
    });
    const columns: DetailColumn<RoleValues>[] = [
        {
            key: "bank_id",
            label: "Bank",
            render: (record, value) =>
                record.id && value.bank_id === record.bank_id ? (
                    <Link to={`/banks/${record.bank_id}`}>
                        {String(record.bank_name ?? "—")}
                    </Link>
                ) : (
                    <ReferenceSelect
                        label="Bank"
                        entity="banks"
                        readOnly
                        showCode={false}
                        value={value.bank_id}
                        onChange={() => {}}
                    />
                ),
            editor: (value, change) =>
                value.saved_bank_name !== null ? (
                    <span title="An officer stays at the same bank. Remove this role and add a new one to move banks.">
                        {value.saved_bank_name}
                    </span>
                ) : (
                    <ReferenceSelect
                        label="Bank"
                        entity="banks"
                        showCode={false}
                        value={value.bank_id}
                        onChange={(bank) => {
                            change("bank_id", bank ? Number(bank) : null);
                            change("bank_branch_id", null);
                        }}
                    />
                ),
        },
        {
            key: "bank_branch_id",
            label: "Branch",
            width: "180px",
            render: (record, value) =>
                !value.bank_branch_id ? (
                    "Bank-wide"
                ) : value.bank_branch_id === record.bank_branch_id ? (
                    String(record.branch_name ?? "—")
                ) : (
                    <ReferenceSelect
                        label="Branch"
                        entity="branches"
                        readOnly
                        showCode={false}
                        filters={{ bank_id: value.bank_id }}
                        value={value.bank_branch_id}
                        onChange={() => {}}
                    />
                ),
            editor: (value, change) =>
                value.bank_id ? (
                    <ReferenceSelect
                        label="Branch"
                        entity="branches"
                        showCode={false}
                        filters={{ bank_id: value.bank_id }}
                        value={value.bank_branch_id}
                        onChange={(branch) =>
                            change(
                                "bank_branch_id",
                                branch ? Number(branch) : null,
                            )
                        }
                    />
                ) : (
                    <span className="muted">Select a bank first</span>
                ),
        },
        textColumn("designation", "Designation", undefined, "text", true),
        {
            key: "person_contact_id",
            label: "Linked Contact",
            render: (_record, value) => {
                const contact = personContacts.find(
                    (item) => item.id === value.person_contact_id,
                );
                if (!value.person_contact_id) {
                    return <span className="muted">Not linked</span>;
                }
                return (
                    <span
                        className="linked-contact-cell"
                        title={
                            contact
                                ? `${contactTitle(contact)}\n${contactDetail(contact)}`
                                : undefined
                        }
                    >
                        {contact
                            ? contactTitle(contact)
                            : `Contact ${value.person_contact_id}`}
                    </span>
                );
            },
            editor: (value, change) => (
                <SearchableSelect
                    compact
                    ariaLabel="Linked contact"
                    searchPlaceholder="Search contacts…"
                    value={value.person_contact_id ?? NEW_CONTACT}
                    options={contactOptions(personContacts)}
                    onChange={(selected) =>
                        fillFromContact(
                            personContacts.find(
                                (contact) => contact.id === Number(selected),
                            ) ?? null,
                            change,
                        )
                    }
                />
            ),
        },
        textColumn("contact_number", "Contact Number", "135px", "tel"),
        textColumn("contact_number_2", "Contact Number 2", "135px", "tel"),
        textColumn("contact_number_3", "Contact Number 3", "135px", "tel"),
        textColumn("email", "Email Address", undefined, "email"),
        {
            key: "status",
            label: "Status",
            width: "88px",
            render: (_record, value) => <Badge active={value.status} />,
            editor: (value, change) => (
                <InlineStatus
                    label="Bank Role Status"
                    value={value.status}
                    onChange={(status) => change("status", status)}
                />
            ),
        },
    ];

    return (
        <section className="person-bank-roles">
            <p className="muted">
                Banks and branches where this person is an officer. Changes here
                also show in the bank’s Officers list, and the numbers stay in
                step with the linked contact.
            </p>
            <EditableDetailTable<RoleValues>
                key={person.id}
                title="Bank Roles"
                fieldEntity="officers"
                singular="Bank role"
                rows={roles}
                columns={columns}
                values={(record) => roleValues(record, personContacts[0])}
                canCreate={canCreate}
                canUpdate={canUpdate}
                canDelete={canDelete}
                onReload={reload}
                onDelete={(record) => setDeleting(record)}
                onSaved={() => void refresh()}
                onSave={async (value, record) => {
                    const bankId = record ? record.bank_id : value.bank_id;
                    if (!bankId) throw new Error("Select a bank.");
                    const response = await api<{ data: RecordData }>(
                        `/api/v1/banks/${bankId}/officers${record ? `/${record.id}` : ""}`,
                        {
                            method: record ? "PUT" : "POST",
                            body: JSON.stringify({
                                person_id: person.id,
                                person_contact_id: value.person_contact_id,
                                bank_branch_id: value.bank_branch_id,
                                designation: value.designation,
                                contact_number: value.contact_number,
                                contact_number_2:
                                    value.contact_number_2 || null,
                                contact_number_3:
                                    value.contact_number_3 || null,
                                email: value.email || null,
                                status: value.status,
                                ...(record ? { version: record.version } : {}),
                            }),
                        },
                    );
                    return response.data;
                }}
            />
            <Confirm
                open={!!deleting}
                title="Remove bank role?"
                description="The person stays in Personal Info with their contact. Only the officer entry at this bank is removed."
                actionLabel="Remove role"
                busy={remove.isPending}
                onClose={() => setDeleting(null)}
                onConfirm={() => remove.mutate()}
            />
        </section>
    );
}
