import { expect, it } from "vitest";
import {
    displayField,
    formatCnic,
    typeCnic,
} from "../../resources/js/lib/cnic";

function typed(value: string, caret = value.length): HTMLInputElement {
    const input = document.createElement("input");
    input.value = value;
    input.setSelectionRange(caret, caret);
    return input;
}

it("shows a saved CNIC with dashes and leaves anything else as it is", () => {
    expect(formatCnic("4210112345671")).toBe("42101-1234567-1");
    expect(formatCnic("42101-1234567-1")).toBe("42101-1234567-1");
    expect(formatCnic("[hidden]")).toBe("[hidden]");
    expect(formatCnic(null)).toBe("");
    expect(displayField("account_holder_cnic", "4210112345671")).toBe(
        "42101-1234567-1",
    );
    expect(displayField("iban", "4210112345671")).toBe("4210112345671");
});

it("adds the dashes while a CNIC is typed or pasted", () => {
    expect(typeCnic(typed("42101"))).toBe("42101");
    expect(typeCnic(typed("421011"))).toBe("42101-1");
    expect(typeCnic(typed("42101 1234567 1 99"))).toBe("42101-1234567-1");
    expect(typeCnic(typed("42101-"))).toBe("42101");
});

it("keeps the cursor after the same digit when a CNIC is corrected in the middle", () => {
    const input = typed("429101-1234567-1", 3);
    expect(typeCnic(input)).toBe("42910-1123456-7");
    expect(input.selectionStart).toBe(3);
    const later = typed("42101-91234567-1", 7);
    typeCnic(later);
    expect(later.selectionStart).toBe(7);
});
