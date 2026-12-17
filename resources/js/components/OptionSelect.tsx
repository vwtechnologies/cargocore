import { useRef, useState, type KeyboardEvent } from "react";
import { ColourTag } from "./CompanyTags";
import { SelectPopover } from "./SelectPopover";
import { X } from "./icons";

export type SelectOption = {
    value: number;
    label: string;
    detail?: string;
    /** A short coloured tag shown before the label, such as a company code. */
    tag?: { label: string; colourId: number | null; title?: string };
    /** The values for the columns after the label, when the list is shown as a table. */
    cells?: (string | null)[];
    /** Extra words the search matches that aren't shown, such as a company's full name. */
    keywords?: string;
};

/** Moves focus between the options of an open reference-style list with the arrow keys. */
export function moveOptionFocus(event: KeyboardEvent<HTMLDivElement>): void {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const options = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "[data-reference-option]",
        ),
    );
    if (!options.length) {
        return;
    }
    const current = options.indexOf(
        document.activeElement as HTMLButtonElement,
    );
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next =
        current < 0
            ? step > 0
                ? 0
                : options.length - 1
            : Math.max(0, Math.min(options.length - 1, current + step));
    options[next].focus({ preventScroll: true });
    options[next].scrollIntoView({ block: "nearest" });
}

/** The full text of an option, shown on one line in the field and the list. */
function optionText(option: SelectOption): string {
    return [
        option.tag?.label,
        option.label,
        option.detail,
        ...(option.cells ?? []),
    ]
        .filter(Boolean)
        .join(" · ");
}

function OptionTag({ tag }: { tag: NonNullable<SelectOption["tag"]> }) {
    return (
        <span className="option-tag">
            <ColourTag
                label={tag.label}
                colourId={tag.colourId}
                title={tag.title}
            />
        </span>
    );
}

/**
 * A searchable dropdown over options already loaded on the page. It looks and behaves exactly like ReferenceSelect,
 * so every dropdown in a form shares one design.
 */
export function OptionSelect({
    id,
    label,
    value,
    options,
    placeholder,
    searchPlaceholder = "Search records…",
    disabled = false,
    clearable = false,
    columns,
    onChange,
}: {
    id: string;
    label: string;
    value: number | null;
    options: SelectOption[];
    placeholder: string;
    searchPlaceholder?: string;
    disabled?: boolean;
    clearable?: boolean;
    /** Column headings, the label's first, to show the options as a table. */
    columns?: string[];
    onChange: (value: number | null) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const triggerRef = useRef<HTMLButtonElement>(null);
    const selected = options.find((option) => option.value === value);
    const term = search.trim().toLowerCase();
    const matches = term
        ? options.filter((option) =>
              `${optionText(option)} ${option.keywords ?? ""}`
                  .toLowerCase()
                  .includes(term),
          )
        : options;

    function choose(next: number | null): void {
        onChange(next);
        setOpen(false);
    }

    return (
        <div className="reference-select">
            <button
                ref={triggerRef}
                type="button"
                id={id}
                className="select-button"
                aria-label={label}
                aria-expanded={open}
                disabled={disabled}
                title={selected ? optionText(selected) : undefined}
                onClick={() => {
                    setSearch("");
                    setOpen(!open);
                }}
            >
                {selected?.tag && <OptionTag tag={selected.tag} />}
                <span className="reference-selection-label">
                    {selected
                        ? selected.tag
                            ? [selected.label, selected.detail]
                                  .filter(Boolean)
                                  .join(" · ")
                            : optionText(selected)
                        : placeholder}
                </span>
                <span aria-hidden="true">⌄</span>
            </button>
            {open && (
                <SelectPopover
                    anchorRef={triggerRef}
                    onClose={() => setOpen(false)}
                    className={`reference-popover${columns ? " option-table" : options.some((option) => option.tag) ? " option-tagged" : ""}`}
                    maxWidth={columns ? 760 : undefined}
                    onKeyDown={moveOptionFocus}
                >
                    <div className="reference-search">
                        <input
                            placeholder={searchPlaceholder}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            aria-label={`Search ${label}`}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.preventDefault();
                                    if (matches[0]) {
                                        choose(matches[0].value);
                                    }
                                }
                            }}
                        />
                        {clearable && selected && (
                            <button
                                type="button"
                                className="reference-clear"
                                title="Clear selection"
                                onClick={() => choose(null)}
                            >
                                <X size={13} aria-hidden="true" /> Clear
                            </button>
                        )}
                    </div>
                    <div
                        className="reference-options"
                        style={
                            columns
                                ? {
                                      gridTemplateColumns: `repeat(${columns.length}, auto)`,
                                  }
                                : undefined
                        }
                    >
                        {columns && matches.length > 0 && (
                            <div
                                className="option-table-head"
                                aria-hidden="true"
                            >
                                {columns.map((column) => (
                                    <span key={column}>{column}</span>
                                ))}
                            </div>
                        )}
                        {matches.map((option) => (
                            <button
                                type="button"
                                key={option.value}
                                data-reference-option
                                title={optionText(option)}
                                className={
                                    option.value === value ? "chosen" : ""
                                }
                                onClick={() => choose(option.value)}
                            >
                                {option.tag && <OptionTag tag={option.tag} />}
                                <span className="reference-option-label">
                                    {option.label}
                                </span>
                                {option.detail && (
                                    <small>{option.detail}</small>
                                )}
                                {columns &&
                                    columns.slice(1).map((column, at) => (
                                        <span
                                            key={column}
                                            className="option-cell"
                                        >
                                            {option.cells?.[at] || "—"}
                                        </span>
                                    ))}
                            </button>
                        ))}
                        {matches.length === 0 && (
                            <p>No matching active records.</p>
                        )}
                    </div>
                </SelectPopover>
            )}
        </div>
    );
}
