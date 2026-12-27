import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { api, dateTime, formatDate, money, params } from "../lib/api";
import { ApiError, type PageResult } from "../lib/types";
import { ErrorState, Modal, Spinner } from "./ui";
import { ReferenceSelect } from "./ReferenceSelect";
import { OptionSelect } from "./OptionSelect";
import { Check, Plus } from "./icons";
import { DateInput } from "./DateInput";

type StockNames = {
    company_id: number;
    company_name: string | null;
    parent_company_name: string | null;
    item_id: number;
    item_name: string | null;
    item_code: string | null;
    sub_item_id: number | null;
    sub_item_name: string | null;
};

type Balance = StockNames & {
    quantity: string;
    last_movement: string | null;
    average_cost: string | null;
    value: string | null;
};

type Movement = StockNames & {
    id: number;
    movement_date: string;
    direction: "in" | "out";
    quantity: string;
    unit_cost: string | null;
    notes: string | null;
    entered_by: string | null;
    entered_at: string | null;
};

type Stock = { balances: Balance[]; movements: Movement[]; can_move: boolean };

type Direction = "in" | "out";

function shortDate(value: string): string {
    return formatDate(value);
}

function today(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}

/** "12.500" → "12.5"; whole numbers lose their decimals. */
function quantity(value: string): string {
    return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

/** A sub-company shows under its parent: "Parent · Sub-company". */
function owner(row: StockNames): string {
    return [row.parent_company_name, row.company_name]
        .filter(Boolean)
        .join(" · ");
}

/**
 * The value of each company's stock with a rate, in cents summed so totals never pick up rounding errors, as
 * [company, "1234.50"] pairs.
 */
function companyStockValues(balances: Balance[]): [string, string][] {
    const totals = new Map<string, bigint>();
    for (const row of balances) {
        if (row.value === null) continue;
        const [whole, fraction = ""] = row.value.replace("-", "").split(".");
        const cents =
            BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
        const name = owner(row);
        totals.set(
            name,
            (totals.get(name) ?? 0n) +
                (row.value.startsWith("-") ? -cents : cents),
        );
    }
    return [...totals].map(([name, cents]) => {
        const negative = cents < 0n;
        const size = negative ? -cents : cents;
        return [
            name,
            `${negative ? "-" : ""}${size / 100n}.${String(size % 100n).padStart(2, "0")}`,
        ];
    });
}

function goods(row: StockNames): string {
    return [row.item_name, row.sub_item_name].filter(Boolean).join(" · ");
}

/**
 * The stock kept in one godown: what each company (a sub-company is a company too) holds of each item, and the
 * latest movements. Stocking in links the company to the godown; the link is removed once its stock runs out, and
 * the movement history stays.
 */
export function GodownStock({ godownId }: { godownId: number }) {
    const [moving, setMoving] = useState<{
        direction: Direction;
        from?: Balance;
    } | null>(null);
    const stock = useQuery({
        queryKey: ["godown-stock", godownId],
        queryFn: () =>
            api<{ data: Stock }>(`/api/v1/godowns/${godownId}/stock`),
    });
    const data = stock.data?.data;
    const companyValues = companyStockValues(data?.balances ?? []);

    return (
        <section className="company-card godown-stock-card" aria-label="Stock">
            <div className="company-card-header">
                <div className="company-card-header-left">
                    <h2 className="company-card-title">Stock</h2>
                    <span className="company-sub-count-badge">
                        {data?.balances.length ?? 0}
                    </span>
                </div>
                {data?.can_move && (
                    <div className="company-card-actions">
                        <button
                            type="button"
                            className="btn secondary small"
                            disabled={data.balances.length === 0}
                            onClick={() => setMoving({ direction: "out" })}
                        >
                            Stock Out
                        </button>
                        <button
                            type="button"
                            className="btn primary small"
                            onClick={() => setMoving({ direction: "in" })}
                        >
                            <Plus size={14} aria-hidden="true" /> Stock In
                        </button>
                    </div>
                )}
            </div>
            <div className="company-card-body">
                {stock.error ? (
                    <ErrorState
                        error={stock.error}
                        retry={() => void stock.refetch()}
                    />
                ) : !data ? (
                    <p className="muted godown-stock-empty">Loading stock…</p>
                ) : (
                    <>
                        {data.balances.length === 0 ? (
                            <p className="muted godown-stock-empty">
                                No stock is held in this godown.
                            </p>
                        ) : (
                            <div className="table-scroll godown-stock-table">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Company</th>
                                            <th>Item · Sub-Item</th>
                                            <th className="numeric">Held</th>
                                            <th className="numeric">
                                                Avg Rate
                                            </th>
                                            <th className="numeric">Value</th>
                                            <th>Last Movement</th>
                                            {data.can_move && (
                                                <th aria-label="Actions" />
                                            )}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.balances.map((row) => (
                                            <tr
                                                key={`${row.company_id}-${row.item_id}-${row.sub_item_id}`}
                                            >
                                                <td>{owner(row)}</td>
                                                <td>{goods(row)}</td>
                                                <td className="numeric">
                                                    {quantity(row.quantity)}
                                                </td>
                                                <td className="numeric">
                                                    {money(row.average_cost)}
                                                </td>
                                                <td className="numeric">
                                                    {money(row.value)}
                                                </td>
                                                <td>
                                                    {row.last_movement
                                                        ? shortDate(
                                                              row.last_movement,
                                                          )
                                                        : "—"}
                                                </td>
                                                {data.can_move && (
                                                    <td className="numeric">
                                                        <button
                                                            type="button"
                                                            className="link-button"
                                                            onClick={() =>
                                                                setMoving({
                                                                    direction:
                                                                        "out",
                                                                    from: row,
                                                                })
                                                            }
                                                        >
                                                            Stock out
                                                        </button>
                                                    </td>
                                                )}
                                            </tr>
                                        ))}
                                    </tbody>
                                    {companyValues.length > 0 && (
                                        <tfoot>
                                            {companyValues.map(
                                                ([name, value]) => (
                                                    <tr
                                                        key={name}
                                                        className="godown-stock-value-row"
                                                    >
                                                        <th
                                                            scope="row"
                                                            colSpan={4}
                                                        >
                                                            {name} · stock value
                                                        </th>
                                                        <td className="numeric">
                                                            {money(value)}
                                                        </td>
                                                        <td
                                                            colSpan={
                                                                data.can_move
                                                                    ? 2
                                                                    : 1
                                                            }
                                                        />
                                                    </tr>
                                                ),
                                            )}
                                        </tfoot>
                                    )}
                                </table>
                            </div>
                        )}
                        <h3 className="godown-stock-subtitle">
                            Recent Movements
                        </h3>
                        {data.movements.length === 0 ? (
                            <p className="muted godown-stock-empty">
                                No stock has moved through this godown yet.
                            </p>
                        ) : (
                            <div className="table-scroll godown-stock-table">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Date</th>
                                            <th>Movement</th>
                                            <th>Company</th>
                                            <th>Item · Sub-Item</th>
                                            <th className="numeric">
                                                Quantity
                                            </th>
                                            <th className="numeric">Rate</th>
                                            <th>Notes</th>
                                            <th>Entered</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.movements.map((row) => (
                                            <tr key={row.id}>
                                                <td>
                                                    {shortDate(
                                                        row.movement_date,
                                                    )}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`category-badge godown-stock-${row.direction}`}
                                                    >
                                                        {row.direction === "in"
                                                            ? "Stock in"
                                                            : "Stock out"}
                                                    </span>
                                                </td>
                                                <td>{owner(row)}</td>
                                                <td>{goods(row)}</td>
                                                <td className="numeric">
                                                    {row.direction === "out"
                                                        ? "−"
                                                        : ""}
                                                    {quantity(row.quantity)}
                                                </td>
                                                <td className="numeric">
                                                    {money(row.unit_cost)}
                                                </td>
                                                <td>{row.notes || "—"}</td>
                                                <td>
                                                    {row.entered_by ?? "—"}
                                                    {row.entered_at && (
                                                        <small className="muted godown-stock-when">
                                                            {dateTime(
                                                                row.entered_at,
                                                            )}
                                                        </small>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </>
                )}
            </div>
            {moving && data && (
                <StockMovementForm
                    godownId={godownId}
                    direction={moving.direction}
                    from={moving.from}
                    balances={data.balances}
                    onClose={() => setMoving(null)}
                />
            )}
        </section>
    );
}

/** Stock in for any active company and item; stock out only from what a company already holds here. */
function StockMovementForm({
    godownId,
    direction,
    from,
    balances,
    onClose,
}: {
    godownId: number;
    direction: Direction;
    from?: Balance;
    balances: Balance[];
    onClose: () => void;
}) {
    const cache = useQueryClient();
    const stockIn = direction === "in";
    const [date, setDate] = useState(today);
    const [companyId, setCompanyId] = useState<number | null>(
        from?.company_id ?? null,
    );
    const [itemId, setItemId] = useState<number | null>(from?.item_id ?? null);
    const [subItemId, setSubItemId] = useState<number | null>(
        from?.sub_item_id ?? null,
    );
    const [heldIndex, setHeldIndex] = useState<number | null>(
        from ? balances.indexOf(from) : null,
    );
    const [amount, setAmount] = useState("");
    const [rate, setRate] = useState("");
    const [notes, setNotes] = useState("");
    const [errors, setErrors] = useState<Record<string, string[]>>({});

    const subItems = useQuery({
        queryKey: ["godown-sub-items", itemId],
        queryFn: () =>
            api<PageResult>(
                `/api/v1/items/${itemId}/sub-items?${params({ status: 1, context: "lookup", per_page: 100 })}`,
            ),
        enabled: stockIn && itemId !== null,
    });
    const held = heldIndex === null ? null : balances[heldIndex];

    function chooseHeld(index: number | null) {
        setHeldIndex(index);
        const row = index === null ? null : balances[index];
        setCompanyId(row?.company_id ?? null);
        setItemId(row?.item_id ?? null);
        setSubItemId(row?.sub_item_id ?? null);
    }

    const problem =
        companyId === null
            ? stockIn
                ? "Select the company."
                : "Select the stock to take out."
            : itemId === null
              ? "Select the item."
              : !(Number(amount) > 0)
                ? "Enter the quantity."
                : !date
                  ? "Enter the date."
                  : null;

    const save = useMutation({
        mutationFn: () =>
            api(`/api/v1/godowns/${godownId}/stock-movements`, {
                method: "POST",
                body: JSON.stringify({
                    movement_date: date,
                    direction,
                    company_id: companyId,
                    item_id: itemId,
                    sub_item_id: subItemId,
                    quantity: amount.trim(),
                    unit_cost: stockIn && rate.trim() ? rate.trim() : null,
                    notes: notes.trim() || null,
                }),
            }),
        onSuccess: () => {
            toast.success(stockIn ? "Stock added" : "Stock taken out");
            void cache.invalidateQueries({
                queryKey: ["godown-stock", godownId],
            });
            void cache.invalidateQueries({ queryKey: ["godown-record"] });
            void cache.invalidateQueries({ queryKey: ["godown-master"] });
            onClose();
        },
        onError: (error) =>
            setErrors(
                error instanceof ApiError && Object.keys(error.errors).length
                    ? error.errors
                    : { form: [error.message] },
            ),
    });

    const fieldError = (key: string) =>
        errors[key] ? (
            <span className="field-error" role="alert">
                {errors[key].join(" ")}
            </span>
        ) : null;

    return (
        <Modal
            open
            onClose={() => !save.isPending && onClose()}
            title={stockIn ? "Stock In" : "Stock Out"}
            description={
                stockIn
                    ? "Goods received into this godown. The company is linked to the godown."
                    : "Goods taken out of this godown. Once a company's stock here runs out, its link to the godown is removed."
            }
        >
            <form
                className="ledger-entry godown-stock-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (problem || save.isPending) return;
                    setErrors({});
                    save.mutate();
                }}
            >
                <div className="form-grid">
                    {stockIn ? (
                        <>
                            <div className="field">
                                <label htmlFor="stock-company">
                                    Company <span className="required">*</span>
                                </label>
                                <ReferenceSelect
                                    id="stock-company"
                                    label="Company"
                                    entity="companies"
                                    value={companyId}
                                    onChange={(next) => {
                                        setCompanyId(
                                            next ? Number(next) : null,
                                        );
                                    }}
                                />
                                {fieldError("company_id")}
                            </div>
                            <div className="field">
                                <label htmlFor="stock-item">
                                    Item <span className="required">*</span>
                                </label>
                                <ReferenceSelect
                                    id="stock-item"
                                    label="Item"
                                    entity="items"
                                    value={itemId}
                                    onChange={(next) => {
                                        setItemId(next ? Number(next) : null);
                                        setSubItemId(null);
                                    }}
                                />
                                {fieldError("item_id")}
                            </div>
                            <div className="field">
                                <label htmlFor="stock-sub-item">Sub-Item</label>
                                <OptionSelect
                                    id="stock-sub-item"
                                    label="Sub-item"
                                    placeholder={
                                        itemId === null
                                            ? "Select the item first"
                                            : subItems.isPending
                                              ? "Loading…"
                                              : subItems.data?.data.length
                                                ? "Optional"
                                                : "No active sub-item"
                                    }
                                    searchPlaceholder="Search sub-items…"
                                    disabled={
                                        itemId === null ||
                                        !subItems.data?.data.length
                                    }
                                    clearable
                                    value={subItemId}
                                    options={(subItems.data?.data ?? []).map(
                                        (row) => ({
                                            value: Number(row.id),
                                            label: String(row.name ?? "—"),
                                        }),
                                    )}
                                    onChange={setSubItemId}
                                />
                                {fieldError("sub_item_id")}
                            </div>
                        </>
                    ) : (
                        <div className="field span-two">
                            <label htmlFor="stock-held">
                                Stock <span className="required">*</span>
                            </label>
                            <OptionSelect
                                id="stock-held"
                                label="Stock held"
                                placeholder="Select the stock to take out"
                                searchPlaceholder="Search companies and items…"
                                value={heldIndex}
                                options={balances.map((row, index) => ({
                                    value: index,
                                    label: `${owner(row)} — ${goods(row)}`,
                                    detail: `${quantity(row.quantity)} held`,
                                }))}
                                onChange={chooseHeld}
                            />
                            {fieldError("company_id")}
                            {fieldError("item_id")}
                        </div>
                    )}
                    <div className="field">
                        <label htmlFor="stock-quantity">
                            Quantity <span className="required">*</span>
                        </label>
                        <input
                            id="stock-quantity"
                            type="text"
                            inputMode="decimal"
                            placeholder={
                                held ? `Up to ${quantity(held.quantity)}` : "0"
                            }
                            value={amount}
                            onChange={(event) =>
                                setAmount(
                                    event.target.value.replace(/[^\d.]/g, ""),
                                )
                            }
                        />
                        {fieldError("quantity")}
                    </div>
                    {stockIn && (
                        <div className="field">
                            <label htmlFor="stock-rate">Rate per unit</label>
                            <input
                                id="stock-rate"
                                type="text"
                                inputMode="decimal"
                                placeholder="Optional, e.g. 70"
                                value={rate}
                                onChange={(event) =>
                                    setRate(
                                        event.target.value.replace(
                                            /[^\d.]/g,
                                            "",
                                        ),
                                    )
                                }
                            />
                            {fieldError("unit_cost")}
                        </div>
                    )}
                    <div className="field">
                        <label htmlFor="stock-date">
                            Date <span className="required">*</span>
                        </label>
                        <DateInput
                            id="stock-date"
                            value={date}
                            onChange={(value) => setDate(value)}
                        />
                        {fieldError("movement_date")}
                    </div>
                    <div className="field span-two">
                        <label htmlFor="stock-notes">Notes</label>
                        <input
                            id="stock-notes"
                            type="text"
                            maxLength={1000}
                            placeholder="Optional, such as the vehicle or bilty number"
                            value={notes}
                            onChange={(event) => setNotes(event.target.value)}
                        />
                        {fieldError("notes")}
                    </div>
                </div>
                {errors.form && (
                    <p className="statement-problems" role="alert">
                        {errors.form.join(" ")}
                    </p>
                )}
                <div className="modal-actions ledger-entry-actions">
                    <span className="muted">{problem}</span>
                    <button
                        type="button"
                        className="btn secondary"
                        disabled={save.isPending}
                        onClick={onClose}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="btn primary"
                        disabled={!!problem || save.isPending}
                    >
                        {save.isPending ? (
                            <Spinner />
                        ) : (
                            <Check size={14} aria-hidden="true" />
                        )}
                        {stockIn ? "Add Stock" : "Take Out"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
