import { useState, useMemo, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ExportCsvButton } from "../components/ExportCsvButton";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    ArrowLeft,
    Building2,
    Plus,
    Pencil,
    Trash2,
    Search,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Check,
    X,
    Maximize2,
    AlertCircle,
} from "../components/icons";
import { toast } from "../lib/toast";
import { api, managementApi, params } from "../lib/api";
import { useSession } from "../lib/session";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useRecordShortcuts } from "../lib/record-shortcuts";
import { PageActions } from "../components/PageActions";
import { useDirectoryDialog } from "../lib/use-directory-dialog";
import { ApiError } from "../lib/types";
import type { PageResult, RecordData } from "../lib/types";
import {
    Confirm,
    Loading,
    ErrorState,
    useDebounced,
    StatusIndicator,
} from "../components/ui";

import {
    CompanyProfile,
    companyValues,
    emptyCompany,
    type CompanyFormData,
} from "./CompanyProfile";
import { sequenceCell, sequencePayload } from "../components/DisplaySequence";

export function CompaniesPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { session } = useSession();
    const cache = useQueryClient();
    const guard = useDirty();

    const [search, setSearch] = useState("");
    const debouncedSearch = useDebounced(search);
    const [page, setPage] = useState(1);
    const [mainOnly, setMainOnly] = useState(false);

    // Inline form state
    const [isEditing, setIsEditing] = useState(false);
    const editVersion = useRef(0);
    const [isCreating, setIsCreating] = useState(false);
    const [formData, setFormData] = useState<CompanyFormData>({
        ...emptyCompany,
    });

    const firstInputRef = useRef<HTMLInputElement | null>(null);
    const shortcutScope = useRef<HTMLDivElement>(null);
    const initialCompanyForm = useRef(formData);
    useDirtyForm(
        (isEditing || isCreating) &&
            JSON.stringify(formData) !==
                JSON.stringify(initialCompanyForm.current),
    );
    const tableContainerRef = useRef<HTMLDivElement | null>(null);
    const tableRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

    // Delete modal
    const [deletingCompany, setDeletingCompany] = useState(false);

    // View All Companies Directory popup state
    const [viewAllOpen, setViewAllOpen] = useState(false);
    const [viewAllSearch, setViewAllSearch] = useState("");
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const viewAllSearchInputRef = useRef<HTMLInputElement | null>(null);
    const viewAllRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

    // Fetch all companies for master list (max 25 at a time)
    const companiesQuery = useQuery({
        queryKey: ["companies-list", debouncedSearch, page, mainOnly],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/companies?${params({
                    search: debouncedSearch,
                    page,
                    per_page: 25,
                    main_only: mainOnly ? 1 : undefined,
                })}`,
            ),
    });

    const companies = useMemo(
        () => (companiesQuery.data?.data as RecordData[]) || [],
        [companiesQuery.data],
    );

    // A company is open only when its id is in the URL; otherwise the page shows the full table.
    const selectedCompanyId = id ? Number(id) : null;
    const recordOpen = isCreating || !!id;
    const [highlightedRow, setHighlightedRow] = useState(0);

    // Fetch selected company detail
    const selectedCompanyQuery = useQuery({
        queryKey: ["company-detail", selectedCompanyId],
        queryFn: () =>
            managementApi<{ data: RecordData }>(
                `/api/v1/companies/${selectedCompanyId}`,
            ),
        enabled: !!selectedCompanyId,
    });

    // Provide immediate fallback to item from list so it never shows stuck loader
    useEffect(() => {
        if (
            selectedCompanyQuery.error instanceof ApiError &&
            selectedCompanyQuery.error.status === 404
        ) {
            setIsEditing(false);
            navigate("/companies", { replace: true });
        }
    }, [selectedCompanyQuery.error, navigate]);

    const selectedCompany = useMemo(() => {
        if (selectedCompanyQuery.isError) return null;
        if (selectedCompanyQuery.data?.data) {
            return selectedCompanyQuery.data.data;
        }
        if (selectedCompanyId) {
            return companies.find((c) => c.id === selectedCompanyId) || null;
        }
        return null;
    }, [
        selectedCompanyQuery.data,
        selectedCompanyQuery.isError,
        selectedCompanyId,
        companies,
    ]);

    // Current index in the master companies table
    const selectedIndex = useMemo(() => {
        if (!selectedCompanyId) return 0;
        const idx = companies.findIndex((c) => c.id === selectedCompanyId);
        return idx >= 0 ? idx : 0;
    }, [companies, selectedCompanyId]);
    const activeRow = Math.min(
        highlightedRow,
        Math.max(0, companies.length - 1),
    );

    // Highlight the company just closed when returning to the table
    useEffect(() => {
        if (!recordOpen) setHighlightedRow(selectedIndex);
    }, [recordOpen, selectedIndex]);

    // Child companies of the open company
    const childCompaniesQuery = useQuery({
        queryKey: ["child-companies", selectedCompanyId],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/companies?${params({ parent_company_id: selectedCompanyId, per_page: 100 })}`,
            ),
        enabled: !!selectedCompanyId,
    });

    const childCompanies = useMemo(
        () => (childCompaniesQuery.data?.data as RecordData[]) || [],
        [childCompaniesQuery.data],
    );

    // Sync formData when selected company loads or changes
    useEffect(() => {
        if (selectedCompany && !isCreating && !isEditing) {
            setFormData(companyValues(selectedCompany));
            setIsEditing(false);
        }
    }, [selectedCompany, isCreating, isEditing]);

    // Reset edit/create modes when switching company id
    useEffect(() => {
        setIsEditing(false);
        setIsCreating(false);
    }, [id]);

    /** Starts a new company; a parent id opens it as that company's group or linked company. */
    const handleStartCreate = (
        parentCompanyId?: number,
        parentLink: "group" | "linked" = "group",
    ) => {
        if (!session.entities.companies.capabilities.create) return;
        if (guard.dirty) {
            toast.error(
                "Save or cancel unsaved changes before creating a company.",
            );
            return;
        }
        setIsCreating(true);
        setIsEditing(false);
        const next = {
            ...emptyCompany,
            parent_company_id: parentCompanyId ?? null,
            parent_link: parentCompanyId ? parentLink : "",
        };
        initialCompanyForm.current = next;
        setFormData(next);
    };

    // Start inline edit
    const handleStartEdit = () => {
        if (!session.entities.companies.capabilities.update) return;
        if (!selectedCompany) return;
        editVersion.current = selectedCompany!.version;
        setIsEditing(true);
        setIsCreating(false);
        const next = companyValues(selectedCompany);
        initialCompanyForm.current = next;
        setFormData(next);
    };

    // Focus table container when returning to read-only
    const previouslyViewingDirectory = useRef(false);
    useEffect(() => {
        const closedDirectory =
            previouslyViewingDirectory.current && !viewAllOpen;
        previouslyViewingDirectory.current = viewAllOpen;
        if (!isEditing && !isCreating && !viewAllOpen && !closedDirectory) {
            tableContainerRef.current?.focus();
        }
    }, [isEditing, isCreating, viewAllOpen]);

    // Cancel inline edit / create
    const handleCancel = () => {
        setIsEditing(false);
        setIsCreating(false);
        if (selectedCompany) {
            setFormData(companyValues(selectedCompany));
        }
        tableContainerRef.current?.focus();
    };

    // Opens a company from the table read-only; Edit switches it to the form
    const openCompany = (company: RecordData) => {
        attemptNavigation(() => {
            setIsCreating(false);
            setIsEditing(false);
            navigate(`/companies/${company.id}`);
        });
    };

    // Closes the open company and returns to the full table
    const handleBackToList = () => {
        const leave = () => {
            setIsCreating(false);
            setIsEditing(false);
            navigate("/companies");
        };
        if (guard.dirty) {
            if (!isSaving && guard.discard()) leave();
            return;
        }
        attemptNavigation(leave);
    };

    const moveHighlight = (next: number) => {
        if (companies.length === 0) return;
        const index = Math.max(0, Math.min(companies.length - 1, next));
        setHighlightedRow(index);
        tableRowRefs.current[index]?.scrollIntoView({
            block: "nearest",
            behavior: "smooth",
        });
    };

    // Table keyboard navigation: arrow keys move the highlight, Enter opens the company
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
            const company = companies[activeRow];
            if (company) openCompany(company);
        }
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "Enter") {
            e.preventDefault();
            tableContainerRef.current?.focus();
        }
    };

    // Escape in a form field cancels the edit
    const handleFormKeyDown = (e: React.KeyboardEvent) => {
        const target = e.target as HTMLElement;
        if (
            e.key === "Escape" &&
            !e.defaultPrevented &&
            (isEditing || isCreating) &&
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) &&
            !target.closest("[data-detail-record-region]")
        ) {
            e.preventDefault();
            handleCancel();
            return;
        }
        handleEnterNav(e);
    };

    // Create company mutation
    const createCompanyMutation = useMutation({
        mutationFn: (data: CompanyFormData) => {
            const payload: Record<string, unknown> = {
                ...data,
                parent_company_id: data.parent_company_id || null,
                website: data.website.trim() || null,
                display_sequence: sequencePayload(data.display_sequence),
            };
            return api<{ data: RecordData }>("/api/v1/companies", {
                method: "POST",
                body: JSON.stringify(payload),
            });
        },
        onSuccess: async (res) => {
            cache.invalidateQueries({ queryKey: ["companies-list"] });
            cache.invalidateQueries({ queryKey: ["child-companies"] });
            cache.invalidateQueries({ queryKey: ["all-companies-directory"] });
            cache.invalidateQueries({ queryKey: ["dashboard"] });
            await cache.invalidateQueries({ queryKey: ["session"] });
            toast.success("Company created successfully");
            setIsCreating(false);
            setIsEditing(false);
            navigate(`/companies/${res.data.id}`);
        },
        onError: (err: Error) => {
            toast.error(err.message || "Failed to create company");
        },
    });

    // Update company mutation
    const updateCompanyMutation = useMutation({
        mutationFn: (data: CompanyFormData) => {
            const payload: Record<string, unknown> = {
                ...data,
                parent_company_id: data.parent_company_id || null,
                website: data.website.trim() || null,
                display_sequence: sequencePayload(data.display_sequence),
                version: editVersion.current,
            };
            return api<{ data: RecordData }>(
                `/api/v1/companies/${selectedCompany?.id}`,
                {
                    method: "PUT",
                    body: JSON.stringify(payload),
                },
            );
        },
        onSuccess: async () => {
            cache.invalidateQueries({ queryKey: ["companies-list"] });
            cache.invalidateQueries({ queryKey: ["all-companies-directory"] });
            cache.invalidateQueries({
                queryKey: ["company-detail", selectedCompany?.id],
            });
            cache.invalidateQueries({ queryKey: ["dashboard"] });
            await cache.invalidateQueries({ queryKey: ["session"] });
            toast.success("Company updated successfully");
            setIsEditing(false);
            setIsCreating(false);
        },
        onError: (err: Error) => {
            toast.error(err.message || "Failed to update company");
        },
    });

    const isSaving =
        createCompanyMutation.isPending || updateCompanyMutation.isPending;

    const handleSave = () => {
        if (!formData.name.trim()) {
            toast.error("Company name is required");
            return;
        }
        if (isCreating) {
            createCompanyMutation.mutate(formData);
        } else if (isEditing && selectedCompany) {
            updateCompanyMutation.mutate(formData);
        }
    };

    // Delete company mutation
    const deleteCompanyMutation = useMutation({
        mutationFn: () =>
            api(`/api/v1/companies/${selectedCompany?.id}`, {
                method: "DELETE",
                body: JSON.stringify({ version: selectedCompany?.version }),
            }),
        onSuccess: () => {
            cache.invalidateQueries({ queryKey: ["companies-list"] });
            cache.invalidateQueries({ queryKey: ["all-companies-directory"] });
            cache.invalidateQueries({ queryKey: ["dashboard"] });
            toast.success("Company deleted successfully");
            setDeletingCompany(false);
            navigate("/companies");
        },
        onError: (err: Error) => {
            toast.error(err.message);
            setDeletingCompany(false);
        },
    });

    /** Runs a navigation only when the open form has no unsaved changes. */
    const attemptNavigation = (targetAction: () => void) => {
        if (guard.dirty) {
            toast.error(
                "Save or cancel unsaved changes before switching records.",
            );
            return;
        }
        targetAction();
    };

    // View All Companies Directory query
    const allCompaniesQuery = useQuery({
        queryKey: ["all-companies-directory"],
        queryFn: () =>
            managementApi<PageResult>(`/api/v1/companies?per_page=100`),
        enabled: viewAllOpen,
    });

    const allCompanies = useMemo(
        () => (allCompaniesQuery.data?.data as RecordData[]) || companies,
        [allCompaniesQuery.data, companies],
    );

    const filteredCompanies = useMemo(() => {
        if (!viewAllSearch.trim()) return allCompanies;
        const q = viewAllSearch.toLowerCase();
        return allCompanies.filter((c) => {
            const name = String(c.name || "").toLowerCase();
            const code = String(c.short_name || c.code || "").toLowerCase();
            const phone = String(c.primary_contact_number || "").toLowerCase();
            const fax = String(c.ntn || "").toLowerCase();
            const website = String(c.website || "").toLowerCase();
            const address = String(c.primary_address || "").toLowerCase();
            return (
                name.includes(q) ||
                code.includes(q) ||
                phone.includes(q) ||
                fax.includes(q) ||
                website.includes(q) ||
                address.includes(q)
            );
        });
    }, [allCompanies, viewAllSearch]);

    // Handle View All popup keyboard navigation
    const handleViewAllKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightedIndex((prev) =>
                Math.min(filteredCompanies.length - 1, prev + 1),
            );
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightedIndex((prev) => Math.max(0, prev - 1));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (filteredCompanies[highlightedIndex]) {
                handleSelectFromViewAll(filteredCompanies[highlightedIndex]);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            setViewAllOpen(false);
        }
    };

    const handleSelectFromViewAll = (c: RecordData) => {
        if (guard.dirty) {
            toast.error(
                "Save or cancel unsaved changes before switching records.",
            );
            return;
        }
        setViewAllOpen(false);
        setIsEditing(false);
        setIsCreating(false);
        navigate(`/companies/${c.id}`);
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

    const companyCapabilities = session.entities.companies.capabilities;
    useRecordShortcuts({
        scope: shortcutScope,
        page: true,
        enabled: !isSaving,
        canCreate: companyCapabilities.create,
        canUpdate:
            companyCapabilities.update &&
            !!selectedCompany &&
            !isEditing &&
            !isCreating,
        canSave: isCreating
            ? companyCapabilities.create
            : isEditing && companyCapabilities.update,
        onNew: () => attemptNavigation(() => handleStartCreate()),
        onEdit: () => attemptNavigation(handleStartEdit),
        onSave: () => {
            if (isEditing || isCreating) handleSave();
        },
    });

    // Enter key navigation to move to next field
    const handleEnterNav = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter") return;
        if (
            (e.target as HTMLElement).closest(
                "[data-detail-record-region], [role=tablist]",
            )
        )
            return;
        const target = e.target as HTMLElement;
        if (!target) return;
        if (
            target.closest(".company-search-box") ||
            target.closest(".view-all-modal-box")
        )
            return;
        if (target.tagName === "TEXTAREA" && !e.ctrlKey) return;
        if (target.closest("[data-combobox-open='true']")) return;
        if (
            target.tagName === "BUTTON" &&
            target.classList.contains("btn-company-save")
        ) {
            return;
        }

        const container = target.closest(
            ".company-card, form, .company-detail-panel",
        );
        if (!container) return;

        const selector =
            'input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), button.searchable-select-trigger:not([disabled]):not(.is-readonly), button[role="switch"]:not([disabled])';
        const fields = Array.from(
            container.querySelectorAll<HTMLElement>(selector),
        ).filter(
            (el) => el.offsetParent !== null && !el.hasAttribute("disabled"),
        );

        const currentIndex = fields.indexOf(target);
        if (currentIndex !== -1 && currentIndex + 1 < fields.length) {
            e.preventDefault();
            fields[currentIndex + 1].focus();
        }
    };

    return (
        <div
            className={`company-page-container ${recordOpen ? "record-form-mode" : "record-table-mode"}`}
            data-view-mode={
                (recordOpen && !isEditing && !isCreating) || undefined
            }
            ref={shortcutScope}
        >
            {/* Top Page Header */}
            <header className="company-header">
                <div className="company-header-left">
                    {recordOpen ? (
                        <button
                            type="button"
                            className="company-back-btn"
                            onClick={handleBackToList}
                            aria-label="Back to all companies"
                            title="Back to all companies"
                        >
                            <ArrowLeft size={16} />
                            <span>Back</span>
                        </button>
                    ) : (
                        <Link to="/" className="company-back-btn">
                            <ArrowLeft size={16} />
                            <span>Back</span>
                        </Link>
                    )}

                    <div className="company-icon-badge">
                        <Building2 size={22} />
                    </div>

                    <div className="company-title-wrap">
                        <h1 className="company-page-title">Companies</h1>
                    </div>

                    {recordOpen && (
                        <button
                            type="button"
                            className="company-view-all-btn record-directory-btn"
                            onClick={() => {
                                setViewAllOpen(true);
                                setViewAllSearch("");
                                setHighlightedIndex(0);
                            }}
                            title="Open another company"
                            aria-label="View all companies"
                        >
                            <Maximize2 size={15} />
                        </button>
                    )}
                </div>

                <PageActions className="company-header-actions">
                    {isEditing || isCreating ? (
                        <>
                            <button
                                type="button"
                                className="btn-company-save"
                                aria-label="Save record"
                                onClick={handleSave}
                                disabled={isSaving}
                            >
                                <Check size={16} />
                                <span>Save</span>
                            </button>

                            <button
                                type="button"
                                className="btn-company-cancel"
                                onClick={handleCancel}
                                disabled={isSaving}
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
                                aria-label={id ? "New company" : "Add record"}
                                onClick={() => handleStartCreate()}
                                disabled={
                                    !companyCapabilities.create || isSaving
                                }
                                aria-keyshortcuts="Control+n Meta+n"
                                title="New Record (Ctrl/Cmd+N)"
                            >
                                <Plus size={16} />
                                <span>New</span>
                            </button>

                            {recordOpen && (
                                <>
                                    <button
                                        type="button"
                                        className="btn-company-edit"
                                        onClick={handleStartEdit}
                                        disabled={
                                            !selectedCompany ||
                                            !companyCapabilities.update ||
                                            isSaving
                                        }
                                        aria-keyshortcuts="Control+e Meta+e"
                                        title="Edit Selected Record (Ctrl/Cmd+E)"
                                    >
                                        <Pencil size={15} />
                                        <span>Edit</span>
                                    </button>

                                    <button
                                        type="button"
                                        className="btn-company-delete"
                                        onClick={() => setDeletingCompany(true)}
                                        disabled={
                                            !selectedCompany ||
                                            !companyCapabilities.delete
                                        }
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

            {recordOpen ? (
                <main
                    className="company-detail-panel record-form-panel"
                    onKeyDown={handleFormKeyDown}
                >
                    {selectedCompanyQuery.isPending &&
                    !selectedCompany &&
                    !isCreating ? (
                        <div className="company-card loading-card">
                            <Loading />
                        </div>
                    ) : selectedCompanyQuery.error &&
                      !selectedCompany &&
                      !isCreating ? (
                        <div className="company-card error-card">
                            <ErrorState error={selectedCompanyQuery.error} />
                        </div>
                    ) : selectedCompany || isCreating ? (
                        <>
                            {/* Top Card: Company Record Details */}
                            <div
                                className="company-card"
                                {...(isCreating
                                    ? {
                                          role: "dialog",
                                          "aria-label": "New company",
                                      }
                                    : {})}
                            >
                                <div className="company-card-header">
                                    <div className="company-card-header-left">
                                        <h2 className="company-card-title">
                                            {isCreating
                                                ? formData.parent_company_id
                                                    ? formData.parent_link ===
                                                      "linked"
                                                        ? "New Linked Company"
                                                        : "New Group Company"
                                                    : "New Company"
                                                : String(
                                                      selectedCompany?.name ??
                                                          "—",
                                                  )}
                                        </h2>
                                        {!isCreating &&
                                            !!selectedCompany?.parent_company_id && (
                                                <button
                                                    type="button"
                                                    className="company-parent-link"
                                                    onClick={() =>
                                                        openCompany({
                                                            id: selectedCompany.parent_company_id,
                                                        } as RecordData)
                                                    }
                                                >
                                                    {selectedCompany.parent_link ===
                                                    "linked"
                                                        ? "Linked company of"
                                                        : "Group company of"}{" "}
                                                    {String(
                                                        selectedCompany.parent_company_name ??
                                                            "parent company",
                                                    )}
                                                </button>
                                            )}
                                    </div>

                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: "10px",
                                        }}
                                    >
                                        {!isCreating &&
                                            selectedCompany &&
                                            session.permissions.includes(
                                                "ledgers.view",
                                            ) && (
                                                <Link
                                                    to={`/company-ledger/${selectedCompany.id}`}
                                                    className="company-ledger-link"
                                                >
                                                    Ledger
                                                </Link>
                                            )}
                                        {isCreating ? (
                                            <span className="company-editing-badge">
                                                <Plus size={13} /> Creating
                                            </span>
                                        ) : isEditing ? (
                                            <span className="company-editing-badge">
                                                <Pencil size={13} /> Editing
                                            </span>
                                        ) : (
                                            <span className="company-readonly-badge">
                                                Read only
                                            </span>
                                        )}

                                        {(isEditing || isCreating) && (
                                            <div
                                                style={{
                                                    display: "flex",
                                                    gap: "8px",
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    className="btn-company-save"
                                                    aria-label="Save record"
                                                    onClick={handleSave}
                                                    disabled={isSaving}
                                                >
                                                    <Check size={16} />
                                                    <span>Save</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn-company-cancel"
                                                    onClick={handleCancel}
                                                    disabled={isSaving}
                                                >
                                                    <X size={15} />
                                                    <span>Cancel</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="company-card-body">
                                    <CompanyProfile
                                        key={
                                            isCreating
                                                ? "new"
                                                : selectedCompany?.id
                                        }
                                        company={
                                            isCreating
                                                ? undefined
                                                : selectedCompany?.id
                                        }
                                        value={formData}
                                        onChange={setFormData}
                                        editable={isEditing || isCreating}
                                        busy={isSaving}
                                        firstInputRef={firstInputRef}
                                    />
                                </div>
                            </div>

                            {/* Bottom Card: child companies of the open company */}
                            {selectedCompany && !isCreating && (
                                <div className="company-card subcompanies-card">
                                    <div className="company-card-header">
                                        <div className="company-card-header-left">
                                            <h3 className="company-card-title">
                                                Sub-Companies
                                            </h3>
                                        </div>

                                        <div className="subcompany-actions">
                                            <button
                                                type="button"
                                                className="btn-subcompany-add"
                                                aria-label="Add Group Company"
                                                onClick={() =>
                                                    handleStartCreate(
                                                        Number(
                                                            selectedCompany.id,
                                                        ),
                                                        "group",
                                                    )
                                                }
                                                disabled={
                                                    !companyCapabilities.create ||
                                                    !selectedCompany.status ||
                                                    isEditing ||
                                                    isSaving
                                                }
                                            >
                                                <Plus size={15} />
                                                <span>Add Group Company</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="btn-subcompany-add"
                                                aria-label="Add Linked Company"
                                                onClick={() =>
                                                    handleStartCreate(
                                                        Number(
                                                            selectedCompany.id,
                                                        ),
                                                        "linked",
                                                    )
                                                }
                                                disabled={
                                                    !companyCapabilities.create ||
                                                    !selectedCompany.status ||
                                                    isEditing ||
                                                    isSaving
                                                }
                                            >
                                                <Plus size={15} />
                                                <span>Add Linked Company</span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="company-card-body subcompany-card-body">
                                        {childCompaniesQuery.isPending ? (
                                            <Loading />
                                        ) : childCompanies.length === 0 ? (
                                            <p className="muted">
                                                No sub-companies yet. A group
                                                company adds up into this
                                                company's totals; a linked
                                                company keeps its own books.
                                            </p>
                                        ) : (
                                            <div className="subcompany-table-container">
                                                <table className="subcompany-table">
                                                    <thead>
                                                        <tr>
                                                            <th>#</th>
                                                            <th>Code</th>
                                                            <th>Name</th>
                                                            <th>
                                                                NTN / Tax No.
                                                            </th>
                                                            <th>Phone</th>
                                                            <th>Link</th>
                                                            <th>Status</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {childCompanies.map(
                                                            (child) => (
                                                                <tr
                                                                    key={
                                                                        child.id
                                                                    }
                                                                    className="view-all-row"
                                                                    onClick={() =>
                                                                        openCompany(
                                                                            child,
                                                                        )
                                                                    }
                                                                >
                                                                    <td data-label="#">
                                                                        {sequenceCell(
                                                                            child,
                                                                        )}
                                                                    </td>
                                                                    <td data-label="Code">
                                                                        {String(
                                                                            child.short_name ||
                                                                                child.code ||
                                                                                "—",
                                                                        )}
                                                                    </td>
                                                                    <td data-label="Name">
                                                                        <button
                                                                            type="button"
                                                                            className="company-row-btn"
                                                                            onClick={(
                                                                                e,
                                                                            ) => {
                                                                                e.stopPropagation();
                                                                                openCompany(
                                                                                    child,
                                                                                );
                                                                            }}
                                                                        >
                                                                            {String(
                                                                                child.name ||
                                                                                    "",
                                                                            )}
                                                                        </button>
                                                                    </td>
                                                                    <td data-label="NTN / Tax No.">
                                                                        {String(
                                                                            child.ntn ||
                                                                                "—",
                                                                        )}
                                                                    </td>
                                                                    <td data-label="Phone">
                                                                        {String(
                                                                            child.primary_contact_number ||
                                                                                "—",
                                                                        )}
                                                                    </td>
                                                                    <td data-label="Link">
                                                                        <ParentLinkBadge
                                                                            link={
                                                                                child.parent_link
                                                                            }
                                                                        />
                                                                    </td>
                                                                    <td data-label="Status">
                                                                        <span
                                                                            className={`view-all-badge ${child.status !== false ? "active" : "inactive"}`}
                                                                        >
                                                                            {child.status !==
                                                                            false
                                                                                ? "Active"
                                                                                : "Inactive"}
                                                                        </span>
                                                                    </td>
                                                                </tr>
                                                            ),
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </>
                    ) : (
                        <div
                            className="company-card empty-card"
                            style={{
                                textAlign: "center",
                                padding: "60px 24px",
                            }}
                        >
                            <div
                                className="company-icon-badge"
                                style={{
                                    margin: "0 auto 16px",
                                    width: "48px",
                                    height: "48px",
                                }}
                            >
                                <Building2 size={24} />
                            </div>
                            <h3
                                style={{
                                    fontSize: "var(--text-lg)",
                                    fontWeight: 700,
                                    color: "var(--ink)",
                                    marginBottom: "8px",
                                }}
                            >
                                Select A Company
                            </h3>
                            <p
                                style={{
                                    color: "var(--text-muted)",
                                    fontSize: "var(--text-base)",
                                    maxWidth: "360px",
                                    margin: "0 auto 20px",
                                }}
                            >
                                Choose a legal entity from the list to view its
                                general settings, contacts and sub-companies, or
                                create a new company.
                            </p>
                            <button
                                type="button"
                                className="btn-company-new"
                                onClick={() => handleStartCreate()}
                                disabled={
                                    !companyCapabilities.create || isSaving
                                }
                                aria-keyshortcuts="Control+n Meta+n"
                                title="New Record (Ctrl/Cmd+N)"
                            >
                                <Plus size={16} />
                                <span>Create Company</span>
                            </button>
                        </div>
                    )}
                </main>
            ) : (
                <section className="record-table-panel" aria-label="Companies">
                    <div className="record-table-toolbar">
                        <div className="company-search-box">
                            <Search size={16} className="company-search-icon" />
                            <input
                                type="text"
                                placeholder="Search records…"
                                aria-label="Search Companies"
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setPage(1);
                                }}
                                onKeyDown={handleSearchKeyDown}
                            />
                        </div>
                        <label className="company-main-only">
                            <input
                                type="checkbox"
                                checked={mainOnly}
                                onChange={(e) => {
                                    setMainOnly(e.target.checked);
                                    setPage(1);
                                }}
                            />
                            <span>Main companies only</span>
                        </label>
                        <span className="company-list-actions">
                            <ExportCsvButton
                                entity="companies"
                                label="companies"
                            />
                        </span>
                    </div>

                    <div
                        className="view-all-table-wrap record-table-wrap"
                        tabIndex={0}
                        ref={tableContainerRef}
                        onKeyDown={handleTableKeyDown}
                        role="region"
                        aria-label="Companies Table Navigation"
                    >
                        <table className="view-all-table record-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Code</th>
                                    <th>Company Name</th>
                                    <th>Parent Company</th>
                                    <th>NTN / Tax No.</th>
                                    <th>Phone</th>
                                    <th>Website</th>
                                    <th>Address</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {companiesQuery.isPending &&
                                companies.length === 0 ? (
                                    <tr className="view-all-empty-row">
                                        <td
                                            colSpan={9}
                                            className="table-loading-cell"
                                        >
                                            <Loading />
                                        </td>
                                    </tr>
                                ) : companies.length === 0 ? (
                                    <tr className="view-all-empty-row">
                                        <td
                                            colSpan={9}
                                            className="table-empty-cell"
                                        >
                                            No companies found
                                        </td>
                                    </tr>
                                ) : (
                                    companies.map((c, idx) => (
                                        <tr
                                            key={c.id}
                                            ref={(el) => {
                                                tableRowRefs.current[idx] = el;
                                            }}
                                            className={`view-all-row${idx === activeRow ? " record-row-highlight" : ""}`}
                                            onClick={() => openCompany(c)}
                                        >
                                            <td data-label="#">
                                                {sequenceCell(c)}
                                            </td>
                                            <td data-label="Code">
                                                {String(
                                                    c.short_name ||
                                                        c.code ||
                                                        "—",
                                                )}
                                            </td>
                                            <td
                                                data-label="Company Name"
                                                className="view-all-primary-cell"
                                            >
                                                <button
                                                    type="button"
                                                    className="company-row-btn"
                                                    aria-label={String(
                                                        c.name || "",
                                                    )}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        openCompany(c);
                                                    }}
                                                >
                                                    {String(c.name || "")}
                                                </button>
                                            </td>
                                            <td data-label="Parent Company">
                                                {String(
                                                    c.parent_company_name ||
                                                        "—",
                                                )}
                                                {!!c.parent_company_id && (
                                                    <>
                                                        {" "}
                                                        <ParentLinkBadge
                                                            link={c.parent_link}
                                                        />
                                                    </>
                                                )}
                                            </td>
                                            <td data-label="NTN / Tax No.">
                                                {String(c.ntn || "—")}
                                            </td>
                                            <td
                                                data-label="Phone"
                                                className="record-nowrap-cell"
                                            >
                                                {String(
                                                    c.primary_contact_number ||
                                                        "—",
                                                )}
                                            </td>
                                            <td
                                                data-label="Website"
                                                className="view-all-wide-cell"
                                            >
                                                {String(c.website || "—")}
                                            </td>
                                            <td
                                                data-label="Address"
                                                className="view-all-wide-cell"
                                            >
                                                {String(
                                                    c.primary_address || "—",
                                                )}
                                            </td>
                                            <td
                                                data-label="Status"
                                                className="view-all-status-cell"
                                            >
                                                <span
                                                    className={`view-all-badge ${c.status !== false ? "active" : "inactive"}`}
                                                >
                                                    {c.status !== false
                                                        ? "Active"
                                                        : "Inactive"}
                                                </span>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Footer */}
                    <div className="company-list-footer record-table-footer">
                        <span>
                            {companiesQuery.data?.meta.total ??
                                companies.length}{" "}
                            {(companiesQuery.data?.meta.total ??
                                companies.length) === 1
                                ? "record"
                                : "records"}{" "}
                            · Page {page} of{" "}
                            {companiesQuery.data?.meta.last_page || 1}
                        </span>
                        <div className="company-pagination-btns">
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => setPage(1)}
                                title="First Page"
                                aria-label="First page"
                            >
                                <ChevronsLeft size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() =>
                                    setPage((p) => Math.max(1, p - 1))
                                }
                                title="Previous Page"
                                aria-label="Previous page"
                            >
                                <ChevronLeft size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={
                                    !companiesQuery.data ||
                                    page >= companiesQuery.data.meta.last_page
                                }
                                onClick={() => setPage((p) => p + 1)}
                                title="Next Page"
                                aria-label="Next page"
                            >
                                <ChevronRight size={15} />
                            </button>
                            <button
                                type="button"
                                disabled={
                                    !companiesQuery.data ||
                                    page >= companiesQuery.data.meta.last_page
                                }
                                onClick={() =>
                                    setPage(
                                        companiesQuery.data?.meta.last_page ||
                                            1,
                                    )
                                }
                                title="Last Page"
                                aria-label="Last page"
                            >
                                <ChevronsRight size={15} />
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* Confirm: Delete Company */}
            <Confirm
                open={deletingCompany}
                title="Delete This Company?"
                description={`Are you sure you want to delete ${selectedCompany?.name}? This action cannot be undone.`}
                busy={deleteCompanyMutation.isPending}
                onClose={() => setDeletingCompany(false)}
                onConfirm={() => deleteCompanyMutation.mutate()}
            />

            {/* View All Companies Directory Popup */}
            {viewAllOpen && (
                <div
                    className="view-all-modal-overlay"
                    onClick={() => setViewAllOpen(false)}
                >
                    <div
                        className="view-all-modal-box"
                        role="dialog"
                        aria-modal="true"
                        aria-label="All Companies Directory"
                        data-state="open"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="view-all-modal-header">
                            <div>
                                <h3 className="view-all-modal-title">
                                    All Companies Directory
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

                        {/* Search Input Bar */}
                        <div className="view-all-search-wrap">
                            <Search
                                size={18}
                                className="view-all-search-icon"
                            />
                            <input
                                ref={viewAllSearchInputRef}
                                type="text"
                                placeholder="Search records…"
                                aria-label="Search all companies"
                                value={viewAllSearch}
                                onChange={(e) => {
                                    setViewAllSearch(e.target.value);
                                    setHighlightedIndex(0);
                                }}
                                onKeyDown={handleViewAllKeyDown}
                            />
                        </div>

                        {/* Full Table Details */}
                        <div
                            className="view-all-table-wrap"
                            tabIndex={0}
                            role="region"
                            aria-label="Directory records"
                        >
                            <table className="view-all-table">
                                <thead>
                                    <tr>
                                        <th>#</th>
                                        <th>Code</th>
                                        <th>Company Name</th>
                                        <th>NTN / Tax No.</th>
                                        <th>Phone</th>
                                        <th>Email / Website</th>
                                        <th>Address</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {allCompaniesQuery.isPending &&
                                    allCompanies.length === 0 ? (
                                        <tr className="view-all-empty-row">
                                            <td
                                                colSpan={9}
                                                style={{
                                                    textAlign: "center",
                                                    padding: "40px",
                                                }}
                                            >
                                                <Loading />
                                            </td>
                                        </tr>
                                    ) : filteredCompanies.length === 0 ? (
                                        <tr className="view-all-empty-row">
                                            <td
                                                colSpan={9}
                                                style={{
                                                    textAlign: "center",
                                                    padding: "40px",
                                                    color: "var(--text-muted)",
                                                    fontSize:
                                                        "var(--text-base)",
                                                }}
                                            >
                                                No companies found matching
                                                &ldquo;{viewAllSearch}&rdquo;
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredCompanies.map((comp, idx) => {
                                            const isHighlighted =
                                                idx === highlightedIndex;
                                            const isCurrent =
                                                selectedCompanyId === comp.id;
                                            return (
                                                <tr
                                                    key={comp.id}
                                                    ref={(el) => {
                                                        viewAllRowRefs.current[
                                                            idx
                                                        ] = el;
                                                    }}
                                                    className={`view-all-row ${isHighlighted ? "view-all-row-active" : ""}`}
                                                    onClick={() =>
                                                        handleSelectFromViewAll(
                                                            comp,
                                                        )
                                                    }
                                                    onMouseEnter={() =>
                                                        setHighlightedIndex(idx)
                                                    }
                                                >
                                                    <td data-label="#">
                                                        {sequenceCell(comp)}
                                                    </td>
                                                    <td
                                                        data-label="CODE"
                                                        style={{
                                                            fontWeight: 600,
                                                        }}
                                                    >
                                                        {String(
                                                            comp.short_name ||
                                                                comp.code ||
                                                                "—",
                                                        )}
                                                    </td>
                                                    <td
                                                        data-label="COMPANY NAME"
                                                        className="view-all-primary-cell"
                                                    >
                                                        <div className="view-all-record-name">
                                                            <span>
                                                                {String(
                                                                    comp.name ||
                                                                        "",
                                                                )}
                                                            </span>
                                                            {isCurrent && (
                                                                <span className="view-all-current">
                                                                    Current
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td data-label="NTN / TAX NO.">
                                                        {String(
                                                            comp.ntn || "—",
                                                        )}
                                                    </td>
                                                    <td data-label="PHONE">
                                                        {String(
                                                            comp.primary_contact_number ||
                                                                "—",
                                                        )}
                                                    </td>
                                                    <td
                                                        data-label="EMAIL / WEBSITE"
                                                        className="view-all-wide-cell"
                                                    >
                                                        {String(
                                                            comp.website || "—",
                                                        )}
                                                    </td>
                                                    <td
                                                        data-label="ADDRESS"
                                                        className="view-all-wide-cell"
                                                    >
                                                        {String(
                                                            comp.primary_address ||
                                                                "—",
                                                        )}
                                                    </td>
                                                    <td
                                                        data-label="STATUS"
                                                        className="view-all-status-cell"
                                                    >
                                                        <StatusIndicator
                                                            active={
                                                                comp.status !==
                                                                false
                                                            }
                                                        />
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/** Whether a sub-company adds up into its parent (group) or keeps separate books (linked). */
function ParentLinkBadge({ link }: { link: unknown }) {
    const linked = link === "linked";
    return (
        <span
            className={`company-link-badge ${linked ? "linked" : "group"}`}
            title={
                linked
                    ? "Separate books: counts for the parent only when money is paid to it"
                    : "Adds up into the parent company's totals"
            }
        >
            {linked ? "Linked" : "Group"}
        </span>
    );
}
