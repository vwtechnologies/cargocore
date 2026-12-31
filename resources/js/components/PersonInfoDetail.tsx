import { useQueries, useQuery } from "@tanstack/react-query";
import { formatCnic } from "../lib/cnic";
import { api, display, params } from "../lib/api";
import type { PageResult, RecordData } from "../lib/types";

export const JOINT_ACCOUNT = "Joint Account";
export const FIRM_ACCOUNT = "Company / Firm Account";

/** The account fields that link people from Person Info; the first is the main holder. */
export const linkedPersonKeys = [
    "person_id",
    "second_person_id",
    "third_person_id",
] as const;

/** The ids of the people linked to a bank account, main holder first. */
export function linkedPersonIds(record: Record<string, unknown>): number[] {
    return linkedPersonKeys.map((key) => Number(record[key])).filter(Boolean);
}

/** The linked people as Person Info has them now, main holder first. */
export function useLinkedPeople(ids: number[]) {
    return useQuery({
        queryKey: ["account-linked-people", ids],
        queryFn: async () => {
            const page = await api<PageResult>(
                `/api/v1/people?${params({ context: "lookup", ids: ids.join(","), include_inactive: 1 })}`,
            );
            return ids
                .map((id) => page.data.find((person) => person.id === id))
                .filter((person): person is RecordData => !!person);
        },
        enabled: ids.length > 0,
    });
}

/** The company / firm holding a bank account, as Companies has it now. */
export function useLinkedFirm(firmId: number | null) {
    return useQuery({
        queryKey: ["account-firm", firmId],
        queryFn: () =>
            api<PageResult>(
                `/api/v1/companies?${params({ context: "lookup", id: firmId, include_inactive: 1 })}`,
            ).then((page) => (page.data[0] as RecordData | undefined) ?? null),
        enabled: !!firmId,
    });
}

const plainText = (value: unknown) =>
    String(value ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

/**
 * Which holder details typed on the account differ from Person Info. The holder name is only compared on an
 * account held by one person, because a joint or firm account's title covers more than one name.
 */
export function personInfoDifferences(
    account: Record<string, unknown>,
    people: RecordData[],
): string[] {
    const differences: string[] = [];
    const single =
        people.length === 1 &&
        account.held_as !== JOINT_ACCOUNT &&
        account.held_as !== FIRM_ACCOUNT;
    const name = plainText(account.account_holder_name);
    if (
        single &&
        name &&
        people[0].name &&
        name !== plainText(people[0].name)
    ) {
        differences.push("Name");
    }
    const cnic = digits(account.account_holder_cnic);
    const cnics = people.map((person) => digits(person.cnic)).filter(Boolean);
    if (cnic && cnics.length > 0 && !cnics.includes(cnic)) {
        differences.push("CNIC");
    }
    return differences;
}

/** Tells the user the account's own details do not match Person Info; neither side is changed. */
export function PersonInfoDifferenceNote({
    account,
    people,
}: {
    account: Record<string, unknown>;
    people: RecordData[];
}) {
    const differences = personInfoDifferences(account, people);
    if (!differences.length) return null;
    return (
        <p className="person-info-difference" role="status">
            Different from Person Info: {differences.join(", ")}
        </p>
    );
}

/**
 * The name, CNIC and mobile number of each person linked to a bank account, read live from Person Info, and the
 * firm's name and NTN from Companies. Nothing shown here is stored on the account.
 */
export function PersonInfoRows({
    ids,
    people,
    firmId = null,
    knownNames = {},
}: {
    ids: number[];
    people: RecordData[];
    firmId?: number | null;
    /** Names to show for people the user cannot look up. */
    knownNames?: Record<number, unknown>;
}) {
    const contacts = useQueries({
        queries: ids.map((id) => ({
            queryKey: ["saved-contacts", id],
            queryFn: () =>
                api<PageResult>(`/api/v1/people/${id}/contacts?per_page=100`),
        })),
    });
    const firm = useLinkedFirm(firmId);
    const rows: [key: string, details: [label: string, value: unknown][]][] =
        ids.map((id, index) => {
            const person = people.find((item) => item.id === id);
            const contact = contacts[index].data?.data.find(
                (item) => !!item.mobile,
            );
            return [
                `person-${id}`,
                [
                    ["Name", person ? person.name : knownNames[id]],
                    ["CNIC / NIC", formatCnic(person?.cnic)],
                    ...(firmId
                        ? [["NTN", person?.ntn] as [string, unknown]]
                        : []),
                    ["Mobile Number", contact?.mobile],
                ],
            ];
        });
    if (firmId)
        rows.unshift([
            `firm-${firmId}`,
            [
                ["Company / Firm", firm.data?.name],
                ["Company / Firm NTN", firm.data?.ntn],
            ],
        ]);
    return (
        <div className="person-info-rows">
            {rows.map(([key, details]) => (
                <dl key={key}>
                    {details.map(([label, value]) => (
                        <div key={label}>
                            <dt>{label}</dt>
                            <dd>{display(value)}</dd>
                        </div>
                    ))}
                </dl>
            ))}
        </div>
    );
}
