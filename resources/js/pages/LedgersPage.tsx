import {
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type ReactNode,
} from "react";
import {
    Link,
    useNavigate,
    useParams,
    useSearchParams,
} from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import {
    ArrowDownUp,
    BookOpen,
    Building2,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Download,
    Filter,
    Pencil,
    Plus,
    ScaleBalanced,
    Search,
    SortDown,
    SortUp,
    TrendDown,
    TrendUp,
    User,
    Wallet,
    X,
} from "../components/icons";
import {
    ErrorState,
    Loading,
    Modal,
    SectionHeader,
    useDebounced,
} from "../components/ui";
import { OptionSelect } from "../components/OptionSelect";
import { shortDate } from "../components/BankStatements";
import { useSession } from "../lib/session";
import {
    ColourTag,
    CompanyTags,
    RoleTags,
    tagColour,
    type TaggedCompany,
} from "../components/CompanyTags";
import { api, dateTime, display, money, params } from "../lib/api";
import type { PageResult, RecordData } from "../lib/types";
import { initials } from "./PeoplePage";
import { PaymentVoucherForm } from "../components/PaymentVoucherForm";

type LedgerRole = {
    id: number;
    business_type_id: number | null;
    name: string;
    status: boolean;
    opening_balance: string | null;
    entry_count: number;
    closing_balance: string;
};

type LedgerSummary = {
    filtered?: boolean;
    roles: LedgerRole[];
    entry_count: number;
    opening_balance: string;
    total_debit: string;
    total_credit: string;
    closing_balance: string;
};

type LedgerPerson = {
    id: number;
    name: string;
    display_name: string;
    code: string | null;
    cnic: string | null;
    employee_types: string[];
};

type LedgerCompany = {
    id: number;
    association_id: number;
    code: string | null;
    name: string | null;
    ntn: string | null;
};

export type LedgerEntry = {
    id: number;
    transaction_date: string;
    value_date: string | null;
    entry_type: "credit" | "debit";
    entry_type_label: string;
    description: string;
    reference: string | null;
    debit: string | null;
    credit: string | null;
    amount: string;
    balance: string;
    party_name: string | null;
    sender_name: string | null;
    receiver_name: string | null;
    payment_mode: string;
    payment_mode_label: string;
    bank_account_title: string | null;
    bank_name: string | null;
    party_bank_account_title: string | null;
    party_bank_name: string | null;
    notes: string | null;
    bank_comment: string | null;
    voucher_id: number | null;
    on_statement: boolean;
    business_role_name: string | null;
    entered_by: string | null;
    entered_at: string | null;
};

type Column<T> = {
    key: string;
    label: string;
    className?: string;
    /** The server's sort key for this column, when the table can be sorted by it. */
    sortKey?: string;
    render: (item: T) => ReactNode;
};

type SortOrder = "asc" | "desc";

/** Payment modes, numbered for the searchable dropdown. */
const paymentModes = [
    { value: 1, key: "cash", label: "Cash" },
    { value: 2, key: "bank", label: "Bank transfer" },
    { value: 3, key: "cheque", label: "Cheque" },
    { value: 4, key: "card", label: "Card" },
];

/** The ledger filters and sort kept in the URL, so a filtered ledger can be linked to and reloaded. */
const ledgerParams = ["type", "mode", "from", "to", "sort", "order"] as const;

/**
 * Ledgers: pick a person, then one of the person's companies, to see the person's business roles there with their
 * opening balances and the entries posted from the ledger entry form. Ledgers are kept apart from bank statements,
 * which never post to them.
 */
export function LedgersPage() {
    const { personId, companyId } = useParams();
    if (personId && companyId) {
        return <CompanyLedger personId={personId} companyId={companyId} />;
    }
    if (personId) return <PersonCompanies personId={personId} />;
    return <LedgerPeople />;
}

/**
 * The "New Entry" button and its payment form, for users who may add ledger entries. The form starts with the given
 * person and khata filled in; once saved, the first line's ledger opens.
 */
function NewEntryButton({
    personId = null,
    roleId = null,
}: {
    personId?: number | null;
    roleId?: number | null;
}) {
    const { session } = useSession();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    if (!session.permissions.includes("ledgers.create")) return null;
    return (
        <>
            <button
                type="button"
                className="btn primary"
                onClick={() => setOpen(true)}
            >
                <Plus size={15} aria-hidden="true" /> New Entry
            </button>
            {open && (
                <PaymentVoucherForm
                    openedFrom="party"
                    prefill={{ partyPersonId: personId, khataId: roleId }}
                    onClose={() => setOpen(false)}
                    onSaved={(voucher) => {
                        const line = voucher.lines[0];
                        if (line?.company_id) {
                            navigate(
                                `/ledgers/${line.party_person_id}/${line.company_id}?role=${line.person_classification_id}`,
                            );
                        }
                    }}
                />
            )}
        </>
    );
}

/** A clickable table with the list-page look; rows open with a click, or with Enter after arrowing to them. */
function LedgerTable<T extends { id: number }>({
    label,
    columns,
    items,
    isLoading,
    emptyText,
    onOpen,
    onEdit,
    rowLabel,
    sort,
    onSort,
}: {
    label: string;
    columns: Column<T>[];
    items: T[];
    isLoading?: boolean;
    emptyText: string;
    onOpen?: (item: T) => void;
    /** Opened by double-clicking a row; a single click then waits a moment so the two don't both open. */
    onEdit?: (item: T) => void;
    rowLabel?: (item: T) => string;
    sort?: { key: string; order: SortOrder };
    onSort?: (key: string) => void;
}) {
    const [highlighted, setHighlighted] = useState(0);
    const clickTimer = useRef<number | null>(null);
    useEffect(
        () => () => {
            if (clickTimer.current !== null) {
                window.clearTimeout(clickTimer.current);
            }
        },
        [],
    );
    function handleClick(item: T) {
        if (!onOpen) return;
        if (!onEdit) {
            onOpen(item);
            return;
        }
        if (clickTimer.current !== null) {
            window.clearTimeout(clickTimer.current);
        }
        clickTimer.current = window.setTimeout(() => {
            clickTimer.current = null;
            onOpen(item);
        }, 250);
    }
    function handleDoubleClick(item: T) {
        if (!onEdit) return;
        if (clickTimer.current !== null) {
            window.clearTimeout(clickTimer.current);
            clickTimer.current = null;
        }
        onEdit(item);
    }
    const active = Math.min(highlighted, Math.max(items.length - 1, 0));
    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!onOpen || items.length === 0) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setHighlighted(
                Math.max(
                    0,
                    Math.min(
                        items.length - 1,
                        active + (event.key === "ArrowDown" ? 1 : -1),
                    ),
                ),
            );
        } else if (
            event.key === "Enter" &&
            event.target === event.currentTarget
        ) {
            event.preventDefault();
            onOpen(items[active]);
        }
    }
    return (
        <div
            className="view-all-table-wrap record-table-wrap"
            tabIndex={onOpen ? 0 : undefined}
            role="region"
            aria-label={label}
            onKeyDown={handleKeyDown}
        >
            <table className="view-all-table record-table">
                <thead>
                    <tr>
                        {columns.map((column) => {
                            const sortKey = onSort ? column.sortKey : undefined;
                            const sorted = sortKey && sort?.key === sortKey;
                            const SortIcon = !sorted
                                ? ArrowDownUp
                                : sort?.order === "asc"
                                  ? SortUp
                                  : SortDown;
                            return (
                                <th
                                    key={column.key}
                                    className={column.className}
                                    aria-sort={
                                        sorted
                                            ? sort?.order === "asc"
                                                ? "ascending"
                                                : "descending"
                                            : undefined
                                    }
                                >
                                    {sortKey ? (
                                        <button
                                            type="button"
                                            className={`ledger-sort${sorted ? " active" : ""}`}
                                            title={`Sort by ${column.label}`}
                                            onClick={() => onSort?.(sortKey)}
                                        >
                                            {column.label}
                                            <SortIcon
                                                size={11}
                                                aria-hidden="true"
                                            />
                                        </button>
                                    ) : (
                                        column.label
                                    )}
                                </th>
                            );
                        })}
                    </tr>
                </thead>
                <tbody>
                    {isLoading && items.length === 0 ? (
                        <tr className="view-all-empty-row">
                            <td
                                colSpan={columns.length}
                                className="table-loading-cell"
                            >
                                <Loading />
                            </td>
                        </tr>
                    ) : items.length === 0 ? (
                        <tr className="view-all-empty-row">
                            <td
                                colSpan={columns.length}
                                className="table-empty-cell"
                            >
                                {emptyText}
                            </td>
                        </tr>
                    ) : (
                        items.map((item, index) => (
                            <tr
                                key={item.id}
                                className={`view-all-row${onOpen && index === active ? " record-row-highlight" : ""}${onOpen ? "" : " ledger-static-row"}`}
                                onClick={
                                    onOpen ? () => handleClick(item) : undefined
                                }
                                onDoubleClick={
                                    onEdit
                                        ? () => handleDoubleClick(item)
                                        : undefined
                                }
                                aria-label={rowLabel?.(item)}
                            >
                                {columns.map((column, columnIndex) => (
                                    <td
                                        key={column.key}
                                        data-label={column.label}
                                        className={
                                            columnIndex === 0
                                                ? `view-all-primary-cell ${column.className ?? ""}`
                                                : column.className
                                        }
                                    >
                                        {column.render(item)}
                                    </td>
                                ))}
                            </tr>
                        ))
                    )}
                </tbody>
            </table>
        </div>
    );
}

/** Small chips; past `max` names a "+N more" button shows the rest in place. */
function Chips({
    names,
    empty = "—",
    max = 3,
}: {
    names: string[];
    empty?: string;
    max?: number;
}) {
    const [expanded, setExpanded] = useState(false);
    if (names.length === 0) return <span className="muted">{empty}</span>;
    const shown = expanded ? names : names.slice(0, max);
    const hidden = names.length - shown.length;
    return (
        <span className="people-company-chips">
            {shown.map((name) => (
                <span key={name} className="people-company-chip">
                    {name}
                </span>
            ))}
            {hidden > 0 && (
                <button
                    type="button"
                    className="people-company-chip more"
                    title={names.slice(max).join(", ")}
                    onClick={() => setExpanded(true)}
                >
                    +{hidden} more
                </button>
            )}
        </span>
    );
}

function PersonCell({
    name,
    displayName,
}: {
    name: unknown;
    displayName: unknown;
}) {
    return (
        <span className="people-list-person">
            <span className="avatar">{initials(name)}</span>
            <span>
                <strong>{String(displayName ?? name)}</strong>
            </span>
        </span>
    );
}

/** Signed amount: negative balances read in red. */
function Amount({ value }: { value: string | null }) {
    return (
        <span
            className={value?.startsWith("-") ? "ledger-negative" : undefined}
        >
            {money(value)}
        </span>
    );
}

/** First level: every person, to choose whose ledger to open. */
function LedgerPeople() {
    const navigate = useNavigate();
    const [search, setSearch] = useState("");
    const term = useDebounced(search);
    const [page, setPage] = useState(1);
    const people = useQuery({
        queryKey: ["ledger-people", term, page],
        queryFn: () =>
            api<PageResult>(
                `/api/v1/people?${params({ search: term, page, per_page: 25 })}`,
            ),
        placeholderData: keepPreviousData,
    });
    const items = people.data?.data ?? [];
    return (
        <>
            <SectionHeader
                title="Ledgers"
                icon={<BookOpen size={22} />}
                actions={<NewEntryButton />}
            />
            <section className="record-table-panel" aria-label="People">
                <div className="record-table-toolbar">
                    <div className="company-search-box">
                        <Search size={16} className="company-search-icon" />
                        <input
                            type="text"
                            placeholder="Search people…"
                            value={search}
                            onChange={(event) => {
                                setSearch(event.target.value);
                                setPage(1);
                            }}
                            aria-label="Search people"
                        />
                    </div>
                </div>
                {people.error ? (
                    <ErrorState error={people.error} />
                ) : (
                    <LedgerTable<RecordData & { id: number }>
                        label="People"
                        items={items as (RecordData & { id: number })[]}
                        isLoading={people.isPending}
                        emptyText="No people found."
                        onOpen={(person) => navigate(`/ledgers/${person.id}`)}
                        rowLabel={(person) =>
                            String(person.display_name ?? person.name)
                        }
                        columns={[
                            {
                                key: "name",
                                label: "Person",
                                render: (person) => (
                                    <PersonCell
                                        name={person.name}
                                        displayName={person.display_name}
                                    />
                                ),
                            },
                            {
                                key: "cnic",
                                label: "CNIC",
                                className: "record-nowrap-cell",
                                render: (person) => display(person.cnic),
                            },
                            {
                                key: "companies",
                                label: "Companies",
                                render: (person) => (
                                    <CompanyTags
                                        companies={
                                            Array.isArray(person.companies)
                                                ? (person.companies as TaggedCompany[])
                                                : []
                                        }
                                        personName={String(
                                            person.display_name ?? person.name,
                                        )}
                                        onOpenCompany={(company) =>
                                            navigate(
                                                `/ledgers/${person.id}/${company.id}`,
                                            )
                                        }
                                        onOpenRole={(company, role) =>
                                            navigate(
                                                `/ledgers/${person.id}/${company.id}?role=${role.id}`,
                                            )
                                        }
                                    />
                                ),
                            },
                            {
                                key: "city",
                                label: "City",
                                render: (person) => display(person.city_name),
                            },
                        ]}
                    />
                )}
                <LedgerFooter
                    total={people.data?.meta.total ?? 0}
                    noun="record"
                    page={page}
                    lastPage={people.data?.meta.last_page ?? 1}
                    onChange={setPage}
                />
            </section>
        </>
    );
}

/** Second level: the person's companies, each with the person's business roles and ledger balance there. */
function PersonCompanies({ personId }: { personId: string }) {
    const navigate = useNavigate();
    const ledger = useQuery({
        queryKey: ["ledger-person", personId],
        queryFn: () =>
            api<{
                data: {
                    person: LedgerPerson;
                    companies: (LedgerCompany & LedgerSummary)[];
                };
            }>(`/api/v1/ledgers/people/${personId}`),
    });
    const person = ledger.data?.data.person;
    return (
        <>
            <SectionHeader
                title={person?.display_name ?? "Ledgers"}
                icon={<User size={22} />}
                backTo="/ledgers"
            />
            {ledger.error ? (
                <ErrorState error={ledger.error} />
            ) : !ledger.data ? (
                <Loading />
            ) : (
                <section className="record-table-panel" aria-label="Companies">
                    <PersonFacts person={ledger.data.data.person} />
                    <LedgerTable<LedgerCompany & LedgerSummary>
                        label="Companies"
                        items={ledger.data.data.companies}
                        emptyText="This person is not linked to any active company."
                        onOpen={(company) =>
                            navigate(`/ledgers/${personId}/${company.id}`)
                        }
                        rowLabel={(company) => String(company.name)}
                        columns={[
                            {
                                key: "name",
                                label: "Company",
                                render: (company) => (
                                    <ColourTag
                                        label={display(company.name)}
                                        colourId={company.id}
                                    />
                                ),
                            },
                            {
                                key: "roles",
                                label: "Business Roles",
                                render: (company) => (
                                    <RoleTags
                                        roles={company.roles}
                                        onOpen={(role) =>
                                            navigate(
                                                `/ledgers/${personId}/${company.id}?role=${role.id}`,
                                            )
                                        }
                                    />
                                ),
                            },
                            {
                                key: "entries",
                                label: "Entries",
                                className: "numeric",
                                render: (company) => company.entry_count,
                            },
                            {
                                key: "debit",
                                label: "Debit",
                                className: "numeric record-nowrap-cell",
                                render: (company) => money(company.total_debit),
                            },
                            {
                                key: "credit",
                                label: "Credit",
                                className: "numeric record-nowrap-cell",
                                render: (company) =>
                                    money(company.total_credit),
                            },
                            {
                                key: "balance",
                                label: "Balance",
                                className: "numeric record-nowrap-cell",
                                render: (company) => (
                                    <strong>
                                        <Amount
                                            value={company.closing_balance}
                                        />
                                    </strong>
                                ),
                            },
                        ]}
                    />
                </section>
            )}
        </>
    );
}

function PersonFacts({ person }: { person: LedgerPerson }) {
    return (
        <dl className="ledger-facts">
            <div>
                <dt>CNIC</dt>
                <dd>{display(person.cnic)}</dd>
            </div>
            <div>
                <dt>Employee Types</dt>
                <dd>
                    <Chips
                        names={person.employee_types}
                        empty="Not an employee"
                    />
                </dd>
            </div>
        </dl>
    );
}

/** Third level: the person's business roles in the company and the full ledger. */
function CompanyLedger({
    personId,
    companyId,
}: {
    personId: string;
    companyId: string;
}) {
    const [searchParams, setSearchParams] = useSearchParams();
    const role = searchParams.get("role") ?? "";
    const filters = {
        type: searchParams.get("type") ?? "",
        mode: searchParams.get("mode") ?? "",
        from: searchParams.get("from") ?? "",
        to: searchParams.get("to") ?? "",
    };
    const sort = {
        key: searchParams.get("sort") ?? "date",
        order: (searchParams.get("order") === "desc"
            ? "desc"
            : "asc") as SortOrder,
    };
    const filtering = Object.values(filters).some(Boolean);
    const [page, setPage] = useState(1);
    const [exporting, setExporting] = useState(false);
    const [openEntry, setOpenEntry] = useState<LedgerEntry | null>(null);
    const [editEntryId, setEditEntryId] = useState<number | null>(null);
    const { session, company: workingCompany } = useSession();
    const canEdit = session.permissions.includes("ledgers.update");
    /** Narrows the ledger to one business role ("" for all), kept in the URL so it can be linked to. */
    function setRole(next: string) {
        setSearchParams(
            (current) => {
                const updated = new URLSearchParams(current);
                if (next) {
                    updated.set("role", next);
                } else {
                    updated.delete("role");
                }
                return updated;
            },
            { replace: true },
        );
        setPage(1);
    }
    /** Changes ledger filters or the sort in the URL (an empty value removes it) and returns to the first page. */
    function updateParams(
        changes: Partial<Record<(typeof ledgerParams)[number], string>>,
    ) {
        setSearchParams(
            (current) => {
                const updated = new URLSearchParams(current);
                Object.entries(changes).forEach(([key, value]) => {
                    if (value) {
                        updated.set(key, value);
                    } else {
                        updated.delete(key);
                    }
                });
                return updated;
            },
            { replace: true },
        );
        setPage(1);
    }
    /** Sorts by a column; choosing the sorted column again reverses it. Oldest first by date is the default. */
    function toggleSort(key: string) {
        const order: SortOrder =
            sort.key === key && sort.order === "asc" ? "desc" : "asc";
        updateParams(
            key === "date" && order === "asc"
                ? { sort: "", order: "" }
                : { sort: key, order },
        );
    }
    const query = {
        role,
        ...filters,
        sort: sort.key === "date" ? "" : sort.key,
        order: sort.key === "date" && sort.order === "asc" ? "" : sort.order,
    };
    const ledger = useQuery({
        queryKey: ["ledger-company", personId, companyId, query, page],
        queryFn: () =>
            api<{
                data: {
                    person: LedgerPerson;
                    company: LedgerCompany;
                    summary: LedgerSummary;
                    entries: LedgerEntry[];
                };
                meta: {
                    current_page: number;
                    last_page: number;
                    total: number;
                };
            }>(
                `/api/v1/ledgers/people/${personId}/companies/${companyId}?${params({ ...query, page })}`,
            ),
        placeholderData: keepPreviousData,
    });
    // The role list always shows every role in the company, even while the ledger is narrowed to one.
    const allRoles = useQuery({
        queryKey: ["ledger-company", personId, companyId, "", 1],
        queryFn: () =>
            api<{ data: { summary: LedgerSummary } }>(
                `/api/v1/ledgers/people/${personId}/companies/${companyId}`,
            ),
        enabled: role !== "",
    });
    const data = ledger.data?.data;
    const roles =
        (role === ""
            ? data?.summary.roles
            : allRoles.data?.data.summary.roles) ?? [];
    const selectedRole = roles.find((item) => String(item.id) === role);
    const scopeLabel = selectedRole ? selectedRole.name : "All roles";
    const modeOption = paymentModes.find((item) => item.key === filters.mode);
    /** The filters in force, in words, for the totals cards and the PDF. */
    const filterWords = [
        filters.type === "credit"
            ? "Incoming (credit) only"
            : filters.type === "debit"
              ? "Outgoing (debit) only"
              : "",
        modeOption ? `${modeOption.label} only` : "",
        filters.from && filters.to
            ? `${shortDate(filters.from)} to ${shortDate(filters.to)}`
            : filters.from
              ? `From ${shortDate(filters.from)}`
              : filters.to
                ? `Up to ${shortDate(filters.to)}`
                : "",
    ].filter(Boolean);

    /** Fetches every page of the ledger (as currently narrowed) and downloads it as one PDF statement. */
    async function exportPdf() {
        if (!data || exporting) return;
        setExporting(true);
        const toastId = toast.loading("Preparing ledger PDF…");
        try {
            const entries: LedgerEntry[] = [];
            let current = 1;
            let last = 1;
            do {
                const result = await api<{
                    data: { entries: LedgerEntry[] };
                    meta: { last_page: number };
                }>(
                    `/api/v1/ledgers/people/${personId}/companies/${companyId}?${params({ ...query, page: current })}`,
                );
                entries.push(...result.data.entries);
                last = result.meta.last_page;
                current += 1;
            } while (current <= last);
            const { downloadLedgerPdf } = await import("../lib/ledgerPdf");
            await downloadLedgerPdf({
                issuer:
                    [...session.portal_companies, ...session.companies].find(
                        (item) => String(item.id) === workingCompany,
                    )?.name ??
                    session.companies[0]?.name ??
                    "CargoCore ERP",
                generatedBy: session.user.name,
                generatedAt: new Date(),
                person: {
                    name: data.person.display_name,
                    cnic: data.person.cnic,
                    employeeTypes: data.person.employee_types,
                },
                company: {
                    name: display(data.company.name),
                    ntn: data.company.ntn,
                },
                scope: selectedRole
                    ? selectedRole.name
                    : roles.length
                      ? `All roles (${roles.map((item) => item.name).join(", ")})`
                      : "None",
                roles: data.summary.roles.map((item) => item.name),
                summary: data.summary,
                filters: {
                    description: filterWords.join(" · "),
                    from: filters.from || null,
                    to: filters.to || null,
                },
                entries,
            });
            toast.success("Ledger PDF downloaded", { id: toastId });
        } catch (error) {
            toast.error(
                `The PDF could not be created: ${error instanceof Error ? error.message : String(error)}`,
                { id: toastId },
            );
        } finally {
            setExporting(false);
        }
    }
    return (
        <>
            <SectionHeader
                title={
                    data
                        ? `${data.person.display_name} · ${display(data.company.name)}`
                        : "Ledger"
                }
                icon={<Building2 size={22} />}
                backTo={`/ledgers/${personId}`}
                actions={
                    data ? (
                        <>
                            <button
                                type="button"
                                className="btn secondary"
                                disabled={exporting}
                                onClick={() => void exportPdf()}
                            >
                                <Download size={15} aria-hidden="true" />{" "}
                                {exporting ? "Preparing…" : "Export PDF"}
                            </button>
                            <NewEntryButton
                                key={`${personId}-${companyId}-${role}`}
                                personId={data.person.id}
                                roleId={selectedRole ? selectedRole.id : null}
                            />
                        </>
                    ) : undefined
                }
            />
            {ledger.error ? (
                <ErrorState error={ledger.error} />
            ) : !data ? (
                <Loading />
            ) : (
                <div className="ledger-company">
                    <section className="ledger-panel" aria-label="Details">
                        <dl className="ledger-facts">
                            <div>
                                <dt>Person</dt>
                                <dd>
                                    {session.permissions.includes(
                                        "people.view",
                                    ) ? (
                                        <Link to={`/people/${data.person.id}`}>
                                            {data.person.display_name}
                                        </Link>
                                    ) : (
                                        data.person.display_name
                                    )}
                                </dd>
                            </div>
                            <div>
                                <dt>Company</dt>
                                <dd>
                                    {session.permissions.includes(
                                        "companies.view",
                                    ) ? (
                                        <Link
                                            to={`/companies/${data.company.id}`}
                                        >
                                            {display(data.company.name)}
                                        </Link>
                                    ) : (
                                        display(data.company.name)
                                    )}
                                </dd>
                            </div>
                            <div>
                                <dt>Employee Types</dt>
                                <dd>
                                    <Chips
                                        names={data.person.employee_types}
                                        empty="Not an employee"
                                    />
                                </dd>
                            </div>
                        </dl>
                        <div className="ledger-role-bar">
                            <span className="ledger-role-bar-label">
                                Business Roles
                            </span>
                            {roles.length === 0 ? (
                                <span className="muted">
                                    No business roles are assigned to this
                                    person for this company.
                                </span>
                            ) : (
                                <div
                                    className="ledger-roles"
                                    role="group"
                                    aria-label="Business roles"
                                >
                                    <button
                                        type="button"
                                        className="ledger-role"
                                        aria-pressed={role === ""}
                                        title="Show the ledger across all business roles"
                                        onClick={() => {
                                            setRole("");
                                            setPage(1);
                                        }}
                                    >
                                        All roles
                                    </button>
                                    {roles.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className="ledger-role"
                                            style={
                                                {
                                                    "--tag": tagColour(
                                                        item.business_type_id,
                                                    ),
                                                } as CSSProperties
                                            }
                                            aria-pressed={
                                                role === String(item.id)
                                            }
                                            title={`Show the ledger for ${item.name} only`}
                                            onClick={() => {
                                                setRole(String(item.id));
                                                setPage(1);
                                            }}
                                        >
                                            {item.name}
                                            {!item.status && (
                                                <span className="ledger-role-inactive">
                                                    Inactive
                                                </span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </section>
                    <section
                        className="ledger-totals"
                        aria-label="Ledger totals"
                    >
                        {(
                            [
                                [
                                    "opening",
                                    filters.from
                                        ? `Balance Before ${shortDate(filters.from)}`
                                        : "Opening Balance",
                                    data.summary.opening_balance,
                                    Wallet,
                                ],
                                [
                                    "debit",
                                    "Total Debit",
                                    data.summary.total_debit,
                                    TrendDown,
                                ],
                                [
                                    "credit",
                                    "Total Credit",
                                    data.summary.total_credit,
                                    TrendUp,
                                ],
                                [
                                    "closing",
                                    filters.to
                                        ? `Balance As Of ${shortDate(filters.to)}`
                                        : "Closing Balance",
                                    data.summary.closing_balance,
                                    ScaleBalanced,
                                ],
                            ] as const
                        ).map(([kind, label, value, Icon]) => (
                            <div key={kind} className={`ledger-total ${kind}`}>
                                <div className="ledger-total-head">
                                    <span
                                        className="ledger-total-icon"
                                        aria-hidden="true"
                                    >
                                        <Icon size={16} />
                                    </span>
                                    <span className="ledger-total-label">
                                        {label}
                                    </span>
                                </div>
                                <strong
                                    className={`ledger-total-value${value.startsWith("-") ? " negative" : ""}`}
                                >
                                    <span className="ledger-total-currency">
                                        PKR
                                    </span>
                                    {money(value).replace(/^PKR\s*/, "")}
                                </strong>
                                <span className="ledger-total-scope">
                                    {kind === "debit" || kind === "credit"
                                        ? `${data.summary.entry_count} ${data.summary.entry_count === 1 ? "entry" : "entries"}${filtering ? " shown" : ""} · `
                                        : ""}
                                    {scopeLabel}
                                </span>
                            </div>
                        ))}
                    </section>
                    <section className="record-table-panel" aria-label="Ledger">
                        <div
                            className="ledger-filters"
                            role="group"
                            aria-label="Ledger filters"
                        >
                            <span className="ledger-filters-label">
                                <Filter size={13} aria-hidden="true" /> Filters
                            </span>
                            <div
                                className="ledger-roles"
                                role="group"
                                aria-label="Transaction direction"
                            >
                                {(
                                    [
                                        ["", "All"],
                                        ["credit", "Incoming (Credit)"],
                                        ["debit", "Outgoing (Debit)"],
                                    ] as const
                                ).map(([value, label]) => (
                                    <button
                                        key={value || "all"}
                                        type="button"
                                        className={`ledger-role ledger-direction ${value || "all"}`}
                                        aria-pressed={filters.type === value}
                                        onClick={() =>
                                            updateParams({ type: value })
                                        }
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <div className="ledger-filter-mode">
                                <OptionSelect
                                    id="ledger-filter-mode"
                                    label="Mode of transaction"
                                    value={modeOption?.value ?? null}
                                    options={paymentModes}
                                    placeholder="All modes"
                                    searchPlaceholder="Search modes…"
                                    clearable
                                    onChange={(value) =>
                                        updateParams({
                                            mode:
                                                paymentModes.find(
                                                    (item) =>
                                                        item.value === value,
                                                )?.key ?? "",
                                        })
                                    }
                                />
                            </div>
                            <label className="ledger-filter-date">
                                <span>From</span>
                                <input
                                    type="date"
                                    value={filters.from}
                                    max={filters.to || undefined}
                                    aria-label="From date"
                                    onChange={(event) =>
                                        updateParams({
                                            from: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            <label className="ledger-filter-date">
                                <span>To</span>
                                <input
                                    type="date"
                                    value={filters.to}
                                    min={filters.from || undefined}
                                    aria-label="To date"
                                    onChange={(event) =>
                                        updateParams({ to: event.target.value })
                                    }
                                />
                            </label>
                            {(filtering ||
                                sort.key !== "date" ||
                                sort.order !== "asc") && (
                                <button
                                    type="button"
                                    className="btn secondary ledger-filters-clear"
                                    onClick={() =>
                                        updateParams({
                                            type: "",
                                            mode: "",
                                            from: "",
                                            to: "",
                                            sort: "",
                                            order: "",
                                        })
                                    }
                                >
                                    <X size={13} aria-hidden="true" /> Clear
                                </button>
                            )}
                        </div>
                        <LedgerTable<LedgerEntry>
                            label="Ledger entries"
                            items={data.entries}
                            isLoading={
                                ledger.isFetching && data.entries.length === 0
                            }
                            emptyText={
                                filtering
                                    ? "No ledger entries match these filters."
                                    : "No ledger entries yet. Add one with New Entry, or assign a bank statement row to this party."
                            }
                            sort={sort}
                            onSort={toggleSort}
                            onOpen={setOpenEntry}
                            onEdit={
                                canEdit
                                    ? (entry) => setEditEntryId(entry.id)
                                    : undefined
                            }
                            rowLabel={(entry) =>
                                `${entry.entry_type_label} ${money(entry.amount)} on ${shortDate(entry.transaction_date)}. Open details`
                            }
                            columns={[
                                {
                                    key: "date",
                                    label: "Date",
                                    sortKey: "date",
                                    className: "record-nowrap-cell",
                                    render: (entry) =>
                                        shortDate(entry.transaction_date),
                                },
                                {
                                    key: "type",
                                    label: "Type",
                                    sortKey: "type",
                                    className: "record-nowrap-cell",
                                    render: (entry) => (
                                        <EntryTypeBadge entry={entry} />
                                    ),
                                },
                                {
                                    key: "party",
                                    label: "Particulars",
                                    sortKey: "party",
                                    render: (entry) => (
                                        <span className="ledger-particulars">
                                            <strong>
                                                {entry.entry_type === "debit"
                                                    ? "Sent to "
                                                    : "Received from "}
                                                {display(entry.party_name)}
                                            </strong>
                                            {entry.notes && (
                                                <small>{entry.notes}</small>
                                            )}
                                        </span>
                                    ),
                                },
                                {
                                    key: "mode",
                                    label: "Mode",
                                    sortKey: "mode",
                                    className: "record-nowrap-cell",
                                    render: (entry) => entry.payment_mode_label,
                                },
                                {
                                    key: "account",
                                    label: "Bank Account",
                                    sortKey: "account",
                                    render: (entry) =>
                                        entry.bank_account_title ? (
                                            <span className="ledger-particulars">
                                                {entry.bank_account_title}
                                                {entry.bank_name && (
                                                    <small>
                                                        {entry.bank_name}
                                                    </small>
                                                )}
                                            </span>
                                        ) : (
                                            "—"
                                        ),
                                },
                                {
                                    key: "role",
                                    label: "Business Role",
                                    sortKey: "role",
                                    render: (entry) =>
                                        display(entry.business_role_name),
                                },
                                {
                                    key: "debit",
                                    label: "Debit",
                                    sortKey: "debit",
                                    className: "numeric record-nowrap-cell",
                                    render: (entry) =>
                                        entry.debit ? money(entry.debit) : "",
                                },
                                {
                                    key: "credit",
                                    label: "Credit",
                                    sortKey: "credit",
                                    className: "numeric record-nowrap-cell",
                                    render: (entry) =>
                                        entry.credit ? money(entry.credit) : "",
                                },
                                {
                                    key: "balance",
                                    label: "Balance",
                                    sortKey: "balance",
                                    className: "numeric record-nowrap-cell",
                                    render: (entry) => (
                                        <Amount value={entry.balance} />
                                    ),
                                },
                            ]}
                        />
                        <LedgerFooter
                            total={ledger.data?.meta.total ?? 0}
                            noun="entry"
                            page={page}
                            lastPage={ledger.data?.meta.last_page ?? 1}
                            onChange={setPage}
                        />
                    </section>
                    <EntryDetails
                        entry={openEntry}
                        companyName={display(data.company.name)}
                        onClose={() => setOpenEntry(null)}
                        onEdit={
                            canEdit
                                ? (entry) => {
                                      setOpenEntry(null);
                                      setEditEntryId(entry.id);
                                  }
                                : undefined
                        }
                    />
                    {editEntryId !== null && (
                        <PaymentVoucherForm
                            entryId={editEntryId}
                            openedFrom="party"
                            onClose={() => setEditEntryId(null)}
                        />
                    )}
                </div>
            )}
        </>
    );
}

/** A small coloured badge saying whether an entry was received (credit) or sent (debit). */
function EntryTypeBadge({ entry }: { entry: LedgerEntry }) {
    return (
        <span
            className={`category-badge ledger-type-badge ${entry.entry_type}`}
        >
            {entry.entry_type === "debit"
                ? "Sent · Debit"
                : "Received · Credit"}
        </span>
    );
}

/** Every detail of one ledger entry, opened by clicking its row. */
function EntryDetails({
    entry,
    companyName,
    onClose,
    onEdit,
}: {
    entry: LedgerEntry | null;
    companyName: string;
    onClose: () => void;
    onEdit?: (entry: LedgerEntry) => void;
}) {
    const facts: [string, ReactNode][] = entry
        ? [
              ["Date", shortDate(entry.transaction_date)],
              ["Type", <EntryTypeBadge key="type" entry={entry} />],
              ["Amount", money(entry.amount)],
              ["Mode of Transaction", entry.payment_mode_label],
              ["Sender", display(entry.sender_name)],
              ["Receiver", display(entry.receiver_name)],
              ["Company", companyName],
              ["Business Role", display(entry.business_role_name)],
              [
                  "Bank Account",
                  entry.bank_account_title
                      ? `${entry.bank_account_title}${entry.bank_name ? ` · ${entry.bank_name}` : ""}`
                      : "—",
              ],
              [
                  "Party's Bank",
                  entry.party_bank_account_title
                      ? `${entry.party_bank_account_title}${entry.party_bank_name ? ` · ${entry.party_bank_name}` : ""}`
                      : "—",
              ],
              [
                  "Bank Statement",
                  entry.on_statement ? "Matched" : "Not on a statement yet",
              ],
              [
                  "Balance After Entry",
                  <Amount key="balance" value={entry.balance} />,
              ],
              ["Entered By", display(entry.entered_by)],
              [
                  "Entered At",
                  entry.entered_at ? dateTime(entry.entered_at) : "—",
              ],
          ]
        : [];

    return (
        <Modal
            open={entry !== null}
            onClose={onClose}
            title="Ledger Entry"
            description={
                entry
                    ? `${entry.entry_type === "debit" ? "Sent to" : "Received from"} ${display(entry.party_name)}`
                    : undefined
            }
        >
            {entry && (
                <div className="ledger-entry-details">
                    <dl className="ledger-facts">
                        {facts.map(([label, value]) => (
                            <div key={label}>
                                <dt>{label}</dt>
                                <dd>{value}</dd>
                            </div>
                        ))}
                    </dl>
                    <div className="ledger-entry-notes">
                        <span>Party Comment</span>
                        <p>{entry.notes || "No comment was added."}</p>
                    </div>
                    <div className="ledger-entry-notes">
                        <span>Bank Comment</span>
                        <p>{entry.bank_comment || "No comment was added."}</p>
                    </div>
                    {onEdit && entry.voucher_id !== null && (
                        <div className="modal-actions">
                            <button
                                type="button"
                                className="btn primary"
                                onClick={() => onEdit(entry)}
                            >
                                <Pencil size={14} aria-hidden="true" />
                                Edit Payment
                            </button>
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
}

/** Record count, page position and paging buttons, laid out like the other list pages' footers. */
function LedgerFooter({
    total,
    noun,
    page,
    lastPage,
    onChange,
}: {
    total: number;
    noun: "record" | "entry";
    page: number;
    lastPage: number;
    onChange: (page: number) => void;
}) {
    const last = Math.max(1, lastPage);
    const label = total === 1 ? noun : noun === "entry" ? "entries" : "records";

    return (
        <div className="company-list-footer record-table-footer">
            <span>
                {total} {label} · Page {page} of {last}
            </span>
            <div className="company-pagination-btns">
                <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => onChange(1)}
                    title="First Page"
                    aria-label="First page"
                >
                    <ChevronsLeft size={15} />
                </button>
                <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => onChange(page - 1)}
                    title="Previous Page"
                    aria-label="Previous page"
                >
                    <ChevronLeft size={15} />
                </button>
                <button
                    type="button"
                    disabled={page >= last}
                    onClick={() => onChange(page + 1)}
                    title="Next Page"
                    aria-label="Next page"
                >
                    <ChevronRight size={15} />
                </button>
                <button
                    type="button"
                    disabled={page >= last}
                    onClick={() => onChange(last)}
                    title="Last Page"
                    aria-label="Last page"
                >
                    <ChevronsRight size={15} />
                </button>
            </div>
        </div>
    );
}
