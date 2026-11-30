/**
 * Applies the system-wide appearance settings to the page. Each filled-in
 * setting becomes a --ap-{name} custom property on <html> plus a token in
 * <html data-ap>, which switches on the matching rules in app.css.
 */
export type AppearanceFieldType = "font" | "size" | "color";
export type AppearanceField = {
    key: string;
    group: string;
    label: string;
    type: AppearanceFieldType;
    /** The built-in value used while the setting is blank. */
    default: string | number;
    min?: number;
    max?: number;
};
export type AppearanceFont = { id: string; label: string; stack: string };
export type AppearanceValues = Record<string, string | number>;
export type AppearanceSettings = {
    values: AppearanceValues;
    version: number;
    groups: Record<string, { label: string; description: string }>;
    fields: AppearanceField[];
    fonts: AppearanceFont[];
};

let previewing = false;
let saved: Record<string, string> = {};

/** True when a size is not a whole number inside the field's allowed range. */
export function sizeOutOfRange(
    field: AppearanceField,
    value: string | number | undefined,
): boolean {
    if (field.type !== "size" || value === undefined || value === "")
        return false;
    const size = Number(value);
    return (
        !Number.isInteger(size) ||
        size < (field.min ?? 1) ||
        size > (field.max ?? 99)
    );
}

/** Turns setting values into CSS custom properties, skipping blank or unknown ones. */
export function appearanceVariables(
    values: AppearanceValues,
    fields: AppearanceField[],
    fonts: AppearanceFont[],
): Record<string, string> {
    const variables: Record<string, string> = {};
    for (const field of fields) {
        const value = values[field.key];
        if (value === undefined || value === null || value === "") continue;
        const name = `--ap-${field.key.replaceAll("_", "-")}`;
        if (field.type === "size") {
            if (sizeOutOfRange(field, value)) continue;
            variables[name] = `${Number(value)}px`;
        } else if (field.type === "color") variables[name] = String(value);
        else {
            const font = fonts.find((item) => item.id === value);
            if (font) variables[name] = font.stack;
        }
    }
    return variables;
}

function write(variables: Record<string, string>): void {
    const root = document.documentElement;
    for (const name of Array.from(root.style)) {
        if (name.startsWith("--ap-")) root.style.removeProperty(name);
    }
    for (const [name, value] of Object.entries(variables)) {
        root.style.setProperty(name, value);
    }
    const tokens = Object.keys(variables).map((name) => name.slice(5));
    if (tokens.length) root.setAttribute("data-ap", tokens.join(" "));
    else root.removeAttribute("data-ap");
}

/** Applies the saved appearance (from the session), unless a preview is showing. */
export function applySavedAppearance(variables: Record<string, string>): void {
    saved = variables;
    if (!previewing) write(variables);
}

/** Shows unsaved settings on the whole page while the settings form is open. */
export function previewAppearance(variables: Record<string, string>): void {
    previewing = true;
    write(variables);
}

/** Ends the preview and puts the saved appearance back. */
export function endAppearancePreview(): void {
    previewing = false;
    write(saved);
}
