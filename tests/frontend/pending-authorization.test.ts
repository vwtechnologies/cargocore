import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sonner = vi.hoisted(() => {
    const toast = Object.assign(vi.fn(), {
        info: vi.fn(),
        error: vi.fn(),
        success: vi.fn(),
    });
    return { toast };
});
vi.mock("sonner", () => sonner);

describe("saves held for authorization", () => {
    beforeEach(() => {
        vi.resetModules();
        sonner.toast.info.mockClear();
        sonner.toast.error.mockClear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("turns a 202 into a held-save error, shows it once as a notice and refreshes the counts", async () => {
        const message =
            "Sent for authorization. It takes effect once an authorizer approves it.";
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValue(
                    Response.json(
                        {
                            message,
                            pending_change: { id: 7, status: "pending" },
                        },
                        { status: 202 },
                    ),
                ),
        );
        const counts = vi.fn();
        window.addEventListener("authorizations-changed", counts);
        const { api } = await import("../../resources/js/lib/api");
        const { isPendingAuthorization } =
            await import("../../resources/js/lib/types");
        const { toast } = await import("../../resources/js/lib/toast");

        const error = await api("/api/v1/items", {
            method: "POST",
            body: "{}",
        }).catch((caught: unknown) => caught);

        expect(isPendingAuthorization(error)).toBe(true);
        expect(
            (error as { pendingChange: { id: number } }).pendingChange.id,
        ).toBe(7);
        expect(sonner.toast.info).toHaveBeenCalledWith(message, {
            id: "pending-change-7",
        });
        expect(counts).toHaveBeenCalledTimes(1);

        toast.error((error as Error).message);
        toast.error("Something else went wrong");
        expect(sonner.toast.error).toHaveBeenCalledTimes(1);
        expect(sonner.toast.error).toHaveBeenCalledWith(
            "Something else went wrong",
            undefined,
        );
        window.removeEventListener("authorizations-changed", counts);
    });
});
