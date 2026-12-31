import { FieldGate } from "../components/FieldGate";
import { formatCnic } from "../lib/cnic";
import {
    DisplaySequenceField,
    sequenceOf,
    sequencePayload,
    type SequenceInput,
} from "../components/DisplaySequence";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { ErrorState, Loading, Modal, useDebounced } from "../components/ui";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { RecordForm } from "../components/RecordForm";
import {
    Check,
    Handshake,
    History,
    Pencil,
    Plus,
    Trash2,
} from "../components/icons";
import { api, display, managementApi, params } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type PageResult, type RecordData } from "../lib/types";

/** What a trade party can be to us, in the order they are offered. A party can be more than one. */
export const partyTypes = [
    "Exporter",
    "Consignee",
    "Beneficiary",
    "Client",
] as const;

/** Filtered views over the one trade party register. */
const partyViews = [
    ["all", "All Parties"],
    ...partyTypes.map(
        (type) =>
            [
                type,
                type.endsWith("y") ? `${type.slice(0, -1)}ies` : `${type}s`,
            ] as const,
    ),
    ["inactive", "Inactive"],
] as const;
type PartyView = (typeof partyViews)[number][0];

type Values = {
    company_id: number | null;
    party_types: string[];
    status: boolean;
    display_sequence: SequenceInput;
};
const idOf = (value: unknown): number | null => (value ? Number(value) : null);
const values = (record?: RecordData): Values => ({
    company_id: idOf(record?.company_id),
    party_types: Array.isArray(record?.party_types)
        ? (record.party_types as string[])
        : [],
    status: record?.status !== false,
    display_sequence: sequenceOf(record),
});
/** "Exporter, Beneficiary" in the order the types are offered. */
const typeNames = (record: RecordData): string => {
    const chosen = Array.isArray(record.party_types)
        ? (record.party_types as string[])
        : [];
    return partyTypes.filter((type) => chosen.includes(type)).join(", ");
};
const known = (id: unknown, name: unknown): Record<number, string> =>
    id ? { [Number(id)]: String(name ?? "") } : {};
const columns = [
    { key: "company_name", label: "Company" },
    { key: "party_types", label: "Party Type" },
    { key: "country_name", label: "Country" },
    { key: "telephone", label: "Telephone" },
    { key: "owner_name", label: "Owner" },
];
type CompanyOwnerDetails = {
    person_id: number | null;
    name: string | null;
    designation: string | null;
    ownership_percentage: string | null;
    cnic: string | null;
    passport_number: string | null;
    mobile: string | null;
    email: string | null;
};
/** The company's details as the server gives them for a trade party. */
type CompanyDetails = {
    id: number;
    name: string | null;
    type: string | null;
    ntn: string | null;
    strn: string | null;
    weboc_id: string | null;
    psw_id: string | null;
    website: string | null;
    address: string | null;
    country_name: string | null;
    city_name: string | null;
    postal_code: string | null;
    contact_number: string | null;
    fax_number: string | null;
    email: string | null;
    contacts: { title: string; number: string }[];
    emails: { title: string; email: string }[];
    owners: CompanyOwnerDetails[];
    status: boolean;
};

/**
 * Trade Parties: the companies we trade with (exporters, consignees, beneficiaries and clients), shared by all our
 * companies. A party is a company from Companies with its party types: its address, contacts, owners and bank accounts
 * all come from the company, so forms such as the IFI form fill them in from the party.
 */
export function TradePartiesPage() {
    const { id } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const cache = useQueryClient();
    const guard = useDirty();
    const { session } = useSession();
    const definition = session.entities["trade-parties"];
    const capabilities = definition.capabilities;
    const [view, setView] = useState<PartyView>("all");
    const [search, setSearch] = useState("");
    const term = useDebounced(search);
    const [page, setPage] = useState(1);
    const [mode, setMode] = useState<"view" | "edit" | "create">("view");
    const [snapshot, setSnapshot] = useState<RecordData>();
    const [form, setForm] = useState<Values>(values());
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [conflict, setConflict] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [destination, setDestination] = useState<string | null>(null);
    const [pendingAction, setPendingAction] = useState<(() => void) | null>(
        null,
    );
    const formRef = useRef<HTMLFormElement>(null);
    const companyRef = useRef<HTMLDivElement>(null);
    const filters =
        view === "all"
            ? {}
            : view === "inactive"
              ? { status: 0 }
              : { party_type: view };
    const list = useQuery({
        queryKey: ["trade-party-master", view, term, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/trade-parties?${params({ ...filters, search: term, page, per_page: 25 })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["trade-party-directory", view],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/trade-parties?${params({ ...filters, per_page: 100 })}`,
            ),
    });
    const record = useQuery({
        queryKey: ["trade-party-record", id],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/trade-parties/${id}`),
        enabled: !!id && mode !== "create",
    });
    const dirty =
        mode !== "view" &&
        JSON.stringify(form) !==
            JSON.stringify(values(mode === "create" ? undefined : snapshot));
    useDirtyForm(dirty);
    function load(item: RecordData) {
        setSnapshot(item);
        setForm(values(item));
        setMode("view");
        setErrors({});
        setConflict(false);
    }
    useEffect(() => {
        if (destination === pathname) setDestination(null);
        else if (destination && !dirty && !guard.dirty)
            navigate(destination, { replace: true });
    }, [destination, pathname, dirty, guard.dirty, navigate]);
    useEffect(() => {
        if (
            record.data &&
            String(record.data.data.id) === id &&
            String(snapshot?.id) !== id &&
            mode !== "create" &&
            !destination &&
            !dirty
        ) {
            load(record.data.data);
        }
    }, [record.data, id, snapshot?.id, mode, dirty, destination]);
    function attempt(action: () => void) {
        if (dirty) setPendingAction(() => action);
        else action();
    }
    function backToList() {
        attempt(() => {
            guard.clear();
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setErrors({});
            setConflict(false);
            setDestination("/trade-parties");
        });
    }
    function select(item: RecordData) {
        if (destination) return;
        if (snapshot?.id === item.id && mode !== "create") return;
        attempt(() => {
            guard.clear();
            setMode("view");
            setDestination(`/trade-parties/${item.id}`);
        });
    }
    const save = useMutation({
        mutationFn: async () => {
            if (!formRef.current?.reportValidity())
                throw new Error("Please complete the required fields.");
            return api<{ data: RecordData }>(
                `/api/v1/trade-parties${mode === "create" ? "" : `/${snapshot!.id}`}`,
                {
                    method: mode === "create" ? "POST" : "PUT",
                    body: JSON.stringify({
                        ...form,
                        display_sequence: sequencePayload(
                            form.display_sequence,
                        ),
                        party_types: partyTypes.filter((type) =>
                            form.party_types.includes(type),
                        ),
                        ...(mode === "create"
                            ? {}
                            : { version: snapshot!.version }),
                    }),
                },
            );
        },
        onSuccess: (response) => {
            guard.clear();
            cache.setQueryData(
                ["trade-party-record", String(response.data.id)],
                response,
            );
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setErrors({});
            setConflict(false);
            setDestination(`/trade-parties/${response.data.id}`);
            void list.refetch();
            void directory.refetch();
            toast.success("Trade party saved successfully");
        },
        onError: (error) => {
            if (error instanceof ApiError) {
                setErrors(error.errors);
                setConflict(error.status === 409);
            }
            toast.error(error.message);
        },
    });
    const reload = useMutation({
        mutationFn: () =>
            managementApi<{ data: RecordData }>(
                `/api/v1/trade-parties/${snapshot!.id}`,
            ),
        onSuccess: (response) => {
            load(response.data);
            setMode("edit");
        },
        onError: (error) => toast.error(error.message),
    });
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/trade-parties/${snapshot!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: snapshot!.version }),
            }),
        onSuccess: () => {
            guard.clear();
            setDeleting(false);
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setDestination("/trade-parties");
            void list.refetch();
            void directory.refetch();
            toast.success("Trade party deleted");
        },
        onError: (error) => toast.error(error.message),
    });
    function cancel() {
        guard.clear();
        setForm(values(snapshot));
        setMode("view");
        setErrors({});
        setConflict(false);
    }
    const busy =
        save.isPending || reload.isPending || remove.isPending || !!destination;
    const editable =
        (mode === "create"
            ? capabilities.create
            : mode === "edit" && capabilities.update) && !busy;
    const typeMessage = form.party_types.length
        ? ""
        : "Select at least one party type.";
    const typeErrors = Object.entries(errors)
        .filter(([key]) => key.startsWith("party_types"))
        .flatMap(([, messages]) => messages);
    const change = (key: keyof Values, next: unknown) =>
        setForm((current) => ({ ...current, [key]: next }));
    const savedCompany =
        snapshot && form.company_id === idOf(snapshot.company_id)
            ? ((snapshot.company ?? null) as CompanyDetails | null)
            : null;
    const companyPreview = useQuery({
        queryKey: ["trade-party-company", form.company_id],
        queryFn: () =>
            managementApi<{ data: CompanyDetails }>(
                `/api/v1/trade-parties/companies/${form.company_id}`,
            ),
        enabled: !!form.company_id && !savedCompany,
    });
    const company = savedCompany ?? companyPreview.data?.data ?? null;
    return (
        <MasterDetailShell
            exportEntity="trade-parties"
            recordOpen={mode === "create" || !!id}
            onBackToList={backToList}
            tableColumns={columns.map((column) =>
                column.key === "party_types"
                    ? { ...column, render: (item) => typeBadges(item) }
                    : {
                          ...column,
                          render: (item) => display(item[column.key]) || "—",
                      },
            )}
            title="Trade Parties"
            icon={<Handshake size={22} />}
            isCreating={mode === "create"}
            isEditing={mode === "edit"}
            isSaving={busy}
            hasSelectedItem={!!snapshot}
            canCreate={capabilities.create && !busy}
            canUpdate={capabilities.update && !busy}
            canDelete={capabilities.delete && !busy}
            onStartCreate={() =>
                attempt(() => {
                    guard.clear();
                    setMode("create");
                    setForm({
                        ...values(),
                        party_types: partyTypes.includes(
                            view as (typeof partyTypes)[number],
                        )
                            ? [view]
                            : [],
                    });
                    setErrors({});
                    setConflict(false);
                    requestAnimationFrame(() =>
                        companyRef.current
                            ?.querySelector<HTMLElement>("input, button")
                            ?.focus(),
                    );
                })
            }
            onStartEdit={() => {
                if (snapshot) setMode("edit");
            }}
            onSave={() => {
                if (editable) save.mutate();
            }}
            onCancel={cancel}
            onDelete={() => attempt(() => setDeleting(true))}
            newAriaLabel="New Trade Party"
            listHeading="Trade Parties"
            listFilters={
                <div
                    className="bank-account-view-chips"
                    role="group"
                    aria-label="Trade party views"
                >
                    {partyViews.map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            aria-pressed={view === key}
                            className={view === key ? "current" : ""}
                            onClick={() =>
                                attempt(() => {
                                    setView(key);
                                    setPage(1);
                                })
                            }
                        >
                            {label}
                        </button>
                    ))}
                </div>
            }
            items={list.data?.data ?? []}
            columns={[
                {
                    ...columns[0],
                    render: (item) => (
                        <button
                            type="button"
                            className="company-row-btn"
                            aria-label={display(item.company_name)}
                            onClick={(event) => {
                                event.stopPropagation();
                                select(item);
                            }}
                        >
                            {display(item.company_name)}
                        </button>
                    ),
                },
                {
                    ...columns[1],
                    render: (item) => typeNames(item) || "—",
                },
            ]}
            selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
            onSelectItem={select}
            isLoading={list.isPending}
            emptyText="No trade parties found"
            search={search}
            searchAriaLabel="Search trade parties"
            onSearchChange={(value) =>
                attempt(() => {
                    setSearch(value);
                    setPage(1);
                })
            }
            page={page}
            lastPage={list.data?.meta.last_page ?? 1}
            totalRecords={list.data?.meta.total ?? 0}
            onPageChange={(value) => attempt(() => setPage(value))}
            viewAllItems={directory.data?.data.map((item) => ({
                ...item,
                party_types: typeNames(item),
            }))}
            viewAllColumns={columns}
            onSelectFromViewAll={select}
            isDeleting={deleting}
            onCloseDelete={() => setDeleting(false)}
            onConfirmDelete={() => remove.mutate()}
            deleteTitle="Delete Trade Party?"
            deleteDescription={`Are you sure you want to remove ${snapshot?.company_name ?? "this company"} from Trade Parties? The company, its owners and its bank accounts stay in Companies and Bank Accounts.`}
            isDeletingBusy={remove.isPending}
        >
            {list.error ? (
                <ErrorState error={list.error} />
            ) : record.error && mode !== "create" ? (
                <ErrorState error={record.error} />
            ) : !snapshot &&
              mode !== "create" &&
              (list.isPending || (!!id && record.isPending)) ? (
                <Loading />
            ) : (
                <section className="company-card">
                    <div className="company-card-header">
                        <h2 className="company-card-title">
                            {mode === "create"
                                ? "New Trade Party"
                                : String(snapshot?.company_name ?? "—")}
                        </h2>
                        <span className="company-editing-badge">
                            {mode === "create"
                                ? "Creating"
                                : mode === "edit"
                                  ? "Editing"
                                  : "Read only"}
                        </span>
                    </div>
                    <div className="company-card-body">
                        <form
                            ref={formRef}
                            onSubmit={(event) => {
                                event.preventDefault();
                                if (editable) save.mutate();
                            }}
                        >
                            <fieldset
                                className="inline-cell-fields"
                                disabled={busy}
                            >
                                <div className="marka-fields-grid">
                                    <FieldGate
                                        entity="trade-parties"
                                        field="company_id"
                                    >
                                        <div
                                            className="company-field col-span-2"
                                            ref={companyRef}
                                        >
                                            <label htmlFor="trade-party-company">
                                                Company{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <ReferenceSelect
                                                id="trade-party-company"
                                                label="Company"
                                                entity="companies"
                                                readOnly={!editable}
                                                value={form.company_id}
                                                filters={{ status: 1 }}
                                                knownNames={known(
                                                    snapshot?.company_id,
                                                    snapshot?.company_name,
                                                )}
                                                onChange={(value) =>
                                                    change(
                                                        "company_id",
                                                        idOf(value),
                                                    )
                                                }
                                            />
                                            <input
                                                className="visually-hidden"
                                                tabIndex={-1}
                                                aria-hidden="true"
                                                required
                                                value={
                                                    form.company_id
                                                        ? String(
                                                              form.company_id,
                                                          )
                                                        : ""
                                                }
                                                onChange={() => undefined}
                                                ref={(input) =>
                                                    input?.setCustomValidity(
                                                        form.company_id
                                                            ? ""
                                                            : "Select a company.",
                                                    )
                                                }
                                            />
                                            <FieldError
                                                messages={errors.company_id}
                                            />
                                        </div>
                                    </FieldGate>
                                    <FieldGate
                                        entity="trade-parties"
                                        field="party_types"
                                    >
                                        <div className="company-field col-span-2">
                                            <span className="company-field-label">
                                                Party Type{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </span>
                                            <div
                                                className="person-portal-companies trade-party-types"
                                                role="group"
                                                aria-label="Party type"
                                            >
                                                {partyTypes.map(
                                                    (type, index) => (
                                                        <label key={type}>
                                                            <input
                                                                ref={
                                                                    index === 0
                                                                        ? (
                                                                              input,
                                                                          ) =>
                                                                              input?.setCustomValidity(
                                                                                  typeMessage,
                                                                              )
                                                                        : undefined
                                                                }
                                                                type="checkbox"
                                                                disabled={
                                                                    !editable
                                                                }
                                                                checked={form.party_types.includes(
                                                                    type,
                                                                )}
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    change(
                                                                        "party_types",
                                                                        event
                                                                            .target
                                                                            .checked
                                                                            ? [
                                                                                  ...form.party_types,
                                                                                  type,
                                                                              ]
                                                                            : form.party_types.filter(
                                                                                  (
                                                                                      value,
                                                                                  ) =>
                                                                                      value !==
                                                                                      type,
                                                                              ),
                                                                    )
                                                                }
                                                            />
                                                            {type}
                                                        </label>
                                                    ),
                                                )}
                                            </div>
                                            <FieldError messages={typeErrors} />
                                        </div>
                                    </FieldGate>
                                    <DisplaySequenceField
                                        entity="trade-parties"
                                        id="trade-party-display-sequence"
                                        value={form.display_sequence}
                                        onChange={(display_sequence) =>
                                            change(
                                                "display_sequence",
                                                display_sequence,
                                            )
                                        }
                                        readOnly={!editable}
                                        errors={errors.display_sequence}
                                    />
                                    <FieldGate
                                        entity="trade-parties"
                                        field="status"
                                    >
                                        <div className="company-toggle-row">
                                            <span className="company-toggle-label">
                                                Status
                                            </span>
                                            <div className="company-toggle-switch">
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-label="Trade party status"
                                                    aria-checked={form.status}
                                                    disabled={!editable}
                                                    className={`switch-track ${form.status ? "active" : ""} ${editable ? "interactive" : ""}`}
                                                    onClick={() =>
                                                        change(
                                                            "status",
                                                            !form.status,
                                                        )
                                                    }
                                                >
                                                    <span className="switch-knob" />
                                                </button>
                                                <span>
                                                    {form.status
                                                        ? "Active"
                                                        : "Inactive"}
                                                </span>
                                            </div>
                                        </div>
                                    </FieldGate>
                                </div>
                            </fieldset>
                        </form>
                        {form.company_id && (
                            <FieldGate
                                entity="trade-parties"
                                field="company_id"
                            >
                                <CompanyCard
                                    company={company}
                                    loading={
                                        !company && companyPreview.isLoading
                                    }
                                    error={companyPreview.error}
                                    canOpen={session.permissions.includes(
                                        "companies.view",
                                    )}
                                    canOpenPeople={session.permissions.includes(
                                        "people.view",
                                    )}
                                />
                            </FieldGate>
                        )}
                        {conflict && (
                            <div className="notice" role="alert">
                                This record changed after editing began. Your
                                draft has been kept.{" "}
                                <button
                                    type="button"
                                    className="btn small"
                                    disabled={busy}
                                    onClick={() => reload.mutate()}
                                >
                                    <History size={14} /> Reload and review
                                </button>
                            </div>
                        )}
                        {save.error && <ErrorState error={save.error} />}
                        {!snapshot && mode !== "create" && (
                            <p>Select a trade party or create a new one.</p>
                        )}
                    </div>
                </section>
            )}
            {mode === "view" &&
                snapshot &&
                String(snapshot.id) === id &&
                company &&
                session.entities["bank-accounts"]?.capabilities.view && (
                    <TradePartyBankAccounts
                        key={`${snapshot.id}-${company.id}`}
                        company={company}
                        isBeneficiary={typeNames(snapshot).includes(
                            "Beneficiary",
                        )}
                    />
                )}
            <Modal
                open={!!pendingAction}
                onClose={() => setPendingAction(null)}
                title="Unsaved Changes"
                description="Save or discard your changes before continuing."
            >
                <div className="modal-actions">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => setPendingAction(null)}
                    >
                        <Pencil className="mobile-action-icon" /> Keep editing
                    </button>
                    <button
                        type="button"
                        className="btn danger"
                        onClick={() => {
                            const action = pendingAction;
                            setPendingAction(null);
                            guard.clear();
                            setForm(values(snapshot));
                            action?.();
                        }}
                    >
                        <Trash2 className="mobile-action-icon" /> Discard
                        changes
                    </button>
                    <button
                        type="button"
                        className="btn primary"
                        disabled={busy}
                        onClick={async () => {
                            try {
                                await save.mutateAsync();
                                const action = pendingAction;
                                setPendingAction(null);
                                action?.();
                            } catch {
                                /* Validation remains visible in the form. */
                            }
                        }}
                    >
                        <Check className="mobile-action-icon" /> Save changes
                    </button>
                </div>
            </Modal>
        </MasterDetailShell>
    );
}

/** The party types as small badges. */
function typeBadges(record: RecordData) {
    const names = typeNames(record);
    if (!names) return "—";
    return (
        <span className="category-badges">
            {names.split(", ").map((type) => (
                <span
                    key={type}
                    className={`category-badge trade-party-type ${type.toLowerCase()}`}
                >
                    {type}
                </span>
            ))}
        </span>
    );
}

/** The company's details as Companies has them, read-only: forms that use the party fill these in. */
function CompanyCard({
    company,
    loading,
    error,
    canOpen,
    canOpenPeople,
}: {
    company: CompanyDetails | null;
    loading: boolean;
    error: Error | null;
    canOpen: boolean;
    canOpenPeople: boolean;
}) {
    if (loading) return <Loading />;
    if (!company) return error ? <ErrorState error={error} /> : null;
    const place = [company.city_name, company.country_name]
        .filter(Boolean)
        .join(", ");
    return (
        <section className="trade-party-company" aria-label="Company details">
            <div className="table-toolbar">
                <h3 className="company-card-title">Company Details</h3>
                {canOpen && (
                    <Link
                        className="btn secondary small"
                        to={`/companies/${company.id}`}
                    >
                        Open Company
                    </Link>
                )}
            </div>
            <p className="muted">
                These details come from Companies. Change them there and the
                party shows the change.
            </p>
            <dl className="trade-party-company-grid">
                {(
                    [
                        ["Company", company.name],
                        ["Type", company.type],
                        ["Address", company.address],
                        ["City / Country", place],
                        ["Postal Code", company.postal_code],
                        ["Telephone", company.contact_number],
                        ["Fax", company.fax_number],
                        ["Email", company.email],
                        ["NTN", company.ntn],
                        ["STRN", company.strn],
                        ["WeBOC ID", company.weboc_id],
                        ["PSW ID", company.psw_id],
                    ] as const
                ).map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{display(value) || "—"}</dd>
                    </div>
                ))}
            </dl>
            {(company.contacts.length > 1 || company.emails.length > 1) && (
                <dl className="trade-party-company-grid">
                    {company.contacts.map((contact, index) => (
                        <div key={`contact-${index}`}>
                            <dt>{contact.title} phone</dt>
                            <dd>{contact.number}</dd>
                        </div>
                    ))}
                    {company.emails.map((email, index) => (
                        <div key={`email-${index}`}>
                            <dt>{email.title} email</dt>
                            <dd>{email.email}</dd>
                        </div>
                    ))}
                </dl>
            )}
            <h4>Owners</h4>
            {!company.owners.length ? (
                <p className="notice">
                    This company has no owners yet. Add them in Companies.
                </p>
            ) : (
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Designation</th>
                                <th>Share %</th>
                                <th>CNIC</th>
                                <th>Passport</th>
                                <th>Mobile</th>
                                <th>Email</th>
                            </tr>
                        </thead>
                        <tbody>
                            {company.owners.map((owner, index) => (
                                <tr key={owner.person_id ?? `owner-${index}`}>
                                    <td>
                                        {owner.person_id && canOpenPeople ? (
                                            <Link
                                                to={`/people/${owner.person_id}`}
                                            >
                                                {display(owner.name) || "—"}
                                            </Link>
                                        ) : (
                                            display(owner.name) || "—"
                                        )}
                                    </td>
                                    <td>{display(owner.designation) || "—"}</td>
                                    <td>
                                        {display(owner.ownership_percentage) ||
                                            "—"}
                                    </td>
                                    <td className="code-value">
                                        {display(formatCnic(owner.cnic))}
                                    </td>
                                    <td className="code-value">
                                        {display(owner.passport_number) || "—"}
                                    </td>
                                    <td>{display(owner.mobile) || "—"}</td>
                                    <td>{display(owner.email) || "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

/**
 * The party's bank accounts: the company's own bank accounts, so they also show on the Bank Accounts page and under
 * the company. New ones are made here with the company already filled in.
 */
function TradePartyBankAccounts({
    company,
    isBeneficiary,
}: {
    company: CompanyDetails;
    isBeneficiary: boolean;
}) {
    const { session } = useSession();
    const capabilities = session.entities["bank-accounts"].capabilities;
    const [editing, setEditing] = useState<RecordData | "new" | null>(null);
    const [dirty, setDirty] = useState(false);
    const accounts = useQuery({
        queryKey: ["trade-party-bank-accounts", company.id],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/bank-accounts?${params({ company_id: company.id, per_page: 100, sort: "display_sequence" })}`,
            ),
    });
    const rows = accounts.data?.data ?? [];
    const close = () => {
        if (
            dirty &&
            !window.confirm("Discard the changes to this bank account?")
        )
            return;
        setDirty(false);
        setEditing(null);
    };
    return (
        <section
            className="card company-bank-accounts trade-party-bank-accounts"
            aria-label="Trade party bank accounts"
        >
            <div className="table-toolbar">
                <div>
                    <h3 className="company-card-title">Bank Accounts</h3>
                    <p className="muted">
                        {`These are the bank accounts of ${display(company.name) || "the company"}.`}
                    </p>
                </div>
                {capabilities.create && (
                    <button
                        type="button"
                        className="btn primary small"
                        onClick={() => setEditing("new")}
                    >
                        <Plus size={14} /> New Bank Account
                    </button>
                )}
            </div>
            {accounts.isLoading ? (
                <p className="muted">Loading bank accounts…</p>
            ) : accounts.isError ? (
                <ErrorState error={accounts.error} />
            ) : !rows.length ? (
                <p className="notice">This company has no bank accounts yet.</p>
            ) : (
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Bank</th>
                                <th>SWIFT Code</th>
                                <th>Branch</th>
                                <th>Branch Code</th>
                                <th>A/C #</th>
                                <th>IBAN</th>
                                <th>A/C Title</th>
                                <th>A/C Currency</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((account) => (
                                <tr key={account.id}>
                                    <td className="sequence-cell">
                                        {display(account.display_sequence)}
                                    </td>
                                    <td>{display(account.bank_name) || "—"}</td>
                                    <td className="code-value">
                                        {display(account.swift_code) || "—"}
                                    </td>
                                    <td>
                                        {display(account.branch_name) || "—"}
                                    </td>
                                    <td className="code-value">
                                        {display(account.branch_code) || "—"}
                                    </td>
                                    <td className="code-value">
                                        {display(account.account_number) || "—"}
                                    </td>
                                    <td className="code-value">
                                        {display(account.iban) || "—"}
                                    </td>
                                    <td>
                                        {capabilities.update ? (
                                            <button
                                                type="button"
                                                className="company-row-btn"
                                                onClick={() =>
                                                    setEditing(account)
                                                }
                                            >
                                                {display(account.account_title)}
                                            </button>
                                        ) : (
                                            <Link
                                                to={`/bank-accounts/${account.id}`}
                                            >
                                                {display(account.account_title)}
                                            </Link>
                                        )}
                                    </td>
                                    <td>{display(account.currency) || "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <Modal
                open={editing !== null}
                onClose={close}
                wide
                title={
                    editing === "new"
                        ? "New Bank Account"
                        : display(
                              (editing as RecordData | null)?.account_title,
                          ) || "Bank Account"
                }
            >
                {editing !== null && (
                    <RecordForm
                        key={editing === "new" ? "new" : String(editing.id)}
                        entity="bank-accounts"
                        record={editing === "new" ? undefined : editing}
                        defaults={{
                            company_id: company.id,
                            is_company: true,
                            is_beneficiary: isBeneficiary,
                            account_title: company.name ?? "",
                        }}
                        allowCreatePerson={false}
                        onDirty={setDirty}
                        onDone={(saved) => {
                            setDirty(false);
                            setEditing(null);
                            if (saved) void accounts.refetch();
                        }}
                    />
                )}
            </Modal>
        </section>
    );
}

/** Validation messages shown under a field. */
function FieldError({ messages }: { messages?: string[] }) {
    if (!messages?.length) {
        return null;
    }
    return (
        <span className="field-error" role="alert">
            {messages.join(" ")}
        </span>
    );
}
