import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditableDetailTable } from "../../resources/js/components/EditableDetailTable";
import { DirtyProvider } from "../../resources/js/lib/dirty";
import {
    nextFieldOnEnter,
    skipOnEnter,
} from "../../resources/js/lib/enter-key";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

it("passes over the display sequence on Enter but still leaves it when it is the current field", () => {
    render(
        <>
            <input aria-label="Name" />
            <input aria-label="Sequence" {...skipOnEnter} />
            <input aria-label="Status" />
        </>,
    );
    const fields = screen.getAllByRole("textbox");
    expect(nextFieldOnEnter(fields, fields[0])).toBe(fields[2]);
    expect(nextFieldOnEnter(fields, fields[1])).toBe(fields[2]);
    expect(nextFieldOnEnter(fields, fields[2])).toBeUndefined();
});

it("starts a new row on its first real field, not on the display sequence", async () => {
    vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    const editor =
        (label: string, key: "display_sequence" | "name") =>
        (value: { display_sequence: string; name: string }) => (
            <input aria-label={label} value={value[key]} readOnly />
        );
    render(
        <QueryClientProvider client={new QueryClient()}>
            <DirtyProvider>
                <EditableDetailTable
                    title="Cities"
                    singular="City"
                    rows={[]}
                    columns={[
                        {
                            key: "display_sequence",
                            label: "#",
                            render: (_record, value) => value.display_sequence,
                            editor: editor("Sequence", "display_sequence"),
                        },
                        {
                            key: "name",
                            label: "NAME",
                            render: (_record, value) => value.name,
                            editor: editor("City name", "name"),
                        },
                    ]}
                    values={() => ({ display_sequence: "1", name: "" })}
                    onSelect={vi.fn()}
                    onSave={vi.fn()}
                    onReload={vi.fn()}
                    canCreate
                    canUpdate
                    canDelete
                />
            </DirtyProvider>
        </QueryClientProvider>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /new|add/i })[0]);
    await waitFor(() =>
        expect(screen.getByLabelText("City name")).toHaveFocus(),
    );
});
