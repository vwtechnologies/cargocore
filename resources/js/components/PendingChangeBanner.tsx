import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, dateTime } from "../lib/api";
import { PendingChangeModal } from "../pages/PendingAuthorizationPage";
import { Clock3 } from "./icons";

/** The change waiting for authorization on one record, as `GET /pending-changes?scope=record` gives it. */
export type WaitingChange = {
    id: number;
    inputter: { id: number; name: string } | null;
    created_at: string | null;
    can_decide: boolean;
    can_withdraw: boolean;
};

/** The change waiting for authorization on this record, or null. The record can't be changed while one waits. */
export function useWaitingChange(entity: string, recordId?: number) {
    return useQuery({
        queryKey: ["pending-changes", "record", entity, recordId],
        queryFn: () =>
            api<{ data: WaitingChange | null }>(
                `/api/v1/pending-changes?scope=record&entity=${encodeURIComponent(entity)}&record_id=${recordId}`,
            ).then((response) => response.data),
        enabled: recordId !== undefined,
        refetchInterval: 30_000,
    }).data;
}

/** Says a record has a change waiting for authorization, and lets its inputter or an authorizer open it. */
export function PendingChangeBanner({
    entity,
    recordId,
}: {
    entity: string;
    recordId?: number;
}) {
    const waiting = useWaitingChange(entity, recordId);
    const [open, setOpen] = useState(false);
    if (!waiting) return null;
    const by = waiting.can_withdraw
        ? "You sent a change"
        : `${waiting.inputter?.name ?? "Someone"} sent a change`;
    return (
        <>
            <div className="pending-banner" role="status">
                <Clock3 size={16} aria-hidden="true" />
                <p>
                    <strong>Waiting for authorization.</strong> {by}
                    {waiting.created_at
                        ? ` on ${dateTime(waiting.created_at)}`
                        : ""}
                    . This record can't be changed until it is authorized,
                    rejected or withdrawn.
                </p>
                {(waiting.can_decide || waiting.can_withdraw) && (
                    <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setOpen(true)}
                    >
                        {waiting.can_decide ? "Review" : "View change"}
                    </button>
                )}
            </div>
            <PendingChangeModal
                changeId={open ? waiting.id : undefined}
                onClose={() => setOpen(false)}
            />
        </>
    );
}
