import { FieldGate } from "./FieldGate";
import { skipOnEnter } from "../lib/enter-key";
import type { DetailColumn } from "./EditableDetailTable";
import type { RecordData } from "../lib/types";

/** A display sequence typed in a form: empty means "put it last" for a new record and "keep it" for a saved one. */
export type SequenceInput = number | "";

/** The record's display sequence as a form value. */
export function sequenceOf(record?: RecordData): SequenceInput {
    const sequence = Number(record?.display_sequence ?? 0);
    return sequence > 0 ? sequence : "";
}

/** The display sequence to send: null lets the server put a new record last and keep a saved one where it is. */
export function sequencePayload(value: SequenceInput): number | null {
    return value === "" ? null : value;
}

/** Reads a typed display sequence, keeping only whole numbers. */
function parseSequence(text: string): SequenceInput {
    if (text.trim() === "") return "";
    const value = Number(text);
    return Number.isFinite(value) ? Math.trunc(value) : "";
}

/** The list column showing each record's position. */
export const sequenceColumn = { key: "display_sequence", label: "#" };

/** The list column for MasterDetailShell tables, rendered as a plain number. */
export function sequenceCell(item: RecordData): string {
    const sequence = Number(item.display_sequence ?? 0);
    return sequence > 0 ? String(sequence) : "—";
}

/**
 * The Display Sequence box on a record form. Users choose where the record shows in its list; ids never change.
 * Taking a number that is already used puts this record there and moves the later records down by one.
 */
export function DisplaySequenceField({
    entity,
    id,
    value,
    onChange,
    readOnly,
    errors,
    className = "company-field",
}: {
    entity: string;
    id: string;
    value: SequenceInput;
    onChange: (value: SequenceInput) => void;
    readOnly: boolean;
    errors?: string[];
    className?: string;
}) {
    const hintId = `${id}-hint`;
    return (
        <FieldGate entity={entity} field="display_sequence">
            <div className={className}>
                <label htmlFor={id}>Display Sequence</label>
                <input
                    {...skipOnEnter}
                    id={id}
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    placeholder={readOnly ? undefined : "Last"}
                    readOnly={readOnly}
                    value={value}
                    onChange={(event) =>
                        onChange(parseSequence(event.target.value))
                    }
                    aria-invalid={!!errors?.length}
                    aria-describedby={readOnly ? undefined : hintId}
                />
                {!readOnly && (
                    <small id={hintId} className="field-hint">
                        Its position in the list. Leave empty to add it at the
                        end; a number already in use moves the later entries
                        down by one.
                    </small>
                )}
                {!!errors?.length && (
                    <span className="field-error" role="alert">
                        {errors.join(" ")}
                    </span>
                )}
            </div>
        </FieldGate>
    );
}

/** A # column for inline-edited detail tables whose values carry a display sequence. */
export function sequenceDetailColumn<
    T extends { display_sequence: SequenceInput },
>(): DetailColumn<T> {
    return {
        key: "display_sequence" as keyof T & string,
        label: "#",
        width: "90px",
        render: (record) => sequenceCell(record),
        editor: (value, change) => (
            <input
                aria-label="Display Sequence"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                placeholder="Last"
                value={value.display_sequence}
                onChange={(event) =>
                    change(
                        "display_sequence" as keyof T,
                        parseSequence(event.target.value),
                    )
                }
            />
        ),
    };
}
