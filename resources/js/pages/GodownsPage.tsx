import { FieldGate } from "../components/FieldGate";
import {
    DisplaySequenceField,
    sequenceOf,
    sequencePayload,
    type SequenceInput,
} from "../components/DisplaySequence";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { GodownStock } from "../components/GodownStock";
import { ErrorState, Loading, Modal, useDebounced } from "../components/ui";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { Check, History, Pencil, Trash2, Warehouse } from "../components/icons";
import { api, managementApi, params } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type PageResult, type RecordData } from "../lib/types";

type LinkedCompany = { id: number; name: string; status: boolean };
type Values = {
    name: string;
    country_id: number | null;
    city_id: number | null;
    address: string;
    status: boolean;
    display_sequence: SequenceInput;
};
const values = (record?: RecordData): Values => ({
    name: String(record?.name ?? ""),
    country_id: record?.country_id ? Number(record.country_id) : null,
    city_id: record?.city_id ? Number(record.city_id) : null,
    address: String(record?.address ?? ""),
    status: record?.status !== false,
    display_sequence: sequenceOf(record),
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

/** Godowns: where goods are kept, with their location. Companies and sub-companies are linked by the stock kept there. */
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
                        display_sequence: sequencePayload(
                            form.display_sequence,
                        ),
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
                                    <FieldGate entity="godowns" field="name">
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
                                                    definition.fields.name?.max
                                                }
                                                readOnly={!editable}
                                                value={form.name}
                                                onChange={(event) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        name: event.target
                                                            .value,
                                                    }))
                                                }
                                                aria-invalid={!!errors.name}
                                            />
                                            <FieldError
                                                messages={errors.name}
                                            />
                                        </div>
                                    </FieldGate>
                                    <FieldGate entity="godowns" field="city_id">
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
                                    </FieldGate>
                                    <FieldGate entity="godowns" field="city_id">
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
                                            <FieldError
                                                messages={errors.city_id}
                                            />
                                        </div>
                                    </FieldGate>
                                    <FieldGate entity="godowns" field="address">
                                        <div className="company-field col-span-2">
                                            <label htmlFor="godown-address">
                                                Godown Address
                                            </label>
                                            <textarea
                                                id="godown-address"
                                                rows={3}
                                                maxLength={
                                                    definition.fields.address
                                                        ?.max
                                                }
                                                readOnly={!editable}
                                                value={form.address}
                                                onChange={(event) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        address:
                                                            event.target.value,
                                                    }))
                                                }
                                                aria-invalid={!!errors.address}
                                            />
                                            <FieldError
                                                messages={errors.address}
                                            />
                                        </div>
                                    </FieldGate>
                                    <DisplaySequenceField
                                        entity="godowns"
                                        id="godown-display-sequence"
                                        value={form.display_sequence}
                                        onChange={(display_sequence) =>
                                            setForm((current) => ({
                                                ...current,
                                                display_sequence,
                                            }))
                                        }
                                        readOnly={!editable}
                                        errors={errors.display_sequence}
                                    />
                                    <FieldGate entity="godowns" field="status">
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
                                    </FieldGate>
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
            {mode !== "create" && id && snapshot?.id && (
                <GodownStock key={id} godownId={Number(snapshot.id)} />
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
