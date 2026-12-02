import {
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
import {
    keepPreviousData,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import {
    BookOpen,
    Building2,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Download,
    ScaleBalanced,
    Search,
    TrendDown,
    TrendUp,
    Upload,
    User,
    Wallet,
} from "../components/icons";
import {
    ErrorState,
    Loading,
    SectionHeader,
    useDebounced,
} from "../components/ui";
import {
    categoryLabel,
    ImportStatementModal,
    shortDate,
} from "../components/BankStatements";
import {
    CategoryBadges,
    CategoryFilter,
} from "../components/BankAccountSummary";
import { useSession } from "../lib/session";
import {
    ColourTag,
    CompanyTags,
    RoleTags,
    tagColour,
    type TaggedCompany,
} from "../components/CompanyTags";
import { api, display, money, params } from "../lib/api";
import type { PageResult, RecordData } from "../lib/types";
import { initials } from "./PeoplePage";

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
    roles: LedgerRole[];
    entry_count: number;
    opening_balance: string;
    total_debit: string;
    total_credit: string;
    closing_balance: string;
    /** On a company ledger: the category it is narrowed to, and the rows in each category of the chosen roles. */
    category?: string | null;
    categories?: {
        key: string | null;
        entry_count: number;
        total_debit: string;
        total_credit: string;
    }[];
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

type LedgerEntry = {
    id: number;
    transaction_date: string;
    value_date: string | null;
    description: string;
    reference: string | null;
    debit: string | null;
    credit: string | null;
    balance: string;
    business_role_name: string | null;
    bank_account_title: string | null;
    bank_account_number: string | null;
    category: string | null;
};

type Column<T> = {
    key: string;
    label: string;
    className?: string;
    render: (item: T) => ReactNode;
};

/**
 * Ledgers: pick a person, then one of the person's companies, to see the person's business roles there
 * and every bank statement row imported for those roles, with a running balance.
 */
export function LedgersPage() {
    const { personId, companyId } = useParams();
    if (personId && companyId) {
        return <CompanyLedger personId={personId} companyId={companyId} />;
    }
    if (personId) return <PersonCompanies personId={personId} />;
    return <LedgerPeople />;
}

/** A clickable table with the list-page look; rows open with a click, or with Enter after arrowing to them. */
function LedgerTable<T extends { id: number }>({
    label,
    columns,
    items,
    isLoading,
    emptyText,
    onOpen,
    rowLabel,
}: {
    label: string;
    columns: Column<T>[];
    items: T[];
    isLoading?: boolean;
    emptyText: string;
    onOpen?: (item: T) => void;
    rowLabel?: (item: T) => string;
}) {
    const [highlighted, setHighlighted] = useState(0);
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
                        {columns.map((column) => (
                            <th key={column.key} className={column.className}>
                                {column.label}
                            </th>
                        ))}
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
                                    onOpen ? () => onOpen(item) : undefined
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
            <SectionHeader title="Ledgers" icon={<BookOpen size={22} />} />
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
    const category = searchParams.get("category") ?? "";
    const [page, setPage] = useState(1);
    const [importing, setImporting] = useState(false);
    const [exporting, setExporting] = useState(false);
    const cache = useQueryClient();
    const { session, company: workingCompany } = useSession();
    const canImport = session.permissions.includes("bank-statements.create");
    /** Narrows the ledger by business role or account category ("" for all), kept in the URL so it can be linked to. */
    function setFilter(name: "role" | "category", next: string) {
        setSearchParams(
            (current) => {
                const updated = new URLSearchParams(current);
                if (next) {
                    updated.set(name, next);
                } else {
                    updated.delete(name);
                }
                return updated;
            },
            { replace: true },
        );
        setPage(1);
    }
    const setRole = (next: string) => setFilter("role", next);
    const ledger = useQuery({
        queryKey: ["ledger-company", personId, companyId, role, category, page],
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
                `/api/v1/ledgers/people/${personId}/companies/${companyId}?${params({ role, category, page })}`,
            ),
        placeholderData: keepPreviousData,
    });
    // The role list always shows every role in the company, even while the ledger is narrowed to one.
    const allRoles = useQuery({
        queryKey: ["ledger-company", personId, companyId, "", "", 1],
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
    const selectedCategory = category ? categoryLabel(category) : "";
    const scopeLabel = [
        selectedRole ? selectedRole.name : "All roles",
        selectedCategory || null,
    ]
        .filter(Boolean)
        .join(" · ");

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
                    `/api/v1/ledgers/people/${personId}/companies/${companyId}?${params({ role, category, page: current })}`,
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
                category: selectedCategory || "All categories",
                roles: data.summary.roles.map((item) => item.name),
                summary: data.summary,
                entries: entries.map((entry) => ({
                    ...entry,
                    category: entry.category
                        ? categoryLabel(entry.category)
                        : null,
                })),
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
                            {canImport && (
                                <button
                                    type="button"
                                    className="btn primary"
                                    onClick={() => setImporting(true)}
                                >
                                    <Upload size={15} aria-hidden="true" />{" "}
                                    Import Statement
                                </button>
                            )}
                        </>
                    ) : undefined
                }
            />
            {importing && data && (
                <ImportStatementModal
                    owner={{
                        personId: data.person.id,
                        personName: data.person.display_name,
                        companyId: data.company.id,
                        companyName: display(data.company.name),
                        roleId: selectedRole?.status ? selectedRole.id : null,
                    }}
                    onClose={() => setImporting(false)}
                    onImported={() => {
                        setImporting(false);
                        void cache.invalidateQueries({
                            queryKey: ["ledger-company", personId],
                        });
                        void cache.invalidateQueries({
                            queryKey: ["ledger-person", personId],
                        });
                    }}
                />
            )}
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
                                    <Link to={`/people/${data.person.id}`}>
                                        {data.person.display_name}
                                    </Link>
                                </dd>
                            </div>
                            <div>
                                <dt>Company</dt>
                                <dd>
                                    <Link to={`/companies/${data.company.id}`}>
                                        {display(data.company.name)}
                                    </Link>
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
                        {data.summary.categories?.some((item) => item.key) && (
                            <div className="ledger-role-bar">
                                <span className="ledger-role-bar-label">
                                    Account Category
                                </span>
                                <CategoryFilter
                                    counts={data.summary.categories.map(
                                        (item) => ({
                                            key: item.key,
                                            count: item.entry_count,
                                        }),
                                    )}
                                    value={category}
                                    onChange={(next) =>
                                        setFilter("category", next)
                                    }
                                    noun={["entry", "entries"]}
                                />
                            </div>
                        )}
                    </section>
                    <section
                        className="ledger-totals"
                        aria-label="Ledger totals"
                    >
                        {(
                            [
                                [
                                    "opening",
                                    "Opening Balance",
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
                                    "Closing Balance",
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
                                        ? `${data.summary.entry_count} ${data.summary.entry_count === 1 ? "entry" : "entries"} · `
                                        : ""}
                                    {kind === "opening" && category
                                        ? "Opening balances are not split by category"
                                        : scopeLabel}
                                </span>
                            </div>
                        ))}
                    </section>
                    <section className="record-table-panel" aria-label="Ledger">
                        <LedgerTable<LedgerEntry>
                            label="Ledger entries"
                            items={data.entries}
                            isLoading={
                                ledger.isFetching && data.entries.length === 0
                            }
                            emptyText="No bank statement rows have been imported for these business roles yet."
                            columns={[
                                {
                                    key: "date",
                                    label: "Date",
                                    className: "record-nowrap-cell",
                                    render: (entry) =>
                                        shortDate(entry.transaction_date),
                                },
                                {
                                    key: "description",
                                    label: "Description",
                                    render: (entry) => entry.description,
                                },
                                {
                                    key: "reference",
                                    label: "Reference",
                                    render: (entry) => display(entry.reference),
                                },
                                {
                                    key: "role",
                                    label: "Business Role",
                                    render: (entry) =>
                                        display(entry.business_role_name),
                                },
                                {
                                    key: "category",
                                    label: "Category",
                                    render: (entry) => (
                                        <CategoryBadges
                                            keys={
                                                entry.category
                                                    ? [entry.category]
                                                    : []
                                            }
                                            empty="No category"
                                        />
                                    ),
                                },
                                {
                                    key: "account",
                                    label: "Bank Account",
                                    render: (entry) =>
                                        display(entry.bank_account_title),
                                },
                                {
                                    key: "debit",
                                    label: "Debit",
                                    className: "numeric record-nowrap-cell",
                                    render: (entry) =>
                                        entry.debit ? money(entry.debit) : "",
                                },
                                {
                                    key: "credit",
                                    label: "Credit",
                                    className: "numeric record-nowrap-cell",
                                    render: (entry) =>
                                        entry.credit ? money(entry.credit) : "",
                                },
                                {
                                    key: "balance",
                                    label: "Balance",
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
                </div>
            )}
        </>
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
