import { useEffect, useState } from "react";
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { api, params } from "../lib/api";
import { accessActionHelp, formTitles } from "../lib/forms";
import { useSession } from "../lib/session";
import type { PageResult } from "../lib/types";
import { ErrorState, InfoTip, Loading, Modal, useDebounced } from "./ui";
import { Search, ShieldCheck, X } from "./icons";

type Right = {
    action: string;
    label: string;
    allowed: boolean;
    role_allowed: boolean;
    source: "role" | "user";
    can_grant: boolean;
};
export type FieldLevel = "edit" | "read" | "hidden";
export type FieldRight = {
    key: string;
    label: string;
    required: boolean;
    access: FieldLevel;
    role_access: FieldLevel;
    source?: "role" | "user";
    /** The most access the signed-in manager may give, which is their own access to the field. */
    max_access?: FieldLevel;
};
export type FieldSection = {
    entity: string;
    label: string;
    fields: FieldRight[];
};
type FormAccess = {
    user: { id: number; name: string; username: string; role_name: string };
    module: string;
    version: number;
    rights: Right[];
    fields: FieldSection[];
};
type FieldDraft = Record<string, Record<string, FieldLevel>>;

export const fieldLevels: { value: FieldLevel; label: string }[] = [
    { value: "edit", label: "Editable" },
    { value: "read", label: "Read-only" },
    { value: "hidden", label: "Hidden" },
];
const levelRank: Record<FieldLevel, number> = { hidden: 0, read: 1, edit: 2 };

export function fieldDraft(
    sections: FieldSection[],
    pick: (field: FieldRight) => FieldLevel = (field) => field.access,
): FieldDraft {
    return Object.fromEntries(
        sections.map((section) => [
            section.entity,
            Object.fromEntries(
                section.fields.map((field) => [field.key, pick(field)]),
            ),
        ]),
    );
}

/** Only the field rules that differ from what is saved, as the server expects them. */
export function changedFields(
    sections: FieldSection[],
    draft: FieldDraft,
): FieldDraft {
    const changes: FieldDraft = {};
    for (const section of sections)
        for (const field of section.fields) {
            const next = draft[section.entity]?.[field.key] ?? field.access;
            if (next !== field.access)
                (changes[section.entity] ??= {})[field.key] = next;
        }
    return changes;
}

/**
 * Lists a form's fields, each Editable, Read-only or Hidden. Options above the manager's own access are disabled,
 * unless the field already has them.
 */
export function FieldRulesEditor({
    sections,
    draft,
    disabled,
    onChange,
    roleName,
}: {
    sections: FieldSection[];
    draft: FieldDraft;
    disabled?: boolean;
    onChange: (entity: string, field: string, access: FieldLevel) => void;
    /** Shown when the rules are for one user, so each field says whether it comes from their role. */
    roleName?: string;
}) {
    if (sections.every((section) => section.fields.length === 0))
        return (
            <p className="section-note">
                This form has no fields that can be restricted yet.
            </p>
        );
    return (
        <div className="field-rules">
            {sections.map((section) => (
                <div className="field-rules-section" key={section.entity}>
                    {sections.length > 1 && <h4>{section.label}</h4>}
                    <div className="field-rules-list">
                        {section.fields.map((field) => {
                            const value =
                                draft[section.entity]?.[field.key] ??
                                field.access;
                            const own =
                                roleName !== undefined &&
                                value !== field.role_access;
                            const id = `field-rule-${section.entity}-${field.key}`;
                            return (
                                <div
                                    className="field-rules-row"
                                    key={field.key}
                                >
                                    <label htmlFor={id}>
                                        {field.label}
                                        {field.required && (
                                            <span
                                                className="required"
                                                aria-hidden="true"
                                            >
                                                {" "}
                                                *
                                            </span>
                                        )}
                                    </label>
                                    <select
                                        id={id}
                                        value={value}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            onChange(
                                                section.entity,
                                                field.key,
                                                event.target
                                                    .value as FieldLevel,
                                            )
                                        }
                                    >
                                        {fieldLevels.map((level) => (
                                            <option
                                                key={level.value}
                                                value={level.value}
                                                disabled={
                                                    !!field.max_access &&
                                                    levelRank[level.value] >
                                                        levelRank[
                                                            field.max_access
                                                        ] &&
                                                    levelRank[level.value] >
                                                        levelRank[field.access]
                                                }
                                            >
                                                {level.label}
                                            </option>
                                        ))}
                                    </select>
                                    {roleName !== undefined && (
                                        <small
                                            className={`form-access-source ${own ? "own" : ""}`}
                                        >
                                            {own
                                                ? "Set for this user"
                                                : "From role"}
                                        </small>
                                    )}
                                    {field.required && value !== "edit" && (
                                        <small className="field-rules-warning">
                                            Can't add records while this is{" "}
                                            {value === "read"
                                                ? "read-only"
                                                : "hidden"}
                                        </small>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}
type PickedUser = { id: number; name: string; username: string };

/**
 * Manages one user's access to the forms on the current page. The manager searches for a user and sees only that
 * user's rights; no list of everyone who can use the form is shown.
 */
export function FormAccessButton({ forms }: { forms: string[] }) {
    const { session } = useSession();
    const [open, setOpen] = useState(false);
    const managed = forms.filter((form) =>
        session.managed_forms.includes(form),
    );
    if (managed.length === 0) return null;
    return (
        <>
            <button
                type="button"
                className="btn secondary form-access-button"
                onClick={() => setOpen(true)}
                title="Manage who can use this form"
            >
                <ShieldCheck size={15} aria-hidden="true" />
                <span>Access</span>
            </button>
            {open && (
                <FormAccessPanel
                    forms={managed}
                    onClose={() => setOpen(false)}
                />
            )}
        </>
    );
}

function FormAccessPanel({
    forms,
    onClose,
}: {
    forms: string[];
    onClose: () => void;
}) {
    const [user, setUser] = useState<PickedUser | null>(null);
    return (
        <Modal
            open
            wide
            onClose={onClose}
            title="Form access"
            description="Pick a user to see and change what they can do here. Changes apply to their next action, without signing them out."
        >
            <div className="form-access">
                {user ? (
                    <div className="form-access-user">
                        <div>
                            <strong>{user.name}</strong>
                            <small>@{user.username}</small>
                        </div>
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={() => setUser(null)}
                        >
                            Change user
                        </button>
                    </div>
                ) : (
                    <UserSearch onPick={setUser} />
                )}
                {user && (
                    <UserFormAccess key={user.id} user={user} forms={forms} />
                )}
            </div>
        </Modal>
    );
}

function UserSearch({ onPick }: { onPick: (user: PickedUser) => void }) {
    const { session } = useSession();
    const [search, setSearch] = useState("");
    const term = useDebounced(search.trim());
    const results = useQuery({
        queryKey: ["form-access-users", term],
        queryFn: () =>
            api<PageResult<PickedUser & { role_name: string }>>(
                `/api/v1/users?${params({ search: term })}`,
            ),
        enabled: term.length > 0,
    });
    const users = (results.data?.data ?? [])
        .filter(
            (item) =>
                item.id !== session.user.id && item.role_name !== "Super Admin",
        )
        .slice(0, 8);
    return (
        <div className="form-access-search">
            <label className="field">
                <span>User</span>
                <span className="form-access-search-input">
                    <Search size={15} aria-hidden="true" />
                    <input
                        autoFocus
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Type a name or username…"
                        aria-label="Find a user by name or username"
                    />
                    {search && (
                        <button
                            type="button"
                            className="icon-button"
                            aria-label="Clear search"
                            onClick={() => setSearch("")}
                        >
                            <X size={14} />
                        </button>
                    )}
                </span>
            </label>
            {term.length > 0 && (
                <div className="form-access-results" role="list">
                    {results.isPending ? (
                        <Loading />
                    ) : results.error ? (
                        <ErrorState error={results.error} />
                    ) : users.length === 0 ? (
                        <p className="section-note">No matching user.</p>
                    ) : (
                        users.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                role="listitem"
                                onClick={() => onPick(item)}
                            >
                                <strong>{item.name}</strong>
                                <small>
                                    @{item.username} · {item.role_name}
                                </small>
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

function UserFormAccess({
    user,
    forms,
}: {
    user: PickedUser;
    forms: string[];
}) {
    const queries = useQueries({
        queries: forms.map((form) => ({
            queryKey: ["form-access", form, user.id],
            queryFn: () =>
                api<{ data: FormAccess }>(
                    `/api/v1/access/forms/${form}/users/${user.id}`,
                ).then((response) => response.data),
            staleTime: 0,
        })),
    });
    const error = queries.find((query) => query.error)?.error;
    if (error) return <ErrorState error={error} />;
    if (queries.some((query) => query.isPending)) return <Loading />;
    return (
        <div className="form-access-forms">
            {queries.map((query) => (
                <FormRights
                    key={query.data!.module}
                    access={query.data!}
                    onSaved={() =>
                        queries.forEach((item) => void item.refetch())
                    }
                />
            ))}
        </div>
    );
}

function FormRights({
    access,
    onSaved,
}: {
    access: FormAccess;
    onSaved: () => void;
}) {
    const saved = Object.fromEntries(
        access.rights.map((right) => [right.action, right.allowed]),
    );
    const [draft, setDraft] = useState<Record<string, boolean>>(saved);
    const savedKey = JSON.stringify(saved);
    useEffect(() => setDraft(JSON.parse(savedKey)), [savedKey]);
    const savedFields = fieldDraft(access.fields);
    const savedFieldsKey = JSON.stringify(savedFields);
    const [fields, setFields] = useState<FieldDraft>(savedFields);
    useEffect(() => setFields(JSON.parse(savedFieldsKey)), [savedFieldsKey]);
    const fieldChanges = changedFields(access.fields, fields);
    const fieldChangeCount = Object.values(fieldChanges).reduce(
        (total, rules) => total + Object.keys(rules).length,
        0,
    );
    const changed = JSON.stringify(draft) !== savedKey || fieldChangeCount > 0;
    const accessible = draft.view;
    const roleFields = JSON.stringify(
        fieldDraft(access.fields, (field) => field.role_access),
    );
    const fromRole =
        access.rights.every(
            (right) => draft[right.action] === right.role_allowed,
        ) && JSON.stringify(fields) === roleFields;
    const restricted = access.fields.reduce(
        (total, section) =>
            total +
            section.fields.filter(
                (field) =>
                    (fields[section.entity]?.[field.key] ?? field.access) !==
                    "edit",
            ).length,
        0,
    );
    const save = useMutation({
        mutationFn: () =>
            api<{ data: FormAccess }>(
                `/api/v1/access/forms/${access.module}/users/${access.user.id}`,
                {
                    method: "PUT",
                    body: JSON.stringify({
                        version: access.version,
                        rights: draft,
                        fields: fieldChanges,
                    }),
                },
            ),
        onSuccess: () => {
            toast.success(
                `${formTitles[access.module] ?? access.module} access saved for ${access.user.name}.`,
            );
            onSaved();
        },
    });
    function toggle(action: string, checked: boolean) {
        setDraft((current) => {
            if (action === "view" && !checked)
                return Object.fromEntries(
                    Object.keys(current).map((key) => [key, false]),
                );
            return {
                ...current,
                [action]: checked,
                ...(checked ? { view: true } : {}),
            };
        });
    }
    const title = formTitles[access.module] ?? access.module;
    return (
        <section className="form-access-form" aria-label={`${title} access`}>
            <header>
                <h3>{title}</h3>
                <label className="switch-row">
                    <input
                        type="checkbox"
                        checked={!accessible}
                        disabled={save.isPending}
                        onChange={(event) =>
                            event.target.checked
                                ? toggle("view", false)
                                : toggle("view", true)
                        }
                    />
                    <span className="switch" aria-hidden="true" />
                    <span>Not Accessible</span>
                </label>
            </header>
            <div className="checkbox-grid">
                {access.rights.map((right) => {
                    const own = draft[right.action] !== right.role_allowed;
                    return (
                        <label key={right.action}>
                            <input
                                type="checkbox"
                                checked={draft[right.action]}
                                disabled={
                                    save.isPending ||
                                    (!right.can_grant && !draft[right.action])
                                }
                                title={
                                    !right.can_grant
                                        ? "You can't give a right you don't have"
                                        : undefined
                                }
                                onChange={(event) =>
                                    toggle(right.action, event.target.checked)
                                }
                            />
                            <span>
                                {right.label}
                                {accessActionHelp[right.action] && (
                                    <InfoTip
                                        label={right.label}
                                        text={accessActionHelp[right.action]}
                                    />
                                )}
                            </span>
                            <small
                                className={`form-access-source ${own ? "own" : ""}`}
                            >
                                {own ? "Set for this user" : "From role"}
                            </small>
                        </label>
                    );
                })}
            </div>
            {access.fields.length > 0 && (
                <details className="form-access-fields">
                    <summary>
                        Fields
                        <small>
                            {restricted === 0
                                ? "All editable"
                                : `${restricted} restricted`}
                            {fieldChangeCount > 0 &&
                                ` · ${fieldChangeCount} unsaved`}
                        </small>
                        <InfoTip
                            label="Fields"
                            text="Editable: can see and change it. Read-only: can see it but not change it. Hidden: can't see it in the form, lists, search, exports or history."
                        />
                    </summary>
                    <FieldRulesEditor
                        sections={access.fields}
                        draft={fields}
                        disabled={save.isPending || !accessible}
                        roleName={access.user.role_name}
                        onChange={(entity, field, level) =>
                            setFields((current) => ({
                                ...current,
                                [entity]: {
                                    ...current[entity],
                                    [field]: level,
                                },
                            }))
                        }
                    />
                </details>
            )}
            {save.error && <ErrorState error={save.error} />}
            <div className="form-access-actions">
                <button
                    type="button"
                    className="btn secondary"
                    disabled={fromRole || save.isPending}
                    onClick={() => {
                        setDraft(
                            Object.fromEntries(
                                access.rights.map((right) => [
                                    right.action,
                                    right.role_allowed,
                                ]),
                            ),
                        );
                        setFields(JSON.parse(roleFields));
                    }}
                    title={`Use what the ${access.user.role_name} role allows`}
                >
                    Reset to role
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
        </section>
    );
}
