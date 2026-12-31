import { titleCaseLabel } from "../lib/labels";
import { displayField } from "../lib/cnic";
import { nextFieldOnEnter } from "../lib/enter-key";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "react-router-dom";
import {
    ArrowLeft,
    Plus,
    Pencil,
    Trash2,
    Check,
    X,
    Search,
    Maximize2,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
} from "./icons";
import { Loading, Confirm, Modal, StatusIndicator } from "./ui";
import { display } from "../lib/api";
import type { RecordData } from "../lib/types";
import { useRecordShortcuts } from "../lib/record-shortcuts";
import { useSession } from "../lib/session";
import { useDirty } from "../lib/dirty";
import { hiddenKeys } from "../lib/fieldAccess";
import { PageActions } from "./PageActions";
import { useDirectoryDialog } from "../lib/use-directory-dialog";
import { ExportCsvButton, type ExportEntity } from "./ExportCsvButton";
import { PendingChangeBanner, useWaitingChange } from "./PendingChangeBanner";
import { sequenceCell } from "./DisplaySequence";

export interface MasterColumn<T = RecordData> {
    key: string;
    label: string;
    width?: string;
    className?: string;
    render?: (item: T, isSelected: boolean) => React.ReactNode;
}

export interface ViewAllColumn<T = RecordData> {
    key: string;
    label: string;
    width?: string;
    render?: (item: T) => React.ReactNode;
}

export interface MasterDetailShellProps<T extends RecordData = RecordData> {
    // Page Header
    title: string;
    icon: React.ReactNode;
    backTo?: string;

    // Top Action State
    isEditing: boolean;
    isCreating: boolean;
    isSaving?: boolean;
    hasSelectedItem: boolean;
    canCreate?: boolean;
    canUpdate?: boolean;
    canDelete?: boolean;
    onStartCreate: () => void;
    onStartEdit: () => void;
    onSave: () => void;
    onSaveShortcut?: () => void;
    onCancel: () => void;
    onDelete: () => void;
    newAriaLabel?: string;
    newButtonLabel?: string;

    // Master List Panel
    listHeading?: string;
    items: T[];
    columns: MasterColumn<T>[];
    selectedId: number | string | null;
    onSelectItem: (item: T) => void;
    isLoading?: boolean;
    emptyText?: string;
    search: string;
    onSearchChange: (value: string) => void;
    searchAriaLabel?: string;
    searchPlaceholder?: string;
    /** Optional filter controls shown between the search box and the list. */
    listFilters?: React.ReactNode;

    // Pagination
    page: number;
    lastPage: number;
    totalRecords: number;
    onPageChange: (page: number) => void;

    // View All Modal
    viewAllItems?: T[];
    viewAllColumns?: ViewAllColumn<T>[];
    onSelectFromViewAll?: (item: T) => void;

    /** When set, the list header offers the whole list as a CSV download. */
    exportEntity?: ExportEntity;
    /** Form whose records may have a change waiting for authorization. Defaults to `exportEntity`. */
    recordEntity?: string;

    // Delete Modal
    isDeleting?: boolean;
    onCloseDelete?: () => void;
    onConfirmDelete?: () => void;
    deleteTitle?: string;
    deleteDescription?: string;
    isDeletingBusy?: boolean;

    /** True while a record, or a new record, is open. Otherwise the page shows the full table. */
    recordOpen: boolean;
    /** Closes the open record and returns to the full table. */
    onBackToList: () => void;
    /** Columns of the full table. Defaults to the directory columns. */
    tableColumns?: MasterColumn<T>[];
    /** Opens the record form in a popup over the table instead of a full page. For short forms. */
    formModal?: boolean;
    /** Popup heading while a record is open in `formModal` mode. */
    formModalTitle?: string;

    // Record Form Content
    children: React.ReactNode;
}

export function MasterDetailShell<T extends RecordData = RecordData>(
    props: MasterDetailShellProps<T>,
) {
    const entity = props.recordEntity ?? props.exportEntity;
    const { clear: clearDirty } = useDirty();
    const latest = useRef(props);
    latest.current = props;
    useEffect(() => {
        /**
         * A save or delete sent for authorization changes nothing yet, so the
         * page leaves the form or the delete prompt as it would after a save.
         * Only the page's own request in flight counts, not nested tables.
         */
        function closeHeldForm() {
            const current = latest.current;
            if (current.isDeletingBusy && current.isDeleting) {
                current.onCloseDelete?.();
            } else if (
                current.isSaving &&
                (current.isEditing || current.isCreating)
            ) {
                clearDirty();
                window.setTimeout(() => latest.current.onCancel(), 0);
            }
        }
        window.addEventListener("change-held", closeHeldForm);
        return () => window.removeEventListener("change-held", closeHeldForm);
    }, [clearDirty]);
    const waiting = useWaitingChange(
        entity ?? "",
        entity && props.hasSelectedItem && !props.isCreating
            ? Number(props.selectedId)
            : undefined,
    );
    return (
        <MasterDetailLayout
            {...props}
            canUpdate={(props.canUpdate ?? true) && !waiting}
            canDelete={(props.canDelete ?? true) && !waiting}
        >
            {entity && props.hasSelectedItem && !props.isCreating && (
                <PendingChangeBanner
                    entity={entity}
                    recordId={Number(props.selectedId)}
                />
            )}
            {props.children}
        </MasterDetailLayout>
    );
}

function MasterDetailLayout<T extends RecordData = RecordData>({
    title,
    icon,
    backTo = "/",

    isEditing,
    isCreating,
    isSaving = false,
    hasSelectedItem,
    canCreate = true,
    canUpdate = true,
    canDelete = true,
    onStartCreate,
    onStartEdit,
    onSave,
    onSaveShortcut,
    onCancel,
    onDelete,
    newAriaLabel = "Add record",
    newButtonLabel = "New",

    listHeading,
    items,
    columns,
    selectedId,
    onSelectItem,
    isLoading = false,
    emptyText = `No ${title.toLowerCase()} found`,
    search,
    onSearchChange,
    searchAriaLabel = "Search records",
    searchPlaceholder = "Search records…",
    listFilters,

    page,
    lastPage,
    totalRecords,
    onPageChange,

    viewAllItems,
    viewAllColumns,
    onSelectFromViewAll,
    exportEntity,
    recordEntity,

    isDeleting = false,
    onCloseDelete,
    onConfirmDelete,
    deleteTitle = `Delete ${title}?`,
    deleteDescription = "Are you sure you want to delete this record? This action cannot be undone.",
    isDeletingBusy = false,

    recordOpen,
    onBackToList,
    tableColumns,
    formModal = false,
    formModalTitle,

    children,
}: MasterDetailShellProps<T>) {
    const shortcutScope = useRef<HTMLDivElement>(null);
    const modalShortcutScope = useRef<HTMLDivElement>(null);
    /** True while the record form replaces the table on the page. */
    const pageFormOpen = recordOpen && !formModal;
    const modalFormOpen = recordOpen && formModal;
    useRecordShortcuts({
        scope: shortcutScope,
        page: true,
        enabled: !isSaving,
        canCreate,
        canUpdate:
            canUpdate &&
            pageFormOpen &&
            hasSelectedItem &&
            !isEditing &&
            !isCreating,
        canSave: !!onSaveShortcut || isEditing || isCreating,
        onNew: onStartCreate,
        onEdit: onStartEdit,
        onSave: onSaveShortcut ?? onSave,
    });
    useRecordShortcuts({
        scope: modalShortcutScope,
        enabled: modalFormOpen && !isSaving,
        canSave: modalFormOpen && (isEditing || isCreating),
        canUpdate:
            modalFormOpen &&
            canUpdate &&
            hasSelectedItem &&
            !isEditing &&
            !isCreating,
        onEdit: onStartEdit,
        onSave: onSaveShortcut ?? onSave,
    });
    const { session } = useSession();
    const hidden = exportEntity
        ? hiddenKeys(session.fields, exportEntity)
        : new Set<string>();
    /* Lists that users put in order lead with each record's display sequence. */
    const entity = recordEntity ?? exportEntity;
    const showSequence =
        !!entity &&
        !!session.entities[entity]?.fields.display_sequence &&
        !hiddenKeys(session.fields, entity).has("display_sequence");
    const withSequence = (list: MasterColumn<T>[]): MasterColumn<T>[] =>
        showSequence &&
        !list.some((column) => column.key === "display_sequence")
            ? [
                  {
                      key: "display_sequence",
                      label: "#",
                      width: "70px",
                      render: (item: T) => sequenceCell(item),
                  },
                  ...list,
              ]
            : list;
    const directoryColumns: MasterColumn<T>[] = [
        ...withSequence(viewAllColumns ?? columns).filter(
            (column) => column.key !== "status" && !hidden.has(column.key),
        ),
        ...(hidden.has("status")
            ? []
            : [
                  {
                      key: "status",
                      label: "Status",
                      render: (item: T) => (
                          <StatusIndicator active={item.status !== false} />
                      ),
                  },
              ]),
    ];
    const fullTableColumns: MasterColumn<T>[] = [
        ...withSequence(tableColumns ?? viewAllColumns ?? columns).filter(
            (column) => column.key !== "status" && !hidden.has(column.key),
        ),
        ...(hidden.has("status")
            ? []
            : [
                  {
                      key: "status",
                      label: "Status",
                      render: (item: T) => (
                          <span
                              className={`view-all-badge ${item.status !== false ? "active" : "inactive"}`}
                          >
                              {item.status !== false ? "Active" : "Inactive"}
                          </span>
                      ),
                  },
              ]),
    ];
    const primaryTableColumn =
        fullTableColumns.find((column) => column.key === "name")?.key ??
        fullTableColumns.find((column) => column.key !== "display_sequence")
            ?.key;
    const primaryDirectoryColumn =
        directoryColumns.find((column) => column.key === "name")?.key ??
        directoryColumns.find((column) => column.key !== "display_sequence")
            ?.key;
    // View All Modal State
    const [viewAllOpen, setViewAllOpen] = useState(false);
    const [viewAllSearch, setViewAllSearch] = useState("");
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const viewAllSearchInputRef = useRef<HTMLInputElement | null>(null);
    const viewAllRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

    const tableContainerRef = useRef<HTMLDivElement | null>(null);
    const listPanelRef = useRef<HTMLElement | null>(null);
    const tableRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
    const [highlightedRow, setHighlightedRow] = useState(0);
    const activeRow = Math.max(0, Math.min(highlightedRow, items.length - 1));

    const selectedIndex = useMemo(() => {
        if (!selectedId) return 0;
        const idx = items.findIndex((i) => i.id === selectedId);
        return idx >= 0 ? idx : 0;
    }, [items, selectedId]);

    // Back on the table, keep the record that was open highlighted.
    useEffect(() => {
        if (!recordOpen) setHighlightedRow(selectedIndex);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recordOpen]);

    /** Opens a record from the table read-only; it is edited only after Edit is clicked. */
    function openRecord(item: T, fromDirectory = false) {
        if (fromDirectory && onSelectFromViewAll) {
            onSelectFromViewAll(item);
        } else {
            onSelectItem(item);
        }
    }

    function backToList() {
        onBackToList();
    }

    function moveHighlight(next: number) {
        if (items.length === 0) return;
        const index = Math.max(0, Math.min(items.length - 1, next));
        setHighlightedRow(index);
        tableRowRefs.current[index]?.scrollIntoView({
            block: "nearest",
            behavior: "smooth",
        });
    }

    // Keyboard navigation in the full table
    const handleTableKeyDown = (e: React.KeyboardEvent) => {
        if (viewAllOpen) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            moveHighlight(activeRow + 1);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            moveHighlight(activeRow - 1);
        } else if (e.key === "Enter") {
            e.preventDefault();
            const item = items[activeRow];
            if (item) openRecord(item);
        }
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "Enter") {
            e.preventDefault();
            tableContainerRef.current?.focus();
        }
    };

    // Universal Enter key navigation to move focus to the next field
    const handleEnterNav = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter") return;
        const target = e.target as HTMLElement;
        if (!target) return;

        // Do not navigate if inside search box or View All modal
        if (
            target.closest(".company-search-box") ||
            target.closest(".view-all-modal-box")
        )
            return;

        // If in a multiline textarea, allow regular Enter
        if (target.tagName === "TEXTAREA" && !e.ctrlKey) return;

        // If combobox popover is open, let combobox handle selection
        if (
            target.closest("[data-combobox-open='true']") ||
            target.closest(".reference-popover")
        )
            return;

        // If user pressed Enter on an explicit submit button or inline save button, allow normal click
        if (
            target.tagName === "BUTTON" &&
            (target.classList.contains("btn-company-save") ||
                target.classList.contains("btn-subcompany-add") ||
                target.classList.contains("btn-city-action-save") ||
                target.classList.contains("btn-branch-save") ||
                target.classList.contains("btn-officer-save"))
        ) {
            return;
        }

        // Find closest form or card or row container
        const container = target.closest(
            ".company-card, tr.city-row-inline-editing, tr.branch-row-inline-editing, tr.officer-row-inline-editing, tr.subcompany-row-inline-editing, form, .company-detail-panel",
        );
        if (!container) return;

        const selector =
            'input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), button.searchable-select-trigger:not([disabled]):not(.is-readonly), button[role="switch"]:not([disabled])';
        const fields = Array.from(
            container.querySelectorAll<HTMLElement>(selector),
        ).filter(
            (el) => el.offsetParent !== null && !el.hasAttribute("disabled"),
        );

        const next = nextFieldOnEnter(fields, target);
        if (next) {
            e.preventDefault();
            next.focus();
        }
    };

    // View All Modal Filtered Items
    const fullDataset = viewAllItems || items;
    const filteredViewAllItems = useMemo(() => {
        if (!viewAllSearch.trim()) return fullDataset;
        const q = viewAllSearch.toLowerCase();
        return fullDataset.filter((item) => {
            return (
                String(item.name || "")
                    .toLowerCase()
                    .includes(q) ||
                String(item.short_name || "")
                    .toLowerCase()
                    .includes(q) ||
                String(item.code || "")
                    .toLowerCase()
                    .includes(q) ||
                String(item.description || "")
                    .toLowerCase()
                    .includes(q) ||
                String(item.address || "")
                    .toLowerCase()
                    .includes(q)
            );
        });
    }, [fullDataset, viewAllSearch]);

    // Handle View All modal navigation
    const handleViewAllKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightedIndex((prev) =>
                Math.min(filteredViewAllItems.length - 1, prev + 1),
            );
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightedIndex((prev) => Math.max(0, prev - 1));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (filteredViewAllItems[highlightedIndex]) {
                const chosen = filteredViewAllItems[highlightedIndex];
                setViewAllOpen(false);
                openRecord(chosen, true);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            setViewAllOpen(false);
        }
    };

    useDirectoryDialog(viewAllOpen, viewAllSearchInputRef, () =>
        setViewAllOpen(false),
    );

    useEffect(() => {
        if (viewAllOpen && viewAllRowRefs.current[highlightedIndex]) {
            viewAllRowRefs.current[highlightedIndex]?.scrollIntoView({
                block: "nearest",
                behavior: "smooth",
            });
        }
    }, [highlightedIndex, viewAllOpen]);

    const openDirectory = () => {
        setViewAllOpen(true);
        setViewAllSearch("");
        setHighlightedIndex(0);
    };
    const listName = titleCaseLabel(listHeading || title);

    return (
        <div
            className={`company-page-container ${pageFormOpen ? "record-form-mode" : "record-table-mode"}`}
            data-view-mode={
                (pageFormOpen && !isEditing && !isCreating) || undefined
            }
            ref={shortcutScope}
        >
            {/* Top Page Header (Uniform across all pages) */}
            <header className="company-header">
                <div className="company-header-left">
                    {pageFormOpen ? (
                        <button
                            type="button"
                            className="company-back-btn"
                            onClick={backToList}
                            disabled={isSaving}
                            aria-label={`Back to all ${listName.toLowerCase()}`}
                            title={`Back to all ${listName.toLowerCase()}`}
                        >
                            <ArrowLeft size={16} />
                            <span>Back</span>
                        </button>
                    ) : (
                        <Link
                            to={backTo}
                            className="company-back-btn"
                            aria-label="Back"
                        >
                            <ArrowLeft size={16} />
                            <span>Back</span>
                        </Link>
                    )}

                    <div className="company-icon-badge">{icon}</div>

                    <div className="company-title-wrap">
                        <h1 className="company-page-title">{title}</h1>
                    </div>

                    {pageFormOpen && (
                        <button
                            type="button"
                            className="company-view-all-btn record-directory-btn"
                            onClick={openDirectory}
                            title={`Jump to another record in ${listName.toLowerCase()}`}
                            aria-label={`View all ${title.toLowerCase()}`}
                        >
                            <Maximize2 size={15} />
                        </button>
                    )}
                </div>

                <PageActions className="company-header-actions">
                    {pageFormOpen && (isEditing || isCreating) ? (
                        <>
                            <button
                                type="button"
                                className="btn-company-save"
                                aria-label="Save record"
                                onClick={onSave}
                                disabled={isSaving}
                            >
                                <Check size={16} />
                                <span>Save</span>
                            </button>

                            <button
                                type="button"
                                className="btn-company-cancel"
                                onClick={onCancel}
                                disabled={isSaving}
                                aria-label="Cancel"
                            >
                                <X size={15} />
                                <span>Cancel</span>
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="btn-company-new"
                                aria-label={newAriaLabel}
                                aria-keyshortcuts="Control+n Meta+n"
                                title="New Record (Ctrl/Cmd+N)"
                                onClick={onStartCreate}
                                disabled={!canCreate}
                            >
                                <Plus size={16} />
                                <span>{newButtonLabel}</span>
                            </button>

                            {pageFormOpen && (
                                <>
                                    <button
                                        type="button"
                                        className="btn-company-edit"
                                        aria-keyshortcuts="Control+e Meta+e"
                                        title="Edit Record (Ctrl/Cmd+E)"
                                        onClick={onStartEdit}
                                        disabled={
                                            !hasSelectedItem || !canUpdate
                                        }
                                        aria-label="Edit"
                                    >
                                        <Pencil size={15} />
                                        <span>Edit</span>
                                    </button>

                                    <button
                                        type="button"
                                        className="btn-company-delete"
                                        onClick={onDelete}
                                        disabled={
                                            !hasSelectedItem || !canDelete
                                        }
                                        aria-label="Delete"
                                    >
                                        <Trash2 size={15} />
                                        <span>Delete</span>
                                    </button>
                                </>
                            )}
                        </>
                    )}
                </PageActions>
            </header>

            {pageFormOpen ? (
                <main
                    className="company-detail-panel record-form-panel"
                    onKeyDown={handleEnterNav}
                >
                    {children}
                </main>
            ) : (
                <section
                    className="record-table-panel"
                    ref={listPanelRef}
                    aria-label={listName}
                >
                    <div className="record-table-toolbar">
                        <div className="company-search-box">
                            <Search size={16} className="company-search-icon" />
                            <input
                                type="text"
                                placeholder={searchPlaceholder}
                                value={search}
                                onChange={(e) => onSearchChange(e.target.value)}
                                onKeyDown={handleSearchKeyDown}
                                aria-label={searchAriaLabel}
                            />
                        </div>
                        {listFilters}
                        {exportEntity && (
                            <span className="company-list-actions">
                                <ExportCsvButton
                                    entity={exportEntity}
                                    label={title.toLowerCase()}
                                />
                            </span>
                        )}
                    </div>

                    <div
                        className="view-all-table-wrap record-table-wrap"
                        tabIndex={0}
                        ref={tableContainerRef}
                        onKeyDown={handleTableKeyDown}
                        role="region"
                        aria-label={`${title} Table Navigation`}
                    >
                        <table className="view-all-table record-table">
                            <thead>
                                <tr>
                                    {fullTableColumns.map((col) => (
                                        <th
                                            key={col.key}
                                            style={
                                                col.width
                                                    ? { width: col.width }
                                                    : undefined
                                            }
                                        >
                                            {titleCaseLabel(col.label)}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {isLoading && items.length === 0 ? (
                                    <tr className="view-all-empty-row">
                                        <td
                                            colSpan={fullTableColumns.length}
                                            className="table-loading-cell"
                                        >
                                            <Loading />
                                        </td>
                                    </tr>
                                ) : items.length === 0 ? (
                                    <tr className="view-all-empty-row">
                                        <td
                                            colSpan={fullTableColumns.length}
                                            className="table-empty-cell"
                                        >
                                            {emptyText}
                                        </td>
                                    </tr>
                                ) : (
                                    items.map((item, idx) => (
                                        <tr
                                            key={item.id}
                                            ref={(el) => {
                                                tableRowRefs.current[idx] = el;
                                            }}
                                            className={`view-all-row${idx === activeRow ? " record-row-highlight" : ""}`}
                                            onClick={() => openRecord(item)}
                                        >
                                            {fullTableColumns.map((col) => (
                                                <td
                                                    key={col.key}
                                                    data-label={titleCaseLabel(
                                                        col.label,
                                                    )}
                                                    className={
                                                        col.key ===
                                                        primaryTableColumn
                                                            ? "view-all-primary-cell"
                                                            : col.key ===
                                                                "status"
                                                              ? "view-all-status-cell"
                                                              : col.className
                                                    }
                                                >
                                                    {col.render ? (
                                                        col.render(
                                                            item,
                                                            selectedId ===
                                                                item.id,
                                                        )
                                                    ) : col.key === "name" ? (
                                                        <button
                                                            type="button"
                                                            className="company-row-btn"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openRecord(
                                                                    item,
                                                                );
                                                            }}
                                                        >
                                                            {String(
                                                                item.name || "",
                                                            )}
                                                        </button>
                                                    ) : (
                                                        displayField(
                                                            col.key,
                                                            item[col.key],
                                                        )
                                                    )}
                                                </td>
                                            ))}
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Footer */}
                    <div className="company-list-footer record-table-footer">
                        <span>
                            {totalRecords}{" "}
                            {totalRecords === 1 ? "record" : "records"} · Page{" "}
                            {page} of {Math.max(1, lastPage)}
                        </span>
                        <div className="company-pagination-btns">
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => onPageChange(1)}
                                title="First Page"
                                aria-label="First page"
                            >
                                <ChevronsLeft size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() =>
                                    onPageChange(Math.max(1, page - 1))
                                }
                                title="Previous Page"
                                aria-label="Previous page"
                            >
                                <ChevronLeft size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={page >= lastPage}
                                onClick={() => onPageChange(page + 1)}
                                title="Next Page"
                                aria-label="Next page"
                            >
                                <ChevronRight size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={page >= lastPage}
                                onClick={() => onPageChange(lastPage)}
                                title="Last Page"
                                aria-label="Last page"
                            >
                                <ChevronsRight size={15} />
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* View All Directory Popup (Uniform modal) */}
            {viewAllOpen && (
                <div
                    className="view-all-modal-overlay"
                    onClick={() => setViewAllOpen(false)}
                >
                    <div
                        className="view-all-modal-box"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`All ${title} Directory`}
                        data-state="open"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="view-all-modal-header">
                            <div>
                                <h3 className="view-all-modal-title">
                                    All {title} Directory
                                </h3>
                            </div>
                            <button
                                type="button"
                                className="view-all-close-btn"
                                onClick={() => setViewAllOpen(false)}
                                aria-label="Close directory"
                            >
                                <ArrowLeft className="mobile-action-icon" />
                                Close
                            </button>
                        </div>

                        <div className="view-all-search-wrap">
                            <Search
                                size={18}
                                className="view-all-search-icon"
                            />
                            <input
                                ref={viewAllSearchInputRef}
                                type="text"
                                placeholder="Search records…"
                                aria-label={`Search all ${title.toLowerCase()}`}
                                value={viewAllSearch}
                                onChange={(e) => {
                                    setViewAllSearch(e.target.value);
                                    setHighlightedIndex(0);
                                }}
                                onKeyDown={handleViewAllKeyDown}
                            />
                        </div>

                        <div
                            className="view-all-table-wrap"
                            tabIndex={0}
                            role="region"
                            aria-label="Directory records"
                        >
                            <table className="view-all-table">
                                <thead>
                                    <tr>
                                        {directoryColumns.map((col) => (
                                            <th
                                                key={col.key}
                                                style={
                                                    col.width
                                                        ? {
                                                              width: col.width,
                                                          }
                                                        : undefined
                                                }
                                            >
                                                {titleCaseLabel(col.label)}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredViewAllItems.length === 0 ? (
                                        <tr className="view-all-empty-row">
                                            <td
                                                colSpan={
                                                    directoryColumns.length
                                                }
                                                style={{
                                                    textAlign: "center",
                                                    padding: "40px",
                                                    color: "var(--text-muted)",
                                                    fontSize:
                                                        "var(--text-base)",
                                                }}
                                            >
                                                No records found matching
                                                &ldquo;{viewAllSearch}&rdquo;
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredViewAllItems.map(
                                            (item, idx) => {
                                                const isHighlighted =
                                                    idx === highlightedIndex;
                                                const isCurrent =
                                                    selectedId === item.id;
                                                return (
                                                    <tr
                                                        key={item.id}
                                                        ref={(el) => {
                                                            viewAllRowRefs.current[
                                                                idx
                                                            ] = el;
                                                        }}
                                                        className={`view-all-row ${isHighlighted ? "view-all-row-active" : ""}`}
                                                        onClick={() => {
                                                            setViewAllOpen(
                                                                false,
                                                            );
                                                            openRecord(
                                                                item,
                                                                true,
                                                            );
                                                        }}
                                                        onMouseEnter={() =>
                                                            setHighlightedIndex(
                                                                idx,
                                                            )
                                                        }
                                                    >
                                                        {directoryColumns.map(
                                                            (col) => (
                                                                <td
                                                                    key={
                                                                        col.key
                                                                    }
                                                                    data-label={titleCaseLabel(
                                                                        col.label,
                                                                    )}
                                                                    className={
                                                                        col.key ===
                                                                        primaryDirectoryColumn
                                                                            ? "view-all-primary-cell"
                                                                            : col.key ===
                                                                                "status"
                                                                              ? "view-all-status-cell"
                                                                              : [
                                                                                      "description",
                                                                                      "address",
                                                                                  ].includes(
                                                                                      col.key,
                                                                                  )
                                                                                ? "view-all-wide-cell"
                                                                                : undefined
                                                                    }
                                                                >
                                                                    {col.render ? (
                                                                        col.render(
                                                                            item,
                                                                            isCurrent,
                                                                        )
                                                                    ) : col.key ===
                                                                      "name" ? (
                                                                        <div className="view-all-record-name">
                                                                            <span>
                                                                                {String(
                                                                                    item.name ||
                                                                                        "",
                                                                                )}
                                                                            </span>
                                                                            {isCurrent && (
                                                                                <span className="view-all-current">
                                                                                    Current
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    ) : col.key ===
                                                                      "status" ? (
                                                                        <span
                                                                            className={`view-all-badge ${item.status !== false ? "active" : "inactive"}`}
                                                                        >
                                                                            {item.status !==
                                                                            false
                                                                                ? "Active"
                                                                                : "Inactive"}
                                                                        </span>
                                                                    ) : (
                                                                        display(
                                                                            item[
                                                                                col
                                                                                    .key
                                                                            ],
                                                                        )
                                                                    )}
                                                                </td>
                                                            ),
                                                        )}
                                                    </tr>
                                                );
                                            },
                                        )
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {modalFormOpen && (
                <Modal
                    open
                    onClose={backToList}
                    title={
                        formModalTitle ?? (isCreating ? `New ${title}` : title)
                    }
                >
                    <div
                        ref={modalShortcutScope}
                        className="record-form-modal"
                        data-view-mode={
                            (!isEditing && !isCreating) || undefined
                        }
                        onKeyDown={handleEnterNav}
                    >
                        {children}
                    </div>
                    <div className="modal-actions record-form-modal-actions">
                        {!isCreating && hasSelectedItem && (
                            <button
                                type="button"
                                className="btn danger record-form-modal-delete"
                                onClick={onDelete}
                                disabled={!canDelete || isSaving}
                                aria-label="Delete"
                            >
                                <Trash2 size={15} />
                                <span>Delete</span>
                            </button>
                        )}
                        <button
                            type="button"
                            className="btn"
                            onClick={backToList}
                            disabled={isSaving}
                            aria-label={
                                isEditing || isCreating ? "Cancel" : "Close"
                            }
                        >
                            <X size={15} />
                            <span>
                                {isEditing || isCreating ? "Cancel" : "Close"}
                            </span>
                        </button>
                        {isEditing || isCreating ? (
                            <button
                                type="button"
                                className="btn primary"
                                aria-label="Save record"
                                aria-keyshortcuts="Control+s Meta+s"
                                onClick={onSave}
                                disabled={isSaving}
                            >
                                <Check size={16} />
                                <span>Save</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="btn primary"
                                aria-label="Edit"
                                onClick={onStartEdit}
                                disabled={!hasSelectedItem || !canUpdate}
                            >
                                <Pencil size={15} />
                                <span>Edit</span>
                            </button>
                        )}
                    </div>
                </Modal>
            )}

            {/* Delete Confirmation Modal */}
            {isDeleting && (
                <Confirm
                    open={isDeleting}
                    onClose={onCloseDelete || (() => {})}
                    onConfirm={onConfirmDelete || (() => {})}
                    title={deleteTitle}
                    description={deleteDescription}
                    busy={isDeletingBusy}
                />
            )}
        </div>
    );
}
