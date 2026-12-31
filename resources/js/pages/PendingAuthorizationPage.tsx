import { useState } from "react";
import { displayField } from "../lib/cnic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, dateTime, display } from "../lib/api";
import { formTitles } from "../lib/forms";
import { titleCaseLabel } from "../lib/labels";
import { toast } from "../lib/toast";
import { useSession } from "../lib/session";
import type { PendingChange, PendingChangeStatus } from "../lib/types";
import {
    Empty,
    ErrorState,
    Loading,
    Modal,
    PanelTitle,
    SectionHeader,
} from "../components/ui";
import {
    Check,
    ChevronRight,
    RotateLeft,
    ShieldCheck,
    X,
} from "../components/icons";

type Tab = "queue" | "mine";

const statusLabels: Record<PendingChangeStatus, string> = {
    pending: "Waiting",
    authorized: "Authorized",
    rejected: "Rejected",
    stale: "Out of date",
    withdrawn: "Withdrawn",
};

const actionLabels: Record<string, string> = {
    create: "Add",
    update: "Edit",
    delete: "Delete",
    upload: "Upload",
    import: "Import",
};

export const formName = (module: string) =>
    formTitles[module] ?? titleCaseLabel(module.replaceAll("-", " "));

const actionName = (action: string) =>
    actionLabels[action] ?? titleCaseLabel(action.replaceAll("_", " "));

function ChangeValue({ field, value }: { field: string; value: unknown }) {
    if (value === null || value === undefined || value === "")
        return <span className="muted">—</span>;
    return (
        <pre>
            {typeof value === "object"
                ? JSON.stringify(value, null, 2)
                : displayField(field, value)}
        </pre>
    );
}

export function PendingStatus({ status }: { status: PendingChangeStatus }) {
    return (
        <span className={`event-tag pending-status ${status}`}>
            {statusLabels[status]}
        </span>
    );
}

/**
 * Pending Authorization: saves held until an authorizer approves them. "To authorize" lists the changes this user may
 * decide; "My changes" lists the changes this user made, with the authorizer's note when one was rejected.
 */
export function PendingAuthorizationPage() {
    const { session } = useSession();
    const canAuthorize = !!session.can_authorize;
    const [tab, setTab] = useState<Tab>(
        canAuthorize && session.pending_authorizations ? "queue" : "mine",
    );
    if (!canAuthorize && tab === "queue") setTab("mine");
    const [selectedId, setSelectedId] = useState<number>();
    const query = useQuery({
        queryKey: ["pending-changes", tab],
        queryFn: () =>
            api<{ data: PendingChange[] }>(
                `/api/v1/pending-changes${tab === "mine" ? "?scope=mine" : ""}`,
            ).then((response) => response.data),
    });
    const tabs: [Tab, string, number | undefined][] = [
        ...(canAuthorize
            ? [
                  ["queue", "To authorize", session.pending_authorizations] as [
                      Tab,
                      string,
                      number | undefined,
                  ],
              ]
            : []),
        ["mine", "My changes", session.my_pending_changes],
    ];
    return (
        <>
            <SectionHeader
                title="Pending Authorization"
                icon={<ShieldCheck size={22} />}
            />
            <section className="panel pending-panel">
                <PanelTitle
                    title={tab === "queue" ? "Waiting for you" : "Your changes"}
                    subtitle={
                        tab === "queue"
                            ? "Saves held until an authorizer approves them. Nothing changes until you authorize."
                            : "Saves you made that needed an authorizer. Rejected and out-of-date changes need to be entered again."
                    }
                />
                <div
                    className="tabs"
                    role="tablist"
                    aria-label="Pending changes"
                >
                    {tabs.map(([key, label, count]) => (
                        <button
                            key={key}
                            role="tab"
                            type="button"
                            aria-selected={tab === key}
                            className={tab === key ? "current" : ""}
                            onClick={() => setTab(key)}
                        >
                            {label}
                            {!!count && (
                                <span className="count-badge">{count}</span>
                            )}
                        </button>
                    ))}
                </div>
                {query.isPending ? (
                    <Loading />
                ) : query.error ? (
                    <ErrorState error={query.error} />
                ) : !query.data.length ? (
                    <Empty
                        title={
                            tab === "queue"
                                ? "Nothing to authorize"
                                : "No changes sent for authorization"
                        }
                        description={
                            tab === "queue"
                                ? "Changes other users send for your approval appear here."
                                : "When a save needs an authorizer, it is listed here until it is decided."
                        }
                    />
                ) : (
                    <div className="table-scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Sent</th>
                                    <th>Form / Record</th>
                                    <th>Change</th>
                                    <th>
                                        {tab === "queue"
                                            ? "Entered By"
                                            : "Status"}
                                    </th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {query.data.map((change) => (
                                    <tr
                                        key={change.id}
                                        onClick={() => setSelectedId(change.id)}
                                    >
                                        <td className="nowrap">
                                            {change.created_at
                                                ? dateTime(change.created_at)
                                                : "—"}
                                        </td>
                                        <td>
                                            <strong>
                                                {change.record_label ??
                                                    formName(change.module)}
                                            </strong>
                                            <small>
                                                {formName(change.module)}
                                                {change.record_id
                                                    ? ` #${change.record_id}`
                                                    : ""}
                                            </small>
                                        </td>
                                        <td>
                                            <span className="event-tag">
                                                {actionName(change.action)}
                                            </span>
                                        </td>
                                        <td>
                                            {tab === "queue" ? (
                                                (change.inputter?.name ?? "—")
                                            ) : (
                                                <PendingStatus
                                                    status={change.status}
                                                />
                                            )}
                                        </td>
                                        <td>
                                            <button
                                                type="button"
                                                className="icon-button"
                                                aria-label="Review change"
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setSelectedId(change.id);
                                                }}
                                            >
                                                <ChevronRight size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
            <PendingChangeModal
                changeId={selectedId}
                onClose={() => setSelectedId(undefined)}
            />
        </>
    );
}

/** Shows one held change field by field, with Authorize, Reject (with a note) and Withdraw. */
export function PendingChangeModal({
    changeId,
    onClose,
}: {
    changeId?: number;
    onClose: () => void;
}) {
    const cache = useQueryClient();
    const [rejecting, setRejecting] = useState(false);
    const [note, setNote] = useState("");
    const [noteError, setNoteError] = useState<string>();
    const query = useQuery({
        queryKey: ["pending-change", changeId],
        queryFn: () =>
            api<{ data: PendingChange }>(
                `/api/v1/pending-changes/${changeId}`,
            ).then((response) => response.data),
        enabled: changeId !== undefined,
        refetchInterval: false,
    });
    const close = () => {
        setRejecting(false);
        setNote("");
        setNoteError(undefined);
        onClose();
    };
    const decide = useMutation({
        mutationFn: (decision: "authorize" | "reject" | "withdraw") =>
            api<{ data: PendingChange }>(
                `/api/v1/pending-changes/${changeId}/${decision}`,
                {
                    method: "POST",
                    body: JSON.stringify(decision === "reject" ? { note } : {}),
                },
            ),
        onSuccess: (_, decision) => {
            toast.success(
                {
                    authorize: "Change authorized. It now takes effect.",
                    reject: "Change rejected. The inputter can see your note.",
                    withdraw: "Change withdrawn.",
                }[decision],
            );
            void cache.invalidateQueries();
            close();
        },
        onError: (error) => {
            const errors = (error as { errors?: Record<string, string[]> })
                .errors;
            if (errors?.note) {
                setNoteError(errors.note.join(" "));
                return;
            }
            toast.error(error.message);
            void cache.invalidateQueries();
        },
    });
    const change = query.data;
    return (
        <Modal
            open={changeId !== undefined}
            onClose={close}
            title={
                change
                    ? `${actionName(change.action)} · ${formName(change.module)}`
                    : "Pending change"
            }
            wide
        >
            {query.isPending ? (
                <Loading />
            ) : query.error ? (
                <ErrorState error={query.error} />
            ) : change ? (
                <div className="audit-detail pending-change">
                    <dl className="pending-change-facts">
                        <div>
                            <dt>Record</dt>
                            <dd>
                                {change.record_label ?? "New record"}
                                {change.record_id
                                    ? ` #${change.record_id}`
                                    : ""}
                            </dd>
                        </div>
                        <div>
                            <dt>Entered by</dt>
                            <dd>{change.inputter?.name ?? "—"}</dd>
                        </div>
                        <div>
                            <dt>Sent</dt>
                            <dd>
                                {change.created_at
                                    ? dateTime(change.created_at)
                                    : "—"}
                            </dd>
                        </div>
                        <div>
                            <dt>Status</dt>
                            <dd>
                                <PendingStatus status={change.status} />
                            </dd>
                        </div>
                        {change.authorizer && (
                            <div>
                                <dt>
                                    {change.status === "withdrawn"
                                        ? "Withdrawn by"
                                        : "Decided by"}
                                </dt>
                                <dd>
                                    {change.authorizer.name}
                                    {change.decided_at
                                        ? `, ${dateTime(change.decided_at)}`
                                        : ""}
                                </dd>
                            </div>
                        )}
                    </dl>
                    {change.decision_note && (
                        <p
                            className={`notice ${change.status === "authorized" ? "" : "warning"}`}
                        >
                            {change.decision_note}
                        </p>
                    )}
                    {change.items.map((item, index) => (
                        <div
                            key={`${item.entity}-${index}`}
                            className="pending-change-item"
                        >
                            {change.items.length > 1 && (
                                <h3>
                                    {actionName(item.action)} ·{" "}
                                    {item.record_label ?? formName(item.entity)}
                                </h3>
                            )}
                            {item.fields.length ? (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Field</th>
                                            <th>Before</th>
                                            <th>After</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {item.fields.map((field) => (
                                            <tr key={field.key}>
                                                <td>
                                                    <strong>
                                                        {field.label}
                                                    </strong>
                                                </td>
                                                <td>
                                                    <ChangeValue
                                                        field={field.key}
                                                        value={field.before}
                                                    />
                                                </td>
                                                <td>
                                                    <ChangeValue
                                                        field={field.key}
                                                        value={field.after}
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            ) : (
                                <p className="muted">
                                    {item.action === "delete"
                                        ? "The record is deleted."
                                        : "No field you can see changes."}
                                </p>
                            )}
                        </div>
                    ))}
                    {!!change.files.length && (
                        <p className="muted">
                            Files: {change.files.map((f) => f.name).join(", ")}
                        </p>
                    )}
                    {rejecting && (
                        <div className="field pending-change-note">
                            <label htmlFor="pending-change-note">
                                Why is it rejected? *
                            </label>
                            <textarea
                                id="pending-change-note"
                                rows={3}
                                maxLength={1000}
                                value={note}
                                autoFocus
                                onChange={(event) => {
                                    setNote(event.target.value);
                                    setNoteError(undefined);
                                }}
                                placeholder="Tell the inputter what to fix."
                            />
                            {noteError && (
                                <small className="field-error">
                                    {noteError}
                                </small>
                            )}
                        </div>
                    )}
                    {(change.can_decide || change.can_withdraw) && (
                        <div className="form-actions">
                            {change.can_withdraw && !rejecting && (
                                <button
                                    type="button"
                                    className="btn secondary"
                                    disabled={decide.isPending}
                                    onClick={() => decide.mutate("withdraw")}
                                >
                                    <RotateLeft size={15} /> Withdraw
                                </button>
                            )}
                            {change.can_decide &&
                                (rejecting ? (
                                    <>
                                        <button
                                            type="button"
                                            className="btn secondary"
                                            disabled={decide.isPending}
                                            onClick={() => {
                                                setRejecting(false);
                                                setNoteError(undefined);
                                            }}
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            className="btn danger"
                                            disabled={decide.isPending}
                                            onClick={() => {
                                                if (!note.trim()) {
                                                    setNoteError(
                                                        "Say why the change is rejected, so the inputter knows what to fix.",
                                                    );
                                                    return;
                                                }
                                                decide.mutate("reject");
                                            }}
                                        >
                                            <X size={15} /> Reject change
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button
                                            type="button"
                                            className="btn secondary"
                                            disabled={decide.isPending}
                                            onClick={() => setRejecting(true)}
                                        >
                                            <X size={15} /> Reject
                                        </button>
                                        <button
                                            type="button"
                                            className="btn primary"
                                            disabled={decide.isPending}
                                            onClick={() =>
                                                decide.mutate("authorize")
                                            }
                                        >
                                            <Check size={15} /> Authorize
                                        </button>
                                    </>
                                ))}
                        </div>
                    )}
                </div>
            ) : null}
        </Modal>
    );
}
