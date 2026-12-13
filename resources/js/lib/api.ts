import { rememberHeldMessage, toast } from "./toast";
import { ApiError, PendingAuthorizationError } from "./types";
import { notifyRecordsChanged } from "./live-data";
import { trackWrite } from "./saving";
let csrfToken: string | undefined;

export async function csrf() {
    const response = await fetch("/csrf-token", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || typeof body?.token !== "string" || !body.token) {
        throw new ApiError(
            body?.message ||
                "Could not refresh your session. Please reload and try again.",
            response.status,
            body?.errors,
            body?.code,
        );
    }
    csrfToken = body.token;
}
const writeMethods = ["POST", "PUT", "PATCH", "DELETE"];

/**
 * Sends a request to the backend. Writes are tracked so the page locks while
 * they run, and an identical write already in flight is reused, not resent.
 */
export function api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const method = (options.method ?? "GET").toUpperCase();
    if (!writeMethods.includes(method)) {
        return request<T>(path, options);
    }
    const key =
        options.body === undefined || typeof options.body === "string"
            ? `${method} ${path} ${options.body ?? ""}`
            : null;
    return trackWrite(key, () => request<T>(path, options));
}

async function request<T>(path: string, options: RequestInit): Promise<T> {
    const send = () => {
        const token = document.cookie
            .split("; ")
            .find((cookie) => cookie.startsWith("XSRF-TOKEN="))
            ?.slice(11);
        const headers = new Headers({
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
            ...(options.body instanceof FormData
                ? {}
                : { "Content-Type": "application/json" }),
        });
        new Headers(options.headers).forEach((value, name) =>
            headers.set(name, value),
        );
        if (csrfToken) {
            headers.set("X-CSRF-TOKEN", csrfToken);
            headers.delete("X-XSRF-TOKEN");
        } else if (token) {
            headers.set("X-XSRF-TOKEN", decodeURIComponent(token));
        }
        return fetch(path, { ...options, credentials: "same-origin", headers });
    };
    let response = await send();
    if (
        response.status === 419 &&
        writeMethods.includes((options.method ?? "GET").toUpperCase())
    ) {
        await csrf();
        response = await send();
    }
    const body =
        response.status === 204
            ? null
            : await response.json().catch(() => null);
    if (!response.ok) {
        if (
            response.status === 401 &&
            !path.includes("login") &&
            !path.includes("/session")
        )
            window.dispatchEvent(new Event("session-expired"));
        if (response.status === 403 && path.startsWith("/api/v1/"))
            window.dispatchEvent(
                new CustomEvent("permissions-changed", {
                    detail: {
                        write: writeMethods.includes(
                            (options.method ?? "GET").toUpperCase(),
                        ),
                    },
                }),
            );
        if (
            response.status === 409 &&
            path.startsWith("/api/v1/pending-changes")
        )
            window.dispatchEvent(new Event("authorizations-changed"));
        throw new ApiError(
            body?.message || `Request failed (${response.status})`,
            response.status,
            body?.errors,
            body?.code,
        );
    }
    if (response.status === 202 && body?.pending_change) {
        const message: string =
            body.message ||
            "Sent for authorization. It takes effect once an authorizer approves it.";
        rememberHeldMessage(message);
        toast.info(message, { id: `pending-change-${body.pending_change.id}` });
        window.dispatchEvent(new Event("authorizations-changed"));
        window.dispatchEvent(new Event("change-held"));
        throw new PendingAuthorizationError(message, body.pending_change);
    }
    if (
        path.startsWith("/api/v1/") &&
        writeMethods.includes((options.method ?? "GET").toUpperCase())
    ) {
        notifyRecordsChanged();
        if (path.startsWith("/api/v1/pending-changes"))
            window.dispatchEvent(new Event("authorizations-changed"));
    }
    return body as T;
}
export function managementApi<T>(path: string): Promise<T> {
    return api<T>(`${path}${path.includes("?") ? "&" : "?"}context=management`);
}
export const endpoint = (
    entity: string,
    parent?: { entity: string; id: number },
) => `/api/v1/${parent ? `${parent.entity}/${parent.id}/` : ""}${entity}`;
export function params(values: Record<string, unknown>) {
    const p = new URLSearchParams();
    Object.entries(values).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
    });
    return p.toString();
}
export function display(value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "boolean") return value ? "Yes" : "No";
    return String(value);
}
export function money(value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
    if (!match) return String(value);
    const integer = new Intl.NumberFormat("en-PK", {
        maximumFractionDigits: 0,
    }).format(BigInt(match[2]));
    return `PKR ${match[1]}${integer}.${(match[3] ?? "").padEnd(2, "0")}`;
}
/** A date and time such as "30 Nov 2026, 1:58 PM": 12-hour clock, Pakistan time. */
export const dateTime = (value: unknown) =>
    new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Karachi",
    })
        .format(value instanceof Date ? value : new Date(String(value)))
        .replace(/\b(am|pm)\b/i, (meridiem) => meridiem.toUpperCase());
