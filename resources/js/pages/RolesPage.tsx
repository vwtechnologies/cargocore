import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { History, KeyRound, LockKeyhole } from "../components/icons";
import { ErrorState, InfoTip, Loading, Modal } from "../components/ui";
import {
    changedFields,
    fieldDraft,
    FieldRulesEditor,
    type FieldLevel,
    type FieldSection,
} from "../components/FormAccessPanel";
import { accessActionHelp, formTitles } from "../lib/forms";
import { api, managementApi } from "../lib/api";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type RecordData } from "../lib/types";

type RoleData = RecordData & {
    is_system: boolean;
    permissions: { name: string }[];
};
type RoleResponse = { data: RoleData[]; permissions: string[] };
/** The header's words before the last one, so the last word and its (i) never split onto separate lines. */
const leadingWords = (header: string) =>
    header.includes(" ") ? `${header.slice(0, header.lastIndexOf(" "))} ` : "";
const lastWord = (header: string) => header.slice(header.lastIndexOf(" ") + 1);
const actions = [
    "view",
    "create",
    "update",
    "delete",
    "authorize_self",
    "input_authorized",
    "authorize_others",
    "sensitive",
    "revert",
];
const actionHeaders: Record<string, string> = {
    view: "View",
    create: "Add",
    update: "Edit",
    delete: "Delete",
    authorize_self: "Authorize Self",
    input_authorized: "Input Authorized",
    authorize_others: "Authorize Others",
    sensitive: "Sensitive Values",
    revert: "Revert",
};
const groups = [
    {
        label: "Master Data",
        rows: [
            ["companies", "Company & Sub-Company"],
            ["geography", "Country & City"],
            ["banks", "Banks, Branches & Officers"],
            ["employee-types", "Employee Type"],
            ["markas", "Marka"],
            ["ports", "Ports"],
            ["trade-parties", "Trade Parties"],
            ["people", "Person Information"],
            [
                "associations",
                "Company Associations & Business Role Assignments",
            ],
            ["employee-details", "Person Employee Details"],
            ["person-accounts", "Person Bank Accounts"],
            ["bank-statements", "Bank Statements"],
            ["ledgers", "Ledger Entries"],
            ["cheques", "Cheques"],
            ["cash-accounts", "Cash Accounts & Expense Categories"],
            ["cash-entries", "Cash Entries"],
            ["documents", "Person Documents, Pictures & Signatures"],
            ["business-types", "Business Roles"],
        ],
    },
    {
        label: "Inventory",
        rows: [
            ["items", "Items"],
            ["godowns", "Godowns"],
        ],
    },
    {
        label: "Administration",
        rows: [
            ["users", "User Management"],
            ["roles", "System Roles & Permissions"],
            ["audit", "Audit History"],
            ["appearance", "Appearance Settings"],
        ],
    },
];

export function RolesPage() {
    const { session } = useSession();
    const allowed = session.user.role === "Super Admin";
    const guard = useDirty();
    const cache = useQueryClient();
    const formRef = useRef<HTMLFormElement>(null);
    const [snapshot, setSnapshot] = useState<RoleData>();
    const [mode, setMode] = useState<"view" | "edit" | "create">("view");
    const [name, setName] = useState("");
    const [status, setStatus] = useState(true);
    const [permissions, setPermissions] = useState<string[]>([]);
    const [search, setSearch] = useState("");
    const [permissionSearch, setPermissionSearch] = useState("");
    const [page, setPage] = useState(1);
    const [fieldRulesFor, setFieldRulesFor] = useState<string | null>(null);
    const query = useQuery({
        queryKey: ["management-roles"],
        queryFn: () => managementApi<RoleResponse>("/api/v1/roles"),
        enabled: allowed,
    });
    const all = query.data?.permissions ?? [];
    const immutable = snapshot?.name === "Super Admin";
    const editable = mode !== "view" && !immutable;
    const originalPermissions = immutable
        ? all
        : (snapshot?.permissions.map((permission) => permission.name) ?? []);
    const dirty =
        mode !== "view" &&
        JSON.stringify([name, status, [...permissions].sort()]) !==
            JSON.stringify([
                mode === "create" ? "" : (snapshot?.name ?? ""),
                mode === "create" ? true : (snapshot?.status ?? true),
                mode === "create" ? [] : [...originalPermissions].sort(),
            ]);
    useDirtyForm(dirty);

    function load(role: RoleData, edit = role.name !== "Super Admin") {
        setSnapshot(role);
        setName(String(role.name));
        setStatus(role.status !== false);
        setPermissions(
            role.name === "Super Admin"
                ? all
                : role.permissions.map((permission) => permission.name),
        );
        setMode(edit ? "edit" : "view");
    }
    const save = useMutation({
        mutationFn: () =>
            api<{ data: RoleData }>(
                `/api/v1/roles${mode === "create" ? "" : `/${snapshot!.id}`}`,
                {
                    method: mode === "create" ? "POST" : "PUT",
                    body: JSON.stringify({
                        name,
                        status,
                        permissions,
                        version: snapshot?.version,
                    }),
                },
            ),
        onSuccess: (response) => {
            guard.clear();
            load(response.data, false);
            cache.invalidateQueries();
            toast.success("Role permissions saved");
        },
    });
    function choose(role: RoleData) {
        if (save.isPending || !guard.discard()) return;
        save.reset();
        load(role);
    }
    function backToList() {
        if (save.isPending || !guard.discard()) return;
        save.reset();
        setSnapshot(undefined);
        setMode("view");
    }
    function cancel() {
        if (!guard.discard()) return;
        save.reset();
        if (snapshot) load(snapshot, false);
        else setMode("view");
    }
    const filtered = (query.data?.data ?? []).filter((role) =>
        String(role.name).toLowerCase().includes(search.toLowerCase()),
    );
    if (!allowed)
        return (
            <ErrorState
                error={
                    new Error(
                        "Only Super Admin can manage roles and permissions.",
                    )
                }
            />
        );
    return (
        <div className="role-permissions-workspace">
            <MasterDetailShell
                title="Role Permissions"
                recordOpen={mode === "create" || !!snapshot}
                onBackToList={backToList}
                tableColumns={[
                    {
                        key: "name",
                        label: "Role Name",
                        render: (role) => (
                            <span className="role-list-name">
                                <span>{String(role.name)}</span>
                                {role.is_system === true && (
                                    <LockKeyhole
                                        size={13}
                                        aria-label="System role"
                                    />
                                )}
                            </span>
                        ),
                    },
                    {
                        key: "permissions",
                        label: "Permissions",
                        render: (role) =>
                            role.name === "Super Admin"
                                ? "All permissions"
                                : String(role.permissions.length),
                    },
                ]}
                icon={<KeyRound size={22} />}
                isEditing={mode === "edit"}
                isCreating={mode === "create"}
                isSaving={save.isPending}
                hasSelectedItem={!!snapshot}
                canCreate={query.isSuccess}
                canUpdate={!!snapshot && !immutable}
                canDelete={false}
                onStartCreate={() => {
                    if (!guard.discard()) return;
                    save.reset();
                    setSnapshot(undefined);
                    setName("");
                    setStatus(true);
                    setPermissions([]);
                    setMode("create");
                }}
                onStartEdit={() => {
                    if (snapshot && !immutable) load(snapshot);
                }}
                onSave={() => {
                    if (editable && !save.isPending)
                        formRef.current?.requestSubmit();
                }}
                onCancel={cancel}
                onDelete={() => {}}
                newButtonLabel="New role"
                newAriaLabel="New role"
                listHeading="Roles"
                items={filtered.slice((page - 1) * 15, page * 15)}
                columns={[
                    {
                        key: "name",
                        label: "Role Name",
                        render: (role) => (
                            <span className="role-list-name">
                                <span>{String(role.name)}</span>
                                {role.is_system === true && (
                                    <LockKeyhole
                                        size={13}
                                        aria-label="System role"
                                    />
                                )}
                            </span>
                        ),
                    },
                ]}
                selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
                onSelectItem={choose}
                search={search}
                onSearchChange={(value) => {
                    setSearch(value);
                    setPage(1);
                }}
                searchPlaceholder="Search roles…"
                page={page}
                lastPage={Math.max(1, Math.ceil(filtered.length / 15))}
                totalRecords={filtered.length}
                onPageChange={setPage}
                viewAllItems={query.data?.data}
                onSelectFromViewAll={choose}
            >
                {query.isPending ? (
                    <Loading />
                ) : query.error ? (
                    <ErrorState error={query.error} />
                ) : (
                    <form
                        ref={formRef}
                        className="company-card role-permissions-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (editable && !save.isPending) save.mutate();
                        }}
                    >
                        <div className="company-card-header">
                            <h2 className="company-card-title">
                                {mode === "create"
                                    ? "New Role"
                                    : name || "Role Permissions"}
                            </h2>
                            <span className="company-readonly-badge">
                                {immutable
                                    ? "System role"
                                    : editable
                                      ? "Editing"
                                      : "Read only"}
                            </span>
                        </div>
                        <div className="company-card-body role-name-fields">
                            <div className="company-field">
                                <label htmlFor="role-name">
                                    Role Name{" "}
                                    <span className="req-star">*</span>
                                </label>
                                <input
                                    id="role-name"
                                    value={name}
                                    required
                                    maxLength={100}
                                    readOnly={
                                        !editable ||
                                        (snapshot?.is_system &&
                                            mode !== "create")
                                    }
                                    onChange={(event) =>
                                        setName(event.target.value)
                                    }
                                />
                            </div>
                            <div className="company-field">
                                <label htmlFor="role-status">Status</label>
                                <button
                                    id="role-status"
                                    type="button"
                                    role="switch"
                                    aria-label="Role status"
                                    aria-checked={status}
                                    disabled={
                                        !editable ||
                                        (snapshot?.is_system &&
                                            mode !== "create")
                                    }
                                    className={`company-toggle-switch ${status ? "on" : "off"}`}
                                    onClick={() => setStatus(!status)}
                                >
                                    <span
                                        className={`switch-track ${status ? "active" : ""}`}
                                        aria-hidden="true"
                                    >
                                        <span className="switch-knob" />
                                    </span>
                                    <span>
                                        {status ? "Active" : "Inactive"}
                                    </span>
                                </button>
                            </div>
                        </div>
                        <div className="table-scroll role-permission-scroll">
                            <div className="table-toolbar">
                                <input
                                    aria-label="Search Permissions"
                                    placeholder="Search permissions…"
                                    value={permissionSearch}
                                    onChange={(event) =>
                                        setPermissionSearch(event.target.value)
                                    }
                                />
                            </div>
                            <table
                                className="role-permission-matrix"
                                aria-label="Role permissions"
                            >
                                <thead>
                                    <tr>
                                        <th scope="col">Form</th>
                                        {actions.map((action, index) => (
                                            <th key={action} scope="col">
                                                {leadingWords(
                                                    actionHeaders[action],
                                                )}
                                                <span className="nowrap">
                                                    {lastWord(
                                                        actionHeaders[action],
                                                    )}
                                                    <InfoTip
                                                        label={
                                                            actionHeaders[
                                                                action
                                                            ]
                                                        }
                                                        text={
                                                            accessActionHelp[
                                                                action
                                                            ]
                                                        }
                                                        align={
                                                            index >=
                                                            actions.length - 2
                                                                ? "end"
                                                                : "center"
                                                        }
                                                    />
                                                </span>
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {groups.map((group) => (
                                        <RoleGroup
                                            key={group.label}
                                            label={group.label}
                                            rows={group.rows.filter(
                                                ([, title]) =>
                                                    title
                                                        .toLowerCase()
                                                        .includes(
                                                            permissionSearch.toLowerCase(),
                                                        ),
                                            )}
                                            all={all}
                                            permissions={permissions}
                                            onFieldRules={
                                                snapshot &&
                                                mode !== "create" &&
                                                !immutable
                                                    ? setFieldRulesFor
                                                    : undefined
                                            }
                                            fieldForms={session.managed_forms}
                                            locked={!editable || save.isPending}
                                            onChange={(permission, checked) =>
                                                setPermissions((current) =>
                                                    checked
                                                        ? [
                                                              ...new Set([
                                                                  ...current,
                                                                  permission,
                                                              ]),
                                                          ]
                                                        : current.filter(
                                                              (value) =>
                                                                  value !==
                                                                  permission,
                                                          ),
                                                )
                                            }
                                        />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {save.error && (
                            <div className="role-permission-error">
                                <ErrorState error={save.error} />
                                {save.error instanceof ApiError &&
                                    save.error.status === 409 && (
                                        <button
                                            type="button"
                                            className="btn secondary"
                                            onClick={async () => {
                                                if (!guard.discard()) return;
                                                const latest =
                                                    await query.refetch();
                                                const role =
                                                    latest.data?.data.find(
                                                        (item) =>
                                                            item.id ===
                                                            snapshot?.id,
                                                    );
                                                if (role) {
                                                    load(role);
                                                    save.reset();
                                                }
                                            }}
                                        >
                                            <History className="mobile-action-icon" />{" "}
                                            Reload and review
                                        </button>
                                    )}
                            </div>
                        )}
                    </form>
                )}
            </MasterDetailShell>
            {fieldRulesFor && snapshot && (
                <RoleFieldRules
                    module={fieldRulesFor}
                    role={snapshot}
                    onClose={() => setFieldRulesFor(null)}
                    onSaved={async () => {
                        const latest = await query.refetch();
                        const role = latest.data?.data.find(
                            (item) => item.id === snapshot.id,
                        );
                        if (role) setSnapshot(role);
                    }}
                />
            )}
        </div>
    );
}

function RoleGroup({
    label,
    rows,
    all,
    permissions,
    locked,
    onChange,
    onFieldRules,
    fieldForms,
}: {
    label: string;
    rows: string[][];
    all: string[];
    permissions: string[];
    locked: boolean;
    onChange: (permission: string, checked: boolean) => void;
    /** Opens the role's field rules for a form; left out while the role is new or is Super Admin. */
    onFieldRules?: (module: string) => void;
    fieldForms: string[];
}) {
    return (
        <>
            <tr className="role-permission-category">
                <th colSpan={actions.length + 1} scope="colgroup">
                    {label}
                </th>
            </tr>
            {rows.map(([module, title]) => (
                <tr key={module}>
                    <th scope="row">
                        <span className="role-form-title">
                            {title}
                            {onFieldRules && fieldForms.includes(module) && (
                                <button
                                    type="button"
                                    className="text-button role-field-rules-button"
                                    onClick={() => onFieldRules(module)}
                                    title={`Choose which ${title} fields this role can see and change`}
                                >
                                    Fields
                                </button>
                            )}
                        </span>
                    </th>
                    {actions.map((action) => {
                        const permission = `${module}.${action}`;
                        return (
                            <td key={action}>
                                {all.includes(permission) ? (
                                    <input
                                        type="checkbox"
                                        aria-label={`${title}: ${actionHeaders[action]}`}
                                        checked={permissions.includes(
                                            permission,
                                        )}
                                        disabled={locked || module === "roles"}
                                        title={
                                            module === "roles"
                                                ? "Only Super Admin can manage roles and permissions"
                                                : undefined
                                        }
                                        onChange={(event) =>
                                            onChange(
                                                permission,
                                                event.target.checked,
                                            )
                                        }
                                    />
                                ) : (
                                    <span aria-label="Not applicable">—</span>
                                )}
                            </td>
                        );
                    })}
                </tr>
            ))}
        </>
    );
}

type RoleFieldState = {
    role: { id: number; name: string };
    module: string;
    version: number;
    fields: (Omit<FieldSection, "fields"> & {
        fields: {
            key: string;
            label: string;
            required: boolean;
            access: FieldLevel;
        }[];
    })[];
};

/** A role's field rules for one form: the starting point for every user with the role. */
function RoleFieldRules({
    module,
    role,
    onClose,
    onSaved,
}: {
    module: string;
    role: RoleData;
    onClose: () => void;
    onSaved: () => Promise<void>;
}) {
    const url = `/api/v1/access/forms/${module}/roles/${role.id}`;
    const query = useQuery({
        queryKey: ["role-field-rules", module, role.id],
        queryFn: () =>
            api<{ data: RoleFieldState }>(url).then(
                (response) => response.data,
            ),
        staleTime: 0,
    });
    const sections: FieldSection[] = (query.data?.fields ?? []).map(
        (section) => ({
            ...section,
            fields: section.fields.map((field) => ({
                ...field,
                role_access: field.access,
            })),
        }),
    );
    const [draft, setDraft] = useState<Record<
        string,
        Record<string, FieldLevel>
    > | null>(null);
    const current = draft ?? fieldDraft(sections);
    const changed = Object.keys(changedFields(sections, current)).length > 0;
    const save = useMutation({
        mutationFn: () =>
            api<{ data: RoleFieldState }>(url, {
                method: "PUT",
                body: JSON.stringify({
                    version: query.data!.version,
                    fields: current,
                }),
            }),
        onSuccess: async () => {
            toast.success(
                `${formTitles[module] ?? module} field rules saved for ${role.name}.`,
            );
            await onSaved();
            onClose();
        },
    });
    const title = formTitles[module] ?? module;
    return (
        <Modal
            open
            wide
            onClose={onClose}
            title={`${title} fields for ${String(role.name)}`}
            description="Users with this role start with these rules. A user's own rule, set from the form's Access panel, replaces the role's rule."
        >
            {query.isPending ? (
                <Loading />
            ) : query.error ? (
                <ErrorState error={query.error} />
            ) : (
                <div className="form-access-form">
                    <FieldRulesEditor
                        sections={sections}
                        draft={current}
                        disabled={save.isPending}
                        onChange={(entity, field, level) =>
                            setDraft({
                                ...current,
                                [entity]: {
                                    ...current[entity],
                                    [field]: level,
                                },
                            })
                        }
                    />
                    {save.error && <ErrorState error={save.error} />}
                    <div className="form-access-actions">
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={onClose}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="btn primary"
                            disabled={!changed || save.isPending}
                            onClick={() => save.mutate()}
                        >
                            {save.isPending ? "Saving…" : "Save"}
                        </button>
                    </div>
                </div>
            )}
        </Modal>
    );
}
