import { useRef, useState, type KeyboardEvent } from "react";
import { SelectPopover } from "./SelectPopover";
import { X } from "./icons";

export type SelectOption = {
    value: number;
    label: string;
    detail?: string;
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
    return option.detail ? `${option.label} · ${option.detail}` : option.label;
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
    onChange: (value: number | null) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const triggerRef = useRef<HTMLButtonElement>(null);
    const selected = options.find((option) => option.value === value);
    const term = search.trim().toLowerCase();
    const matches = term
        ? options.filter((option) =>
              optionText(option).toLowerCase().includes(term),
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
                <span className="reference-selection-label">
                    {selected ? optionText(selected) : placeholder}
                </span>
                <span aria-hidden="true">⌄</span>
            </button>
            {open && (
                <SelectPopover
                    anchorRef={triggerRef}
                    onClose={() => setOpen(false)}
                    className="reference-popover"
                    onKeyDown={moveOptionFocus}
                >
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
                    <div className="reference-options">
                        {clearable && selected && (
                            <button
                                type="button"
                                data-reference-option
                                onClick={() => choose(null)}
                            >
                                <span>
                                    <X size={12} aria-hidden="true" /> Clear
                                    selection
                                </span>
                            </button>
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
                                <span className="reference-option-label">
                                    {option.label}
                                </span>
                                {option.detail && (
                                    <small>{option.detail}</small>
                                )}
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
