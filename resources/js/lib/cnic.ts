import { display } from "./api";

/** A CNIC with its dashes, "12345-1234567-1". CNICs are saved as digits only; anything else is shown as it is. */
export function formatCnic(value: unknown): string {
    const text = String(value ?? "");
    const digits = text.replace(/[\s-]/g, "");
    return /^\d{13}$/.test(digits) ? withDashes(digits) : text;
}

function withDashes(digits: string): string {
    return [digits.slice(0, 5), digits.slice(5, 12), digits.slice(12, 13)]
        .filter(Boolean)
        .join("-");
}

/** Whether a field holds a CNIC, such as "cnic" or "account_holder_cnic". */
export const isCnicField = (key: string) => key.endsWith("cnic");

/** Shows a field's value for reading, with the dashes when it is a CNIC. */
export function displayField(key: string, value: unknown): string {
    return display(isCnicField(key) ? formatCnic(value) : value);
}

/** Puts the dashes into a CNIC while it is typed, keeping the cursor after the same digit. Returns the new text. */
export function typeCnic(input: HTMLInputElement): string {
    const caret = input.selectionStart ?? input.value.length;
    const digitsBefore = input.value.slice(0, caret).replace(/\D/g, "").length;
    const atEnd = caret === input.value.length;
    const text = withDashes(input.value.replace(/\D/g, "").slice(0, 13));
    if (input.value !== text) {
        input.value = text;
        const position = atEnd
            ? text.length
            : digitsBefore +
              (digitsBefore > 5 ? 1 : 0) +
              (digitsBefore > 12 ? 1 : 0);
        input.setSelectionRange(position, position);
    }
    return text;
}
