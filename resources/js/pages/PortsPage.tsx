import { FormSection } from "../components/FormSection";
import { FieldGate } from "../components/FieldGate";
import {
    DisplaySequenceField,
    sequenceOf,
    sequencePayload,
    type SequenceInput,
} from "../components/DisplaySequence";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { ErrorState, Loading, Modal, useDebounced } from "../components/ui";
import { ReferenceSelect } from "../components/ReferenceSelect";
import {
    Anchor,
    Check,
    History,
    Pencil,
    Plane,
    Ship,
    Trash2,
    Truck,
} from "../components/icons";
import { api, managementApi, params } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type PageResult, type RecordData } from "../lib/types";

/** The ways goods can come through a port, in the order they are offered. */
const transportModes: {
    value: string;
    label: string;
    icon: ComponentType<{ size?: number }>;
}[] = [
    { value: "Land", label: "By Land", icon: Truck },
    { value: "Air", label: "By Air", icon: Plane },
    { value: "Sea", label: "By Sea", icon: Ship },
];
type Values = {
    name: string;
    country_id: number | null;
    other_country_id: number | null;
    city_id: number | null;
    godown_id: number | null;
    transport_modes: string[];
    status: boolean;
    display_sequence: SequenceInput;
};
const values = (record?: RecordData): Values => ({
    name: String(record?.name ?? ""),
    country_id: record?.country_id ? Number(record.country_id) : null,
    other_country_id: record?.other_country_id
        ? Number(record.other_country_id)
        : null,
    city_id: record?.city_id ? Number(record.city_id) : null,
    godown_id: record?.godown_id ? Number(record.godown_id) : null,
    transport_modes: Array.isArray(record?.transport_modes)
        ? (record.transport_modes as string[])
        : [],
    status: record?.status !== false,
    display_sequence: sequenceOf(record),
});
/** "China → Pakistan" (from → to), or whichever side is known. */
const between = (record: RecordData): string =>
    [record.country_name, record.other_country_name]
        .filter(Boolean)
        .join(" → ");
/** "Land, Sea" in the order the modes are offered. */
const modeNames = (record: RecordData): string => {
    const chosen = Array.isArray(record.transport_modes)
        ? (record.transport_modes as string[])
        : [];
    return transportModes
        .filter((mode) => chosen.includes(mode.value))
        .map((mode) => mode.value)
        .join(", ");
};
const known = (id: unknown, name: unknown): Record<number, string> =>
    id ? { [Number(id)]: String(name ?? "") } : {};
const columns = [
    { key: "code", label: "Port Code" },
    { key: "name", label: "Port Name" },
    { key: "between", label: "From → To" },
    { key: "city_name", label: "Port City" },
    { key: "godown_name", label: "Closest Godown" },
    { key: "transport_modes", label: "Goods Come By" },
];

/**
 * Ports: where goods cross from one country to another. Each port is in a city of the To country, has the godown
 * closest to it, and says how goods come through it (by land, air or sea), so goods received there can name the way they came.
 */
export function PortsPage() {
    const { id } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const cache = useQueryClient();
    const guard = useDirty();
    const { session } = useSession();
    const definition = session.entities.ports;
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
        queryKey: ["port-master", term, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/ports?${params({ search: term, page, per_page: 25 })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["port-directory"],
        queryFn: () => managementApi<PageResult>("/api/v1/ports?per_page=100"),
    });
    const record = useQuery({
        queryKey: ["port-record", id],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/ports/${id}`),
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
            setDestination("/ports");
        });
    }
    function select(item: RecordData) {
        if (destination) return;
        if (snapshot?.id === item.id && mode !== "create") return;
        attempt(() => {
            guard.clear();
            setMode("view");
            setDestination(`/ports/${item.id}`);
        });
    }
    const save = useMutation({
        mutationFn: async () => {
            if (!formRef.current?.reportValidity())
                throw new Error("Please complete the required fields.");
            return api<{ data: RecordData }>(
                `/api/v1/ports${mode === "create" ? "" : `/${snapshot!.id}`}`,
                {
                    method: mode === "create" ? "POST" : "PUT",
                    body: JSON.stringify({
                        ...form,
                        display_sequence: sequencePayload(
                            form.display_sequence,
                        ),
                        name: form.name.trim(),
                        transport_modes: transportModes
                            .map((transport) => transport.value)
                            .filter((value) =>
                                form.transport_modes.includes(value),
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
                ["port-record", String(response.data.id)],
                response,
            );
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setErrors({});
            setConflict(false);
            setDestination("/ports");
            toast.success("Port saved successfully");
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
                `/api/v1/ports/${snapshot!.id}`,
            ),
        onSuccess: (response) => {
            load(response.data);
            setMode("edit");
        },
        onError: (error) => toast.error(error.message),
    });
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/ports/${snapshot!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: snapshot!.version }),
            }),
        onSuccess: () => {
            guard.clear();
            setDeleting(false);
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setDestination("/ports");
            toast.success("Port deleted");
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
    const modeMessage = form.transport_modes.length
        ? ""
        : "Select at least one way goods come through this port.";
    const modeErrors = Object.entries(errors)
        .filter(([key]) => key.startsWith("transport_modes"))
        .flatMap(([, messages]) => messages);
    return (
        <MasterDetailShell
            exportEntity="ports"
            recordOpen={mode === "create" || !!id}
            onBackToList={backToList}
            formModal
            formModalTitle={
                mode === "create"
                    ? "New Port"
                    : String(snapshot?.name ?? "Port")
            }
            tableColumns={columns}
            title="Ports"
            icon={<Anchor size={22} />}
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
            newAriaLabel="New Port"
            listHeading="Ports"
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
                { ...columns[2], render: (item) => between(item) || "—" },
                columns[3],
                {
                    ...columns[4],
                    render: (item) => String(item.godown_name ?? "") || "—",
                },
                { ...columns[5], render: (item) => modeNames(item) || "—" },
            ]}
            selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
            onSelectItem={select}
            isLoading={list.isPending}
            search={search}
            searchAriaLabel="Search ports"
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
                between: between(item),
                transport_modes: modeNames(item),
            }))}
            viewAllColumns={columns}
            onSelectFromViewAll={select}
            isDeleting={deleting}
            onCloseDelete={() => setDeleting(false)}
            onConfirmDelete={() => remove.mutate()}
            deleteTitle="Delete Port?"
            deleteDescription={`Are you sure you want to delete ${snapshot?.name ?? "this port"}? To keep its history, deactivate it instead.`}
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
                                ? "New Port"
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
                                <FormSection title="Port Details">
                                    <FieldGate entity="ports" field="name">
                                        <div className="company-field col-span-2">
                                            <label htmlFor="port-name">
                                                Port Name{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <input
                                                id="port-name"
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
                                    <FieldGate
                                        entity="ports"
                                        field="transport_modes"
                                    >
                                        <div className="company-field col-span-2">
                                            <span className="company-field-label">
                                                Goods Come By{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </span>
                                            <div
                                                className="person-portal-companies port-transport-modes"
                                                role="group"
                                                aria-label="Goods come by"
                                            >
                                                {transportModes.map(
                                                    (transport, index) => (
                                                        <label
                                                            key={
                                                                transport.value
                                                            }
                                                        >
                                                            <input
                                                                ref={
                                                                    index === 0
                                                                        ? (
                                                                              input,
                                                                          ) =>
                                                                              input?.setCustomValidity(
                                                                                  modeMessage,
                                                                              )
                                                                        : undefined
                                                                }
                                                                type="checkbox"
                                                                disabled={
                                                                    !editable
                                                                }
                                                                checked={form.transport_modes.includes(
                                                                    transport.value,
                                                                )}
                                                                onChange={(
                                                                    event,
                                                                ) =>
                                                                    setForm(
                                                                        (
                                                                            current,
                                                                        ) => ({
                                                                            ...current,
                                                                            transport_modes:
                                                                                event
                                                                                    .target
                                                                                    .checked
                                                                                    ? [
                                                                                          ...current.transport_modes,
                                                                                          transport.value,
                                                                                      ]
                                                                                    : current.transport_modes.filter(
                                                                                          (
                                                                                              value,
                                                                                          ) =>
                                                                                              value !==
                                                                                              transport.value,
                                                                                      ),
                                                                        }),
                                                                    )
                                                                }
                                                            />
                                                            <transport.icon
                                                                size={14}
                                                            />
                                                            {transport.label}
                                                        </label>
                                                    ),
                                                )}
                                            </div>
                                            <FieldError messages={modeErrors} />
                                        </div>
                                    </FieldGate>
                                </FormSection>
                                <FormSection title="Route">
                                    <FieldGate
                                        entity="ports"
                                        field="country_id"
                                    >
                                        <div className="company-field">
                                            <label htmlFor="port-country">
                                                From Country{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <ReferenceSelect
                                                id="port-country"
                                                label="From country"
                                                entity="countries"
                                                showCode={false}
                                                readOnly={!editable}
                                                value={form.country_id}
                                                knownNames={known(
                                                    snapshot?.country_id,
                                                    snapshot?.country_name,
                                                )}
                                                onChange={(value) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        country_id: value
                                                            ? Number(value)
                                                            : null,
                                                    }))
                                                }
                                            />
                                            <FieldError
                                                messages={errors.country_id}
                                            />
                                        </div>
                                    </FieldGate>
                                    <FieldGate
                                        entity="ports"
                                        field="other_country_id"
                                    >
                                        <div className="company-field">
                                            <label htmlFor="port-other-country">
                                                To Country{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <ReferenceSelect
                                                id="port-other-country"
                                                label="To country"
                                                entity="countries"
                                                showCode={false}
                                                readOnly={!editable}
                                                value={form.other_country_id}
                                                exclude={
                                                    form.country_id
                                                        ? [form.country_id]
                                                        : []
                                                }
                                                knownNames={known(
                                                    snapshot?.other_country_id,
                                                    snapshot?.other_country_name,
                                                )}
                                                onChange={(value) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        other_country_id: value
                                                            ? Number(value)
                                                            : null,
                                                        city_id:
                                                            Number(value) ===
                                                            current.other_country_id
                                                                ? current.city_id
                                                                : null,
                                                    }))
                                                }
                                            />
                                            <FieldError
                                                messages={
                                                    errors.other_country_id
                                                }
                                            />
                                        </div>
                                    </FieldGate>
                                    <FieldGate entity="ports" field="city_id">
                                        <div className="company-field">
                                            <label htmlFor="port-city">
                                                Port City{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <ReferenceSelect
                                                id="port-city"
                                                label="Port city"
                                                entity="cities"
                                                showCode={false}
                                                readOnly={!editable}
                                                disabled={
                                                    editable &&
                                                    !form.other_country_id
                                                }
                                                filters={{
                                                    country_id:
                                                        form.other_country_id,
                                                }}
                                                value={form.city_id}
                                                knownNames={known(
                                                    snapshot?.city_id,
                                                    snapshot?.city_name,
                                                )}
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
                                    <FieldGate entity="ports" field="godown_id">
                                        <div className="company-field">
                                            <label htmlFor="port-godown">
                                                Closest Godown
                                            </label>
                                            <ReferenceSelect
                                                id="port-godown"
                                                label="Closest godown"
                                                entity="godowns"
                                                readOnly={!editable}
                                                value={form.godown_id}
                                                knownNames={known(
                                                    snapshot?.godown_id,
                                                    snapshot?.godown_name,
                                                )}
                                                onChange={(value) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        godown_id: value
                                                            ? Number(value)
                                                            : null,
                                                    }))
                                                }
                                            />
                                            <FieldError
                                                messages={errors.godown_id}
                                            />
                                        </div>
                                    </FieldGate>
                                </FormSection>
                                <FormSection title="Status & Order">
                                    <DisplaySequenceField
                                        entity="ports"
                                        id="port-display-sequence"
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
                                    <FieldGate entity="ports" field="status">
                                        <div className="company-toggle-row">
                                            <span className="company-toggle-label">
                                                Status
                                            </span>
                                            <div className="company-toggle-switch">
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-label="Port status"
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
                                </FormSection>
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
                            <p>Select a port or create a new one.</p>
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
