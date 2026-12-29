import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
    createBrowserRouter,
    RouterProvider,
    Navigate,
    useParams,
} from "react-router-dom";
import { Toaster } from "sonner";
import "../css/app.css";
import { SessionProvider, useSession } from "./lib/session";
import { DirtyProvider } from "./lib/dirty";
import { Shell } from "./components/Shell";
import { Loading, ErrorState, SavingIndicator } from "./components/ui";
import { Login } from "./pages/Auth";
import { Dashboard } from "./pages/Dashboard";
import { CompaniesPage } from "./pages/CompaniesPage";
import { CountriesPage } from "./pages/CountriesPage";
import { BanksPage } from "./pages/BanksPage";
import { BankAccountsPage } from "./pages/BankAccountsPage";
import { BankStatementsPage } from "./pages/BankStatementsPage";
import { ChequesPage } from "./pages/ChequesPage";
import { LedgersPage } from "./pages/LedgersPage";
import { CashPage } from "./pages/CashPage";
import { CompanyLedgerPage } from "./pages/CompanyLedgerPage";
import { EmployeeTypesPage } from "./pages/EmployeeTypesPage";
import { BusinessTypesPage } from "./pages/BusinessTypesPage";
import { MarkasPage } from "./pages/MarkasPage";
import { ItemsPage } from "./pages/ItemsPage";
import { GodownsPage } from "./pages/GodownsPage";
import { PortsPage } from "./pages/PortsPage";
import { TradePartiesPage } from "./pages/TradePartiesPage";
import { PeoplePage } from "./pages/PeoplePage";
import { ModulePage } from "./pages/Modules";
import { PendingAuthorizationPage } from "./pages/PendingAuthorizationPage";
import { UsersPage, RolesPage, AuditPage } from "./pages/Administration";
import { AppearancePage } from "./pages/AppearancePage";
function BusinessRoleRedirect() {
    const { id } = useParams();
    return <Navigate replace to={`/business-types${id ? `/${id}` : ""}`} />;
}
function PermissionPage({
    permission,
    children,
}: {
    permission: string;
    children: React.ReactNode;
}) {
    const { session } = useSession();
    return session.permissions.includes(permission) ? (
        children
    ) : (
        <Navigate replace to="/" />
    );
}
/** Pages only Admins and Super Admins may open. */
function AdministratorPage({ children }: { children: React.ReactNode }) {
    const { session } = useSession();
    return session.is_administrator ? children : <Navigate replace to="/" />;
}
/**
 * Every save triggers a global refresh and usually a page-level one as well.
 * Letting a later invalidation join a reload that is already running (instead
 * of cancelling and restarting it) means each query is fetched once per save.
 */
class SharedRefreshQueryClient extends QueryClient {
    override invalidateQueries(
        ...[filters, options]: Parameters<QueryClient["invalidateQueries"]>
    ): ReturnType<QueryClient["invalidateQueries"]> {
        return super.invalidateQueries(filters, {
            cancelRefetch: false,
            ...options,
        });
    }
}
const queryClient = new SharedRefreshQueryClient({
    defaultOptions: {
        queries: {
            retry: 1,
            refetchOnWindowFocus: true,
            staleTime: 15000,
            refetchInterval: (query) => {
                const data = query.state.data as { data?: unknown } | undefined;
                return (data && "data" in data) ||
                    ["session", "dashboard"].includes(String(query.queryKey[0]))
                    ? 15000
                    : false;
            },
        },
    },
});
const router = createBrowserRouter([
    {
        path: "/",
        element: <Shell />,
        errorElement: (
            <ErrorState
                error={
                    new Error(
                        "This page could not be loaded. Refresh to try again.",
                    )
                }
            />
        ),
        children: [
            { index: true, element: <Dashboard /> },
            { path: "login", element: <Dashboard /> },
            { path: "security", element: <Navigate replace to="/" /> },
            {
                path: "authorizations",
                element: (
                    <AdministratorPage>
                        {<PendingAuthorizationPage />}
                    </AdministratorPage>
                ),
            },
            {
                path: "users",
                element: (
                    <PermissionPage permission="users.view">
                        <UsersPage />
                    </PermissionPage>
                ),
            },
            {
                path: "roles",
                element: (
                    <PermissionPage permission="roles.view">
                        <RolesPage />
                    </PermissionPage>
                ),
            },
            {
                path: "audit",
                element: (
                    <PermissionPage permission="audit.view">
                        <AuditPage />
                    </PermissionPage>
                ),
            },
            {
                path: "appearance",
                element: (
                    <PermissionPage permission="appearance.view">
                        <AppearancePage />
                    </PermissionPage>
                ),
            },
            {
                path: "companies/:id?",
                element: (
                    <PermissionPage permission="companies.view">
                        <CompaniesPage />
                    </PermissionPage>
                ),
            },
            {
                path: "countries/:id?",
                element: (
                    <PermissionPage permission="geography.view">
                        <CountriesPage />
                    </PermissionPage>
                ),
            },
            {
                path: "banks/:id?",
                element: (
                    <PermissionPage permission="banks.view">
                        <BanksPage />
                    </PermissionPage>
                ),
            },
            {
                path: "bank-accounts/:id?",
                element: (
                    <PermissionPage permission="person-accounts.view">
                        <BankAccountsPage />
                    </PermissionPage>
                ),
            },
            {
                path: "bank-statements/:accountId?",
                element: (
                    <PermissionPage permission="bank-statements.view">
                        <BankStatementsPage />
                    </PermissionPage>
                ),
            },
            {
                path: "cheques/:id?",
                element: (
                    <PermissionPage permission="cheques.view">
                        <ChequesPage />
                    </PermissionPage>
                ),
            },
            {
                path: "cash/:accountId?",
                element: (
                    <PermissionPage permission="cash-accounts.view">
                        <CashPage />
                    </PermissionPage>
                ),
            },
            {
                path: "company-ledger/:id?",
                element: (
                    <PermissionPage permission="ledgers.view">
                        <CompanyLedgerPage />
                    </PermissionPage>
                ),
            },
            {
                path: "ledgers/:personId?/:companyId?",
                element: (
                    <PermissionPage permission="ledgers.view">
                        <LedgersPage />
                    </PermissionPage>
                ),
            },
            {
                path: "employee-types/:id?",
                element: (
                    <PermissionPage permission="employee-types.view">
                        <EmployeeTypesPage />
                    </PermissionPage>
                ),
            },
            {
                path: "people/:id?",
                element: (
                    <PermissionPage permission="people.view">
                        <PeoplePage />
                    </PermissionPage>
                ),
            },
            {
                path: "business-types/:id?",
                element: (
                    <PermissionPage permission="business-types.view">
                        <BusinessTypesPage key="business-roles" />
                    </PermissionPage>
                ),
            },
            {
                path: "classifications/:id?",
                element: <BusinessRoleRedirect />,
            },
            {
                path: "markas/:id?",
                element: (
                    <PermissionPage permission="markas.view">
                        <MarkasPage />
                    </PermissionPage>
                ),
            },
            {
                path: "items/:id?",
                element: (
                    <PermissionPage permission="items.view">
                        <ItemsPage />
                    </PermissionPage>
                ),
            },
            {
                path: "godowns/:id?",
                element: (
                    <PermissionPage permission="godowns.view">
                        <GodownsPage />
                    </PermissionPage>
                ),
            },
            {
                path: "ports/:id?",
                element: (
                    <PermissionPage permission="ports.view">
                        <PortsPage />
                    </PermissionPage>
                ),
            },
            {
                path: "trade-parties/:id?",
                element: (
                    <PermissionPage permission="trade-parties.view">
                        <TradePartiesPage />
                    </PermissionPage>
                ),
            },
            { path: ":entity/:id?", element: <ModulePage /> },
        ],
    },
]);
createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
        <QueryClientProvider client={queryClient}>
            <SessionProvider loading={<Loading />} login={<Login />}>
                <DirtyProvider>
                    <RouterProvider router={router} />
                </DirtyProvider>
            </SessionProvider>
            <Toaster position="top-right" richColors closeButton />
            <SavingIndicator />
        </QueryClientProvider>
    </React.StrictMode>,
);
