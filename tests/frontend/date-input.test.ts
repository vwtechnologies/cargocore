import { describe, expect, it } from "vitest";
import {
    maskDateDigits,
    parseDisplayDate,
} from "../../resources/js/components/DateInput";

describe("date box", () => {
    it("puts the slashes in as the digits are typed", () => {
        expect(maskDateDigits("05")).toBe("05");
        expect(maskDateDigits("0512")).toBe("05/12");
        expect(maskDateDigits("05122026")).toBe("05/12/2026");
        expect(maskDateDigits("05/12/20269")).toBe("05/12/2026");
    });

    it("reads dd/mm/yyyy into a calendar date and refuses impossible ones", () => {
        expect(parseDisplayDate("05/12/2026")).toBe("2026-12-05");
        expect(parseDisplayDate("29/02/2028")).toBe("2028-02-29");
        expect(parseDisplayDate("29/02/2026")).toBe("");
        expect(parseDisplayDate("31/04/2026")).toBe("");
        expect(parseDisplayDate("05/12")).toBe("");
    });
});
