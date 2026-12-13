import type { CompaniesRecord } from "./contracts.generated";
export type RecordData = Pick<CompaniesRecord, "id" | "version" | "status"> & {
    code?: string;
    name?: string;
    [key: string]: unknown;
};
export type Field = {
    label: string;
    type?: string;
    required?: boolean;
    max?: number;
    min?: number;
    default?: unknown;
    entity?: string;
    depends?: string;
    options?: string[];
    virtual?: boolean;
    immutable?: boolean;
    /** Set from the user's field rules: shown, but the user may not change it. */
    readonly?: boolean;
};
export type EntityDefinition = {
    label: string;
    module: string;
    prefix: string | null;
    fields: Record<string, Field>;
    parent: { entity: string; key: string } | null;
    capabilities: Record<"view" | "create" | "update" | "delete", boolean> &
        Partial<
            Record<
                "authorize_self" | "input_authorized" | "authorize_others",
                boolean
            >
        >;
};
export type SessionCompany = {
    id: number;
    name: string;
    short_name: string;
    is_default: boolean;
};
export type Session = {
    user: {
        id: number;
        name: string;
        username: string;
        role: string;
    };
    permissions: string[];
    /** Forms whose access this user may manage for other users, from inside the form. */
    managed_forms: string[];
    companies: SessionCompany[];
    portal_companies: SessionCompany[];
    entities: Record<string, EntityDefinition>;
    /** Fields this user may only read, or may not see, per form. Fields not listed are editable. */
    fields?: Record<string, Record<string, "read" | "hidden">>;
    /** Saved appearance settings as CSS custom properties. */
    appearance?: Record<string, string>;
    /** Whether this user may authorize changes on any form. */
    /** Admin or Super Admin: the only users who see form access and authorization. */
    is_administrator?: boolean;
    can_authorize?: boolean;
    /** Changes waiting that this user may authorize. */
    pending_authorizations?: number;
    /** This user's own changes still waiting for authorization. */
    my_pending_changes?: number;
};
export type PendingChangeStatus =
    "pending" | "authorized" | "rejected" | "stale" | "withdrawn";
/** A save held until an authorizer approves it, with each field's value before and after. */
export type PendingChange = {
    id: number;
    module: string;
    modules: string[];
    action: string;
    entity: string | null;
    record_id: number | null;
    record_label: string | null;
    status: PendingChangeStatus;
    items: {
        action: string;
        entity: string;
        record_id: number | null;
        record_label: string | null;
        fields: {
            key: string;
            label: string;
            before: unknown;
            after: unknown;
        }[];
    }[];
    files: { name: string }[];
    inputter: { id: number; name: string } | null;
    authorizer: { id: number; name: string } | null;
    decision_note: string | null;
    created_at: string | null;
    decided_at: string | null;
    can_decide: boolean;
    can_withdraw: boolean;
};
export type PageResult<T = RecordData> = {
    data: T[];
    meta: {
        current_page: number;
        last_page: number;
        total: number;
        per_page?: number;
        from?: number;
        to?: number;
    };
};
export class ApiError extends Error {
    constructor(
        message: string,
        public status: number,
        public errors: Record<string, string[]> = {},
        public code?: string,
    ) {
        super(message);
    }
}
/**
 * The save was checked and held for an authorizer instead of applied. Nothing
 * changed yet. Thrown so callers don't treat the response as the saved record.
 */
export class PendingAuthorizationError extends ApiError {
    constructor(
        message: string,
        public pendingChange: PendingChange,
    ) {
        super(message, 202);
    }
}
export const isPendingAuthorization = (
    error: unknown,
): error is PendingAuthorizationError =>
    error instanceof PendingAuthorizationError;
/** The server refused access: the thing is hidden rather than shown as an error. */
export const isForbidden = (error: unknown): boolean =>
    error instanceof ApiError && error.status === 403;
