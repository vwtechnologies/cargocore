import type { ReactNode } from "react";
import { useSession } from "../lib/session";
import { fieldAccess, type FieldAccess } from "../lib/fieldAccess";

/** The current user's access to each field of one form. */
export function useFieldAccess(entity: string) {
    const { session } = useSession();
    const access = (field: string): FieldAccess =>
        fieldAccess(session.fields, entity, field);
    return {
        access,
        isHidden: (field: string) => access(field) === "hidden",
        isReadOnly: (field: string) => access(field) === "read",
        rules: session.fields,
    };
}

/**
 * Wraps a field on a custom form: hidden fields are not rendered,
 * read-only fields are shown with their inputs disabled.
 */
export function FieldGate({
    entity,
    field,
    children,
}: {
    entity: string;
    field: string;
    children: ReactNode;
}) {
    const { access } = useFieldAccess(entity);
    const rule = access(field);
    if (rule === "hidden") return null;
    if (rule === "read")
        return (
            <fieldset disabled className="field-gate" title="Read-only for you">
                {children}
            </fieldset>
        );
    return <>{children}</>;
}
