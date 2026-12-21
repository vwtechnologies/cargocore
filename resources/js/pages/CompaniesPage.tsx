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
import { RecordStatusAction } from "../components/Records";
import { useSession } from "../lib/session";
import { useDirty, useDirtyForm } from "../lib/dirty";
import { useRecordShortcuts } from "../lib/record-shortcuts";
import { PageActions } from "../components/PageActions";
import { useDirectoryDialog } from "../lib/use-directory-dialog";
import { ApiError } from "../lib/types";
import type { PageResult, RecordData } from "../lib/types";
import {
    Modal,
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

/** Sends an empty sequence as null so the server places the row last. */
function subSequencePayload(value: string): number | null {
    return value.trim() === "" ? null : Number(value);
}

interface SubCompanyRowData {
    id?: number;
    code: string;
    name: string;
    address: string;
    phone: string;
    sequence: string;
    version?: number;
}

export function CompaniesPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { session } = useSession();
    const cache = useQueryClient();
    const guard = useDirty();

    const [search, setSearch] = useState("");
    const [subSearch, setSubSearch] = useState("");
    const subSearchTerm = useDebounced(subSearch);
    const debouncedSearch = useDebounced(search);
    const [page, setPage] = useState(1);

    // Inline form state
    const [isEditing, setIsEditing] = useState(false);
    const editVersion = useRef(0);
    const [isCreating, setIsCreating] = useState(false);
    const [formData, setFormData] = useState<CompanyFormData>({
        ...emptyCompany,
    });

    const firstInputRef = useRef<HTMLInputElement | null>(null);
    const shortcutScope = useRef<HTMLDivElement>(null);
    const subShortcutScope = useRef<HTMLDivElement>(null);
    const initialCompanyForm = useRef(formData);
    useDirtyForm(
        (isEditing || isCreating) &&
            JSON.stringify(formData) !==
                JSON.stringify(initialCompanyForm.current),
    );
    const lastSelectedSub = useRef<number | null>(null);
    const [selectedSubId, setSelectedSubId] = useState<number | null>(null);
    const tableContainerRef = useRef<HTMLDivElement | null>(null);
    const tableRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

    // Delete modal
    const [deletingCompany, setDeletingCompany] = useState(false);

    // Sub-companies inline editing & adding state
    const [isAddingSub, setIsAddingSub] = useState(false);
    const [newSubData, setNewSubData] = useState<SubCompanyRowData>({
        code: "",
        name: "",
        address: "",
        phone: "",
        sequence: "",
    });
    const [editingSubId, setEditingSubId] = useState<number | null>(null);
    const [editingSubData, setEditingSubData] =
        useState<SubCompanyRowData | null>(null);
    const [initialSubData, setInitialSubData] =
        useState<SubCompanyRowData | null>(null);
    const [unsavedDrafts, setUnsavedDrafts] = useState<
        Record<number, SubCompanyRowData>
    >({});
    const [deletingSub, setDeletingSub] = useState<RecordData | null>(null);
    const [unsavedPrompt, setUnsavedPrompt] = useState<{
        open: boolean;
        subName: string;
        onSave: () => Promise<void> | void;
        onProceedUnsaved: () => void;
    } | null>(null);

    const newSubInputRef = useRef<HTMLInputElement | null>(null);
    const editNameInputRef = useRef<HTMLInputElement | null>(null);

    // View All Companies Directory popup state
    const [viewAllOpen, setViewAllOpen] = useState(false);
    const [viewAllSearch, setViewAllSearch] = useState("");
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const viewAllSearchInputRef = useRef<HTMLInputElement | null>(null);
    const viewAllRowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

    // Fetch all companies for master list (max 25 at a time)
    const companiesQuery = useQuery({
        queryKey: ["companies-list", debouncedSearch, page],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/companies?${params({
                    search: debouncedSearch,
                    page,
                    per_page: 25,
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

    // Fetch sub-companies for selected company
    const subCompaniesQuery = useQuery({
        queryKey: ["sub-companies", selectedCompanyId, subSearchTerm],
        queryFn: () =>
            managementApi<PageResult>(
                `/api/v1/companies/${selectedCompanyId}/sub-companies?${params({ per_page: 50, search: subSearchTerm })}`,
            ),
        enabled: !!selectedCompanyId,
    });

    const subCompanies = useMemo(
        () => (subCompaniesQuery.data?.data as RecordData[]) || [],
        [subCompaniesQuery.data],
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
        setIsAddingSub(false);
        setEditingSubId(null);
        setEditingSubData(null);
        setInitialSubData(null);
        setUnsavedDrafts({});
        setUnsavedPrompt(null);
        setSelectedSubId(null);
    }, [id]);

    // Auto-focus when adding sub-company
    useEffect(() => {
        if (isAddingSub) {
            newSubInputRef.current?.focus();
        }
    }, [isAddingSub]);

    // Auto-focus when editing sub-company row
    useEffect(() => {
        if (editingSubId !== null) {
            editNameInputRef.current?.focus();
        }
    }, [editingSubId]);

    // Start inline create
    const handleStartCreate = () => {
        if (!session.entities.companies.capabilities.create) return;
        if (guard.dirty) {
            toast.error(
                "Save or cancel unsaved changes before creating a company.",
            );
            return;
        }
        setIsCreating(true);
        setIsEditing(false);
        const next = { ...emptyCompany };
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
            !target.closest(
                "[data-detail-record-region], .subcompany-row-inline-editing",
            )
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

    // Sub-company dirty checks
    const isSubRowDirty = (
        current: SubCompanyRowData | null,
        initial: SubCompanyRowData | null,
    ): boolean => {
        if (!current || !initial) return false;
        return (
            current.code.trim() !== initial.code.trim() ||
            current.name.trim() !== initial.name.trim() ||
            current.address.trim() !== initial.address.trim() ||
            current.phone.trim() !== initial.phone.trim() ||
            current.sequence.trim() !== initial.sequence.trim()
        );
    };

    const isNewSubRowDirty = (current: SubCompanyRowData): boolean => {
        return (
            current.code.trim() !== "" ||
            current.name.trim() !== "" ||
            current.address.trim() !== "" ||
            current.phone.trim() !== "" ||
            current.sequence.trim() !== ""
        );
    };

    // Create sub-company mutation
    const createSubMutation = useMutation({
        mutationFn: (data: SubCompanyRowData) =>
            api(`/api/v1/companies/${selectedCompanyId}/sub-companies`, {
                method: "POST",
                body: JSON.stringify({
                    name: data.name.trim(),
                    code: data.code.trim() || undefined,
                    address: data.address.trim() || null,
                    contact_numbers: data.phone.trim()
                        ? [data.phone.trim()]
                        : [],
                    status: true,
                    display_sequence: subSequencePayload(data.sequence),
                }),
            }),
        onSuccess: () => {
            cache.invalidateQueries({
                queryKey: ["sub-companies", selectedCompanyId],
            });
            toast.success("Sub-company created successfully");
            setIsAddingSub(false);
            setNewSubData({
                code: "",
                name: "",
                address: "",
                phone: "",
                sequence: "",
            });
            setUnsavedPrompt(null);
        },
        onError: (err: Error) => {
            toast.error(err.message);
        },
    });

    // Edit sub-company mutation
    const editSubMutation = useMutation({
        mutationFn: (data: SubCompanyRowData) =>
            api(
                `/api/v1/companies/${selectedCompanyId}/sub-companies/${data.id}`,
                {
                    method: "PUT",
                    body: JSON.stringify({
                        name: data.name.trim(),
                        code: data.code.trim() || undefined,
                        address: data.address.trim() || null,
                        contact_numbers: data.phone.trim()
                            ? [data.phone.trim()]
                            : [],
                        version: data.version,
                        status: true,
                        display_sequence: subSequencePayload(data.sequence),
                    }),
                },
            ),
        onSuccess: (_, variables) => {
            cache.invalidateQueries({
                queryKey: ["sub-companies", selectedCompanyId],
            });
            toast.success("Sub-company updated successfully");
            if (variables.id) {
                setUnsavedDrafts((prev) => {
                    const copy = { ...prev };
                    delete copy[variables.id!];
                    return copy;
                });
            }
            setEditingSubId(null);
            setEditingSubData(null);
            setInitialSubData(null);
            setUnsavedPrompt(null);
        },
        onError: (err: Error) => {
            toast.error(err.message);
        },
    });

    // Delete sub-company mutation
    const deleteSubMutation = useMutation({
        mutationFn: (sub: RecordData) =>
            api(
                `/api/v1/companies/${selectedCompany?.id}/sub-companies/${sub.id}`,
                {
                    method: "DELETE",
                    body: JSON.stringify({ version: sub.version }),
                },
            ),
        onSuccess: () => {
            cache.invalidateQueries({
                queryKey: ["sub-companies", selectedCompanyId],
            });
            toast.success("Sub-company deleted successfully");
            setDeletingSub(null);
        },
        onError: (err: Error) => {
            toast.error(err.message);
            setDeletingSub(null);
        },
    });

    // Save sub-company actions
    const handleSaveNewSub = async () => {
        if (!newSubData.name.trim()) {
            toast.error("Sub-company name is required");
            return;
        }
        await createSubMutation.mutateAsync(newSubData);
    };

    const handleSaveExistingSub = async (data: SubCompanyRowData | null) => {
        if (!data) return;
        if (!data.name.trim()) {
            toast.error("Sub-company name is required");
            return;
        }
        await editSubMutation.mutateAsync(data);
    };

    const handleCancelNewSub = () => {
        setIsAddingSub(false);
        setNewSubData({
            code: "",
            name: "",
            address: "",
            phone: "",
            sequence: "",
        });
    };

    const handleCancelEditSub = (subId: number) => {
        if (
            editingSubData &&
            initialSubData &&
            isSubRowDirty(editingSubData, initialSubData)
        ) {
            setUnsavedDrafts((prev) => ({
                ...prev,
                [subId]: { ...editingSubData },
            }));
            toast.info("Changes stored as unsaved draft");
        }
        setEditingSubId(null);
        setEditingSubData(null);
        setInitialSubData(null);
    };

    // Navigation and unsaved prompt interception
    const attemptNavigation = (targetAction: () => void) => {
        if (guard.dirty) {
            toast.error(
                "Save or cancel unsaved changes before switching records.",
            );
            return;
        }
        if (isAddingSub && isNewSubRowDirty(newSubData)) {
            setUnsavedPrompt({
                open: true,
                subName: newSubData.name || "New sub-company",
                onSave: async () => {
                    await handleSaveNewSub();
                    targetAction();
                },
                onProceedUnsaved: () => {
                    setIsAddingSub(false);
                    setUnsavedPrompt(null);
                    targetAction();
                },
            });
            return;
        }

        if (
            editingSubId !== null &&
            editingSubData &&
            initialSubData &&
            isSubRowDirty(editingSubData, initialSubData)
        ) {
            const currentId = editingSubId;
            const draft = { ...editingSubData };
            setUnsavedPrompt({
                open: true,
                subName: editingSubData.name || "Sub-company",
                onSave: async () => {
                    await handleSaveExistingSub(editingSubData);
                    targetAction();
                },
                onProceedUnsaved: () => {
                    setUnsavedDrafts((prev) => ({
                        ...prev,
                        [currentId]: draft,
                    }));
                    setEditingSubId(null);
                    setEditingSubData(null);
                    setInitialSubData(null);
                    setUnsavedPrompt(null);
                    targetAction();
                },
            });
            return;
        }

        if (isAddingSub) setIsAddingSub(false);
        if (editingSubId !== null) {
            setEditingSubId(null);
            setEditingSubData(null);
            setInitialSubData(null);
        }
        targetAction();
    };

    const startEditingSub = (sub: RecordData) => {
        setIsAddingSub(false);
        const subId = Number(sub.id);
        lastSelectedSub.current = subId;
        setSelectedSubId(subId);
        setEditingSubId(subId);
        const draft = unsavedDrafts[subId];
        const initial: SubCompanyRowData = {
            id: subId,
            code: String(sub.code || ""),
            name: String(sub.name || ""),
            address: String(sub.address || ""),
            phone:
                Array.isArray(sub.contact_numbers) && sub.contact_numbers.length
                    ? String(sub.contact_numbers[0])
                    : String(sub.contact_number || ""),
            sequence: String(sub.display_sequence ?? ""),
            version: typeof sub.version === "number" ? sub.version : 1,
        };
        setInitialSubData(initial);
        setEditingSubData(
            draft ? { ...draft, version: initial.version } : { ...initial },
        );
    };

    /** Selects a sub-company row for viewing; one with unsaved changes reopens for editing. */
    const handleSelectSub = (sub: RecordData) => {
        const subId = Number(sub.id);
        if (unsavedDrafts[subId]) {
            handleRowClick(sub);
            return;
        }
        lastSelectedSub.current = subId;
        setSelectedSubId(subId);
    };

    const handleRowClick = (sub: RecordData) => {
        if (editingSubId === Number(sub.id)) return;
        attemptNavigation(() => {
            startEditingSub(sub);
        });
    };

    const handleAddSubClick = () => {
        attemptNavigation(() => {
            setIsAddingSub(true);
            setNewSubData({
                code: "",
                name: "",
                address: "",
                phone: "",
                sequence: "",
            });
        });
    };

    const handleAddSubFromHeader = (column: number) => {
        if (
            !session.entities["sub-companies"].capabilities.create ||
            !selectedCompany?.status
        )
            return;
        const focusColumn = () =>
            requestAnimationFrame(() => {
                const inputs = document.querySelectorAll<HTMLInputElement>(
                    ".subcompany-row-inline-editing.row-adding input",
                );
                inputs[column]?.focus({ preventScroll: true });
            });
        if (isAddingSub) {
            focusColumn();
            return;
        }
        attemptNavigation(() => {
            setIsAddingSub(true);
            setNewSubData({
                code: "",
                name: "",
                address: "",
                phone: "",
                sequence: "",
            });
            focusColumn();
        });
    };

    const handleSubInputKeyDown = (
        e: React.KeyboardEvent<HTMLInputElement>,
        currentIndex: number,
        isNew: boolean,
    ) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (isNew) {
                if (subCompanies.length > 0) {
                    attemptNavigation(() => {
                        startEditingSub(subCompanies[0]);
                    });
                }
            } else if (currentIndex < subCompanies.length - 1) {
                attemptNavigation(() => {
                    startEditingSub(subCompanies[currentIndex + 1]);
                });
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (!isNew && currentIndex > 0) {
                attemptNavigation(() => {
                    startEditingSub(subCompanies[currentIndex - 1]);
                });
            } else if (!isNew && currentIndex === 0 && isAddingSub) {
                attemptNavigation(() => {
                    newSubInputRef.current?.focus();
                });
            }
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (isNew) {
                handleSaveNewSub();
            } else if (editingSubData) {
                handleSaveExistingSub(editingSubData);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            if (isNew) {
                handleCancelNewSub();
            } else if (editingSubId !== null) {
                handleCancelEditSub(editingSubId);
            }
        }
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

    const saveCurrentRecord = () => {
        if (isAddingSub) void handleSaveNewSub();
        else if (editingSubId !== null && editingSubData)
            void handleSaveExistingSub(editingSubData);
        else if (isEditing || isCreating) handleSave();
    };
    const companyCapabilities = session.entities.companies.capabilities;
    const subCapabilities = session.entities["sub-companies"].capabilities;
    const selectedSub = subCompanies.find(
        (record) => Number(record.id) === lastSelectedSub.current,
    );
    const shortcutBusy =
        isSaving ||
        createSubMutation.isPending ||
        editSubMutation.isPending ||
        deleteSubMutation.isPending;
    useRecordShortcuts({
        scope: shortcutScope,
        page: true,
        enabled: !shortcutBusy,
        canCreate: companyCapabilities.create,
        canUpdate:
            companyCapabilities.update &&
            !!selectedCompany &&
            !isEditing &&
            !isCreating,
        canSave: isCreating
            ? companyCapabilities.create
            : isEditing
              ? companyCapabilities.update
              : isAddingSub
                ? subCapabilities.create
                : editingSubId !== null && subCapabilities.update,
        onNew: () => attemptNavigation(handleStartCreate),
        onEdit: () => attemptNavigation(handleStartEdit),
        onSave: saveCurrentRecord,
    });
    useRecordShortcuts({
        scope: subShortcutScope,
        enabled: !shortcutBusy,
        canCreate: subCapabilities.create && !!selectedCompany?.status,
        canUpdate:
            subCapabilities.update &&
            !!selectedSub &&
            editingSubId === null &&
            !isAddingSub,
        canSave: isAddingSub
            ? subCapabilities.create
            : editingSubId !== null && subCapabilities.update,
        onNew: () => handleAddSubFromHeader(0),
        onEdit: () => {
            if (selectedSub)
                attemptNavigation(() => startEditingSub(selectedSub));
        },
        onSave: saveCurrentRecord,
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
            (target.classList.contains("btn-company-save") ||
                target.classList.contains("btn-subcompany-add") ||
                target.classList.contains("btn-subcompany-save-pill"))
        ) {
            return;
        }

        const container = target.closest(
            ".company-card, tr.subcompany-row-inline-editing, form, .company-detail-panel",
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
                                onClick={handleStartCreate}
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
                                    <h2 className="company-card-title">
                                        {isCreating
                                            ? "New Company"
                                            : String(
                                                  selectedCompany?.name ?? "—",
                                              )}
                                    </h2>

                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: "10px",
                                        }}
                                    >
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

                            {/* Bottom Card: Sub-Companies (Only when company exists) */}
                            {selectedCompany && !isCreating && (
                                <div
                                    className="company-card subcompanies-card"
                                    ref={subShortcutScope}
                                >
                                    <div className="company-card-header">
                                        <div className="company-card-header-left">
                                            <h3 className="company-card-title">
                                                Sub-Companies
                                            </h3>
                                        </div>

                                        <button
                                            type="button"
                                            className="btn-subcompany-add"
                                            aria-label="Add record"
                                            onClick={handleAddSubClick}
                                        >
                                            <Plus size={15} />
                                            <span>Add Row</span>
                                        </button>
                                    </div>

                                    <div className="company-card-body subcompany-card-body">
                                        <div className="table-toolbar">
                                            <div className="search-input">
                                                <Search size={16} />
                                                <input
                                                    aria-label="Search Sub-Companies"
                                                    placeholder="Search sub-companies…"
                                                    value={subSearch}
                                                    disabled={
                                                        isAddingSub ||
                                                        editingSubId !== null
                                                    }
                                                    onChange={(event) =>
                                                        setSubSearch(
                                                            event.target.value,
                                                        )
                                                    }
                                                />
                                            </div>
                                        </div>
                                        <div className="subcompany-table-container">
                                            <table className="subcompany-table">
                                                <thead>
                                                    <tr>
                                                        {(
                                                            [
                                                                ["Code", "13%"],
                                                                ["Name", "23%"],
                                                                [
                                                                    "Address",
                                                                    "27%",
                                                                ],
                                                                [
                                                                    "Phone",
                                                                    "15%",
                                                                ],
                                                                ["#", "10%"],
                                                            ] as const
                                                        ).map(
                                                            (
                                                                [label, width],
                                                                index,
                                                            ) => (
                                                                <th
                                                                    key={label}
                                                                    style={{
                                                                        width,
                                                                    }}
                                                                    onClick={() =>
                                                                        handleAddSubFromHeader(
                                                                            index,
                                                                        )
                                                                    }
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        className="editable-detail-heading"
                                                                        aria-label={`Add sub-company: ${label}`}
                                                                        disabled={
                                                                            !session
                                                                                .entities[
                                                                                "sub-companies"
                                                                            ]
                                                                                .capabilities
                                                                                .create ||
                                                                            !selectedCompany?.status
                                                                        }
                                                                    >
                                                                        {label}
                                                                        <Plus
                                                                            size={
                                                                                10
                                                                            }
                                                                        />
                                                                    </button>
                                                                </th>
                                                            ),
                                                        )}
                                                        <th
                                                            style={{
                                                                width: "12%",
                                                            }}
                                                            className="actions-header"
                                                        />
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {/* 1. Inline New Sub-Company Row */}
                                                    {isAddingSub && (
                                                        <tr className="subcompany-row-inline-editing row-adding">
                                                            <td>
                                                                <input
                                                                    ref={
                                                                        newSubInputRef
                                                                    }
                                                                    type="text"
                                                                    className="city-inline-input"
                                                                    placeholder="e.g. SUB-01"
                                                                    aria-label="Code"
                                                                    value={
                                                                        newSubData.code
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewSubData(
                                                                            (
                                                                                prev,
                                                                            ) => ({
                                                                                ...prev,
                                                                                code: e
                                                                                    .target
                                                                                    .value,
                                                                            }),
                                                                        )
                                                                    }
                                                                    onKeyDown={(
                                                                        e,
                                                                    ) =>
                                                                        handleSubInputKeyDown(
                                                                            e,
                                                                            -1,
                                                                            true,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                            <td>
                                                                <input
                                                                    type="text"
                                                                    className="city-inline-input"
                                                                    placeholder="Sub-company Name *"
                                                                    aria-label="Name"
                                                                    value={
                                                                        newSubData.name
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewSubData(
                                                                            (
                                                                                prev,
                                                                            ) => ({
                                                                                ...prev,
                                                                                name: e
                                                                                    .target
                                                                                    .value,
                                                                            }),
                                                                        )
                                                                    }
                                                                    onKeyDown={(
                                                                        e,
                                                                    ) =>
                                                                        handleSubInputKeyDown(
                                                                            e,
                                                                            -1,
                                                                            true,
                                                                        )
                                                                    }
                                                                    required
                                                                />
                                                            </td>
                                                            <td>
                                                                <input
                                                                    type="text"
                                                                    className="city-inline-input"
                                                                    placeholder="Address"
                                                                    aria-label="Address"
                                                                    value={
                                                                        newSubData.address
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewSubData(
                                                                            (
                                                                                prev,
                                                                            ) => ({
                                                                                ...prev,
                                                                                address:
                                                                                    e
                                                                                        .target
                                                                                        .value,
                                                                            }),
                                                                        )
                                                                    }
                                                                    onKeyDown={(
                                                                        e,
                                                                    ) =>
                                                                        handleSubInputKeyDown(
                                                                            e,
                                                                            -1,
                                                                            true,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                            <td>
                                                                <input
                                                                    type="text"
                                                                    className="city-inline-input"
                                                                    placeholder="Phone / Contact"
                                                                    aria-label="Contact number"
                                                                    value={
                                                                        newSubData.phone
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewSubData(
                                                                            (
                                                                                prev,
                                                                            ) => ({
                                                                                ...prev,
                                                                                phone: e
                                                                                    .target
                                                                                    .value,
                                                                            }),
                                                                        )
                                                                    }
                                                                    onKeyDown={(
                                                                        e,
                                                                    ) =>
                                                                        handleSubInputKeyDown(
                                                                            e,
                                                                            -1,
                                                                            true,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                            <td>
                                                                <input
                                                                    type="number"
                                                                    min={1}
                                                                    className="city-inline-input"
                                                                    placeholder="Last"
                                                                    aria-label="Display sequence"
                                                                    value={
                                                                        newSubData.sequence
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewSubData(
                                                                            (
                                                                                prev,
                                                                            ) => ({
                                                                                ...prev,
                                                                                sequence:
                                                                                    e
                                                                                        .target
                                                                                        .value,
                                                                            }),
                                                                        )
                                                                    }
                                                                    onKeyDown={(
                                                                        e,
                                                                    ) =>
                                                                        handleSubInputKeyDown(
                                                                            e,
                                                                            -1,
                                                                            true,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                            <td className="actions-cell subcompany-inline-actions">
                                                                <button
                                                                    type="button"
                                                                    className="btn-subcompany-save-pill"
                                                                    aria-label="Save changes"
                                                                    title="Save Record"
                                                                    onClick={
                                                                        handleSaveNewSub
                                                                    }
                                                                    disabled={
                                                                        createSubMutation.isPending
                                                                    }
                                                                >
                                                                    <Check
                                                                        size={
                                                                            14
                                                                        }
                                                                    />
                                                                    <span>
                                                                        Save
                                                                    </span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn-city-action-cancel"
                                                                    aria-label="Cancel"
                                                                    title="Cancel"
                                                                    onClick={
                                                                        handleCancelNewSub
                                                                    }
                                                                    disabled={
                                                                        createSubMutation.isPending
                                                                    }
                                                                >
                                                                    <X
                                                                        size={
                                                                            14
                                                                        }
                                                                    />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    )}

                                                    {/* 2. Loading state */}
                                                    {subCompaniesQuery.isPending ? (
                                                        <tr>
                                                            <td
                                                                colSpan={6}
                                                                className="table-loading-cell"
                                                            >
                                                                <Loading />
                                                            </td>
                                                        </tr>
                                                    ) : subCompanies.length ===
                                                          0 && !isAddingSub ? (
                                                        <tr>
                                                            <td
                                                                colSpan={6}
                                                                className="table-empty-cell"
                                                            >
                                                                No sub-companies
                                                                linked yet.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        subCompanies.map(
                                                            (sub, index) => {
                                                                const isEditingThis =
                                                                    editingSubId ===
                                                                    Number(
                                                                        sub.id,
                                                                    );
                                                                const hasDraft =
                                                                    !!unsavedDrafts[
                                                                        Number(
                                                                            sub.id,
                                                                        )
                                                                    ];
                                                                const displayDraft =
                                                                    unsavedDrafts[
                                                                        Number(
                                                                            sub.id,
                                                                        )
                                                                    ];
                                                                const isDirty =
                                                                    isEditingThis &&
                                                                    editingSubData &&
                                                                    initialSubData &&
                                                                    isSubRowDirty(
                                                                        editingSubData,
                                                                        initialSubData,
                                                                    );
                                                                const showUnsavedBadge =
                                                                    hasDraft ||
                                                                    isDirty;

                                                                const codeVal =
                                                                    String(
                                                                        (isEditingThis
                                                                            ? editingSubData?.code
                                                                            : displayDraft?.code) ??
                                                                            sub.code ??
                                                                            "",
                                                                    );
                                                                const nameVal =
                                                                    String(
                                                                        (isEditingThis
                                                                            ? editingSubData?.name
                                                                            : displayDraft?.name) ??
                                                                            sub.name ??
                                                                            "",
                                                                    );
                                                                const addressVal =
                                                                    String(
                                                                        (isEditingThis
                                                                            ? editingSubData?.address
                                                                            : displayDraft?.address) ??
                                                                            sub.address ??
                                                                            "",
                                                                    );
                                                                const phoneVal =
                                                                    String(
                                                                        isEditingThis
                                                                            ? editingSubData?.phone
                                                                            : (hasDraft &&
                                                                                  displayDraft?.phone) ||
                                                                                  (Array.isArray(
                                                                                      sub.contact_numbers,
                                                                                  ) &&
                                                                                  sub
                                                                                      .contact_numbers
                                                                                      .length
                                                                                      ? sub
                                                                                            .contact_numbers[0]
                                                                                      : sub.contact_number ||
                                                                                        ""),
                                                                    );

                                                                if (
                                                                    isEditingThis
                                                                ) {
                                                                    return (
                                                                        <tr
                                                                            key={
                                                                                sub.id
                                                                            }
                                                                            className={`subcompany-row subcompany-row-inline-editing ${
                                                                                isDirty
                                                                                    ? "subcompany-row-dirty"
                                                                                    : ""
                                                                            }`}
                                                                        >
                                                                            <td>
                                                                                <input
                                                                                    type="text"
                                                                                    className="city-inline-input"
                                                                                    placeholder="Code"
                                                                                    aria-label="Code"
                                                                                    value={
                                                                                        editingSubData?.code ||
                                                                                        ""
                                                                                    }
                                                                                    onChange={(
                                                                                        e,
                                                                                    ) =>
                                                                                        setEditingSubData(
                                                                                            (
                                                                                                prev,
                                                                                            ) =>
                                                                                                prev
                                                                                                    ? {
                                                                                                          ...prev,
                                                                                                          code: e
                                                                                                              .target
                                                                                                              .value,
                                                                                                      }
                                                                                                    : null,
                                                                                        )
                                                                                    }
                                                                                    onKeyDown={(
                                                                                        e,
                                                                                    ) =>
                                                                                        handleSubInputKeyDown(
                                                                                            e,
                                                                                            index,
                                                                                            false,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td>
                                                                                <div
                                                                                    style={{
                                                                                        display:
                                                                                            "flex",
                                                                                        alignItems:
                                                                                            "center",
                                                                                        gap: "6px",
                                                                                    }}
                                                                                >
                                                                                    <input
                                                                                        ref={
                                                                                            editNameInputRef
                                                                                        }
                                                                                        type="text"
                                                                                        className="city-inline-input"
                                                                                        placeholder="Sub-company Name"
                                                                                        aria-label="Name"
                                                                                        value={
                                                                                            editingSubData?.name ||
                                                                                            ""
                                                                                        }
                                                                                        onChange={(
                                                                                            e,
                                                                                        ) =>
                                                                                            setEditingSubData(
                                                                                                (
                                                                                                    prev,
                                                                                                ) =>
                                                                                                    prev
                                                                                                        ? {
                                                                                                              ...prev,
                                                                                                              name: e
                                                                                                                  .target
                                                                                                                  .value,
                                                                                                          }
                                                                                                        : null,
                                                                                            )
                                                                                        }
                                                                                        onKeyDown={(
                                                                                            e,
                                                                                        ) =>
                                                                                            handleSubInputKeyDown(
                                                                                                e,
                                                                                                index,
                                                                                                false,
                                                                                            )
                                                                                        }
                                                                                        required
                                                                                    />
                                                                                    {showUnsavedBadge && (
                                                                                        <span
                                                                                            className="subcompany-unsaved-badge"
                                                                                            title="Unsaved Changes"
                                                                                        >
                                                                                            Unsaved
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            </td>
                                                                            <td>
                                                                                <input
                                                                                    type="text"
                                                                                    className="city-inline-input"
                                                                                    placeholder="Address"
                                                                                    aria-label="Address"
                                                                                    value={
                                                                                        editingSubData?.address ||
                                                                                        ""
                                                                                    }
                                                                                    onChange={(
                                                                                        e,
                                                                                    ) =>
                                                                                        setEditingSubData(
                                                                                            (
                                                                                                prev,
                                                                                            ) =>
                                                                                                prev
                                                                                                    ? {
                                                                                                          ...prev,
                                                                                                          address:
                                                                                                              e
                                                                                                                  .target
                                                                                                                  .value,
                                                                                                      }
                                                                                                    : null,
                                                                                        )
                                                                                    }
                                                                                    onKeyDown={(
                                                                                        e,
                                                                                    ) =>
                                                                                        handleSubInputKeyDown(
                                                                                            e,
                                                                                            index,
                                                                                            false,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td>
                                                                                <input
                                                                                    type="text"
                                                                                    className="city-inline-input"
                                                                                    placeholder="Phone / Contact"
                                                                                    aria-label="Contact number"
                                                                                    value={
                                                                                        editingSubData?.phone ||
                                                                                        ""
                                                                                    }
                                                                                    onChange={(
                                                                                        e,
                                                                                    ) =>
                                                                                        setEditingSubData(
                                                                                            (
                                                                                                prev,
                                                                                            ) =>
                                                                                                prev
                                                                                                    ? {
                                                                                                          ...prev,
                                                                                                          phone: e
                                                                                                              .target
                                                                                                              .value,
                                                                                                      }
                                                                                                    : null,
                                                                                        )
                                                                                    }
                                                                                    onKeyDown={(
                                                                                        e,
                                                                                    ) =>
                                                                                        handleSubInputKeyDown(
                                                                                            e,
                                                                                            index,
                                                                                            false,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td>
                                                                                <input
                                                                                    type="number"
                                                                                    min={
                                                                                        1
                                                                                    }
                                                                                    className="city-inline-input"
                                                                                    placeholder="Last"
                                                                                    aria-label="Display sequence"
                                                                                    value={
                                                                                        editingSubData?.sequence ??
                                                                                        ""
                                                                                    }
                                                                                    onChange={(
                                                                                        e,
                                                                                    ) =>
                                                                                        setEditingSubData(
                                                                                            (
                                                                                                prev,
                                                                                            ) =>
                                                                                                prev
                                                                                                    ? {
                                                                                                          ...prev,
                                                                                                          sequence:
                                                                                                              e
                                                                                                                  .target
                                                                                                                  .value,
                                                                                                      }
                                                                                                    : null,
                                                                                        )
                                                                                    }
                                                                                    onKeyDown={(
                                                                                        e,
                                                                                    ) =>
                                                                                        handleSubInputKeyDown(
                                                                                            e,
                                                                                            index,
                                                                                            false,
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </td>
                                                                            <td className="actions-cell subcompany-inline-actions">
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn-subcompany-save-pill"
                                                                                    aria-label="Save changes"
                                                                                    title="Save Record"
                                                                                    onClick={() =>
                                                                                        handleSaveExistingSub(
                                                                                            editingSubData,
                                                                                        )
                                                                                    }
                                                                                    disabled={
                                                                                        editSubMutation.isPending
                                                                                    }
                                                                                >
                                                                                    <Check
                                                                                        size={
                                                                                            14
                                                                                        }
                                                                                    />
                                                                                    <span>
                                                                                        Save
                                                                                    </span>
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn-city-action-cancel"
                                                                                    aria-label="Cancel"
                                                                                    title="Cancel"
                                                                                    onClick={() =>
                                                                                        handleCancelEditSub(
                                                                                            Number(
                                                                                                sub.id,
                                                                                            ),
                                                                                        )
                                                                                    }
                                                                                    disabled={
                                                                                        editSubMutation.isPending
                                                                                    }
                                                                                >
                                                                                    <X
                                                                                        size={
                                                                                            14
                                                                                        }
                                                                                    />
                                                                                </button>
                                                                            </td>
                                                                        </tr>
                                                                    );
                                                                }

                                                                return (
                                                                    <tr
                                                                        key={
                                                                            sub.id
                                                                        }
                                                                        className={`subcompany-row subcompany-row-clickable ${
                                                                            hasDraft
                                                                                ? "subcompany-row-has-draft"
                                                                                : ""
                                                                        } ${
                                                                            selectedSubId ===
                                                                            Number(
                                                                                sub.id,
                                                                            )
                                                                                ? "subcompany-row-selected"
                                                                                : ""
                                                                        }`}
                                                                        onClick={() =>
                                                                            handleSelectSub(
                                                                                sub,
                                                                            )
                                                                        }
                                                                        aria-selected={
                                                                            selectedSubId ===
                                                                            Number(
                                                                                sub.id,
                                                                            )
                                                                        }
                                                                    >
                                                                        <td className="code-cell">
                                                                            {codeVal ||
                                                                                "—"}
                                                                        </td>
                                                                        <td className="name-cell">
                                                                            <div
                                                                                style={{
                                                                                    display:
                                                                                        "flex",
                                                                                    alignItems:
                                                                                        "center",
                                                                                    gap: "6px",
                                                                                }}
                                                                            >
                                                                                <span className="subcompany-name-text">
                                                                                    {
                                                                                        nameVal
                                                                                    }
                                                                                </span>
                                                                                {showUnsavedBadge && (
                                                                                    <span
                                                                                        className="subcompany-unsaved-badge"
                                                                                        title="Unsaved Changes"
                                                                                    >
                                                                                        Unsaved
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td
                                                                            className="address-cell"
                                                                            style={{
                                                                                color: addressVal
                                                                                    ? "#1e362a"
                                                                                    : "var(--text-muted)",
                                                                            }}
                                                                        >
                                                                            {addressVal ||
                                                                                "—"}
                                                                        </td>
                                                                        <td
                                                                            className="phone-cell"
                                                                            style={{
                                                                                color: phoneVal
                                                                                    ? "#1e362a"
                                                                                    : "var(--text-muted)",
                                                                            }}
                                                                        >
                                                                            {phoneVal ||
                                                                                "—"}
                                                                        </td>
                                                                        <td className="sequence-cell">
                                                                            {String(
                                                                                sub.display_sequence ??
                                                                                    "—",
                                                                            )}
                                                                        </td>
                                                                        <td className="actions-cell">
                                                                            <RecordStatusAction
                                                                                entity="sub-companies"
                                                                                record={
                                                                                    sub
                                                                                }
                                                                                parent={{
                                                                                    entity: "companies",
                                                                                    id: selectedCompanyId!,
                                                                                }}
                                                                            />
                                                                            <button
                                                                                type="button"
                                                                                className="icon-action-btn edit"
                                                                                title="Edit Sub-Company"
                                                                                aria-label={`Edit ${nameVal}`}
                                                                                onClick={(
                                                                                    e,
                                                                                ) => {
                                                                                    e.stopPropagation();
                                                                                    handleRowClick(
                                                                                        sub,
                                                                                    );
                                                                                }}
                                                                            >
                                                                                <Pencil
                                                                                    size={
                                                                                        15
                                                                                    }
                                                                                />
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="icon-action-btn delete"
                                                                                title="Delete Sub-Company"
                                                                                aria-label={`Delete ${nameVal}`}
                                                                                onClick={(
                                                                                    e,
                                                                                ) => {
                                                                                    e.stopPropagation();
                                                                                    setDeletingSub(
                                                                                        sub,
                                                                                    );
                                                                                }}
                                                                            >
                                                                                <Trash2
                                                                                    size={
                                                                                        15
                                                                                    }
                                                                                />
                                                                            </button>
                                                                        </td>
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
                                general settings, contacts, and sub-companies,
                                or create a new company.
                            </p>
                            <button
                                type="button"
                                className="btn-company-new"
                                onClick={handleStartCreate}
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
                                            colSpan={8}
                                            className="table-loading-cell"
                                        >
                                            <Loading />
                                        </td>
                                    </tr>
                                ) : companies.length === 0 ? (
                                    <tr className="view-all-empty-row">
                                        <td
                                            colSpan={8}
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

            {/* Modal: Unsaved Sub-Company Changes Prompt */}
            {unsavedPrompt && (
                <Modal
                    open={unsavedPrompt.open}
                    onClose={() => setUnsavedPrompt(null)}
                    title="Unsaved Sub-Company Changes"
                    description={`You have modified "${unsavedPrompt.subName}" but haven't saved your changes yet. Please save your changes before proceeding elsewhere.`}
                >
                    <div
                        style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            gap: "10px",
                            marginTop: "24px",
                        }}
                    >
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={() => {
                                unsavedPrompt.onProceedUnsaved();
                            }}
                        >
                            <ArrowLeft className="mobile-action-icon" /> Proceed
                            without Saving
                        </button>
                        <button
                            type="button"
                            className="btn primary"
                            onClick={async () => {
                                await unsavedPrompt.onSave();
                            }}
                            disabled={
                                createSubMutation.isPending ||
                                editSubMutation.isPending
                            }
                        >
                            <Check size={16} />
                            <span>Save & Proceed</span>
                        </button>
                    </div>
                </Modal>
            )}

            {/* Confirm: Delete Sub-Company */}
            <Confirm
                open={!!deletingSub}
                title="Delete Sub-Company?"
                description={`Are you sure you want to delete ${deletingSub?.name}?`}
                busy={deleteSubMutation.isPending}
                onClose={() => setDeletingSub(null)}
                onConfirm={() =>
                    deletingSub && deleteSubMutation.mutate(deletingSub)
                }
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
                                                colSpan={8}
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
                                                colSpan={8}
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
