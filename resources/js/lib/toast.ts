import { toast as sonner } from "sonner";

/** Messages of saves held for authorization: shown once as a notice, never as an error. */
const heldMessages = new Set<string>();

export function rememberHeldMessage(message: string) {
    heldMessages.add(message);
}

type Toast = typeof sonner;

/**
 * Sonner's toast, except an error toast repeating a "sent for authorization"
 * message is skipped: forms report every failed save as an error, and a held
 * save throws so it isn't mistaken for the saved record.
 */
export const toast: Toast = Object.assign(
    ((...args: Parameters<Toast>) => sonner(...args)) as Toast,
    sonner,
    {
        error: ((message, data) =>
            typeof message === "string" && heldMessages.has(message)
                ? ""
                : sonner.error(message, data)) as Toast["error"],
    },
);
