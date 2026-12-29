import { Link } from "react-router-dom";
import {
    ArrowRight,
    Building2,
    Globe,
    Landmark,
    ShieldCheck,
    Contact,
    CreditCard,
    User,
    SlidersHorizontal,
    Tag,
    Tags,
    Anchor,
    Handshake,
    Users,
    KeyRound,
    Database,
    Palette,
    FileText,
    BookOpen,
    Boxes,
    Warehouse,
    Wallet,
    Coins,
} from "../components/icons";
import { useQuery } from "@tanstack/react-query";
import { api, formatDate } from "../lib/api";
import { useSession } from "../lib/session";
import { chequeViews, type ChequeAlerts } from "./ChequesPage";

type DashboardCardDefinition = {
    label: string;
    path: string;
    icon: typeof Building2;
    module: string;
    superAdminOnly?: boolean;
};

const dashboardGroups = [
    {
        title: "Bank Statements & Ledgers",
        icon: FileText,
        cards: [
            {
                label: "Bank Statements",
                path: "/bank-statements",
                icon: FileText,
                module: "bank-statements",
            },
            {
                label: "Ledgers",
                path: "/ledgers",
                icon: BookOpen,
                module: "ledgers",
            },
            {
                label: "Cash in Hand",
                path: "/cash",
                icon: Coins,
                module: "cash-accounts",
            },
            {
                label: "Cheques",
                path: "/cheques",
                icon: Wallet,
                module: "cheques",
            },
        ] satisfies DashboardCardDefinition[],
    },
    {
        title: "Inventory",
        icon: Warehouse,
        cards: [
            { label: "Items", path: "/items", icon: Boxes, module: "items" },
            {
                label: "Godowns",
                path: "/godowns",
                icon: Warehouse,
                module: "godowns",
            },
        ] satisfies DashboardCardDefinition[],
    },
    {
        title: "Master Data",
        icon: Database,
        cards: [
            {
                label: "Companies",
                path: "/companies",
                icon: Building2,
                module: "companies",
            },
            {
                label: "Countries",
                path: "/countries",
                icon: Globe,
                module: "geography",
            },
            {
                label: "Banks",
                path: "/banks",
                icon: Landmark,
                module: "banks",
            },
            {
                label: "Bank Accounts",
                path: "/bank-accounts",
                icon: CreditCard,
                module: "person-accounts",
            },
            {
                label: "Employee Types",
                path: "/employee-types",
                icon: Contact,
                module: "employee-types",
            },
            { label: "Person", path: "/people", icon: User, module: "people" },
            {
                label: "Business Role",
                path: "/business-types",
                icon: Tag,
                module: "business-types",
            },
            {
                label: "Marka",
                path: "/markas",
                icon: Tags,
                module: "markas",
            },
            {
                label: "Ports",
                path: "/ports",
                icon: Anchor,
                module: "ports",
            },
            {
                label: "Trade Parties",
                path: "/trade-parties",
                icon: Handshake,
                module: "trade-parties",
            },
        ] satisfies DashboardCardDefinition[],
    },
    {
        title: "Administration",
        icon: SlidersHorizontal,
        cards: [
            {
                label: "Users",
                path: "/users",
                icon: Users,
                module: "users",
            },
            {
                label: "Roles",
                path: "/roles",
                icon: ShieldCheck,
                module: "roles",
                superAdminOnly: true,
            },
            {
                label: "Permissions",
                path: "/roles",
                icon: KeyRound,
                module: "roles",
                superAdminOnly: true,
            },
            {
                label: "Appearance",
                path: "/appearance",
                icon: Palette,
                module: "appearance",
            },
        ] satisfies DashboardCardDefinition[],
    },
];

function DashboardCard({ card }: { card: DashboardCardDefinition }) {
    return (
        <Link to={card.path} className="dash-card" aria-label={card.label}>
            <ArrowRight
                className="dash-card-arrow"
                size={18}
                aria-hidden="true"
            />
            <span className="dash-card-icon">
                <card.icon size={24} />
            </span>
            <span className="dash-card-label">{card.label}</span>
        </Link>
    );
}

export function Dashboard() {
    const { session, company } = useSession();
    const currentCompany = session.portal_companies.find(
        (item) => String(item.id) === company,
    );
    const today = new Date();
    const greeting =
        today.getHours() < 12
            ? "Good morning"
            : today.getHours() < 17
              ? "Good afternoon"
              : "Good evening";
    const firstName = session.user.name.trim().split(/\s+/)[0];
    const groups = dashboardGroups
        .map((group) => ({
            ...group,
            cards: (group.cards as DashboardCardDefinition[]).filter(
                (card) =>
                    session.permissions.includes(`${card.module}.view`) &&
                    (!card.superAdminOnly ||
                        session.user.role === "Super Admin"),
            ),
        }))
        .filter((group) => group.cards.length > 0);
    const chequeAlerts = useQuery({
        queryKey: ["cheque-alerts"],
        queryFn: () =>
            api<{ data: ChequeAlerts | null }>("/api/v1/cheques/alerts"),
        enabled: session.permissions.includes("cheques.view"),
    });
    const alerts = chequeAlerts.data?.data;

    return (
        <div className="dash-container">
            <section
                className="dash-welcome"
                aria-labelledby="dashboard-greeting"
            >
                <div className="dash-welcome-content">
                    <p className="dash-welcome-date">
                        {`${today.toLocaleDateString("en-GB", { weekday: "long" })}, ${formatDate(today)}`}
                    </p>
                    <h1 id="dashboard-greeting">
                        {greeting}, {firstName}
                    </h1>
                    <p className="dash-welcome-company">
                        {currentCompany ? (
                            <>
                                Working in{" "}
                                <strong>{currentCompany.name}</strong>
                            </>
                        ) : (
                            "Your workspace is ready."
                        )}
                    </p>
                </div>
                <span className="dash-welcome-role">{session.user.role}</span>
            </section>
            {alerts && alerts.total > 0 && (
                <section
                    className="dash-section"
                    aria-labelledby="dashboard-cheque-alerts"
                >
                    <div className="dash-section-header">
                        <span className="dash-section-icon">
                            <Wallet size={16} />
                        </span>
                        <h2
                            className="dash-section-title"
                            id="dashboard-cheque-alerts"
                        >
                            Cheque Alerts
                        </h2>
                        <div className="dash-section-divider" />
                    </div>
                    <div className="dashboard-cheque-alerts">
                        {chequeViews
                            .filter(
                                ([key]) => (alerts.groups[key]?.count ?? 0) > 0,
                            )
                            .map(([key, label]) => (
                                <Link key={key} to={`/cheques?view=${key}`}>
                                    {label}
                                    <span className="count-badge">
                                        {alerts.groups[key].count}
                                    </span>
                                </Link>
                            ))}
                    </div>
                </section>
            )}
            {groups.map((group) => (
                <section
                    className="dash-section"
                    key={group.title}
                    aria-labelledby={`dashboard-${group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                >
                    <div className="dash-section-header">
                        <span className="dash-section-icon">
                            <group.icon size={16} />
                        </span>
                        <h2
                            className="dash-section-title"
                            id={`dashboard-${group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                        >
                            {group.title}
                        </h2>
                        <div className="dash-section-divider" />
                    </div>
                    <div className="dash-grid">
                        {group.cards.map((card) => (
                            <DashboardCard key={card.label} card={card} />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}
