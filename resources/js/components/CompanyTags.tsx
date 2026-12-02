import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { Modal } from "./ui";

export type TaggedRole = {
    id: number;
    name: string;
    business_type_id?: number | null;
};

export type TaggedCompany = {
    id: number;
    name: string | null;
    roles?: TaggedRole[];
};

/**
 * Distinct, readable tag colours. Consecutive ids get different colours, so the handful of companies or
 * business roles shown together rarely share one.
 */
const TAG_COLOURS = [
    "#1f5fa8",
    "#0f766e",
    "#6b3fa0",
    "#a1460a",
    "#9d174d",
    "#2f6f2f",
    "#3730a3",
    "#8a5a00",
    "#155e75",
    "#b42318",
    "#5b4636",
    "#4d5b0f",
];

/** The colour a company or business type keeps everywhere it is shown. */
export function tagColour(id: number | null | undefined): string {
    if (!id) return "#5b6470";
    return TAG_COLOURS[Math.abs(id) % TAG_COLOURS.length];
}

/** A coloured tag; a button with a hover state when it can be opened. */
export function ColourTag({
    label,
    colourId,
    onOpen,
    title,
    pressed,
}: {
    label: string;
    colourId: number | null | undefined;
    onOpen?: () => void;
    title?: string;
    pressed?: boolean;
}) {
    const style = { "--tag": tagColour(colourId) } as CSSProperties;
    if (!onOpen) {
        return (
            <span className="colour-tag" style={style} title={title}>
                {label}
            </span>
        );
    }
    return (
        <button
            type="button"
            className="colour-tag"
            style={style}
            title={title ?? `Open ${label}`}
            aria-pressed={pressed}
            onClick={(event) => {
                event.stopPropagation();
                onOpen();
            }}
        >
            {label}
        </button>
    );
}

/** Coloured business role tags, coloured by business type so a role looks the same in every company. */
export function RoleTags({
    roles,
    empty = "No business roles",
    onOpen,
}: {
    roles: TaggedRole[];
    empty?: string;
    onOpen?: (role: TaggedRole) => void;
}) {
    if (roles.length === 0) return <span className="muted">{empty}</span>;
    return (
        <span className="colour-tags">
            {roles.map((role) => (
                <ColourTag
                    key={role.id}
                    label={role.name}
                    colourId={role.business_type_id ?? role.id}
                    onOpen={onOpen ? () => onOpen(role) : undefined}
                />
            ))}
        </span>
    );
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Coloured company tags for a list row. Past `max` companies a "+N more" button opens a popup listing every
 * company with the person's business roles there; picking a company or role calls the matching handler.
 */
export function CompanyTags({
    companies,
    personName,
    max = 3,
    onOpenCompany,
    onOpenRole,
}: {
    companies: TaggedCompany[];
    personName: string;
    max?: number;
    onOpenCompany?: (company: TaggedCompany) => void;
    onOpenRole?: (company: TaggedCompany, role: TaggedRole) => void;
}) {
    const [open, setOpen] = useState(false);
    if (companies.length === 0) return <span className="muted">—</span>;
    const shown = companies.slice(0, max);
    const hidden = companies.length - shown.length;
    function pick(action: () => void) {
        setOpen(false);
        action();
    }
    return (
        // Clicks and keys inside the popup reach this wrapper through React's tree, not the table row.
        <span className="colour-tags" onClick={stop} onKeyDown={stop}>
            {shown.map((company) => (
                <ColourTag
                    key={company.id}
                    label={String(company.name ?? "—")}
                    colourId={company.id}
                    onOpen={
                        onOpenCompany ? () => onOpenCompany(company) : undefined
                    }
                />
            ))}
            {hidden > 0 && (
                <button
                    type="button"
                    className="colour-tag more"
                    title="Show all companies"
                    onClick={() => setOpen(true)}
                >
                    +{hidden} more
                </button>
            )}
            <Modal
                open={open}
                onClose={() => setOpen(false)}
                title={`${personName} · ${companies.length} companies`}
            >
                <ul className="company-tag-list">
                    {companies.map((company) => (
                        <li key={company.id}>
                            <ColourTag
                                label={String(company.name ?? "—")}
                                colourId={company.id}
                                onOpen={
                                    onOpenCompany
                                        ? () =>
                                              pick(() => onOpenCompany(company))
                                        : undefined
                                }
                            />
                            <RoleTags
                                roles={company.roles ?? []}
                                onOpen={
                                    onOpenRole
                                        ? (role) =>
                                              pick(() =>
                                                  onOpenRole(company, role),
                                              )
                                        : undefined
                                }
                            />
                        </li>
                    ))}
                </ul>
            </Modal>
        </span>
    );
}
