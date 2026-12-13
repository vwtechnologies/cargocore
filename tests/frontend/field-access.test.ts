import { expect, it } from "vitest";
import {
    hiddenKeys,
    withFieldRules,
    withoutLockedFields,
} from "../../resources/js/lib/fieldAccess";
import type { Session } from "../../resources/js/lib/types";

function session(fields?: Session["fields"]): Session {
    return {
        user: { id: 1, name: "Clerk", username: "clerk", role: "Clerk" },
        permissions: [],
        managed_forms: [],
        companies: [],
        portal_companies: [],
        fields,
        entities: {
            people: {
                label: "People",
                module: "people",
                prefix: null,
                parent: null,
                capabilities: {
                    view: true,
                    create: true,
                    update: true,
                    delete: false,
                },
                fields: {
                    name: { label: "Full name", required: true },
                    cnic: { label: "CNIC" },
                    ntn: { label: "NTN" },
                },
            },
        },
    };
}

it("removes hidden fields from form definitions and marks read-only ones", () => {
    const people = withFieldRules(
        session({ people: { cnic: "hidden", ntn: "read" } }),
    ).entities.people.fields;

    expect(Object.keys(people)).toEqual(["name", "ntn"]);
    expect(people.ntn.readonly).toBe(true);
    expect(people.name.readonly).toBeUndefined();
});

it("leaves the session untouched when the user has no field rules", () => {
    const plain = session({});
    expect(withFieldRules(plain)).toBe(plain);
});

it("hides the names shown for a hidden field, including the bank account derived columns", () => {
    expect([
        ...hiddenKeys({ godowns: { city_id: "hidden" } }, "godowns"),
    ]).toEqual(["city_id", "city_name"]);
    expect(
        hiddenKeys({ accounts: { bank_branch_id: "hidden" } }, "accounts"),
    ).toEqual(
        new Set([
            "bank_branch_id",
            "bank_branch_name",
            "branch_name",
            "branch_code",
            "bank_code",
        ]),
    );
    expect(hiddenKeys({ people: { ntn: "read" } }, "people").size).toBe(0);
});

it("leaves fields the user may not change out of a save", () => {
    expect(
        withoutLockedFields(
            { people: { cnic: "hidden", ntn: "read" } },
            "people",
            { name: "Nasir", cnic: "", ntn: "000123", version: 2 },
        ),
    ).toEqual({ name: "Nasir", version: 2 });
});
