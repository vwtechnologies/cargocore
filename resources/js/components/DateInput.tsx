import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "./icons";

type DateInputProps = {
    id?: string;
    name?: string;
    /** The date as "YYYY-MM-DD", or empty. */
    value: string | null | undefined;
    /** Receives "YYYY-MM-DD" once a full valid date is entered, or "" while it is empty or incomplete. */
    onChange: (value: string) => void;
    onBlur?: () => void;
    min?: string;
    max?: string;
    disabled?: boolean;
    readOnly?: boolean;
    required?: boolean;
    className?: string;
    "aria-label"?: string;
    "aria-describedby"?: string;
};

/** "2026-12-05" → "05/12/2026"; anything else → "". */
function toDisplay(value: string | null | undefined): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
    return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

/** "05/12/2026" → "2026-12-05" when it is a real calendar date; otherwise "". */
export function parseDisplayDate(text: string): string {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
    if (!match) {
        return "";
    }
    const [, day, month, year] = match;
    const date = new Date(
        Date.UTC(Number(year), Number(month) - 1, Number(day)),
    );
    if (
        date.getUTCFullYear() !== Number(year) ||
        date.getUTCMonth() !== Number(month) - 1 ||
        date.getUTCDate() !== Number(day)
    ) {
        return "";
    }
    return `${year}-${month}-${day}`;
}

/** Puts the slashes in as digits are typed: "0512" → "05/12", "05122026" → "05/12/2026". */
export function maskDateDigits(text: string): string {
    const digits = text.replace(/\D/g, "").slice(0, 8);
    return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
        .filter(Boolean)
        .join("/");
}

/** A date box that reads and types as dd/mm/yyyy, with a calendar button, while the value stays "YYYY-MM-DD". */
export function DateInput({
    id,
    name,
    value,
    onChange,
    onBlur,
    min,
    max,
    disabled,
    readOnly,
    required,
    className,
    "aria-label": ariaLabel,
    "aria-describedby": ariaDescribedBy,
}: DateInputProps) {
    const [text, setText] = useState(() => toDisplay(value));
    const textRef = useRef<HTMLInputElement>(null);
    const pickerRef = useRef<HTMLInputElement>(null);
    const iso = value ? String(value).slice(0, 10) : "";

    useEffect(() => {
        setText((current) =>
            parseDisplayDate(current) === iso ? current : toDisplay(iso),
        );
    }, [iso]);

    const parsed = parseDisplayDate(text);
    const problem =
        text === ""
            ? ""
            : !parsed
              ? "Enter the date as dd/mm/yyyy."
              : min && parsed < min
                ? `Enter a date on or after ${toDisplay(min)}.`
                : max && parsed > max
                  ? `Enter a date on or before ${toDisplay(max)}.`
                  : "";

    useEffect(() => {
        textRef.current?.setCustomValidity(problem);
    }, [problem]);

    const openPicker = () => {
        const picker = pickerRef.current;
        if (!picker) {
            return;
        }
        try {
            picker.showPicker();
        } catch {
            picker.focus();
            picker.click();
        }
    };

    return (
        <span
            className={`date-input${className ? ` ${className}` : ""}`}
            data-disabled={disabled || readOnly ? "" : undefined}
        >
            <input
                ref={textRef}
                id={id}
                name={name}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="dd/mm/yyyy"
                maxLength={10}
                value={text}
                disabled={disabled}
                readOnly={readOnly}
                required={required}
                aria-label={ariaLabel}
                aria-describedby={ariaDescribedBy}
                aria-invalid={problem ? true : undefined}
                title={problem || undefined}
                onChange={(event) => {
                    const typed = event.target.value;
                    const next =
                        typed.length < text.length
                            ? typed
                            : maskDateDigits(typed);
                    setText(next);
                    const nextIso = parseDisplayDate(next);
                    if (nextIso !== iso) {
                        onChange(nextIso);
                    }
                }}
                onBlur={onBlur}
            />
            <button
                type="button"
                className="date-input-button"
                aria-label={`Choose ${ariaLabel ?? "date"} from calendar`}
                title="Choose from calendar"
                disabled={disabled || readOnly}
                tabIndex={-1}
                onClick={openPicker}
            >
                <CalendarDays size={14} />
            </button>
            <input
                ref={pickerRef}
                className="date-input-picker"
                type="date"
                tabIndex={-1}
                aria-hidden="true"
                value={iso}
                min={min}
                max={max}
                disabled={disabled || readOnly}
                onChange={(event) => {
                    setText(toDisplay(event.target.value));
                    onChange(event.target.value);
                    textRef.current?.focus();
                }}
            />
        </span>
    );
}
