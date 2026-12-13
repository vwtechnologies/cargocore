import { titleCaseLabel } from "../lib/labels";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { PageActions } from "./PageActions";
import { useIsSaving } from "../lib/saving";
import { isForbidden, isPendingAuthorization } from "../lib/types";
import {
    AlertCircle,
    ArrowLeft,
    ArrowUpRight,
    Check,
    CircleCheck,
    CircleXmark,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Clock3,
    Inbox,
    History,
    Info,
    LoaderCircle,
    Trash2,
    X,
} from "./icons";
export function Spinner() {
    return <LoaderCircle className="spin" size={19} />;
}
/** App-wide progress bar and "Saving…" badge shown while any save runs. */
export function SavingIndicator() {
    const saving = useIsSaving();
    if (!saving) {
        return null;
    }
    return createPortal(
        <div className="saving-indicator" role="status" aria-live="polite">
            <span className="saving-bar" aria-hidden="true" />
            <span className="saving-badge">
                <Spinner />
                Saving…
            </span>
        </div>,
        document.body,
    );
}
export function Loading() {
    return (
        <div className="loading">
            <Spinner />
            <span>Loading your workspace…</span>
        </div>
    );
}
export function Badge({
    active = true,
    label,
}: {
    active?: boolean;
    label?: string;
}) {
    return (
        <span className={`badge ${active ? "active" : "inactive"}`}>
            <StatusIndicator active={active} />
            {label ?? (active ? "Active" : "Inactive")}
        </span>
    );
}
export function StatusIndicator({ active }: { active: boolean }) {
    const Icon = active ? CircleCheck : CircleXmark;
    return (
        <span
            className={`record-status-icon ${active ? "enabled" : "disabled"}`}
            role="img"
            aria-label={active ? "Active" : "Inactive"}
            title={active ? "Active" : "Inactive"}
        >
            <Icon size={16} />
        </span>
    );
}
export function ErrorState({
    error,
    retry,
}: {
    error: unknown;
    retry?: () => void;
}) {
    if (isForbidden(error)) return null;
    if (isPendingAuthorization(error))
        return (
            <div className="error-state held-state" role="status">
                <Clock3 size={20} />
                <div>
                    <strong>Sent for authorization</strong>
                    <p>
                        Nothing has changed yet. It takes effect once an
                        authorizer approves it.
                    </p>
                </div>
            </div>
        );
    return (
        <div className="error-state" role="alert">
            <AlertCircle size={20} />
            <div>
                <strong>We couldn’t complete that request</strong>
                <p>{error instanceof Error ? error.message : String(error)}</p>
                {retry && (
                    <button className="btn secondary small" onClick={retry}>
                        <History className="mobile-action-icon" /> Try again
                    </button>
                )}
            </div>
        </div>
    );
}
export function Empty({
    title = "No records yet",
    description = "Add your first record to get started.",
    action,
}: {
    title?: string;
    description?: string;
    action?: ReactNode;
}) {
    return (
        <div className="empty">
            <span className="empty-icon">
                <Inbox size={26} />
            </span>
            <h3>{title}</h3>
            <p>{description}</p>
            {action}
        </div>
    );
}
export function Modal({
    open,
    onClose,
    title,
    description,
    children,
    wide = false,
    appearance = "default",
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    children: ReactNode;
    wide?: boolean;
    appearance?: "default" | "confirmation";
}) {
    const previousFocus = useRef<HTMLElement | null>(null);
    return (
        <Dialog.Root
            open={open}
            onOpenChange={(v) => {
                if (!v) onClose();
            }}
        >
            <Dialog.Portal>
                <Dialog.Overlay className="modal-overlay" />
                <Dialog.Content
                    className={`modal ${wide ? "wide" : ""} ${appearance === "confirmation" ? "confirmation-modal" : ""}`}
                    {...(description ? {} : { "aria-describedby": undefined })}
                    onPointerDownOutside={(e) => e.preventDefault()}
                    onEscapeKeyDown={(event) => {
                        // Escape in an open dropdown closes only the dropdown, not the whole dialog.
                        if (
                            document.activeElement?.closest(
                                "[data-select-popover]",
                            )
                        ) {
                            event.preventDefault();
                        }
                    }}
                    onOpenAutoFocus={(event) => {
                        const focused = document.activeElement;
                        if (
                            focused instanceof HTMLElement &&
                            !(
                                event.target instanceof HTMLElement &&
                                event.target.contains(focused)
                            )
                        ) {
                            previousFocus.current = focused;
                        }
                    }}
                    onCloseAutoFocus={(event) => {
                        if (previousFocus.current?.isConnected) {
                            event.preventDefault();
                            previousFocus.current.focus();
                        }
                    }}
                >
                    <div
                        className={`modal-head ${appearance === "confirmation" ? "company-card-header" : ""}`}
                    >
                        <div
                            className={
                                appearance === "confirmation"
                                    ? "confirmation-title"
                                    : undefined
                            }
                        >
                            {appearance === "confirmation" && (
                                <Trash2 size={19} aria-hidden="true" />
                            )}
                            <Dialog.Title
                                className={
                                    appearance === "confirmation"
                                        ? "company-card-title"
                                        : undefined
                                }
                            >
                                {title}
                            </Dialog.Title>
                            {appearance !== "confirmation" && description && (
                                <Dialog.Description>
                                    {description}
                                </Dialog.Description>
                            )}
                        </div>
                        <Dialog.Close
                            className="icon-button"
                            aria-label="Close"
                        >
                            <X size={20} />
                        </Dialog.Close>
                    </div>
                    {appearance === "confirmation" && (
                        <Dialog.Description className="confirmation-description">
                            {description}
                        </Dialog.Description>
                    )}
                    {children}
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
/** A small (i) button that shows a short explanation on hover or keyboard focus. */
export function InfoTip({
    text,
    label,
    align = "center",
}: {
    text: string;
    label: string;
    align?: "center" | "end";
}) {
    return (
        <span className={`info-tip ${align}`}>
            <button
                type="button"
                aria-label={`About ${label}: ${text}`}
                onClick={(event) => event.preventDefault()}
            >
                <Info size={13} aria-hidden="true" />
            </button>
            <span className="info-tip-text" role="tooltip">
                {text}
            </span>
        </span>
    );
}
export function Confirm({
    open,
    title,
    description,
    onConfirm,
    onClose,
    busy = false,
    actionLabel = "Delete record",
    actionIcon,
}: {
    open: boolean;
    title: string;
    description: string;
    onConfirm: () => void;
    onClose: () => void;
    busy?: boolean;
    actionLabel?: string;
    actionIcon?: ReactNode;
}) {
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={title}
            description={description}
            appearance="confirmation"
        >
            <div className="modal-actions">
                <button
                    type="button"
                    className="btn-company-cancel"
                    onClick={onClose}
                >
                    <X size={15} aria-hidden="true" />
                    Cancel
                </button>
                <button
                    type="button"
                    className="btn danger confirmation-delete"
                    disabled={busy}
                    onClick={onConfirm}
                >
                    {busy ? (
                        <Spinner />
                    ) : (
                        (actionIcon ?? <Trash2 size={15} aria-hidden="true" />)
                    )}
                    {actionLabel}
                </button>
            </div>
        </Modal>
    );
}
export function Pagination({
    page,
    last,
    onChange,
}: {
    page: number;
    last: number;
    total: number;
    onChange: (p: number) => void;
}) {
    return (
        <div className="pagination">
            <span className="muted">
                Page {page} of {last}
            </span>
            <div>
                {[
                    [ChevronsLeft, 1, "First"],
                    [ChevronLeft, page - 1, "Previous"],
                    [ChevronRight, page + 1, "Next"],
                    [ChevronsRight, last, "Last"],
                ].map(([Icon, target, label], i) => {
                    const C = Icon as typeof Check;
                    return (
                        <button
                            key={String(label)}
                            className="icon-button"
                            title={String(label)}
                            aria-label={`${label} page`}
                            disabled={i < 2 ? page <= 1 : page >= last}
                            onClick={() => onChange(Number(target))}
                        >
                            <C size={16} />
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
export function useDebounced<T>(value: T, ms = 300) {
    const [result, setResult] = useState(value);
    useEffect(() => {
        const id = setTimeout(() => setResult(value), ms);
        return () => clearTimeout(id);
    }, [value, ms]);
    return result;
}
/** The standard top of every page: Back button, page icon and title, with page actions on the right. */
export function SectionHeader({
    title,
    icon,
    backTo = "/",
    actions,
}: {
    title: string;
    icon: ReactNode;
    backTo?: string;
    actions?: ReactNode;
}) {
    return (
        <header className="company-header">
            <div className="company-header-left">
                <Link
                    to={backTo}
                    className="company-back-btn"
                    aria-label="Back"
                >
                    <ArrowLeft size={16} />
                    <span>Back</span>
                </Link>
                <div className="company-icon-badge">{icon}</div>
                <div className="company-title-wrap">
                    <h1 className="company-page-title">{title}</h1>
                </div>
            </div>
            {actions && (
                <PageActions className="company-header-actions">
                    {actions}
                </PageActions>
            )}
        </header>
    );
}
export function PanelTitle({
    title,
    subtitle,
    action,
}: {
    title: string;
    subtitle?: string;
    action?: ReactNode;
}) {
    return (
        <div className="panel-title">
            <div>
                <h2>{titleCaseLabel(title)}</h2>
                {subtitle && <p>{subtitle}</p>}
            </div>
            {action}
        </div>
    );
}
export function ArrowLink() {
    return <ArrowUpRight size={15} />;
}
export {
    SearchableSelect,
    type SearchableOption,
    type SearchableSelectProps,
} from "./SearchableSelect";
