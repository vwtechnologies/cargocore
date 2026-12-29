import type { Session } from "./types";

export type FieldAccess = "edit" | "read" | "hidden";
export type FieldRules = Record<string, Record<string, "read" | "hidden">>;

/**
 * Applies the user's field rules to every form definition in the session:
 * hidden fields are removed, so generic forms, lists and tables never show them,
 * and read-only fields are marked so they render disabled and are left out of saves.
 */
export function withFieldRules(session: Session): Session {
    const rules = session.fields ?? {};
    if (Object.keys(rules).length === 0) return session;
    const entities = Object.fromEntries(
        Object.entries(session.entities).map(([entity, definition]) => {
            const entityRules = rules[entity];
            if (!entityRules) return [entity, definition];
            const fields = Object.fromEntries(
                Object.entries(definition.fields)
                    .filter(([key]) => entityRules[key] !== "hidden")
                    .map(([key, field]) => [
                        key,
                        entityRules[key] === "read"
                            ? { ...field, readonly: true }
                            : field,
                    ]),
            );
            return [entity, { ...definition, fields }];
        }),
    );
    return { ...session, entities };
}

/** What the user may do with one field of a form. */
export function fieldAccess(
    rules: FieldRules | undefined,
    entity: string,
    field: string,
): FieldAccess {
    return rules?.[entity]?.[field] ?? "edit";
}

/** Removes the fields the user may not change from a save, so the server keeps their stored values. */
export function withoutLockedFields<T extends Record<string, unknown>>(
    rules: FieldRules | undefined,
    entity: string,
    body: T,
): T {
    const entityRules = rules?.[entity];
    if (!entityRules) return body;
    return Object.fromEntries(
        Object.entries(body).filter(([key]) => !(key in entityRules)),
    ) as T;
}

/** Display keys that come from a field, matching the server's FieldAccess::DERIVED list. */
const DERIVED: Record<string, Record<string, string[]>> = {
    "bank-accounts": {
        bank_branch_id: ["branch_name", "branch_code", "bank_code"],
        company_address_id: ["company_address_title", "company_address"],
    },
    officers: { bank_branch_id: ["branch_name"] },
    "cash-entries": { cash_account_id: ["currency"] },
    "person-markas": { marka_id: ["marka_code", "marka_description"] },
};
const SAME_RULES_AS: Record<string, string> = { accounts: "bank-accounts" };

/** Every key of a record the user may not see: hidden fields plus the names shown for them. */
export function hiddenKeys(
    rules: FieldRules | undefined,
    entity: string,
): Set<string> {
    const keys = new Set<string>();
    const derived = DERIVED[SAME_RULES_AS[entity] ?? entity] ?? {};
    for (const [field, access] of Object.entries(rules?.[entity] ?? {})) {
        if (access !== "hidden") continue;
        keys.add(field);
        if (field.endsWith("_id")) keys.add(`${field.slice(0, -3)}_name`);
        for (const key of derived[field] ?? []) keys.add(key);
    }
    return keys;
}
