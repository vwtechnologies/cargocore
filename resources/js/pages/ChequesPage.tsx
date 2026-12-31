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
import {
    ErrorState,
    Loading,
    Modal,
    Spinner,
    useDebounced,
} from "../components/ui";
import {
    AlertCircle,
    ArrowLeft,
    ArrowUpRight,
    Check,
    CircleCheck,
    CircleXmark,
    Landmark,
    Pencil,
    Plus,
    RotateLeft,
    Trash2,
    Users,
    Wallet,
    X,
} from "../components/icons";
import { ChequeKhataSelect } from "../components/ChequeFields";
import { api, display, managementApi, money, params } from "../lib/api";
import { useDirty } from "../lib/dirty";
import { useSession } from "../lib/session";
import {
    ApiError,
    isPendingAuthorization,
    type PageResult,
    type RecordData,
} from "../lib/types";
import { DateInput } from "../components/DateInput";

const formId = "cheque-form";

/** Filtered views over the cheque register. Alert views show how many cheques are in them. */
export const chequeViews = [
    ["all", "All Cheques"],
    ["received", "Received"],
    ["issued", "Issued"],
    ["waiting", "In Hand"],
    ["due_today", "Due Today"],
    ["clearing_tomorrow", "Clearing Next Working Day"],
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

/** Each step's icon and button look, matching the page's New / Edit / Delete buttons. */
const actionStyles: Record<string, [typeof Check, string]> = {
    deposit: [Landmark, "btn-company-new"],
    present: [ArrowUpRight, "btn-company-new"],
    clear: [CircleCheck, "btn-company-new"],
    bounce: [AlertCircle, "btn-company-delete"],
    return: [ArrowLeft, "btn-company-edit"],
    stop: [CircleXmark, "btn-company-delete"],
    cancel: [X, "btn-company-delete"],
    undo: [RotateLeft, "btn-company-edit"],
};

/** Steps that undo or stop the cheque, confirmed with a red button. */
const destructiveSteps = ["bounce", "stop", "cancel"];

/** What the confirm button in a step's dialog says, so it can't be mistaken for the dialog's own Cancel. */
const confirmLabels: Record<string, string> = {
    bounce: "Mark Bounced",
    cancel: "Cancel Cheque",
};

const today = () => new Date().toLocaleDateString("en-CA");

/** The party who handed the cheque over, with how many other parties share it, e.g. "Nasir +3 parties". */
export function partyWithShares(record: RecordData): string {
    const others = Number(record.split_other_parties ?? 0);
    return `${display(record.party_name)}${others > 0 ? ` +${others} ${others === 1 ? "party" : "parties"}` : ""}`;
}

type SplitLine = {
    party_person_id: number;
    person_classification_id: number;
    amount: string;
    comment: string | null;
    party_name?: string | null;
    khata_name?: string | null;
};

const splitLinesOf = (record: RecordData): SplitLine[] =>
    (record.split_lines as SplitLine[] | undefined) ?? [];

/** One time a received cheque was taken to the bank. */
type Presentation = {
    date: string;
    deposit_account_id: number;
    result: "Deposited" | "Refused";
    reason: string | null;
    note: string | null;
    account_label: string | null;
};

const presentationsOf = (record: RecordData): Presentation[] =>
    (record.presentation_lines as Presentation[] | undefined) ?? [];

/** How often the cheque was presented and why the bank last refused it, e.g. "Presented 2 times · No Funds". */
export function presentedText(record: RecordData): string {
    const count = Number(record.presentation_count ?? 0);
    if (count === 0) return "";
    return [
        `Presented ${count} ${count === 1 ? "time" : "times"}`,
        record.last_refusal,
    ]
        .filter(Boolean)
        .join(" · ");
}

/** What the bank can do with a presented cheque, and why it may refuse it. */
const presentationResults = [
    ["Deposited", "Accepted (deposited)"],
    ["Refused", "Refused by the bank"],
] as const;
const refusalReasons = ["No Funds", "Signature Doesn't Match", "Other"];

export function StageBadge({ record }: { record: RecordData }) {
    return (
        <span className={`cheque-stage ${String(record.stage)}`}>
            {display(record.stage_label)}
        </span>
    );
}

const directoryColumns = [
    { key: "cheque_number", label: "Cheque No." },
    { key: "direction", label: "Type" },
    {
        key: "party_name",
        label: "Party",
        render: (item: RecordData) => partyWithShares(item),
    },
    { key: "bank_name", label: "Bank" },
    {
        key: "amount",
        label: "Amount",
        render: (item: RecordData) => money(item.amount),
    },
    { key: "cheque_date", label: "Cheque Date" },
    {
        key: "stage",
        label: "Stage",
        render: (item: RecordData) => <StageBadge record={item} />,
    },
    {
        key: "presentation_count",
        label: "Presented",
        render: (item: RecordData) => presentedText(item) || "—",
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
                `/api/v1/cheques?${params({ ...filters, search: term, page, per_page: 25, sort: "display_sequence" })}`,
            ),
    });
    const directory = useQuery({
        queryKey: ["cheque-directory", view],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/cheques?${params({ ...filters, per_page: 100, sort: "display_sequence" })}`,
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
                                {partyWithShares(item)}
                            </span>
                            {!!item.last_refusal && (
                                <small className="cheque-presented">
                                    {presentedText(item)}
                                </small>
                            )}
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
                        <div className="cheque-card-header-badges">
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
                        className="btn secondary"
                        onClick={() => setPendingAction(null)}
                    >
                        <Pencil size={14} aria-hidden="true" />
                        Keep editing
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
                        <Trash2 size={14} aria-hidden="true" />
                        Discard changes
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
                        <Check size={14} aria-hidden="true" />
                        Save changes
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
    const [splitting, setSplitting] = useState(false);
    const actions = (record.actions as string[] | undefined) ?? [];
    const split = splitLinesOf(record);
    const presentations = presentationsOf(record);
    const canSplit = canStep && record.stage !== "cleared";
    const splitLabel = split.length ? "Edit Split" : "Split Between Parties";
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
        ["Clearing / Online", record.clearing_type],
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
            <div className="cheque-card-head">
                <ol className="cheque-timeline" aria-label="Cheque steps">
                    {timeline(record).map((step, index, all) => (
                        <li
                            key={step.label}
                            className={
                                index === all.length - 1 ? "current" : ""
                            }
                        >
                            <span className="cheque-timeline-label">
                                {step.label}
                            </span>
                            <span className="muted">{display(step.date)}</span>
                        </li>
                    ))}
                </ol>
                {(canStep && actions.length > 0) || canSplit ? (
                    <div
                        className="cheque-actions"
                        role="group"
                        aria-label="Cheque steps"
                    >
                        {actions.map((key) => {
                            const [Icon, className] = actionStyles[key] ?? [
                                Check,
                                "btn-company-edit",
                            ];
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    className={className}
                                    title={actionLabels[key] ?? key}
                                    aria-label={actionLabels[key] ?? key}
                                    onClick={() => setAction(key)}
                                >
                                    <Icon size={15} />
                                    <span>{actionLabels[key] ?? key}</span>
                                </button>
                            );
                        })}
                        {canSplit && (
                            <button
                                type="button"
                                className="btn-company-edit"
                                title={splitLabel}
                                aria-label={splitLabel}
                                onClick={() => setSplitting(true)}
                            >
                                <Users size={15} />
                                <span>{splitLabel}</span>
                            </button>
                        )}
                    </div>
                ) : null}
            </div>
            <dl className="detail-grid">
                {rows.map(([label, value, className]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd className={className}>{display(value) || "—"}</dd>
                    </div>
                ))}
            </dl>
            {split.length > 0 && (
                <section
                    className="cheque-split"
                    aria-labelledby={`cheque-split-${String(record.id)}`}
                >
                    <h3 id={`cheque-split-${String(record.id)}`}>
                        Split Between Parties
                    </h3>
                    <table className="cheque-split-table">
                        <thead>
                            <tr>
                                <th>Party</th>
                                <th>Khata</th>
                                <th className="amount">Amount</th>
                                <th>Comment</th>
                            </tr>
                        </thead>
                        <tbody>
                            {split.map((line, index) => (
                                <tr key={index}>
                                    <td>{display(line.party_name)}</td>
                                    <td>{display(line.khata_name)}</td>
                                    <td className="amount">
                                        {money(line.amount)}
                                    </td>
                                    <td>{display(line.comment) || "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <th colSpan={2}>Total</th>
                                <th className="amount">
                                    {money(record.split_total)}
                                </th>
                                <th>
                                    <SplitRemaining
                                        amount={record.amount}
                                        total={record.split_total}
                                    />
                                </th>
                            </tr>
                        </tfoot>
                    </table>
                </section>
            )}
            {presentations.length > 0 && (
                <section
                    className="cheque-split"
                    aria-labelledby={`cheque-presented-${String(record.id)}`}
                >
                    <h3 id={`cheque-presented-${String(record.id)}`}>
                        {presentedText(record)}
                    </h3>
                    <table className="cheque-split-table">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Date</th>
                                <th>Our Account</th>
                                <th>Result</th>
                                <th>Reason</th>
                                <th>Note</th>
                            </tr>
                        </thead>
                        <tbody>
                            {presentations.map((presentation, index) => (
                                <tr key={index}>
                                    <td>{index + 1}</td>
                                    <td>{display(presentation.date)}</td>
                                    <td>
                                        {display(presentation.account_label)}
                                    </td>
                                    <td>
                                        <span
                                            className={`cheque-split-status ${presentation.result === "Refused" ? "over" : "done"}`}
                                        >
                                            {presentation.result}
                                        </span>
                                    </td>
                                    <td>
                                        {display(presentation.reason) || "—"}
                                    </td>
                                    <td>{display(presentation.note) || "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}
            {splitting && (
                <ChequeSplitModal
                    record={record}
                    onClose={() => setSplitting(false)}
                    onDone={(updated) => {
                        setSplitting(false);
                        onStepped(updated);
                    }}
                />
            )}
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
    /** Presenting a cheque we received asks what the bank did with it. */
    const presenting = action === "present" && !issued;
    const [StepIcon] = actionStyles[action] ?? [Check];
    const [date, setDate] = useState(today());
    const [note, setNote] = useState("");
    const [account, setAccount] = useState<unknown>(record.deposit_account_id);
    const [result, setResult] = useState("");
    const [reason, setReason] = useState("");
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
                            action === "deposit" || presenting
                                ? account
                                : undefined,
                        result: presenting ? result || null : undefined,
                        reason:
                            presenting && result === "Refused"
                                ? reason || null
                                : undefined,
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
                presenting && updated.last_refusal
                    ? `Refused by the bank · ${String(updated.last_refusal)}. The cheque can be presented again.`
                    : action === "deposit" || action === "present"
                      ? `Cheque ${action === "deposit" || presenting ? "deposited" : "presented"}${updated.clearing_type ? ` · ${String(updated.clearing_type)}` : ""}${updated.expected_on ? ` · money expected ${String(updated.expected_on)}` : ""}`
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
                    ? record.last_refusal
                        ? "This removes the last time the cheque was presented and refused. The cheque stays where it is."
                        : record.stage === "cleared"
                          ? "This removes the khata entry made when the cheque cleared and puts the cheque back to deposited."
                          : "This puts the cheque back to the step before."
                    : action === "clear"
                      ? splitLinesOf(record).length
                          ? `Posts ${money(record.amount)} as ${issued ? "paid" : "received"}, split between ${splitLinesOf(
                                record,
                            )
                                .map(
                                    (line) =>
                                        `${display(line.party_name)} (${money(line.amount)})`,
                                )
                                .join(", ")}.`
                          : `Posts ${money(record.amount)} to ${display(record.party_name)}'s khata (${display(record.khata_name) || "no khata chosen"}) as ${issued ? "paid" : "received"}.`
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
                        <DateInput
                            id="cheque-step-date"
                            value={date}
                            onChange={(value) => setDate(value)}
                            required
                        />
                        {fieldError("date")}
                    </div>
                )}
                {(action === "deposit" || presenting) && (
                    <div className="field">
                        <label htmlFor="cheque-step-account">
                            {presenting
                                ? "Presented for (our account)"
                                : "Deposit into (our account)"}
                        </label>
                        <ReferenceSelect
                            id="cheque-step-account"
                            label={
                                presenting ? "Presented for" : "Deposit into"
                            }
                            entity="bank-accounts"
                            value={account}
                            filters={{ is_our_account: 1 }}
                            onChange={setAccount}
                        />
                        {fieldError("deposit_account_id")}
                    </div>
                )}
                {presenting && (
                    <div className="field">
                        <label htmlFor="cheque-step-result">Result</label>
                        <select
                            id="cheque-step-result"
                            value={result}
                            required
                            onChange={(event) => setResult(event.target.value)}
                        >
                            <option value="">Select</option>
                            {presentationResults.map(([value, label]) => (
                                <option key={value} value={value}>
                                    {label}
                                </option>
                            ))}
                        </select>
                        {fieldError("result")}
                    </div>
                )}
                {presenting && result === "Refused" && (
                    <div className="field">
                        <label htmlFor="cheque-step-reason">Reason</label>
                        <select
                            id="cheque-step-reason"
                            value={reason}
                            required
                            onChange={(event) => setReason(event.target.value)}
                        >
                            <option value="">Select</option>
                            {refusalReasons.map((value) => (
                                <option key={value} value={value}>
                                    {value}
                                </option>
                            ))}
                        </select>
                        {fieldError("reason")}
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
                {(presenting ||
                    ["bounce", "return", "stop", "cancel"].includes(
                        action,
                    )) && (
                    <div className="field">
                        <label htmlFor="cheque-step-note">
                            {action === "bounce" ? "Reason" : "Note"}
                        </label>
                        <textarea
                            id="cheque-step-note"
                            rows={2}
                            maxLength={1000}
                            value={note}
                            required={
                                presenting &&
                                result === "Refused" &&
                                reason === "Other"
                            }
                            onChange={(event) => setNote(event.target.value)}
                        />
                        {fieldError("note")}
                    </div>
                )}
                {fieldError("action")}
                {fieldError("version")}
                <div className="modal-actions">
                    <button
                        type="button"
                        className="btn secondary"
                        disabled={step.isPending}
                        onClick={onClose}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className={`btn ${destructiveSteps.includes(action) ? "danger" : "primary"}`}
                        disabled={step.isPending}
                    >
                        {step.isPending ? (
                            <Spinner />
                        ) : (
                            <StepIcon size={14} aria-hidden="true" />
                        )}
                        {confirmLabels[action] ??
                            actionLabels[action] ??
                            action}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

const cents = (value: unknown) => Math.round(Number(value || 0) * 100);

/** How much of the cheque is still to be shared out, or that it is fully split. */
function SplitRemaining({
    amount,
    total,
}: {
    amount: unknown;
    total: unknown;
}) {
    const left = cents(amount) - cents(total);
    if (left === 0) {
        return <span className="cheque-split-status done">Fully split</span>;
    }
    return (
        <span className={`cheque-split-status ${left < 0 ? "over" : "open"}`}>
            {left < 0
                ? `${money(-left / 100)} more than the cheque`
                : `${money(left / 100)} still to split`}
        </span>
    );
}

type DraftLine = {
    key: number;
    party_person_id: unknown;
    person_classification_id: number | null;
    amount: string;
    comment: string;
};

/**
 * Shares the cheque between parties' khatas. Lines may add up to less than the cheque while it is being worked out;
 * the cheque can only be marked cleared once they add up to the full amount.
 */
function ChequeSplitModal({
    record,
    onClose,
    onDone,
}: {
    record: RecordData;
    onClose: () => void;
    onDone: (record?: RecordData) => void;
}) {
    const existing = splitLinesOf(record);
    const [nextKey, setNextKey] = useState(existing.length + 1);
    const [lines, setLines] = useState<DraftLine[]>(() =>
        existing.length
            ? existing.map((line, index) => ({
                  key: index,
                  party_person_id: line.party_person_id,
                  person_classification_id: line.person_classification_id,
                  amount: String(line.amount),
                  comment: line.comment ?? "",
              }))
            : [
                  {
                      key: 0,
                      party_person_id: record.party_person_id,
                      person_classification_id:
                          (record.person_classification_id as number | null) ??
                          null,
                      amount: String(record.amount ?? ""),
                      comment: "",
                  },
              ],
    );
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const total = lines.reduce((sum, line) => sum + cents(line.amount), 0);
    const remaining = cents(record.amount) - total;
    function change(key: number, values: Partial<DraftLine>) {
        setLines((current) =>
            current.map((line) =>
                line.key === key ? { ...line, ...values } : line,
            ),
        );
    }
    function addLine() {
        setLines((current) => [
            ...current,
            {
                key: nextKey,
                party_person_id: null,
                person_classification_id: null,
                amount: remaining > 0 ? (remaining / 100).toFixed(2) : "",
                comment: "",
            },
        ]);
        setNextKey((key) => key + 1);
    }
    const save = useMutation({
        mutationFn: (payload: DraftLine[]) =>
            api<{ data: RecordData }>(`/api/v1/cheques/${record.id}/split`, {
                method: "PUT",
                body: JSON.stringify({
                    version: record.version,
                    lines: payload.map((line) => ({
                        party_person_id: line.party_person_id,
                        person_classification_id: line.person_classification_id,
                        amount: line.amount,
                        comment: line.comment || null,
                    })),
                }),
            }),
        onSuccess: (response, payload) => {
            toast.success(payload.length ? "Split saved" : "Split removed");
            onDone(response.data);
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
    return (
        <Modal
            open
            wide
            onClose={onClose}
            title={`Split Cheque #${display(record.cheque_number)}`}
            description={`Share the ${money(record.amount)} cheque between parties' khatas. When it clears, each party gets their share in their own ledger.`}
        >
            <form
                className="record-form cheque-split-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    setErrors({});
                    save.mutate(lines);
                }}
            >
                <div className="cheque-split-lines">
                    {lines.map((line, index) => (
                        <fieldset key={line.key} className="cheque-split-line">
                            <legend>Party {index + 1}</legend>
                            <div className="field">
                                <label htmlFor={`split-party-${line.key}`}>
                                    Party
                                </label>
                                <ReferenceSelect
                                    id={`split-party-${line.key}`}
                                    label="Party"
                                    entity="people"
                                    value={line.party_person_id}
                                    onChange={(value) =>
                                        change(line.key, {
                                            party_person_id: value,
                                            person_classification_id: null,
                                        })
                                    }
                                />
                                {fieldError(`lines.${index}.party_person_id`)}
                            </div>
                            <div className="field">
                                <label htmlFor={`split-khata-${line.key}`}>
                                    Khata
                                </label>
                                <ChequeKhataSelect
                                    id={`split-khata-${line.key}`}
                                    partyId={line.party_person_id}
                                    value={line.person_classification_id}
                                    onChange={(value) =>
                                        change(line.key, {
                                            person_classification_id: value,
                                        })
                                    }
                                />
                                {fieldError(
                                    `lines.${index}.person_classification_id`,
                                )}
                            </div>
                            <div className="field">
                                <label htmlFor={`split-amount-${line.key}`}>
                                    Amount
                                </label>
                                <input
                                    id={`split-amount-${line.key}`}
                                    inputMode="decimal"
                                    value={line.amount}
                                    onChange={(event) =>
                                        change(line.key, {
                                            amount: event.target.value,
                                        })
                                    }
                                />
                                {fieldError(`lines.${index}.amount`)}
                            </div>
                            <div className="field">
                                <label htmlFor={`split-comment-${line.key}`}>
                                    Comment
                                </label>
                                <input
                                    id={`split-comment-${line.key}`}
                                    maxLength={500}
                                    value={line.comment}
                                    onChange={(event) =>
                                        change(line.key, {
                                            comment: event.target.value,
                                        })
                                    }
                                />
                            </div>
                            <button
                                type="button"
                                className="icon-button payment-voucher-remove"
                                aria-label={`Remove party ${index + 1}`}
                                onClick={() =>
                                    setLines((current) =>
                                        current.filter(
                                            (item) => item.key !== line.key,
                                        ),
                                    )
                                }
                            >
                                <Trash2 size={15} />
                            </button>
                        </fieldset>
                    ))}
                </div>
                <div className="cheque-split-summary">
                    <button
                        type="button"
                        className="btn secondary"
                        onClick={addLine}
                    >
                        <Plus size={14} aria-hidden="true" />
                        Add party
                    </button>
                    <span>
                        Total <strong>{money(total / 100)}</strong> of{" "}
                        {money(record.amount)}
                    </span>
                    <SplitRemaining
                        amount={record.amount}
                        total={total / 100}
                    />
                </div>
                {fieldError("lines")}
                {fieldError("version")}
                <div className="modal-actions">
                    {existing.length > 0 && (
                        <button
                            type="button"
                            className="btn danger"
                            disabled={save.isPending}
                            onClick={() => {
                                setErrors({});
                                save.mutate([]);
                            }}
                        >
                            <Trash2 size={14} aria-hidden="true" />
                            Remove split
                        </button>
                    )}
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
                        disabled={save.isPending || lines.length === 0}
                    >
                        {save.isPending ? (
                            <Spinner />
                        ) : (
                            <Check size={14} aria-hidden="true" />
                        )}
                        Save split
                    </button>
                </div>
            </form>
        </Modal>
    );
}
