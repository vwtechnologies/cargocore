import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { ErrorState, Loading, Modal, useDebounced } from "../components/ui";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { Check, History, Pencil, Trash2, Warehouse } from "../components/icons";
import { api, managementApi, params } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type PageResult, type RecordData } from "../lib/types";

type LinkedCompany = { id: number; name: string; status: boolean };
type LinkedSubCompany = LinkedCompany & {
    company_id: number;
    company_name: string;
};
type Values = {
    name: string;
    country_id: number | null;
    city_id: number | null;
    address: string;
    company_ids: number[];
    sub_company_ids: number[];
    status: boolean;
};
const ids = (list: unknown): number[] =>
    Array.isArray(list) ? list.map(Number) : [];
const values = (record?: RecordData): Values => ({
    name: String(record?.name ?? ""),
    country_id: record?.country_id ? Number(record.country_id) : null,
    city_id: record?.city_id ? Number(record.city_id) : null,
    address: String(record?.address ?? ""),
    company_ids: ids(record?.company_ids),
    sub_company_ids: ids(record?.sub_company_ids),
    status: record?.status !== false,
});
const companyNames = (record: RecordData): string =>
    ((record.companies as LinkedCompany[] | undefined) ?? [])
        .map((company) => company.name)
        .join(", ");
const columns = [
    { key: "code", label: "Godown Code" },
    { key: "name", label: "Godown Name" },
    { key: "city_name", label: "City" },
    { key: "companies", label: "Companies" },
];

/** Godowns: where goods are kept, with their location and the companies and sub-companies that use them. */
export function GodownsPage() {
    const { id } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const cache = useQueryClient();
    const guard = useDirty();
    const { session } = useSession();
    const definition = session.entities.godowns;
    const capabilities = definition.capabilities;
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
    const nameRef = useRef<HTMLInputElement>(null);
    const list = useQuery({
        queryKey: ["godown-master", term, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/godowns?${params({ search: term, page, per_page: 25 })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["godown-directory"],
        queryFn: () =>
            managementApi<PageResult>("/api/v1/godowns?per_page=100"),
    });
    const record = useQuery({
        queryKey: ["godown-record", id],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/godowns/${id}`),
        enabled: !!id && mode !== "create",
    });
    const savedCompanies = useMemo(
        () => (snapshot?.companies as LinkedCompany[] | undefined) ?? [],
        [snapshot],
    );
    const savedSubCompanies = useMemo(
        () => (snapshot?.sub_companies as LinkedSubCompany[] | undefined) ?? [],
        [snapshot],
    );
    const selectedCompanies = useQuery({
        queryKey: ["godown-companies", form.company_ids],
        queryFn: ({ signal }) =>
            api<PageResult>(
                `/api/v1/companies?${params({ ids: form.company_ids.join(","), per_page: 100, include_inactive: 1, context: "lookup" })}`,
                { signal },
            ),
        enabled: mode !== "view" && form.company_ids.length > 0,
    });
    const subCompanyLists = useQueries({
        queries: (mode === "view" ? [] : form.company_ids).map((companyId) => ({
            queryKey: ["godown-sub-companies", companyId],
            queryFn: ({ signal }: { signal: AbortSignal }) =>
                api<PageResult>(
                    `/api/v1/companies/${companyId}/sub-companies?${params({ status: 1, context: "lookup", per_page: 100 })}`,
                    { signal },
                ),
        })),
    });
    /** The sub-companies to choose from, under each selected company: active ones, plus any inactive one already linked. */
    const subCompanyGroups = form.company_ids.map((companyId, index) => {
        const active = (subCompanyLists[index]?.data?.data ?? []).map(
            (row) => ({
                id: Number(row.id),
                name: String(row.name),
                status: true,
            }),
        );
        const inactive = savedSubCompanies
            .filter(
                (sub) =>
                    sub.company_id === companyId &&
                    !active.some((row) => row.id === sub.id),
            )
            .map((sub) => ({ ...sub, status: false }));
        const name =
            String(
                selectedCompanies.data?.data.find(
                    (row) => Number(row.id) === companyId,
                )?.name ?? "",
            ) ||
            savedCompanies.find((company) => company.id === companyId)?.name ||
            "Company";
        return {
            companyId,
            name,
            loading: !!subCompanyLists[index]?.isPending,
            options: [...active, ...inactive],
        };
    });
    function chooseCompanies(next: number[]) {
        setForm((current) => {
            const allowed = new Set(
                subCompanyGroups
                    .filter((group) => next.includes(group.companyId))
                    .flatMap((group) => group.options.map((sub) => sub.id)),
            );
            return {
                ...current,
                company_ids: next,
                sub_company_ids: current.sub_company_ids.filter((subId) =>
                    allowed.has(subId),
                ),
            };
        });
    }
    function toggleSubCompany(subId: number) {
        setForm((current) => ({
            ...current,
            sub_company_ids: current.sub_company_ids.includes(subId)
                ? current.sub_company_ids.filter((value) => value !== subId)
                : [...current.sub_company_ids, subId],
        }));
    }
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
            setDestination("/godowns");
        });
    }
    function select(item: RecordData) {
        if (destination) return;
        if (snapshot?.id === item.id && mode !== "create") return;
        attempt(() => {
            guard.clear();
            setMode("view");
            setDestination(`/godowns/${item.id}`);
        });
    }
    const save = useMutation({
        mutationFn: async () => {
            if (!formRef.current?.reportValidity())
                throw new Error("Please complete the required fields.");
            return api<{ data: RecordData }>(
                `/api/v1/godowns${mode === "create" ? "" : `/${snapshot!.id}`}`,
                {
                    method: mode === "create" ? "POST" : "PUT",
                    body: JSON.stringify({
                        ...form,
                        name: form.name.trim(),
                        address: form.address.trim() || null,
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
                ["godown-record", String(response.data.id)],
                response,
            );
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setErrors({});
            setConflict(false);
            setDestination("/godowns");
            toast.success("Godown saved successfully");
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
                `/api/v1/godowns/${snapshot!.id}`,
            ),
        onSuccess: (response) => {
            load(response.data);
            setMode("edit");
        },
        onError: (error) => toast.error(error.message),
    });
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/godowns/${snapshot!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: snapshot!.version }),
            }),
        onSuccess: () => {
            guard.clear();
            setDeleting(false);
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setDestination("/godowns");
            toast.success("Godown deleted");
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
    return (
        <MasterDetailShell
            exportEntity="godowns"
            recordOpen={mode === "create" || !!id}
            onBackToList={backToList}
            formModal
            formModalTitle={
                mode === "create"
                    ? "New Godown"
                    : String(snapshot?.name ?? "Godown")
            }
            tableColumns={columns}
            title="Godowns"
            icon={<Warehouse size={22} />}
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
                    setForm(values());
                    setErrors({});
                    setConflict(false);
                    requestAnimationFrame(() => nameRef.current?.focus());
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
            newAriaLabel="New Godown"
            listHeading="Godowns"
            items={list.data?.data ?? []}
            columns={[
                {
                    ...columns[0],
                    render: (item) => (
                        <button
                            type="button"
                            className="company-row-btn"
                            aria-label={String(item.code)}
                            onClick={(event) => {
                                event.stopPropagation();
                                select(item);
                            }}
                        >
                            {String(item.code)}
                        </button>
                    ),
                },
                columns[1],
                columns[2],
                {
                    ...columns[3],
                    render: (item) => companyNames(item) || "—",
                },
            ]}
            selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
            onSelectItem={select}
            isLoading={list.isPending}
            search={search}
            searchAriaLabel="Search godowns"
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
                companies: companyNames(item),
            }))}
            viewAllColumns={columns}
            onSelectFromViewAll={select}
            isDeleting={deleting}
            onCloseDelete={() => setDeleting(false)}
            onConfirmDelete={() => remove.mutate()}
            deleteTitle="Delete Godown?"
            deleteDescription={`Are you sure you want to delete ${snapshot?.name ?? "this godown"}? Its links to companies and sub-companies are removed too. To keep its history, deactivate it instead.`}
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
                                ? "New Godown"
                                : String(snapshot?.name ?? "—")}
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
                                    <div className="company-field">
                                        <label htmlFor="godown-name">
                                            Godown Name{" "}
                                            <span className="required-star">
                                                *
                                            </span>
                                        </label>
                                        <input
                                            id="godown-name"
                                            ref={nameRef}
                                            required
                                            maxLength={
                                                definition.fields.name.max
                                            }
                                            readOnly={!editable}
                                            value={form.name}
                                            onChange={(event) =>
                                                setForm((current) => ({
                                                    ...current,
                                                    name: event.target.value,
                                                }))
                                            }
                                            aria-invalid={!!errors.name}
                                        />
                                        <FieldError messages={errors.name} />
                                    </div>
                                    <div className="company-field">
                                        <label htmlFor="godown-country">
                                            Country{" "}
                                            <span className="required-star">
                                                *
                                            </span>
                                        </label>
                                        <ReferenceSelect
                                            id="godown-country"
                                            label="Country"
                                            entity="countries"
                                            showCode={false}
                                            readOnly={!editable}
                                            value={form.country_id}
                                            knownNames={
                                                snapshot?.country_id
                                                    ? {
                                                          [Number(
                                                              snapshot.country_id,
                                                          )]: String(
                                                              snapshot.country_name ??
                                                                  "",
                                                          ),
                                                      }
                                                    : {}
                                            }
                                            onChange={(value) =>
                                                setForm((current) => ({
                                                    ...current,
                                                    country_id: value
                                                        ? Number(value)
                                                        : null,
                                                    city_id:
                                                        Number(value) ===
                                                        current.country_id
                                                            ? current.city_id
                                                            : null,
                                                }))
                                            }
                                        />
                                        <FieldError
                                            messages={errors.country_id}
                                        />
                                    </div>
                                    <div className="company-field">
                                        <label htmlFor="godown-city">
                                            City{" "}
                                            <span className="required-star">
                                                *
                                            </span>
                                        </label>
                                        <ReferenceSelect
                                            id="godown-city"
                                            label="City"
                                            entity="cities"
                                            showCode={false}
                                            readOnly={!editable}
                                            disabled={
                                                editable && !form.country_id
                                            }
                                            filters={{
                                                country_id: form.country_id,
                                            }}
                                            value={form.city_id}
                                            knownNames={
                                                snapshot?.city_id
                                                    ? {
                                                          [Number(
                                                              snapshot.city_id,
                                                          )]: String(
                                                              snapshot.city_name ??
                                                                  "",
                                                          ),
                                                      }
                                                    : {}
                                            }
                                            onChange={(value) =>
                                                setForm((current) => ({
                                                    ...current,
                                                    city_id: value
                                                        ? Number(value)
                                                        : null,
                                                }))
                                            }
                                        />
                                        <FieldError messages={errors.city_id} />
                                    </div>
                                    <div className="company-field col-span-2">
                                        <label htmlFor="godown-address">
                                            Godown Address
                                        </label>
                                        <textarea
                                            id="godown-address"
                                            rows={3}
                                            maxLength={
                                                definition.fields.address.max
                                            }
                                            readOnly={!editable}
                                            value={form.address}
                                            onChange={(event) =>
                                                setForm((current) => ({
                                                    ...current,
                                                    address: event.target.value,
                                                }))
                                            }
                                            aria-invalid={!!errors.address}
                                        />
                                        <FieldError messages={errors.address} />
                                    </div>
                                    <div className="company-field col-span-2">
                                        <label htmlFor="godown-companies">
                                            Companies
                                        </label>
                                        {editable ? (
                                            <ReferenceSelect
                                                id="godown-companies"
                                                label="Companies"
                                                entity="companies"
                                                multiple
                                                showCode={false}
                                                value={form.company_ids}
                                                knownNames={Object.fromEntries(
                                                    savedCompanies.map(
                                                        (company) => [
                                                            company.id,
                                                            company.name,
                                                        ],
                                                    ),
                                                )}
                                                onChange={(value) =>
                                                    chooseCompanies(ids(value))
                                                }
                                            />
                                        ) : (
                                            <LinkedNames
                                                id="godown-companies"
                                                links={savedCompanies}
                                                empty="No companies linked."
                                            />
                                        )}
                                        <FieldError
                                            messages={[
                                                ...(errors.company_ids ?? []),
                                                ...Object.entries(errors)
                                                    .filter(([key]) =>
                                                        key.startsWith(
                                                            "company_ids.",
                                                        ),
                                                    )
                                                    .flatMap(
                                                        ([, messages]) =>
                                                            messages,
                                                    ),
                                            ]}
                                        />
                                    </div>
                                    <div className="company-field col-span-2">
                                        <span
                                            className="company-field-label"
                                            id="godown-sub-companies"
                                        >
                                            Sub-companies
                                        </span>
                                        {!editable ? (
                                            <LinkedNames
                                                links={savedSubCompanies.map(
                                                    (sub) => ({
                                                        ...sub,
                                                        name: `${sub.name} · ${sub.company_name}`,
                                                    }),
                                                )}
                                                empty="No sub-companies linked."
                                            />
                                        ) : subCompanyGroups.length === 0 ? (
                                            <small className="muted">
                                                Select a company first to link
                                                its sub-companies.
                                            </small>
                                        ) : (
                                            <div className="godown-sub-companies">
                                                {subCompanyGroups.map(
                                                    (group) => (
                                                        <div
                                                            key={
                                                                group.companyId
                                                            }
                                                            className="godown-sub-company-group"
                                                        >
                                                            <span className="muted">
                                                                {group.name}
                                                            </span>
                                                            {group.loading ? (
                                                                <small className="muted">
                                                                    Loading…
                                                                </small>
                                                            ) : group.options
                                                                  .length ? (
                                                                <div
                                                                    className="statement-category-choice"
                                                                    role="group"
                                                                    aria-label={`Sub-companies of ${group.name}`}
                                                                >
                                                                    {group.options.map(
                                                                        (
                                                                            sub,
                                                                        ) => (
                                                                            <label
                                                                                key={
                                                                                    sub.id
                                                                                }
                                                                                className="category-badge"
                                                                            >
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={form.sub_company_ids.includes(
                                                                                        sub.id,
                                                                                    )}
                                                                                    onChange={() =>
                                                                                        toggleSubCompany(
                                                                                            sub.id,
                                                                                        )
                                                                                    }
                                                                                />
                                                                                {
                                                                                    sub.name
                                                                                }
                                                                                {!sub.status &&
                                                                                    " (inactive)"}
                                                                            </label>
                                                                        ),
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <small className="muted">
                                                                    This company
                                                                    has no
                                                                    active
                                                                    sub-companies.
                                                                </small>
                                                            )}
                                                        </div>
                                                    ),
                                                )}
                                            </div>
                                        )}
                                        <FieldError
                                            messages={[
                                                ...(errors.sub_company_ids ??
                                                    []),
                                                ...Object.entries(errors)
                                                    .filter(([key]) =>
                                                        key.startsWith(
                                                            "sub_company_ids.",
                                                        ),
                                                    )
                                                    .flatMap(
                                                        ([, messages]) =>
                                                            messages,
                                                    ),
                                            ]}
                                        />
                                    </div>
                                    <div className="company-toggle-row">
                                        <span className="company-toggle-label">
                                            Status
                                        </span>
                                        <div className="company-toggle-switch">
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-label="Godown status"
                                                aria-checked={form.status}
                                                disabled={!editable}
                                                className={`switch-track ${form.status ? "active" : ""} ${editable ? "interactive" : ""}`}
                                                onClick={() =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        status: !current.status,
                                                    }))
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
                                </div>
                            </fieldset>
                        </form>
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
                            <p>Select a godown or create a new one.</p>
                        )}
                    </div>
                </section>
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

/** The companies or sub-companies linked to a godown, as read-only badges. */
function LinkedNames({
    id,
    links,
    empty,
}: {
    id?: string;
    links: LinkedCompany[];
    empty: string;
}) {
    if (!links.length) {
        return (
            <small id={id} className="muted">
                {empty}
            </small>
        );
    }
    return (
        <div id={id} className="category-badges">
            {links.map((link) => (
                <span key={link.id} className="category-badge">
                    {link.name}
                    {!link.status && " (inactive)"}
                </span>
            ))}
        </div>
    );
}
