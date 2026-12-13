import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { api } from "../lib/api";
import { ApiError } from "../lib/types";
import { useSession } from "../lib/session";
import { useDirty, useDirtyForm } from "../lib/dirty";
import {
    appearanceVariables,
    applySavedAppearance,
    endAppearancePreview,
    previewAppearance,
    sizeOutOfRange,
    type AppearanceField,
    type AppearanceFont,
    type AppearanceSettings,
    type AppearanceValues,
} from "../lib/appearance";
import { ErrorState, Loading, SectionHeader } from "../components/ui";
import { Check, Palette, RotateLeft, X } from "../components/icons";

/**
 * Administration → Appearance: system-wide fonts, font sizes and colours.
 * Changes preview on the whole page as they are made and apply to every user
 * once saved. Blank settings keep the built-in look.
 */
export function AppearancePage() {
    const { session, refresh } = useSession();
    const canUpdate = session.permissions.includes("appearance.update");
    const guard = useDirty();
    const cache = useQueryClient();
    const query = useQuery({
        queryKey: ["appearance"],
        queryFn: () =>
            api<{ data: AppearanceSettings }>("/api/v1/appearance").then(
                (response) => response.data,
            ),
        refetchInterval: false,
    });
    const settings = query.data;
    const [draft, setDraft] = useState<AppearanceValues>();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<Error>();
    const values = draft ?? settings?.values ?? {};
    const dirty =
        !!draft &&
        !!settings &&
        JSON.stringify(sorted(draft)) !==
            JSON.stringify(sorted(settings.values));
    useDirtyForm(dirty);
    const invalid =
        settings?.fields.some((field) =>
            sizeOutOfRange(field, values[field.key]),
        ) ?? false;

    useEffect(() => {
        if (!settings) return;
        if (dirty) {
            previewAppearance(
                appearanceVariables(values, settings.fields, settings.fonts),
            );
        } else {
            endAppearancePreview();
        }
    }, [dirty, values, settings]);
    useEffect(() => () => endAppearancePreview(), []);

    const groups = useMemo(() => {
        if (!settings) return [];
        return Object.entries(settings.groups).map(([key, group]) => ({
            key,
            ...group,
            fields: settings.fields.filter((field) => field.group === key),
        }));
    }, [settings]);

    function change(key: string, value: string | number | null) {
        setError(undefined);
        setDraft((current) => {
            const next = { ...(current ?? settings?.values ?? {}) };
            if (value === null || value === "") delete next[key];
            else next[key] = value;
            return next;
        });
    }

    async function save() {
        if (!settings || !canUpdate || saving || invalid) return;
        setSaving(true);
        setError(undefined);
        try {
            const response = await api<{ data: AppearanceSettings }>(
                "/api/v1/appearance",
                {
                    method: "PUT",
                    body: JSON.stringify({
                        values,
                        version: settings.version,
                    }),
                },
            );
            cache.setQueryData(["appearance"], response.data);
            applySavedAppearance(
                appearanceVariables(
                    response.data.values,
                    response.data.fields,
                    response.data.fonts,
                ),
            );
            setDraft(undefined);
            guard.clear();
            endAppearancePreview();
            void refresh();
            toast.success("Appearance saved for all users");
        } catch (caught) {
            setError(caught as Error);
        } finally {
            setSaving(false);
        }
    }

    function cancel() {
        if (!guard.discard()) return;
        setDraft(undefined);
        setError(undefined);
    }

    async function reload() {
        if (!guard.discard()) return;
        setDraft(undefined);
        setError(undefined);
        await query.refetch();
    }

    if (query.isPending) return <Loading />;
    if (query.error || !settings) return <ErrorState error={query.error} />;

    const hasCustom = Object.keys(values).length > 0;
    return (
        <div className="appearance-page">
            <SectionHeader
                title="Appearance"
                icon={<Palette size={22} />}
                actions={
                    canUpdate ? (
                        <>
                            <button
                                type="button"
                                className="btn secondary"
                                disabled={!hasCustom || saving}
                                onClick={() => {
                                    setError(undefined);
                                    setDraft({});
                                }}
                            >
                                <RotateLeft size={14} /> Reset all to default
                            </button>
                            <button
                                type="button"
                                className="btn secondary"
                                disabled={!dirty || saving}
                                onClick={cancel}
                            >
                                <X size={14} /> Cancel
                            </button>
                            <button
                                type="button"
                                className="btn primary"
                                disabled={!dirty || saving || invalid}
                                onClick={() => void save()}
                            >
                                <Check size={14} />{" "}
                                {saving ? "Saving…" : "Save"}
                            </button>
                        </>
                    ) : undefined
                }
            />
            {!canUpdate && (
                <p className="appearance-readonly">
                    You can view these settings. Ask a Super Admin to change
                    them.
                </p>
            )}
            {error && (
                <div className="appearance-error">
                    <ErrorState error={error} />
                    {error instanceof ApiError && error.status === 409 && (
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={() => void reload()}
                        >
                            Reload latest settings
                        </button>
                    )}
                </div>
            )}
            <div className="appearance-body">
                <div className="appearance-groups">
                    {groups.map((group) => (
                        <section
                            key={group.key}
                            className="company-card appearance-group"
                            aria-labelledby={`appearance-${group.key}`}
                        >
                            <div className="company-card-header">
                                <h2
                                    id={`appearance-${group.key}`}
                                    className="company-card-title"
                                >
                                    {group.label}
                                </h2>
                            </div>
                            <div className="company-card-body">
                                <p className="appearance-group-description">
                                    {group.description}
                                </p>
                                <div className="appearance-fields">
                                    {group.fields.map((field) => (
                                        <AppearanceInput
                                            key={field.key}
                                            field={field}
                                            fonts={settings.fonts}
                                            value={values[field.key]}
                                            disabled={!canUpdate || saving}
                                            onChange={(value) =>
                                                change(field.key, value)
                                            }
                                        />
                                    ))}
                                </div>
                            </div>
                        </section>
                    ))}
                </div>
                <AppearanceSample />
            </div>
        </div>
    );
}

function sorted(values: AppearanceValues): [string, string | number][] {
    return Object.entries(values).sort(([a], [b]) => a.localeCompare(b));
}

function AppearanceInput({
    field,
    fonts,
    value,
    disabled,
    onChange,
}: {
    field: AppearanceField;
    fonts: AppearanceFont[];
    value: string | number | undefined;
    disabled: boolean;
    onChange: (value: string | number | null) => void;
}) {
    const id = `appearance-${field.key}`;
    const isSet = value !== undefined && value !== "";
    const defaultFont = fonts.find((font) => font.id === field.default);
    const clear = isSet && !disabled && (
        <button
            type="button"
            className="appearance-clear"
            aria-label={`Use default ${field.label.toLowerCase()}`}
            title="Use default"
            onClick={() => onChange(null)}
        >
            <X size={12} />
        </button>
    );
    return (
        <div className="company-field appearance-field">
            <label htmlFor={id}>{field.label}</label>
            {field.type === "font" ? (
                <div className="appearance-control">
                    <select
                        id={id}
                        value={isSet ? String(value) : ""}
                        disabled={disabled}
                        onChange={(event) => onChange(event.target.value)}
                    >
                        <option value="">
                            Default ({defaultFont?.label ?? "Tahoma"})
                        </option>
                        {fonts.map((font) => (
                            <option
                                key={font.id}
                                value={font.id}
                                style={{ fontFamily: font.stack }}
                            >
                                {font.label}
                            </option>
                        ))}
                    </select>
                    {clear}
                </div>
            ) : field.type === "size" ? (
                <div className="appearance-control">
                    <input
                        id={id}
                        type="number"
                        inputMode="numeric"
                        min={field.min}
                        max={field.max}
                        step={1}
                        placeholder={`Default (${field.default}px)`}
                        value={isSet ? Number(value) : ""}
                        disabled={disabled}
                        onChange={(event) =>
                            onChange(
                                event.target.value === ""
                                    ? null
                                    : Number(event.target.value),
                            )
                        }
                    />
                    <span className="appearance-unit" aria-hidden="true">
                        px
                    </span>
                    {clear}
                </div>
            ) : (
                <ColorInput
                    id={id}
                    field={field}
                    value={isSet ? String(value) : ""}
                    disabled={disabled}
                    onChange={onChange}
                    clear={clear}
                />
            )}
            {field.type === "size" && (
                <small
                    className={`appearance-hint${sizeOutOfRange(field, value) ? " invalid" : ""}`}
                    role={sizeOutOfRange(field, value) ? "alert" : undefined}
                >
                    {sizeOutOfRange(field, value)
                        ? "Use a whole number from "
                        : "Allowed: "}
                    {field.min}–{field.max}px
                </small>
            )}
        </div>
    );
}

function ColorInput({
    id,
    field,
    value,
    disabled,
    onChange,
    clear,
}: {
    id: string;
    field: AppearanceField;
    value: string;
    disabled: boolean;
    onChange: (value: string | null) => void;
    clear: ReactNode;
}) {
    const [text, setText] = useState(value);
    useEffect(() => setText(value), [value]);
    const shown = value || String(field.default);
    return (
        <div className="appearance-control">
            <input
                type="color"
                className="appearance-swatch"
                aria-label={`${field.label} picker`}
                value={shown}
                disabled={disabled}
                onChange={(event) => onChange(event.target.value)}
            />
            <input
                id={id}
                className="code"
                placeholder={String(field.default)}
                title={`Default: ${field.default}`}
                value={text}
                maxLength={7}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => {
                    const next = event.target.value.trim();
                    setText(next);
                    if (next === "") onChange(null);
                    else if (/^#?[0-9a-fA-F]{6}$/.test(next))
                        onChange(`#${next.replace("#", "").toLowerCase()}`);
                }}
                onBlur={() => setText(value)}
            />
            {clear}
        </div>
    );
}

/** A small sample of common screen parts, so every setting can be seen at once. */
function AppearanceSample() {
    return (
        <section
            className="company-card appearance-group appearance-sample"
            aria-labelledby="appearance-sample-title"
        >
            <div className="company-card-header">
                <h2 id="appearance-sample-title" className="company-card-title">
                    Preview
                </h2>
            </div>
            <div className="company-card-body">
                <div className="form-field-section">
                    <h3>Section Heading</h3>
                    <div className="form-grid">
                        <div className="field">
                            <label htmlFor="appearance-sample-name">
                                Field Label
                            </label>
                            <input
                                id="appearance-sample-name"
                                defaultValue="Typed text in an input field"
                            />
                        </div>
                        <div className="field">
                            <label htmlFor="appearance-sample-select">
                                Dropdown
                            </label>
                            <select id="appearance-sample-select">
                                <option>Option One</option>
                                <option>Option Two</option>
                            </select>
                        </div>
                        <div className="field">
                            <label htmlFor="appearance-sample-note">
                                Text Area
                            </label>
                            <textarea
                                id="appearance-sample-note"
                                rows={1}
                                defaultValue="Longer notes go here."
                            />
                        </div>
                    </div>
                </div>
                <p className="appearance-sample-text">
                    General text looks like this. The quick brown fox jumps over
                    the lazy dog — 0123456789.
                </p>
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>City</th>
                                <th>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td>
                                    <strong>Sample Company</strong>
                                </td>
                                <td>Karachi</td>
                                <td>Active</td>
                            </tr>
                            <tr>
                                <td>
                                    <strong>Another Record</strong>
                                </td>
                                <td>Lahore</td>
                                <td>Inactive</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <div className="appearance-sample-buttons">
                    <button type="button" className="btn primary">
                        Primary Button
                    </button>
                    <button type="button" className="btn secondary">
                        Secondary Button
                    </button>
                </div>
            </div>
        </section>
    );
}
