import {
    createContext,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { subscribeToRecordChanges } from "./live-data";
import { applySavedAppearance } from "./appearance";
import { ApiError, type Session } from "./types";
import { withFieldRules } from "./fieldAccess";
import { toast } from "./toast";
const Context = createContext<{
    session: Session;
    company: string;
    setCompany: (id: string) => void;
    refresh: () => Promise<unknown>;
}>({} as never);
export function defaultCompanyIds(companies: Session["companies"]): number[] {
    const company = companies.find((item) => item.is_default);
    return company ? [company.id] : [];
}
export function useSession() {
    return useContext(Context);
}
export function SessionProvider({
    children,
    loading,
    login,
}: {
    children: ReactNode;
    loading: ReactNode;
    login: ReactNode;
}) {
    const client = useQueryClient();
    const [selectedCompany, setSelectedCompany] = useState("");
    const query = useQuery({
        queryKey: ["session"],
        queryFn: async () => {
            try {
                return await api<Session>("/api/v1/session");
            } catch (error) {
                if (error instanceof ApiError && error.status === 401)
                    return null;
                throw error;
            }
        },
        select: (data: Session | null) => (data ? withFieldRules(data) : data),
        retry: false,
        staleTime: 60000,
        refetchInterval: (query) => (query.state.data ? 15000 : false),
        refetchOnWindowFocus: (query) => !!query.state.data,
        refetchOnReconnect: (query) => !!query.state.data,
    });
    const isAuthenticated = !!query.data;
    const portalCompanies = query.data?.portal_companies ?? [];
    const company = portalCompanies.some(
        (item) => String(item.id) === selectedCompany,
    )
        ? selectedCompany
        : String(
              portalCompanies.find((item) => item.is_default)?.id ??
                  portalCompanies[0]?.id ??
                  "",
          );
    useEffect(() => {
        if (isAuthenticated) return subscribeToRecordChanges(client);
    }, [client, isAuthenticated]);
    useEffect(() => {
        const reset = () => {
            void client.cancelQueries({ queryKey: ["session"], exact: true });
            client.setQueryData(["session"], null);
            client.removeQueries({
                predicate: (query) => query.queryKey[0] !== "session",
            });
        };
        window.addEventListener("session-expired", reset);
        return () => window.removeEventListener("session-expired", reset);
    }, [client]);
    useEffect(() => {
        /** The server refused an action: reload the user's rights so hidden forms and buttons update at once. */
        const recheck = async (event: Event) => {
            const wasWrite = !!(event as CustomEvent<{ write?: boolean }>)
                .detail?.write;
            const rights = () => {
                const session = client.getQueryData<Session>(["session"]);
                return JSON.stringify([
                    session?.permissions ?? [],
                    session?.fields ?? {},
                ]);
            };
            const before = rights();
            await client.invalidateQueries({
                queryKey: ["session"],
                exact: true,
            });
            const after = rights();
            if (wasWrite && after !== before)
                toast.warning(
                    "Your permissions changed. The page now shows what you can do.",
                    { id: "permissions-changed" },
                );
        };
        const refreshCounts = () => {
            void client.invalidateQueries({ queryKey: ["session"] });
            void client.invalidateQueries({ queryKey: ["pending-changes"] });
        };
        window.addEventListener("permissions-changed", recheck);
        window.addEventListener("authorizations-changed", refreshCounts);
        return () => {
            window.removeEventListener("permissions-changed", recheck);
            window.removeEventListener("authorizations-changed", refreshCounts);
        };
    }, [client]);
    useEffect(() => {
        if (company !== selectedCompany) setSelectedCompany(company);
    }, [company, selectedCompany]);
    const appearance = JSON.stringify(query.data?.appearance ?? null);
    useEffect(() => {
        const variables = JSON.parse(appearance) as Record<
            string,
            string
        > | null;
        if (variables) applySavedAppearance(variables);
    }, [appearance]);
    if (query.isPending) return loading;
    if (!query.data) return login;
    return (
        <Context.Provider
            value={{
                session: query.data,
                company,
                setCompany: (id) => {
                    if (portalCompanies.some((item) => String(item.id) === id))
                        setSelectedCompany(id);
                },
                refresh: () => query.refetch(),
            }}
        >
            {children}
        </Context.Provider>
    );
}
