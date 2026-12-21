import { FieldGate } from "../components/FieldGate";
import {
    DisplaySequenceField,
    sequenceDetailColumn,
    sequenceOf,
    sequencePayload,
    type SequenceInput,
} from "../components/DisplaySequence";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import {
    EditableDetailTable,
    InlineStatus,
    type DetailColumn,
    type DetailTableHandle,
} from "../components/EditableDetailTable";
import {
    Badge,
    Confirm,
    ErrorState,
    Loading,
    Modal,
    Pagination,
    useDebounced,
} from "../components/ui";
import {
    Boxes,
    Check,
    History,
    Pencil,
    Plus,
    Search,
    Trash2,
} from "../components/icons";
import { api, managementApi, money, params } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type PageResult, type RecordData } from "../lib/types";

type Values = {
    name: string;
    description: string;
    status: boolean;
    display_sequence: SequenceInput;
};
const values = (record?: RecordData): Values => ({
    name: String(record?.name ?? ""),
    description: String(record?.description ?? ""),
    status: record?.status !== false,
    display_sequence: sequenceOf(record),
});
type SubItemValues = {
    name: string;
    description: string;
    carry_rate: string;
    mall_rate: string;
    status: boolean;
    display_sequence: SequenceInput;
};
const subItemValues = (record?: RecordData): SubItemValues => ({
    name: String(record?.name ?? ""),
    description: String(record?.description ?? ""),
    carry_rate: String(record?.carry_rate ?? "0.00"),
    mall_rate: String(record?.mall_rate ?? "0.00"),
    status: record?.status !== false,
    display_sequence: sequenceOf(record),
});
/** A default rate column: blank saves as 0, and the rate can be changed wherever the sub-item is used. */
const rateColumn = (
    key: "carry_rate" | "mall_rate",
    label: string,
): DetailColumn<SubItemValues> => ({
    key,
    label,
    width: "125px",
    render: (_record, value) => money(value[key] || "0"),
    editor: (value, change) => (
        <input
            aria-label={label}
            type="text"
            inputMode="decimal"
            pattern="[0-9]{1,17}(\.[0-9]{1,2})?"
            title="A rate of 0 or more, with up to 2 decimal places"
            placeholder="0.00"
            value={value[key]}
            onFocus={(event) => event.target.select()}
            onChange={(event) => change(key, event.target.value.trim())}
        />
    ),
});
const columns = [
    { key: "code", label: "Item Code" },
    { key: "name", label: "Item Name" },
    { key: "description", label: "Item Description" },
];

/** Items: a code the system gives each item, its name, description, status and sub-items. */
/** Sub-items shown per page in an item's popup. */
const SUB_ITEMS_PER_PAGE = 10;

export function ItemsPage() {
    const { id } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const cache = useQueryClient();
    const guard = useDirty();
    const { session } = useSession();
    const definition = session.entities.items;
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
    const subItemTable = useRef<DetailTableHandle>(null);
    const subItemCapabilities = session.entities["sub-items"].capabilities;
    const [subItemSearch, setSubItemSearch] = useState("");
    const subItemTerm = useDebounced(subItemSearch);
    const [subItemPage, setSubItemPage] = useState(1);
    const [deletingSubItem, setDeletingSubItem] = useState<RecordData | null>(
        null,
    );
    const list = useQuery({
        queryKey: ["item-master", term, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/items?${params({ search: term, page, per_page: 25 })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["item-directory"],
        queryFn: () => managementApi<PageResult>("/api/v1/items?per_page=100"),
    });
    const record = useQuery({
        queryKey: ["item-record", id],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/items/${id}`),
        enabled: !!id && mode !== "create",
    });
    const subItems = useQuery({
        queryKey: ["sub-items", snapshot?.id, subItemTerm, subItemPage],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/items/${snapshot!.id}/sub-items?${params({ search: subItemTerm, page: subItemPage, per_page: SUB_ITEMS_PER_PAGE })}`,
            ),
        enabled: !!snapshot?.id && mode !== "create",
        placeholderData: (previous, previousQuery) =>
            previousQuery?.queryKey[1] === snapshot?.id ? previous : undefined,
    });
    const subItemLastPage = subItems.data?.meta.last_page ?? 1;
    useEffect(() => {
        setSubItemPage(1);
    }, [snapshot?.id, subItemTerm]);
    useEffect(() => {
        if (!subItems.isPlaceholderData && subItemPage > subItemLastPage)
            setSubItemPage(subItemLastPage);
    }, [subItemPage, subItemLastPage, subItems.isPlaceholderData]);
    const removeSubItem = useMutation({
        mutationFn: (subItem: RecordData) =>
            api(`/api/v1/items/${snapshot!.id}/sub-items/${subItem.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: subItem.version }),
            }),
        onSuccess: () => {
            cache.invalidateQueries({ queryKey: ["sub-items", snapshot?.id] });
            setDeletingSubItem(null);
            toast.success("Sub-item deleted");
        },
        onError: (error) => toast.error(error.message),
    });
    const subItemColumns: DetailColumn<SubItemValues>[] = [
        sequenceDetailColumn<SubItemValues>(),
        {
            key: "name",
            label: "Sub-item Name",
            width: "190px",
            render: (_record, value) => value.name || "—",
            editor: (value, change) => (
                <input
                    aria-label="Sub-item Name"
                    required
                    maxLength={255}
                    value={value.name}
                    onChange={(event) => change("name", event.target.value)}
                />
            ),
        },
        {
            key: "description",
            label: "Sub-item Description",
            render: (_record, value) => value.description || "—",
            editor: (value, change) => (
                <input
                    aria-label="Sub-item Description"
                    maxLength={5000}
                    value={value.description}
                    onChange={(event) =>
                        change("description", event.target.value)
                    }
                />
            ),
        },
        rateColumn("carry_rate", "Carry Rate"),
        rateColumn("mall_rate", "Mall Rate"),
        {
            key: "status",
            label: "Status",
            width: "110px",
            render: (_record, value) => (
                <Badge
                    active={value.status}
                    label={value.status ? "Active" : "Inactive"}
                />
            ),
            editor: (value, change) => (
                <InlineStatus
                    label="Sub-item Status"
                    value={value.status}
                    onChange={(status) => change("status", status)}
                />
            ),
        },
    ];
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
            setDestination("/items");
        });
    }
    function select(item: RecordData) {
        if (destination) return;
        if (snapshot?.id === item.id && mode !== "create") return;
        attempt(() => {
            guard.clear();
            setMode("view");
            setDestination(`/items/${item.id}`);
        });
    }
    const save = useMutation({
        mutationFn: async () => {
            if (!formRef.current?.reportValidity())
                throw new Error("Please complete the required fields.");
            return api<{ data: RecordData }>(
                `/api/v1/items${mode === "create" ? "" : `/${snapshot!.id}`}`,
                {
                    method: mode === "create" ? "POST" : "PUT",
                    body: JSON.stringify({
                        ...form,
                        display_sequence: sequencePayload(
                            form.display_sequence,
                        ),
                        name: form.name.trim(),
                        description: form.description.trim() || null,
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
                ["item-record", String(response.data.id)],
                response,
            );
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setErrors({});
            setConflict(false);
            setDestination("/items");
            toast.success("Item saved successfully");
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
                `/api/v1/items/${snapshot!.id}`,
            ),
        onSuccess: (response) => {
            load(response.data);
            setMode("edit");
        },
        onError: (error) => toast.error(error.message),
    });
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/items/${snapshot!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: snapshot!.version }),
            }),
        onSuccess: () => {
            guard.clear();
            setDeleting(false);
            setSnapshot(undefined);
            setForm(values());
            setMode("view");
            setDestination("/items");
            toast.success("Item deleted");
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
            exportEntity="items"
            recordOpen={mode === "create" || !!id}
            onBackToList={backToList}
            formModal
            formModalTitle={
                mode === "create"
                    ? "New Item"
                    : String(snapshot?.name ?? "Item")
            }
            tableColumns={columns}
            title="Items"
            icon={<Boxes size={22} />}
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
                if (subItemTable.current?.hasActive())
                    subItemTable.current.saveActive();
                else if (editable) save.mutate();
            }}
            onCancel={cancel}
            onDelete={() => attempt(() => setDeleting(true))}
            newAriaLabel="New Item"
            listHeading="Items"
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
            ]}
            selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
            onSelectItem={select}
            isLoading={list.isPending}
            search={search}
            searchAriaLabel="Search items"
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
            viewAllItems={directory.data?.data}
            viewAllColumns={columns}
            onSelectFromViewAll={select}
            isDeleting={deleting}
            onCloseDelete={() => setDeleting(false)}
            onConfirmDelete={() => remove.mutate()}
            deleteTitle="Delete Item?"
            deleteDescription={`Are you sure you want to delete ${snapshot?.name ?? "this item"}? To keep its history, deactivate it instead.`}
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
                                ? "New Item"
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
                                <div className="marka-fields-grid item-header-fields">
                                    <FieldGate entity="items" field="name">
                                        <div className="company-field">
                                            <label htmlFor="item-name">
                                                Item Name{" "}
                                                <span className="required-star">
                                                    *
                                                </span>
                                            </label>
                                            <input
                                                id="item-name"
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
                                            {errors.name && (
                                                <span
                                                    className="field-error"
                                                    role="alert"
                                                >
                                                    {errors.name.join(" ")}
                                                </span>
                                            )}
                                        </div>
                                    </FieldGate>
                                    <FieldGate
                                        entity="items"
                                        field="description"
                                    >
                                        <div className="company-field">
                                            <label htmlFor="item-description">
                                                Item Description
                                            </label>
                                            <input
                                                id="item-description"
                                                maxLength={
                                                    definition.fields
                                                        .description?.max
                                                }
                                                readOnly={!editable}
                                                value={form.description}
                                                onChange={(event) =>
                                                    setForm((current) => ({
                                                        ...current,
                                                        description:
                                                            event.target.value,
                                                    }))
                                                }
                                                aria-invalid={
                                                    !!errors.description
                                                }
                                            />
                                            {errors.description && (
                                                <span
                                                    className="field-error"
                                                    role="alert"
                                                >
                                                    {errors.description.join(
                                                        " ",
                                                    )}
                                                </span>
                                            )}
                                        </div>
                                    </FieldGate>
                                    <DisplaySequenceField
                                        entity="items"
                                        id="item-display-sequence"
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
                                    <FieldGate entity="items" field="status">
                                        <div className="company-toggle-row">
                                            <span className="company-toggle-label">
                                                Status
                                            </span>
                                            <div className="company-toggle-switch">
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-label="Item status"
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
                            <p>Select an item or create a new one.</p>
                        )}
                    </div>
                </section>
            )}
            {snapshot && mode !== "create" && (
                <section
                    className="company-card subcompanies-card item-subitems-card"
                    data-detail-record-region
                >
                    <div className="company-card-header">
                        <div className="search-input">
                            <Search size={16} />
                            <input
                                aria-label="Search Sub-items"
                                placeholder="Search sub-items…"
                                value={subItemSearch}
                                onChange={(event) =>
                                    setSubItemSearch(event.target.value)
                                }
                            />
                        </div>
                        <button
                            type="button"
                            className="btn-subcompany-add"
                            aria-label="Add sub-item"
                            disabled={
                                snapshot.status === false ||
                                !subItemCapabilities.create ||
                                busy
                            }
                            onClick={() => subItemTable.current?.create()}
                        >
                            <Plus size={15} />
                            <span>Add Sub-item</span>
                        </button>
                    </div>
                    {subItems.error ? (
                        <ErrorState error={subItems.error} />
                    ) : (
                        <EditableDetailTable<SubItemValues>
                            key={String(snapshot.id)}
                            controllerRef={subItemTable}
                            title="Sub-items"
                            fieldEntity="sub-items"
                            singular="Sub-item"
                            rows={subItems.data?.data ?? []}
                            columns={subItemColumns}
                            loading={subItems.isPending}
                            values={subItemValues}
                            disabled={busy}
                            canCreate={
                                subItemCapabilities.create &&
                                snapshot.status !== false
                            }
                            canUpdate={subItemCapabilities.update}
                            canDelete={subItemCapabilities.delete}
                            onDelete={setDeletingSubItem}
                            onReload={async (subItem) =>
                                (
                                    await managementApi<{ data: RecordData }>(
                                        `/api/v1/items/${snapshot.id}/sub-items/${subItem.id}`,
                                    )
                                ).data
                            }
                            onSave={async (value, subItem) => {
                                const response = await api<{
                                    data: RecordData;
                                }>(
                                    `/api/v1/items/${snapshot.id}/sub-items${subItem ? `/${subItem.id}` : ""}`,
                                    {
                                        method: subItem ? "PUT" : "POST",
                                        body: JSON.stringify({
                                            name: value.name.trim(),
                                            description:
                                                value.description.trim() ||
                                                null,
                                            carry_rate: value.carry_rate || "0",
                                            mall_rate: value.mall_rate || "0",
                                            status: value.status,
                                            display_sequence: sequencePayload(
                                                value.display_sequence,
                                            ),
                                            ...(subItem
                                                ? { version: subItem.version }
                                                : {}),
                                        }),
                                    },
                                );
                                return response.data;
                            }}
                        />
                    )}
                    {subItemLastPage > 1 && (
                        <Pagination
                            page={subItemPage}
                            last={subItemLastPage}
                            total={subItems.data?.meta.total ?? 0}
                            onChange={setSubItemPage}
                        />
                    )}
                </section>
            )}
            <Confirm
                open={!!deletingSubItem}
                title="Delete Sub-item?"
                description={`Are you sure you want to delete ${deletingSubItem?.name ?? "this sub-item"}? To keep its history, deactivate it instead.`}
                busy={removeSubItem.isPending}
                onClose={() => setDeletingSubItem(null)}
                onConfirm={() => {
                    if (deletingSubItem) removeSubItem.mutate(deletingSubItem);
                }}
            />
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
