import { useState } from "react";
import { displayField } from "../lib/cnic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import {
    Search,
    ChevronRight,
    History,
    RotateLeft,
    X,
} from "../components/icons";
import { api, dateTime, params, display } from "../lib/api";
import { titleCaseLabel } from "../lib/labels";
import { useSession } from "../lib/session";
import { ApiError, type RecordData, type PageResult } from "../lib/types";
import {
    Confirm,
    Empty,
    ErrorState,
    Loading,
    Modal,
    Pagination,
    PanelTitle,
    SectionHeader,
    useDebounced,
} from "../components/ui";
export { UsersPage } from "./UsersPage";
export { RolesPage } from "./RolesPage";

type AuditChange = { before: unknown; after: unknown };
type AuditFieldRevert = {
    label: string;
    sensitive: boolean;
    revertable: boolean;
    reason: string | null;
    changed_since: boolean;
};
type AuditDetail = RecordData & {
    changes: Record<string, AuditChange>;
    reverted_from_id: number | null;
    revert: {
        available: boolean;
        reason: string | null;
        kind: "created" | "deleted" | "updated" | "other";
        whole_only: boolean;
        fields: Record<string, AuditFieldRevert>;
    };
};
type RecordFilter = { entity: string; id: number; label: string };

const formLabel = (entity: unknown) =>
    titleCaseLabel(String(entity ?? "").replaceAll("-", " "));

function AuditValue({ field, value }: { field: string; value: unknown }) {
    return (
        <pre>
            {value !== null && typeof value === "object"
                ? JSON.stringify(value, null, 2)
                : displayField(field, value)}
        </pre>
    );
}

const wholeRevertLabel = {
    created: "Remove added record",
    deleted: "Restore deleted record",
    updated: "Revert all changes",
    other: "Revert",
};

export function AuditPage() {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [entity, setEntity] = useState("");
    const [record, setRecord] = useState<RecordFilter>();
    const term = useDebounced(search);
    const [selectedId, setSelectedId] = useState<number>();
    const query = useQuery({
        queryKey: ["audit", page, term, entity, record?.entity, record?.id],
        queryFn: () =>
            api<PageResult & { entities: string[] }>(
                `/api/v1/audit?${params({
                    page,
                    search: term,
                    entity: record?.entity ?? entity,
                    record_id: record?.id,
                })}`,
            ),
        placeholderData: (previous) => previous,
    });
    const showRecord = (filter: RecordFilter) => {
        setRecord(filter);
        setEntity(filter.entity);
        setPage(1);
        setSelectedId(undefined);
    };
    return (
        <>
            <SectionHeader title="Audit History" icon={<History size={22} />} />
            <section className="panel">
                <PanelTitle
                    title="Activity Log"
                    subtitle="Sensitive values are shown only to users allowed to see them. Audit records cannot be edited, but changes can be reverted."
                />
                <div className="table-toolbar">
                    <div className="search-input">
                        <Search size={16} />
                        <input
                            aria-label="Search audit history"
                            placeholder="Search activity, module, or record…"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                        />
                    </div>
                    <select
                        aria-label="Filter by form"
                        value={entity}
                        onChange={(e) => {
                            setEntity(e.target.value);
                            setRecord(undefined);
                            setPage(1);
                        }}
                    >
                        <option value="">All forms</option>
                        {(query.data?.entities ?? []).map((name) => (
                            <option key={name} value={name}>
                                {formLabel(name)}
                            </option>
                        ))}
                    </select>
                    {record && (
                        <span className="audit-record-filter">
                            History of {record.label}
                            <button
                                type="button"
                                className="icon-button"
                                aria-label="Show all records"
                                onClick={() => {
                                    setRecord(undefined);
                                    setPage(1);
                                }}
                            >
                                <X size={13} />
                            </button>
                        </span>
                    )}
                </div>
                {query.isPending ? (
                    <Loading />
                ) : query.error ? (
                    <ErrorState error={query.error} />
                ) : !query.data?.data.length ? (
                    <Empty title="No Activity Found" />
                ) : (
                    <div className="table-scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Date & Time (Pkt)</th>
                                    <th>Action</th>
                                    <th>Module / Record</th>
                                    <th>Changed By</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {query.data.data.map((item) => (
                                    <tr
                                        key={item.id}
                                        onClick={() =>
                                            setSelectedId(Number(item.id))
                                        }
                                    >
                                        <td className="nowrap">
                                            {dateTime(item.created_at)}
                                        </td>
                                        <td>
                                            <span className="event-tag">
                                                {String(item.action).replaceAll(
                                                    "_",
                                                    " ",
                                                )}
                                            </span>
                                        </td>
                                        <td>
                                            <strong>
                                                {String(
                                                    item.record_label ??
                                                        item.entity,
                                                )}
                                            </strong>
                                            <small>
                                                {formLabel(item.entity)}{" "}
                                                {item.record_id
                                                    ? `#${item.record_id}`
                                                    : ""}
                                            </small>
                                        </td>
                                        <td>
                                            {(
                                                item.actor as {
                                                    name: string;
                                                } | null
                                            )?.name ?? "System"}
                                        </td>
                                        <td>
                                            <button
                                                className="icon-button"
                                                aria-label="View audit details"
                                                onClick={() =>
                                                    setSelectedId(
                                                        Number(item.id),
                                                    )
                                                }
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
                {query.data && (
                    <Pagination
                        page={page}
                        last={query.data.meta.last_page}
                        total={query.data.meta.total}
                        onChange={setPage}
                    />
                )}
            </section>
            <AuditDetailModal
                eventId={selectedId}
                onOpen={setSelectedId}
                onClose={() => setSelectedId(undefined)}
                onShowRecord={showRecord}
            />
        </>
    );
}

function AuditDetailModal({
    eventId,
    onOpen,
    onClose,
    onShowRecord,
}: {
    eventId?: number;
    onOpen: (id: number) => void;
    onClose: () => void;
    onShowRecord: (filter: RecordFilter) => void;
}) {
    const cache = useQueryClient();
    const { session } = useSession();
    const canRevert = session.permissions.includes("audit.revert");
    const [confirming, setConfirming] = useState<{ field?: string }>();
    const [error, setError] = useState<string>();
    const detail = useQuery({
        queryKey: ["audit", "event", eventId],
        queryFn: () =>
            api<{ data: AuditDetail }>(`/api/v1/audit/${eventId}`).then(
                (response) => response.data,
            ),
        enabled: eventId !== undefined,
    });
    const event = detail.data;
    const revert = useMutation({
        mutationFn: (field?: string) =>
            api<{ data: AuditDetail }>(`/api/v1/audit/${eventId}/revert`, {
                method: "POST",
                body: JSON.stringify(field ? { field } : {}),
            }),
        onSuccess: () => {
            toast.success("Change reverted");
            setConfirming(undefined);
            setError(undefined);
            void cache.invalidateQueries();
        },
        onError: (failure) => {
            setConfirming(undefined);
            setError(
                failure instanceof ApiError &&
                    Object.keys(failure.errors).length
                    ? Object.values(failure.errors).flat().join(" ")
                    : failure.message,
            );
        },
    });
    const close = () => {
        setError(undefined);
        onClose();
    };
    const fields = event?.revert.fields ?? {};
    const changedSince = Object.values(fields).some(
        (field) => field.changed_since,
    );
    const confirmField = confirming?.field
        ? fields[confirming.field]
        : undefined;
    return (
        <>
            <Modal
                open={eventId !== undefined}
                onClose={close}
                title="Change Details"
                description={
                    event
                        ? `${formLabel(event.entity)} · ${dateTime(event.created_at)}`
                        : ""
                }
                wide
            >
                <div className="audit-detail">
                    {detail.isPending ? (
                        <Loading />
                    ) : detail.error ? (
                        <ErrorState error={detail.error} />
                    ) : event ? (
                        <>
                            <dl className="detail-grid">
                                <div>
                                    <dt>Action</dt>
                                    <dd>{display(event.action)}</dd>
                                </div>
                                <div>
                                    <dt>Record</dt>
                                    <dd>
                                        {display(
                                            event.record_label ??
                                                (event.record_id
                                                    ? `#${event.record_id}`
                                                    : null),
                                        )}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Changed By</dt>
                                    <dd>
                                        {(
                                            event.actor as {
                                                name: string;
                                            } | null
                                        )?.name ?? "System"}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Source Ip</dt>
                                    <dd>{display(event.ip_address)}</dd>
                                </div>
                            </dl>
                            <div className="audit-actions">
                                {event.reverted_from_id != null && (
                                    <button
                                        type="button"
                                        className="btn secondary small"
                                        onClick={() =>
                                            onOpen(event.reverted_from_id!)
                                        }
                                    >
                                        Reverted from #{event.reverted_from_id}
                                    </button>
                                )}
                                {event.record_id != null && (
                                    <button
                                        type="button"
                                        className="btn secondary small"
                                        onClick={() =>
                                            onShowRecord({
                                                entity: String(event.entity),
                                                id: Number(event.record_id),
                                                label: String(
                                                    event.record_label ??
                                                        `#${event.record_id}`,
                                                ),
                                            })
                                        }
                                    >
                                        <History size={14} />
                                        This record's history
                                    </button>
                                )}
                                {canRevert && (
                                    <button
                                        type="button"
                                        className="btn primary small"
                                        disabled={
                                            !event.revert.available ||
                                            revert.isPending
                                        }
                                        title={event.revert.reason ?? undefined}
                                        onClick={() => setConfirming({})}
                                    >
                                        <RotateLeft size={14} />
                                        {wholeRevertLabel[event.revert.kind]}
                                    </button>
                                )}
                            </div>
                            {canRevert && event.revert.reason && (
                                <p className="notice">{event.revert.reason}</p>
                            )}
                            {canRevert &&
                                event.revert.available &&
                                changedSince && (
                                    <p className="notice warning">
                                        Some values were changed again after
                                        this. Reverting puts the old values back
                                        over the newer ones.
                                    </p>
                                )}
                            {error && <p className="notice">{error}</p>}
                            <table>
                                <thead>
                                    <tr>
                                        <th>Field</th>
                                        <th>Before</th>
                                        <th>After</th>
                                        {canRevert &&
                                            !event.revert.whole_only && <th />}
                                    </tr>
                                </thead>
                                <tbody>
                                    {Object.entries(event.changes ?? {}).map(
                                        ([key, change]) => {
                                            const field = fields[key];
                                            return (
                                                <tr key={key}>
                                                    <td>
                                                        <strong>
                                                            {field?.label ??
                                                                key}
                                                        </strong>
                                                        <span className="audit-tags">
                                                            {field?.sensitive && (
                                                                <span className="event-tag">
                                                                    Sensitive
                                                                </span>
                                                            )}
                                                            {field?.changed_since && (
                                                                <span className="event-tag warning">
                                                                    Changed
                                                                    since
                                                                </span>
                                                            )}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <AuditValue
                                                            field={key}
                                                            value={
                                                                change.before
                                                            }
                                                        />
                                                    </td>
                                                    <td>
                                                        <AuditValue
                                                            field={key}
                                                            value={change.after}
                                                        />
                                                    </td>
                                                    {canRevert &&
                                                        !event.revert
                                                            .whole_only && (
                                                            <td className="nowrap">
                                                                <button
                                                                    type="button"
                                                                    className="btn secondary small"
                                                                    disabled={
                                                                        !field?.revertable ||
                                                                        revert.isPending
                                                                    }
                                                                    title={
                                                                        field?.reason ??
                                                                        undefined
                                                                    }
                                                                    aria-label={`Revert ${field?.label ?? key}`}
                                                                    onClick={() =>
                                                                        setConfirming(
                                                                            {
                                                                                field: key,
                                                                            },
                                                                        )
                                                                    }
                                                                >
                                                                    <RotateLeft
                                                                        size={
                                                                            13
                                                                        }
                                                                    />
                                                                    Revert
                                                                </button>
                                                            </td>
                                                        )}
                                                </tr>
                                            );
                                        },
                                    )}
                                </tbody>
                            </table>
                        </>
                    ) : null}
                </div>
            </Modal>
            <Confirm
                open={confirming !== undefined}
                title={
                    confirmField
                        ? `Revert ${confirmField.label}?`
                        : `${event ? wholeRevertLabel[event.revert.kind] : "Revert"}?`
                }
                description={
                    confirmField
                        ? `${confirmField.label} will be set back to its value before this change. The revert is saved in the audit history.`
                        : event?.revert.kind === "created"
                          ? "The record added by this change will be deleted. The revert is saved in the audit history."
                          : event?.revert.kind === "deleted"
                            ? "The deleted record will be put back. The revert is saved in the audit history."
                            : "Every value you can revert will be set back to its value before this change. The revert is saved in the audit history."
                }
                busy={revert.isPending}
                actionLabel="Revert"
                actionIcon={<RotateLeft size={15} aria-hidden="true" />}
                onConfirm={() => revert.mutate(confirming?.field)}
                onClose={() => setConfirming(undefined)}
            />
        </>
    );
}
