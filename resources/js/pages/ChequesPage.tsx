import { useEffect, useState } from "react";
import {
    useLocation,
    useNavigate,
    useParams,
    useSearchParams,
} from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { MasterDetailShell } from "../components/MasterDetailShell";
import { RecordForm } from "../components/RecordForm";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { ErrorState, Loading, Modal, useDebounced } from "../components/ui";
import { Check, Pencil, Trash2, Wallet } from "../components/icons";
import { api, display, managementApi, money, params } from "../lib/api";
import { useDirty } from "../lib/dirty";
import { useSession } from "../lib/session";
import {
    ApiError,
    isPendingAuthorization,
    type PageResult,
    type RecordData,
} from "../lib/types";

const formId = "cheque-form";

/** Filtered views over the cheque register. Alert views show how many cheques are in them. */
export const chequeViews = [
    ["all", "All Cheques"],
    ["received", "Received"],
    ["issued", "Issued"],
    ["waiting", "In Hand"],
    ["due_today", "Due Today"],
    ["clearing_tomorrow", "Clearing Tomorrow"],
    ["overdue", "Overdue"],
    ["awaiting_clearing", "Awaiting Clearing"],
    ["expiring", "Expiring"],
    ["issued_due", "Issued Due"],
    ["deposited", "Deposited"],
    ["bounced", "Bounced"],
    ["cleared", "Cleared"],
] as const;

type ChequeView = (typeof chequeViews)[number][0];

export type ChequeAlerts = {
    total: number;
    groups: Record<string, { label: string; count: number }>;
};

/** What each step is called on its button and in its dialog. */
const actionLabels: Record<string, string> = {
    deposit: "Deposit",
    present: "Present",
    clear: "Mark Cleared",
    bounce: "Bounced",
    return: "Return to Party",
    stop: "Stop Payment",
    cancel: "Cancel",
    undo: "Undo Last Step",
};

const today = () => new Date().toLocaleDateString("en-CA");

export function StageBadge({ record }: { record: RecordData }) {
    return (
        <span className={`cheque-stage ${String(record.stage)}`}>
            {display(record.stage_label)}
        </span>
    );
}

const directoryColumns = [
    { key: "code", label: "Code" },
    { key: "cheque_number", label: "Cheque No." },
    { key: "direction", label: "Type" },
    { key: "party_name", label: "Party" },
    { key: "bank_name", label: "Bank" },
    {
        key: "amount",
        label: "Amount",
        render: (item: RecordData) => money(item.amount),
    },
    { key: "cheque_date", label: "Cheque Date" },
    {
        key: "stage",
        label: "Status",
        render: (item: RecordData) => <StageBadge record={item} />,
    },
];

export function ChequesPage() {
    const { id } = useParams();
    const { pathname } = useLocation();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const guard = useDirty();
    const cache = useQueryClient();
    const { session } = useSession();
    const capabilities = session.entities.cheques.capabilities;
    const [view, setView] = useState<ChequeView>(
        () =>
            chequeViews.find(
                ([key]) => searchParams.get("view") === key,
            )?.[0] ?? "all",
    );
    const [search, setSearch] = useState("");
    const term = useDebounced(search);
    const [page, setPage] = useState(1);
    const [mode, setMode] = useState<"view" | "edit" | "create">("view");
    const [snapshot, setSnapshot] = useState<RecordData>();
    const [dirty, setDirty] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [destination, setDestination] = useState<string | null>(null);
    const [pendingAction, setPendingAction] = useState<(() => void) | null>(
        null,
    );
    const [saveThen, setSaveThen] = useState<(() => void) | null>(null);
    const filters = view === "all" ? {} : { view };
    const list = useQuery({
        queryKey: ["cheque-master", view, term, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/cheques?${params({ ...filters, search: term, page, per_page: 25, sort: "cheque_date", direction: "desc" })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["cheque-directory", view],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/cheques?${params({ ...filters, per_page: 100, sort: "cheque_date", direction: "desc" })}`,
            ),
    });
    const alerts = useQuery({
        queryKey: ["cheque-alerts"],
        queryFn: () =>
            api<{ data: ChequeAlerts | null }>("/api/v1/cheques/alerts"),
    });
    const record = useQuery({
        queryKey: ["cheque-record", id],
        queryFn: () =>
            managementApi<{ data: RecordData }>(`/api/v1/cheques/${id}`),
        enabled: !!id && mode !== "create",
    });
    function load(item: RecordData) {
        setSnapshot(item);
        setMode("view");
        setDirty(false);
    }
    useEffect(() => {
        if (destination === pathname) {
            setDestination(null);
        } else if (destination && !dirty && !guard.dirty) {
            navigate(destination, { replace: true });
        }
    }, [destination, pathname, dirty, guard.dirty, navigate]);
    useEffect(() => {
        if (
            record.data &&
            String(record.data.data.id) === id &&
            mode === "view" &&
            !destination &&
            (String(snapshot?.id) !== id ||
                record.data.data.version !== snapshot?.version)
        ) {
            load(record.data.data);
        }
    }, [record.data, id, snapshot?.id, snapshot?.version, mode, destination]);
    function attempt(action: () => void) {
        if (dirty) {
            setPendingAction(() => action);
        } else {
            action();
        }
    }
    function discard() {
        guard.clear();
        setDirty(false);
        setMode("view");
    }
    function select(item: RecordData) {
        if (destination || (snapshot?.id === item.id && mode !== "create")) {
            return;
        }
        attempt(() => {
            discard();
            setDestination(`/cheques/${item.id}`);
        });
    }
    function backToList() {
        attempt(() => {
            discard();
            setSnapshot(undefined);
            setDestination("/cheques");
        });
    }
    function changeView(next: ChequeView) {
        attempt(() => {
            discard();
            setView(next);
            setPage(1);
            setSnapshot(undefined);
            navigate(`/cheques${next === "all" ? "" : `?view=${next}`}`);
        });
    }
    function submit(then?: () => void) {
        setSaveThen(() => then ?? null);
        (
            document.getElementById(formId) as HTMLFormElement | null
        )?.requestSubmit();
    }
    function saved(savedRecord?: RecordData) {
        guard.clear();
        setDirty(false);
        if (savedRecord) {
            load(savedRecord);
            setDestination(`/cheques/${savedRecord.id}`);
        } else {
            setMode("view");
        }
        saveThen?.();
        setSaveThen(null);
    }
    function stepped(updated?: RecordData) {
        if (updated) load(updated);
        void cache.invalidateQueries({ queryKey: ["cheque-alerts"] });
        void cache.invalidateQueries({ queryKey: ["cheque-record"] });
        void list.refetch();
        void directory.refetch();
    }
    const remove = useMutation({
        mutationFn: () =>
            api(`/api/v1/cheques/${snapshot!.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: snapshot!.version }),
            }),
        onSuccess: () => {
            guard.clear();
            setDeleting(false);
            setSnapshot(undefined);
            setMode("view");
            setDestination("/cheques");
            stepped();
            toast.success("Cheque deleted");
        },
        onError: (error) => {
            setDeleting(false);
            toast.error(error.message);
        },
    });
    const busy = remove.isPending || !!destination;
    const editing = mode !== "view";
    const groups = alerts.data?.data?.groups ?? {};
    return (
        <MasterDetailShell
            recordEntity="cheques"
            recordOpen={mode === "create" || !!id}
            onBackToList={backToList}
            tableColumns={directoryColumns}
            title="Cheques"
            icon={<Wallet size={22} />}
            isCreating={mode === "create"}
            isEditing={mode === "edit"}
            isSaving={busy}
            hasSelectedItem={!!snapshot}
            canCreate={capabilities.create && !busy}
            canUpdate={capabilities.update && !busy}
            canDelete={capabilities.delete && !busy}
            onStartCreate={() =>
                attempt(() => {
                    discard();
                    setMode("create");
                })
            }
            onStartEdit={() => {
                if (snapshot) {
                    setMode("edit");
                }
            }}
            onSave={() => submit()}
            onCancel={discard}
            onDelete={() => attempt(() => setDeleting(true))}
            newAriaLabel="New Cheque"
            listHeading="Cheques"
            listFilters={
                <div
                    className="bank-account-view-chips cheque-view-chips"
                    role="group"
                    aria-label="Cheque views"
                >
                    {chequeViews.map(([key, label]) => {
                        const count = groups[key]?.count;
                        if (count === 0 && view !== key) return null;
                        return (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={view === key}
                                className={`${view === key ? "current" : ""} ${count ? "alert" : ""}`}
                                onClick={() => changeView(key)}
                            >
                                {label}
                                {!!count && (
                                    <span className="chip-count">{count}</span>
                                )}
                            </button>
                        );
                    })}
                </div>
            }
            items={list.data?.data ?? []}
            columns={[
                {
                    key: "cheque_number",
                    label: "Cheque",
                    render: (item) => (
                        <button
                            type="button"
                            className="company-row-btn"
                            aria-label={`Cheque ${display(item.cheque_number)}`}
                            onClick={(event) => {
                                event.stopPropagation();
                                select(item);
                            }}
                        >
                            <span className="code-value">
                                #{display(item.cheque_number)}
                            </span>{" "}
                            <span className="muted">
                                {display(item.party_name)}
                            </span>
                        </button>
                    ),
                },
                {
                    key: "amount",
                    label: "Amount",
                    render: (item) => (
                        <span className="cheque-list-amount">
                            {money(item.amount)}
                            <StageBadge record={item} />
                        </span>
                    ),
                },
            ]}
            selectedId={mode === "create" ? null : (snapshot?.id ?? null)}
            onSelectItem={select}
            isLoading={list.isPending}
            emptyText="No cheques found"
            search={search}
            searchAriaLabel="Search cheques"
            onSearchChange={(value) =>
                attempt(() => {
                    setSearch(value);
                    setPage(1);
                })
            }
            page={page}
            lastPage={list.data?.meta.last_page ?? 1}
            totalRecords={list.data?.meta.total ?? 0}
            onPageChange={(value) => attempt(() => setPage(value))}
            viewAllItems={directory.data?.data}
            viewAllColumns={directoryColumns}
            onSelectFromViewAll={select}
            isDeleting={deleting}
            onCloseDelete={() => setDeleting(false)}
            onConfirmDelete={() => remove.mutate()}
            deleteTitle="Delete Cheque?"
            deleteDescription={`Are you sure you want to delete cheque ${display(snapshot?.cheque_number) || ""}? A cleared cheque must be undone first.`}
            isDeletingBusy={remove.isPending}
        >
            {list.error ? (
                <ErrorState error={list.error} />
            ) : record.error && mode !== "create" ? (
                <ErrorState error={record.error} />
            ) : !snapshot &&
              mode !== "create" &&
              (list.isPending || (!!id && record.isPending)) ? (
                <Loading />
            ) : (
                <section className="company-card">
                    <div className="company-card-header">
                        <h2 className="company-card-title">
                            {mode === "create"
                                ? "New Cheque"
                                : `Cheque #${display(snapshot?.cheque_number)}`}
                        </h2>
                        {mode === "view" && snapshot && (
                            <StageBadge record={snapshot} />
                        )}
                        <span className="company-editing-badge">
                            {mode === "create"
                                ? "Creating"
                                : mode === "edit"
                                  ? "Editing"
                                  : "Read only"}
                        </span>
                    </div>
                    <div className="company-card-body">
                        {editing ? (
                            <RecordForm
                                key={`${mode}-${snapshot?.id ?? "new"}`}
                                entity="cheques"
                                pendingBanner={false}
                                record={mode === "edit" ? snapshot : undefined}
                                defaults={
                                    mode === "create"
                                        ? {
                                              direction:
                                                  view === "issued" ||
                                                  view === "issued_due"
                                                      ? "Issued"
                                                      : "Received",
                                              cheque_date: today(),
                                          }
                                        : {}
                                }
                                formId={formId}
                                hideActions
                                allowCreatePerson={false}
                                onDirty={setDirty}
                                onDone={(wasSaved, savedRecord) => {
                                    if (wasSaved) {
                                        saved(savedRecord);
                                        stepped();
                                    } else {
                                        discard();
                                    }
                                }}
                            />
                        ) : snapshot ? (
                            <ChequeCard
                                record={snapshot}
                                canStep={capabilities.update}
                                onStepped={stepped}
                            />
                        ) : (
                            <p className="muted">
                                Select a cheque or enter a new one.
                            </p>
                        )}
                    </div>
                </section>
            )}
            <Modal
                open={!!pendingAction}
                onClose={() => setPendingAction(null)}
                title="Unsaved Changes"
                description="Save or discard your changes before continuing."
            >
                <div className="modal-actions">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => setPendingAction(null)}
                    >
                        <Pencil className="mobile-action-icon" /> Keep editing
                    </button>
                    <button
                        type="button"
                        className="btn danger"
                        onClick={() => {
                            const action = pendingAction;
                            setPendingAction(null);
                            discard();
                            action?.();
                        }}
                    >
                        <Trash2 className="mobile-action-icon" /> Discard
                        changes
                    </button>
                    <button
                        type="button"
                        className="btn primary"
                        disabled={busy}
                        onClick={() => {
                            const action = pendingAction;
                            setPendingAction(null);
                            submit(action ?? undefined);
                        }}
                    >
                        <Check className="mobile-action-icon" /> Save changes
                    </button>
                </div>
            </Modal>
        </MasterDetailShell>
    );
}

/** The steps a cheque has been through, in order, ending at its current one. */
function timeline(record: RecordData): { label: string; date: unknown }[] {
    const issued = record.direction === "Issued";
    const steps: { label: string; date: unknown }[] = [
        {
            label: issued ? "Issued" : "Received",
            date: record.received_on,
        },
    ];
    if (record.deposited_on)
        steps.push({
            label: issued ? "Presented" : "Deposited",
            date: record.deposited_on,
        });
    if (record.cleared_on)
        steps.push({ label: "Cleared", date: record.cleared_on });
    if (
        ["bounced", "returned", "stopped", "cancelled"].includes(
            String(record.stage),
        )
    )
        steps.push({
            label: String(record.stage_label),
            date: record.stage_date,
        });
    return steps;
}

function ChequeCard({
    record,
    canStep,
    onStepped,
}: {
    record: RecordData;
    canStep: boolean;
    onStepped: (record?: RecordData) => void;
}) {
    const [action, setAction] = useState<string | null>(null);
    const actions = (record.actions as string[] | undefined) ?? [];
    const alerts = (record.alerts as string[] | undefined) ?? [];
    const rows: [string, unknown, string?][] = [
        ["Type", record.direction],
        ["Country", record.country_name],
        ["Bank", record.bank_name],
        ["Branch", record.branch_name],
        ["Cheque Account", record.cheque_account_label],
        ["Account Title", record.account_title],
        ["Account Number", record.account_number, "code-value"],
        ["Cheque Number", record.cheque_number, "code-value"],
        ["Amount", money(record.amount)],
        ["Cheque Date", record.cheque_date],
        ["Crossed / Open", record.crossing],
        ["Clearing / Same Bank", record.clearing_type],
        [record.direction === "Issued" ? "Payee" : "Party", record.party_name],
        ["Khata", record.khata_name],
        [
            record.direction === "Issued" ? "Issued On" : "Received On",
            record.received_on,
        ],
        ["Deposited Into", record.deposit_account_label],
        ["Valid Until", record.expires_on],
        ["Money Expected", record.expected_on],
        ["Note", record.stage_note],
        ["Description", record.description],
    ];
    return (
        <div className="cheque-card">
            {alerts.length > 0 && (
                <div className="cheque-alert-tags">
                    {alerts.map((alert) => (
                        <span key={alert} className={`cheque-alert ${alert}`}>
                            {chequeViews.find(([key]) => key === alert)?.[1] ??
                                alert}
                        </span>
                    ))}
                </div>
            )}
            <ol className="cheque-timeline" aria-label="Cheque steps">
                {timeline(record).map((step, index, all) => (
                    <li
                        key={step.label}
                        className={index === all.length - 1 ? "current" : ""}
                    >
                        <span className="cheque-timeline-label">
                            {step.label}
                        </span>
                        <span className="muted">{display(step.date)}</span>
                    </li>
                ))}
            </ol>
            {canStep && actions.length > 0 && (
                <div
                    className="cheque-actions"
                    role="group"
                    aria-label="Cheque steps"
                >
                    {actions.map((key) => (
                        <button
                            key={key}
                            type="button"
                            className={`btn ${key === "clear" || key === "deposit" || key === "present" ? "primary" : key === "undo" ? "secondary" : ""}`}
                            onClick={() => setAction(key)}
                        >
                            {actionLabels[key] ?? key}
                        </button>
                    ))}
                </div>
            )}
            <dl className="detail-grid">
                {rows.map(([label, value, className]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd className={className}>{display(value) || "—"}</dd>
                    </div>
                ))}
            </dl>
            {action && (
                <ChequeStepModal
                    record={record}
                    action={action}
                    onClose={() => setAction(null)}
                    onDone={(updated) => {
                        setAction(null);
                        onStepped(updated);
                    }}
                />
            )}
        </div>
    );
}

function ChequeStepModal({
    record,
    action,
    onClose,
    onDone,
}: {
    record: RecordData;
    action: string;
    onClose: () => void;
    onDone: (record?: RecordData) => void;
}) {
    const issued = record.direction === "Issued";
    const [date, setDate] = useState(today());
    const [note, setNote] = useState("");
    const [account, setAccount] = useState<unknown>(record.deposit_account_id);
    const [statementLine, setStatementLine] = useState("");
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const clearsInto = issued
        ? record.person_bank_account_id
        : record.deposit_account_id;
    const rows = useQuery({
        queryKey: ["cheque-statement-rows", clearsInto, record.amount],
        queryFn: () =>
            api<{ data: RecordData[] }>(
                `/api/v1/bank-accounts/${clearsInto}/transactions?${params({ status: "unassigned", flow: issued ? "out" : "in" })}`,
            ).catch(() => ({ data: [] as RecordData[] })),
        enabled: action === "clear" && !!clearsInto,
    });
    const matching = (rows.data?.data ?? []).filter(
        (row) => Number(row.amount) === Number(record.amount),
    );
    const step = useMutation({
        mutationFn: () =>
            api<{ data: RecordData }>(
                `/api/v1/cheques/${record.id}/actions/${action}`,
                {
                    method: "POST",
                    body: JSON.stringify({
                        version: record.version,
                        date: action === "undo" ? null : date,
                        note: note || null,
                        deposit_account_id:
                            action === "deposit" ? account : undefined,
                        bank_statement_line_id:
                            action === "clear" && statementLine
                                ? Number(statementLine)
                                : undefined,
                    }),
                },
            ),
        onSuccess: (response) => {
            const updated = response.data;
            toast.success(
                action === "deposit" || action === "present"
                    ? `Cheque ${action === "deposit" ? "deposited" : "presented"}${updated.clearing_type ? ` · ${String(updated.clearing_type)}` : ""}${updated.expected_on ? ` · money expected ${String(updated.expected_on)}` : ""}`
                    : action === "clear"
                      ? "Cheque cleared and posted to the khata"
                      : action === "undo"
                        ? "Last step undone"
                        : `Cheque marked ${String(updated.stage_label).toLowerCase()}`,
            );
            onDone(updated);
        },
        onError: (error) => {
            if (isPendingAuthorization(error)) {
                toast.error(error.message);
                onDone();
                return;
            }
            if (error instanceof ApiError && Object.keys(error.errors).length) {
                setErrors(error.errors);
            } else {
                toast.error(error.message);
            }
        },
    });
    const fieldError = (key: string) =>
        errors[key] ? (
            <span className="field-error" role="alert">
                {errors[key].join(" ")}
            </span>
        ) : null;
    const title = `${actionLabels[action] ?? action} · Cheque #${display(record.cheque_number)}`;
    return (
        <Modal
            open
            onClose={onClose}
            title={title}
            description={
                action === "undo"
                    ? record.stage === "cleared"
                        ? "This removes the khata entry made when the cheque cleared and puts the cheque back to deposited."
                        : "This puts the cheque back to the step before."
                    : action === "clear"
                      ? `Posts ${money(record.amount)} to ${display(record.party_name)}'s khata (${display(record.khata_name)}) as ${issued ? "paid" : "received"}.`
                      : undefined
            }
        >
            <form
                className="record-form cheque-step-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    setErrors({});
                    step.mutate();
                }}
            >
                {action !== "undo" && (
                    <div className="field">
                        <label htmlFor="cheque-step-date">Date</label>
                        <input
                            id="cheque-step-date"
                            type="date"
                            value={date}
                            onChange={(event) => setDate(event.target.value)}
                            required
                        />
                        {fieldError("date")}
                    </div>
                )}
                {action === "deposit" && (
                    <div className="field">
                        <label htmlFor="cheque-step-account">
                            Deposit into (our account)
                        </label>
                        <ReferenceSelect
                            id="cheque-step-account"
                            label="Deposit into"
                            entity="bank-accounts"
                            value={account}
                            filters={{ is_our_account: 1 }}
                            onChange={setAccount}
                        />
                        {fieldError("deposit_account_id")}
                    </div>
                )}
                {action === "clear" && (
                    <div className="field">
                        <label htmlFor="cheque-step-row">
                            Bank statement row (optional)
                        </label>
                        <select
                            id="cheque-step-row"
                            value={statementLine}
                            onChange={(event) =>
                                setStatementLine(event.target.value)
                            }
                        >
                            <option value="">
                                Match automatically if one row fits
                            </option>
                            {matching.map((row) => (
                                <option key={row.id} value={row.id}>
                                    {display(row.transaction_date)} ·{" "}
                                    {display(row.description)} ·{" "}
                                    {money(row.amount)}
                                </option>
                            ))}
                        </select>
                        {fieldError("bank_statement_line_id")}
                    </div>
                )}
                {["bounce", "return", "stop", "cancel"].includes(action) && (
                    <div className="field">
                        <label htmlFor="cheque-step-note">
                            {action === "bounce" ? "Reason" : "Note"}
                        </label>
                        <textarea
                            id="cheque-step-note"
                            rows={2}
                            maxLength={1000}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                        />
                    </div>
                )}
                {fieldError("action")}
                {fieldError("version")}
                <div className="modal-actions">
                    <button type="button" className="btn" onClick={onClose}>
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="btn primary"
                        disabled={step.isPending}
                    >
                        <Check className="mobile-action-icon" />{" "}
                        {actionLabels[action] ?? action}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
