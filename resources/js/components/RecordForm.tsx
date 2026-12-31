import { titleCaseLabel } from "../lib/labels";
import { formatCnic, isCnicField, typeCnic } from "../lib/cnic";
import { nextFieldOnEnter, skipOnEnter } from "../lib/enter-key";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { formSchema } from "../lib/validation";
import { zodResolver } from "@hookform/resolvers/zod";
import {
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { Check, History, Plus, Trash2, X } from "./icons";
import { useDirtyForm, useDirty } from "../lib/dirty";
import { useSession } from "../lib/session";
import { api, managementApi, endpoint, params } from "../lib/api";
import { PendingChangeBanner, useWaitingChange } from "./PendingChangeBanner";
import {
    ApiError,
    isPendingAuthorization,
    type Field,
    type PageResult,
    type RecordData,
} from "../lib/types";
import { ReferenceSelect } from "./ReferenceSelect";
import { DateInput } from "./DateInput";
import { SavedValuePicker } from "./SavedValuePicker";
import {
    FIRM_ACCOUNT,
    JOINT_ACCOUNT,
    linkedPersonIds,
    linkedPersonKeys,
    PersonInfoDifferenceNote,
    PersonInfoRows,
    useLinkedFirm,
    useLinkedPeople,
} from "./PersonInfoDetail";
import { RepeatableValues } from "./RepeatableValues";
import { OptionSelect } from "./OptionSelect";
import { ErrorState, Spinner, Modal } from "./ui";
import { useRecordShortcuts } from "../lib/record-shortcuts";
import {
    ChequeKhataSelect,
    ClearingHint,
    SegmentedChoice,
    clearingTypeFor,
    useBankAccount,
} from "./ChequeFields";
import { CashEntryNote } from "./CashEntryNote";
import { CASH_TYPES, cashEntryFields } from "../lib/cash";
export type Parent = { entity: string; id: number };

/** A fixed list's choices for OptionSelect; a saved value outside the list stays selectable. */
function choicesFor(options: string[] | undefined, current: unknown) {
    const list = [...(options ?? [])];
    const saved =
        current === null || current === undefined ? "" : String(current);
    if (saved && !list.includes(saved)) list.push(saved);
    return list.map((label, index) => ({ value: index, label }));
}
function choiceIndex(options: string[] | undefined, current: unknown) {
    const saved =
        current === null || current === undefined ? "" : String(current);
    if (!saved) return null;
    const index = (options ?? []).indexOf(saved);
    return index >= 0 ? index : (options ?? []).length;
}
/** The bank's own links an account's internet banking link can be picked from. */
const BANK_LINK_KEYS = [
    "website",
    "internet_banking_url",
    "corporate_banking_url",
];

/** An account's parent names and the linked person's field each one is picked from. */
const LINKED_PERSON_NAMES = {
    father_name: "father_husband_name",
    mother_name: "mother_name",
};

/** What "Copy from Person Info" fills in, and the person's field each value comes from. */
const COPIED_FROM_PERSON = {
    account_holder_name: "name",
    account_holder_cnic: "cnic",
    ...LINKED_PERSON_NAMES,
};

/** Each extra signatory shows once the one before it is filled in. */
const PREVIOUS_SIGNATORY: Record<string, string> = {
    second: "authorized",
    third: "second",
};

const SIGNATORY_NAME_KEYS = [
    "authorized_signatory_name",
    "second_signatory_name",
    "third_signatory_name",
];

/** A section made only of category switches; each switch names itself, so the field label above it is skipped. */
function isToggleOnlyGroup(fields: [string, Field][]): boolean {
    return fields.every(
        ([key, field]) => field.type === "boolean" && key !== "status",
    );
}
export function RecordForm({
    entity,
    record,
    parent,
    onDone,
    onDirty,
    defaults = {},
    formId,
    hideActions = false,
    allowCreatePerson = true,
    pendingBanner = true,
}: {
    entity: string;
    record?: RecordData;
    parent?: Parent;
    onDone: (saved?: boolean, savedRecord?: RecordData) => void;
    onDirty?: (dirty: boolean) => void;
    defaults?: Record<string, unknown>;
    /** Lets a page header button submit this form with `form.requestSubmit()`. */
    formId?: string;
    /** Hides the built-in Cancel/Save bar when the page header provides those actions. */
    hideActions?: boolean;
    /** Shows the "Create person" link under a person field. */
    allowCreatePerson?: boolean;
    /** Shows the "waiting for authorization" banner. Off when the page shows it already. */
    pendingBanner?: boolean;
}) {
    const { session, refresh } = useSession();
    const definition = session.entities[entity];
    const cache = useQueryClient();
    const [personQuick, setPersonQuick] = useState(false);
    const shortcutScope = useRef<HTMLFormElement>(null);
    const [editVersion, setEditVersion] = useState(record?.version);
    const waiting = useWaitingChange(entity, record?.id);
    const initial = useMemo(
        () =>
            Object.fromEntries(
                Object.entries(definition.fields).map(([k, f]) => [
                    k,
                    (isCnicField(k)
                        ? formatCnic(record?.[k] ?? defaults[k]) || null
                        : null) ??
                        record?.[k] ??
                        defaults[k] ??
                        f.default ??
                        (f.type === "boolean"
                            ? false
                            : f.type === "list"
                              ? []
                              : f.type === "reference"
                                ? null
                                : ""),
                ]),
            ),
        [record, entity],
    );
    const fieldKeys = Object.keys(definition.fields).join(",");
    const schema = useMemo(
        () => formSchema(definition.fields),
        [entity, fieldKeys],
    );
    const {
        register,
        handleSubmit,
        control,
        watch,
        setValue,
        setError,
        formState: { errors, isDirty },
        reset,
    } = useForm<Record<string, unknown>>({
        defaultValues: initial,
        resolver: zodResolver(schema),
    });
    const values = watch();
    const entries = Object.entries(definition.fields);
    const contactField = (key: string) =>
        /address|phone|mobile|email|website|contact/.test(key);
    const isAccount = entity === "accounts" || entity === "bank-accounts";
    const isCheque = entity === "cheques";
    const isCashEntry = entity === "cash-entries";
    const isCashTransfer = isCashEntry && values.type === CASH_TYPES.transfer;
    /** A transfer's two cash accounts: they share a company, and differing currencies need both amounts. */
    const [fromCash, toCash] = useQueries({
        queries: [values.cash_account_id, values.to_cash_account_id].map(
            (id) => ({
                queryKey: ["cash", "account", Number(id)],
                queryFn: () =>
                    api<PageResult>(
                        `/api/v1/cash-accounts?${params({ context: "lookup", id, include_inactive: 1 })}`,
                    ).then(
                        (page) =>
                            (page.data[0] as RecordData | undefined) ?? null,
                    ),
                enabled: isCashTransfer && !!id,
            }),
        ),
    }).map((account) => account.data);
    const isIssuedCheque = isCheque && values.direction === "Issued";
    const depositAccount = useBankAccount(
        isCheque && !isIssuedCheque ? values.deposit_account_id : null,
    );
    const chequeClearing = isCheque
        ? clearingTypeFor(values.bank_id, depositAccount.data)
        : null;
    useEffect(() => {
        if (chequeClearing && values.clearing_type !== chequeClearing)
            setValue("clearing_type", chequeClearing, { shouldDirty: true });
    }, [chequeClearing, values.clearing_type, setValue]);
    /** Whose saved addresses and mobile numbers a bank account can reuse. */
    const accountPersonId =
        entity === "accounts" && parent?.entity === "people"
            ? Number(record?.person_id ?? parent.id)
            : values.person_id
              ? Number(values.person_id)
              : null;
    /** Everyone linked to the account, main holder first. */
    const accountPeopleIds = isAccount
        ? linkedPersonIds({ ...values, person_id: accountPersonId })
        : [];
    const linkedPeople = useLinkedPeople(accountPeopleIds).data ?? [];
    const mainPerson = linkedPeople.find(
        (person) => person.id === accountPersonId,
    );
    const isFirmAccount = isAccount && values.held_as === FIRM_ACCOUNT;
    const linkedFirm = useLinkedFirm(
        isFirmAccount ? Number(values.company_id) || null : null,
    ).data;
    /** The NTNs the account's own NTN can be picked from: the firm's, then each linked person's. */
    const linkedNtns = new Map(
        [linkedFirm, ...linkedPeople]
            .filter((holder) => !!holder?.ntn)
            .map((holder) => [String(holder!.ntn), String(holder!.name ?? "")]),
    );
    const linksMorePeople = isFirmAccount || values.held_as === JOINT_ACCOUNT;
    /** The person the names were last taken from, so linking someone else replaces them. */
    const namesPersonId = useRef(Number(record?.person_id ?? 0));
    useEffect(() => {
        const person = mainPerson;
        if (!isAccount || !accountPersonId || !person || isFirmAccount) return;
        const previousId = namesPersonId.current;
        const changed = previousId !== accountPersonId;
        namesPersonId.current = accountPersonId;
        for (const [key, personKey] of Object.entries(LINKED_PERSON_NAMES)) {
            if (!(key in definition.fields)) continue;
            const fromPerson = person[personKey];
            if (fromPerson && (changed || !values[key]))
                setValue(key, fromPerson, { shouldDirty: true });
            else if (!fromPerson && changed && previousId)
                setValue(key, "", { shouldDirty: true });
        }
        // Only when the linked person changes; the names stay editable afterwards.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mainPerson?.id, accountPersonId, isFirmAccount]);
    function copyFromPersonInfo() {
        for (const [key, personKey] of Object.entries(COPIED_FROM_PERSON)) {
            const field = definition.fields[key];
            if (field && !field.readonly && mainPerson?.[personKey])
                setValue(
                    key,
                    isCnicField(key)
                        ? formatCnic(mainPerson[personKey])
                        : mainPerson[personKey],
                    {
                        shouldDirty: true,
                        shouldValidate: true,
                    },
                );
        }
    }
    /** Registers a text input. A CNIC gets its dashes as it is typed. */
    function inputProps(key: string) {
        const registered = register(key);
        if (!isCnicField(key)) return registered;
        return {
            ...registered,
            onChange: (event: ChangeEvent<HTMLInputElement>) => {
                typeCnic(event.target);
                return registered.onChange(event);
            },
        };
    }
    /** An account typed in before its person exists can create that person from its own holder details. */
    const canAddToPersonInfo =
        isAccount &&
        !!definition.fields.person_id &&
        !definition.fields.person_id.readonly &&
        !accountPersonId &&
        !isFirmAccount &&
        !!String(values.account_holder_name ?? "").trim() &&
        !!session.entities.people?.capabilities.create;
    const personFromAccount = isAccount
        ? {
              ...Object.fromEntries(
                  Object.entries(COPIED_FROM_PERSON).map(([key, personKey]) => [
                      personKey,
                      values[key] ?? "",
                  ]),
              ),
              // A joint account's NTN may belong to any of its holders.
              ntn: linksMorePeople ? "" : (values.account_ntn ?? ""),
          }
        : {};
    /** Account fields left out of the form until the choice before them is made. */
    function isAccountFieldWaiting(key: string): boolean {
        if (key === "second_person_id")
            return !values[key] && !(linksMorePeople && accountPersonId);
        if (key === "third_person_id")
            return (
                !values[key] && !(linksMorePeople && values.second_person_id)
            );
        if (key === "signing_rule")
            return (
                SIGNATORY_NAME_KEYS.filter((name) => !!values[name]).length < 2
            );
        const signatory = /^(second|third)_signatory_/.exec(key)?.[1];
        return (
            !!signatory &&
            !values[`${PREVIOUS_SIGNATORY[signatory]}_signatory_name`] &&
            !["name", "cnic", "type"].some(
                (part) => values[`${signatory}_signatory_${part}`],
            )
        );
    }
    const accountBank = useQuery({
        queryKey: ["account-bank-links", values.bank_id],
        queryFn: () =>
            api<PageResult>(
                `/api/v1/banks?${params({ context: "lookup", id: values.bank_id, include_inactive: 1 })}`,
            ).then((page) => (page.data[0] as RecordData | undefined) ?? null),
        enabled: isAccount && !!values.bank_id,
        staleTime: 60_000,
    });
    const bankLinks = [
        ...new Set(
            BANK_LINK_KEYS.map((key) => accountBank.data?.[key]).filter(
                (link): link is string =>
                    typeof link === "string" && link !== "",
            ),
        ),
    ];
    const accountGroup = (
        title: string,
        keys: string[],
        box?: "person" | "account",
    ) => ({
        title,
        box,
        fields: keys
            .filter((key) => key in definition.fields)
            .map((key) => [key, definition.fields[key]] as [string, Field]),
    });
    const showsAccountCompany =
        !!values.company_id ||
        (!isFirmAccount && (!!values.is_our_account || !!values.is_company));
    const fieldGroups: {
        title?: string;
        box?: "person" | "account";
        fields: [string, Field][];
    }[] = isCashEntry
        ? [
              {
                  fields: cashEntryFields(
                      definition.fields,
                      values.type,
                      !!fromCash &&
                          !!toCash &&
                          fromCash.currency !== toCash.currency,
                  ),
              },
          ]
        : isCheque
          ? [
                accountGroup("Bank Account", [
                    "direction",
                    "country_id",
                    "bank_id",
                    "bank_branch_id",
                    "person_bank_account_id",
                    "account_title",
                    "account_number",
                ]),
                accountGroup("Cheque Details", [
                    "cheque_number",
                    "amount",
                    "cheque_date",
                    "crossing",
                    "clearing_type",
                ]),
                accountGroup(isIssuedCheque ? "Payee" : "Party & Deposit", [
                    "party_person_id",
                    "person_classification_id",
                    "received_on",
                    ...(isIssuedCheque ? [] : ["deposit_account_id"]),
                    "display_sequence",
                    "description",
                ]),
            ].filter((group) => group.fields.length > 0)
          : isAccount
            ? [
                  accountGroup("Account", [
                      "account_title",
                      "short_title",
                      "account_number",
                      "iban",
                      "account_type",
                      "currency",
                      "account_opening_date",
                  ]),
                  accountGroup(
                      "Person Info Detail",
                      [
                          "held_as",
                          ...(isFirmAccount ? ["company_id"] : []),
                          ...linkedPersonKeys,
                      ],
                      "person",
                  ),
                  accountGroup(
                      "Account Detail",
                      [
                          "account_holder_name",
                          "account_holder_cnic",
                          "account_ntn",
                          "father_name",
                          "mother_name",
                          ...["authorized", "second", "third"].flatMap(
                              (signatory) => [
                                  `${signatory}_signatory_name`,
                                  `${signatory}_signatory_cnic`,
                                  `${signatory}_signatory_type`,
                              ],
                          ),
                          "signing_rule",
                      ],
                      "account",
                  ),
                  accountGroup("Bank & Branch", [
                      "country_id",
                      "city_id",
                      "bank_id",
                      "bank_branch_id",
                  ]),
                  accountGroup("Address & Contact Numbers", [
                      "address",
                      "mobile_number",
                      "mobile_number_2",
                      "contact_number_1",
                      "contact_number_2",
                      "contact_number_3",
                      "account_email",
                  ]),
                  accountGroup("SMS Numbers", [
                      "sms_number_1",
                      "sms_number_1_with_balance",
                      "sms_number_2",
                      "sms_number_2_with_balance",
                  ]),
                  accountGroup("Internet Banking", [
                      "internet_banking_link_1",
                      "internet_banking_link_2",
                      "internet_banking_link_3",
                      "internet_banking_username",
                      "internet_banking_status",
                      "internet_banking_types",
                  ]),
                  accountGroup("Activated Services", [
                      "email_statement_periods",
                      "sms_alert",
                  ]),
                  accountGroup("Categories", [
                      "is_our_account",
                      "is_cheque",
                      "is_beneficiary",
                      "is_employee",
                      "is_company",
                      "is_other",
                  ]),
                  ...(showsAccountCompany
                      ? [
                            accountGroup("Our Company & Banking Address", [
                                ...(isFirmAccount ? [] : ["company_id"]),
                                "company_address_id",
                            ]),
                        ]
                      : []),
                  accountGroup("Opening Balance & Status", [
                      "opening_balance_date",
                      "opening_balance",
                      "display_sequence",
                      "status",
                  ]),
              ].filter((group) => group.fields.length > 0)
            : entries.length > 8
              ? [
                    {
                        title: "General",
                        fields: entries.filter(
                            ([key, field]) =>
                                field.type !== "boolean" && !contactField(key),
                        ),
                    },
                    {
                        title: "Contact Details",
                        fields: entries.filter(
                            ([key, field]) =>
                                field.type !== "boolean" && contactField(key),
                        ),
                    },
                    {
                        title: "Status",
                        fields: entries.filter(
                            ([, field]) => field.type === "boolean",
                        ),
                    },
                ].filter((group) => group.fields.length > 0)
              : [{ fields: entries }];
    const markStillDirty = useDirtyForm(isDirty);
    const guard = useDirty();
    useEffect(() => onDirty?.(isDirty), [isDirty, onDirty]);
    useEffect(() => {
        const warn = (e: BeforeUnloadEvent) => {
            if (isDirty) {
                e.preventDefault();
                e.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [isDirty]);

    const mutation = useMutation({
        mutationFn: async (data: Record<string, unknown>) => {
            const body: Record<string, unknown> = {
                ...data,
                ...(record ? { version: editVersion } : {}),
            };
            Object.entries(definition.fields).forEach(([k, f]) => {
                if (f.readonly) delete body[k];
                if (!(k in body)) return;
                if (body[k] === "") body[k] = null;
                if (f.type === "number" && body[k] !== null)
                    body[k] = Number(body[k]);
            });
            return api<{ data: RecordData }>(
                `${endpoint(entity, parent)}${record ? `/${record.id}` : ""}`,
                { method: record ? "PUT" : "POST", body: JSON.stringify(body) },
            );
        },
        onSuccess: async (response) => {
            reset(values);
            onDirty?.(false);
            guard.clear();
            await cache.invalidateQueries();
            if (entity === "companies") await refresh();
            toast.success(record ? "Changes saved" : "Record created");
            onDone(true, response?.data);
        },
        onError: async (error) => {
            if (isPendingAuthorization(error)) {
                reset(values);
                onDirty?.(false);
                guard.clear();
                await cache.invalidateQueries();
                onDone(true);
                return;
            }
            if (error instanceof ApiError)
                Object.entries(error.errors).forEach(([key, messages]) =>
                    setError(key, { message: messages.join(" ") }),
                );
        },
    });

    useRecordShortcuts({
        scope: shortcutScope,
        enabled: !mutation.isPending && !waiting,
        canSave: record
            ? definition.capabilities.update
            : definition.capabilities.create,
        onSave: () => {
            void handleSubmit((data) => mutation.mutate(data))();
        },
    });

    // Enter key navigation to move focus to the next field
    const handleEnterNav = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter") return;
        const target = e.target as HTMLElement;
        if (!target) return;
        if (target.tagName === "TEXTAREA" && !e.ctrlKey) return;
        if (target.closest("[data-combobox-open='true']")) return;
        if (
            target.tagName === "BUTTON" &&
            (target.getAttribute("type") === "submit" ||
                target.classList.contains("btn-primary"))
        )
            return;

        const container = target.closest("form.record-form");
        if (!container) return;

        const selector =
            'input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), button.select-button:not([disabled]), button[role="switch"]:not([disabled])';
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
    /** Keeps the linked people without gaps, so removing one moves the next up. */
    function changeLinkedPeople(changed: Record<string, unknown>) {
        const keys = linkedPersonKeys.filter((key) => key in definition.fields);
        const ids = keys
            .map((key) => (key in changed ? changed[key] : values[key]))
            .filter(Boolean);
        keys.forEach((key, index) =>
            setValue(key, ids[index] ?? null, { shouldDirty: true }),
        );
    }
    function changeReference(key: string, value: unknown) {
        if (
            isAccount &&
            (linkedPersonKeys as readonly string[]).includes(key)
        ) {
            changeLinkedPeople({ [key]: value });
            return;
        }
        setValue(key, value, { shouldDirty: true });
        if (isCashEntry && key === "cash_account_id")
            setValue("to_cash_account_id", null, { shouldDirty: true });
        if (key === "company_id" && "company_address_id" in values)
            setValue("company_address_id", null, { shouldDirty: true });
        if (key === "country_id") {
            setValue("city_id", null, { shouldDirty: true });
            if ((isAccount || isCheque) && "bank_id" in values)
                setValue("bank_id", null, { shouldDirty: true });
            if ("bank_branch_id" in values)
                setValue("bank_branch_id", null, { shouldDirty: true });
        }
        if (key === "city_id" || key === "bank_id")
            if ("bank_branch_id" in values)
                setValue("bank_branch_id", null, { shouldDirty: true });
        if (isCheque && (key === "country_id" || key === "bank_id"))
            setValue("person_bank_account_id", null, { shouldDirty: true });
        if (isCheque && key === "party_person_id")
            setValue("person_classification_id", null, { shouldDirty: true });
        if (isCheque && key === "person_bank_account_id" && value)
            void fillFromChequeAccount(value);
    }
    /** Copies the chosen cheque account's title, number and branch; all stay editable. */
    async function fillFromChequeAccount(accountId: unknown) {
        const page = await managementApi<{ data: RecordData[] }>(
            `/api/v1/bank-accounts?context=lookup&include_inactive=1&id=${Number(accountId)}`,
        ).catch(() => null);
        const account = page?.data[0];
        if (!account) return;
        setValue("account_title", account.account_title ?? "", {
            shouldDirty: true,
        });
        setValue("account_number", account.account_number ?? "", {
            shouldDirty: true,
        });
        if (account.bank_branch_id && !values.bank_branch_id)
            setValue("bank_branch_id", account.bank_branch_id, {
                shouldDirty: true,
            });
        if (!isIssuedCheque && account.person_id && !values.party_person_id)
            setValue("party_person_id", account.person_id, {
                shouldDirty: true,
            });
    }
    return (
        <>
            <form
                id={formId}
                ref={shortcutScope}
                onSubmit={handleSubmit((data) => mutation.mutate(data))}
                className="record-form"
                onKeyDown={handleEnterNav}
            >
                {record && pendingBanner && (
                    <PendingChangeBanner entity={entity} recordId={record.id} />
                )}
                <div className="form-grid">
                    {fieldGroups.map((group, index) => (
                        <section
                            className={`form-field-section${isToggleOnlyGroup(group.fields) ? " toggle-only-section" : ""}${group.box ? " account-detail-box" : ""}`}
                            key={group.title ?? index}
                        >
                            {group.title && <h3>{group.title}</h3>}
                            {group.box === "account" &&
                                mainPerson &&
                                !isFirmAccount && (
                                    <div className="account-detail-tools">
                                        <button
                                            type="button"
                                            className="text-button"
                                            onClick={copyFromPersonInfo}
                                        >
                                            Copy from Person Info
                                        </button>
                                    </div>
                                )}
                            {group.box === "account" && canAddToPersonInfo && (
                                <div className="account-detail-tools">
                                    <button
                                        type="button"
                                        className="text-button"
                                        onClick={() => setPersonQuick(true)}
                                    >
                                        <Plus size={12} /> Add to Person Info
                                    </button>
                                </div>
                            )}
                            {group.box === "account" && (
                                <PersonInfoDifferenceNote
                                    account={values}
                                    people={linkedPeople}
                                />
                            )}
                            <div className="form-grid">
                                {group.fields.map(([key, field]) => {
                                    const type = field.type ?? "text";
                                    const disabled =
                                        (!!record && !!field.immutable) ||
                                        !!field.readonly;
                                    if (
                                        (isAccount &&
                                            isAccountFieldWaiting(key)) ||
                                        (field.depends &&
                                            field.depends in
                                                definition.fields &&
                                            !values[field.depends]) ||
                                        (isAccount &&
                                            field.entity === "banks" &&
                                            !values.country_id) ||
                                        (isCheque &&
                                            key === "person_bank_account_id" &&
                                            !values.bank_id) ||
                                        (isAccount &&
                                            field.entity === "branches" &&
                                            !values.bank_id) ||
                                        (entity === "people" &&
                                            key === "joining_date" &&
                                            !values.is_employee) ||
                                        (isAccount &&
                                            key.endsWith("_with_balance") &&
                                            !values[
                                                key.replace("_with_balance", "")
                                            ])
                                    )
                                        return null;
                                    const inputId = `field-${entity}-${key}`;
                                    const filters: Record<string, unknown> = {};
                                    if (
                                        field.entity === "cities" ||
                                        ((isAccount || isCheque) &&
                                            field.entity === "banks")
                                    )
                                        filters.country_id = values.country_id;
                                    if (
                                        isCheque &&
                                        key === "person_bank_account_id"
                                    ) {
                                        filters.bank_id = values.bank_id;
                                        if (isIssuedCheque)
                                            filters.is_our_account = 1;
                                        else filters.is_cheque = 1;
                                    }
                                    if (
                                        isCheque &&
                                        key === "deposit_account_id"
                                    )
                                        filters.is_our_account = 1;
                                    if (key === "to_cash_account_id")
                                        filters.company_id =
                                            fromCash?.company_id;
                                    if (field.entity === "company-addresses")
                                        filters.company_id = values.company_id;
                                    if (field.entity === "branches") {
                                        filters.bank_id =
                                            entity === "officers"
                                                ? parent?.id
                                                : values.bank_id;
                                        filters.city_id = values.city_id;
                                    }
                                    return (
                                        <fieldset
                                            key={key}
                                            disabled={!!field.readonly}
                                            title={
                                                field.readonly
                                                    ? "Read-only for you"
                                                    : undefined
                                            }
                                            className={`field ${["textarea", "list"].includes(type) ? "span-two" : ""}${isAccount && (key.endsWith("_signatory_name") || key === "signing_rule") ? " starts-row" : ""}`}
                                        >
                                            {!isToggleOnlyGroup(
                                                group.fields,
                                            ) && (
                                                <label htmlFor={inputId}>
                                                    {titleCaseLabel(
                                                        field.label,
                                                    )}
                                                    {field.required && (
                                                        <span
                                                            aria-hidden="true"
                                                            className="required"
                                                        >
                                                            {" "}
                                                            *
                                                        </span>
                                                    )}
                                                </label>
                                            )}
                                            {isAccount &&
                                                (key === "address" ||
                                                    key ===
                                                        "mobile_number") && (
                                                    <SavedValuePicker
                                                        personId={
                                                            accountPersonId
                                                        }
                                                        kind={
                                                            key === "address"
                                                                ? "address"
                                                                : "mobile"
                                                        }
                                                        accountId={record?.id}
                                                        value={values[key]}
                                                        onPick={(picked) =>
                                                            setValue(
                                                                key,
                                                                picked,
                                                                {
                                                                    shouldDirty: true,
                                                                    shouldValidate: true,
                                                                },
                                                            )
                                                        }
                                                    />
                                                )}
                                            {isCheque && type === "combobox" ? (
                                                <Controller
                                                    control={control}
                                                    name={key}
                                                    render={({ field: f }) => (
                                                        <SegmentedChoice
                                                            id={inputId}
                                                            label={titleCaseLabel(
                                                                field.label,
                                                            )}
                                                            options={
                                                                field.options ??
                                                                []
                                                            }
                                                            value={f.value}
                                                            allowEmpty={
                                                                !field.required
                                                            }
                                                            disabled={
                                                                !!field.readonly ||
                                                                (key ===
                                                                    "clearing_type" &&
                                                                    isCheque &&
                                                                    !isIssuedCheque)
                                                            }
                                                            onChange={(v) => {
                                                                setValue(
                                                                    key,
                                                                    v ?? "",
                                                                    {
                                                                        shouldDirty: true,
                                                                    },
                                                                );
                                                                if (
                                                                    key ===
                                                                    "direction"
                                                                )
                                                                    setValue(
                                                                        "person_bank_account_id",
                                                                        null,
                                                                        {
                                                                            shouldDirty: true,
                                                                        },
                                                                    );
                                                            }}
                                                        />
                                                    )}
                                                />
                                            ) : isCheque &&
                                              key ===
                                                  "person_classification_id" ? (
                                                <Controller
                                                    control={control}
                                                    name={key}
                                                    render={({ field: f }) => (
                                                        <ChequeKhataSelect
                                                            id={inputId}
                                                            partyId={
                                                                values.party_person_id
                                                            }
                                                            value={f.value}
                                                            disabled={
                                                                !!field.readonly
                                                            }
                                                            onChange={(v) =>
                                                                setValue(
                                                                    key,
                                                                    v,
                                                                    {
                                                                        shouldDirty: true,
                                                                    },
                                                                )
                                                            }
                                                        />
                                                    )}
                                                />
                                            ) : type === "reference" ? (
                                                <>
                                                    <Controller
                                                        control={control}
                                                        name={key}
                                                        render={({
                                                            field: f,
                                                        }) => (
                                                            <ReferenceSelect
                                                                id={inputId}
                                                                label={titleCaseLabel(
                                                                    field.label,
                                                                )}
                                                                entity={
                                                                    field.entity!
                                                                }
                                                                exclude={
                                                                    isAccount &&
                                                                    field.entity ===
                                                                        "people"
                                                                        ? accountPeopleIds.filter(
                                                                              (
                                                                                  id,
                                                                              ) =>
                                                                                  id !==
                                                                                  Number(
                                                                                      f.value,
                                                                                  ),
                                                                          )
                                                                        : key ===
                                                                            "to_cash_account_id"
                                                                          ? [
                                                                                Number(
                                                                                    values.cash_account_id,
                                                                                ),
                                                                            ]
                                                                          : undefined
                                                                }
                                                                value={f.value}
                                                                filters={
                                                                    filters
                                                                }
                                                                disabled={
                                                                    !!field.depends &&
                                                                    !values[
                                                                        field
                                                                            .depends
                                                                    ]
                                                                }
                                                                onChange={(v) =>
                                                                    changeReference(
                                                                        key,
                                                                        v,
                                                                    )
                                                                }
                                                            />
                                                        )}
                                                    />
                                                    {isCheque &&
                                                        key ===
                                                            "deposit_account_id" && (
                                                            <ClearingHint
                                                                type={
                                                                    chequeClearing ??
                                                                    (isIssuedCheque
                                                                        ? null
                                                                        : ((values.clearing_type as
                                                                              | string
                                                                              | null) ??
                                                                          null))
                                                                }
                                                                deposited={
                                                                    !!chequeClearing
                                                                }
                                                            />
                                                        )}
                                                    {key === "person_id" &&
                                                        isAccount &&
                                                        !linksMorePeople && (
                                                            <small className="field-hint">
                                                                For more than
                                                                one person,
                                                                choose Joint or
                                                                Company / Firm
                                                                above.
                                                            </small>
                                                        )}
                                                    {key === "person_id" &&
                                                        allowCreatePerson &&
                                                        session.entities.people
                                                            .capabilities
                                                            .create && (
                                                            <button
                                                                type="button"
                                                                className="text-button"
                                                                onClick={() =>
                                                                    setPersonQuick(
                                                                        true,
                                                                    )
                                                                }
                                                            >
                                                                <Plus
                                                                    size={12}
                                                                />
                                                                Create person
                                                            </button>
                                                        )}
                                                </>
                                            ) : type === "boolean" ? (
                                                <Controller
                                                    name={key}
                                                    control={control}
                                                    render={({ field: f }) => (
                                                        <label className="switch-row">
                                                            <input
                                                                id={inputId}
                                                                type="checkbox"
                                                                checked={
                                                                    !!f.value
                                                                }
                                                                onChange={(e) =>
                                                                    f.onChange(
                                                                        e.target
                                                                            .checked,
                                                                    )
                                                                }
                                                            />
                                                            <span className="switch" />
                                                            <span>
                                                                {key ===
                                                                "status"
                                                                    ? f.value
                                                                        ? "Active"
                                                                        : "Inactive"
                                                                    : key ===
                                                                        "is_default"
                                                                      ? "Set as default"
                                                                      : titleCaseLabel(
                                                                            field.label,
                                                                        )}
                                                            </span>
                                                        </label>
                                                    )}
                                                />
                                            ) : type === "list" &&
                                              field.options?.length ? (
                                                <Controller
                                                    control={control}
                                                    name={key}
                                                    render={({ field: f }) => {
                                                        const picked =
                                                            (f.value ??
                                                                []) as string[];
                                                        return (
                                                            <div
                                                                className="tick-options"
                                                                id={inputId}
                                                            >
                                                                {field.options!.map(
                                                                    (
                                                                        option,
                                                                    ) => (
                                                                        <label
                                                                            key={
                                                                                option
                                                                            }
                                                                            className="tick-option"
                                                                        >
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={picked.includes(
                                                                                    option,
                                                                                )}
                                                                                onChange={(
                                                                                    e,
                                                                                ) =>
                                                                                    f.onChange(
                                                                                        e
                                                                                            .target
                                                                                            .checked
                                                                                            ? field.options!.filter(
                                                                                                  (
                                                                                                      o,
                                                                                                  ) =>
                                                                                                      o ===
                                                                                                          option ||
                                                                                                      picked.includes(
                                                                                                          o,
                                                                                                      ),
                                                                                              )
                                                                                            : picked.filter(
                                                                                                  (
                                                                                                      o,
                                                                                                  ) =>
                                                                                                      o !==
                                                                                                      option,
                                                                                              ),
                                                                                    )
                                                                                }
                                                                            />
                                                                            <span>
                                                                                {
                                                                                    option
                                                                                }
                                                                            </span>
                                                                        </label>
                                                                    ),
                                                                )}
                                                            </div>
                                                        );
                                                    }}
                                                />
                                            ) : type === "list" ? (
                                                <Controller
                                                    control={control}
                                                    name={key}
                                                    render={({ field: f }) => (
                                                        <RepeatableValues
                                                            label={titleCaseLabel(
                                                                field.label,
                                                            )}
                                                            values={
                                                                (f.value ??
                                                                    []) as string[]
                                                            }
                                                            onChange={
                                                                f.onChange
                                                            }
                                                        />
                                                    )}
                                                />
                                            ) : type === "textarea" ? (
                                                <textarea
                                                    id={inputId}
                                                    rows={3}
                                                    {...register(key)}
                                                    maxLength={field.max}
                                                />
                                            ) : isAccount &&
                                              key.startsWith(
                                                  "internet_banking_link_",
                                              ) ? (
                                                <>
                                                    <input
                                                        id={inputId}
                                                        type="url"
                                                        list={`options-${key}`}
                                                        placeholder={
                                                            bankLinks.length
                                                                ? "Pick from the bank's links or type one"
                                                                : undefined
                                                        }
                                                        maxLength={field.max}
                                                        {...register(key)}
                                                    />
                                                    <datalist
                                                        id={`options-${key}`}
                                                    >
                                                        {bankLinks.map(
                                                            (link) => (
                                                                <option
                                                                    key={link}
                                                                    value={link}
                                                                />
                                                            ),
                                                        )}
                                                    </datalist>
                                                </>
                                            ) : isAccount &&
                                              key === "account_ntn" ? (
                                                <>
                                                    <input
                                                        id={inputId}
                                                        list={`options-${key}`}
                                                        placeholder={
                                                            linkedNtns.size
                                                                ? "Pick a linked NTN or type one"
                                                                : undefined
                                                        }
                                                        maxLength={field.max}
                                                        {...register(key)}
                                                    />
                                                    <datalist
                                                        id={`options-${key}`}
                                                    >
                                                        {[...linkedNtns].map(
                                                            ([ntn, holder]) => (
                                                                <option
                                                                    key={ntn}
                                                                    value={ntn}
                                                                    label={`${ntn} · ${holder}`}
                                                                />
                                                            ),
                                                        )}
                                                    </datalist>
                                                    <small className="field-hint">
                                                        The NTN given to the
                                                        bank for this account.
                                                    </small>
                                                </>
                                            ) : type === "combobox" ? (
                                                <Controller
                                                    control={control}
                                                    name={key}
                                                    render={({ field: f }) => (
                                                        <OptionSelect
                                                            id={inputId}
                                                            label={titleCaseLabel(
                                                                field.label,
                                                            )}
                                                            placeholder="Select…"
                                                            searchPlaceholder="Search…"
                                                            options={choicesFor(
                                                                field.options,
                                                                f.value,
                                                            )}
                                                            value={choiceIndex(
                                                                field.options,
                                                                f.value,
                                                            )}
                                                            clearable={
                                                                !field.required
                                                            }
                                                            disabled={disabled}
                                                            onChange={(
                                                                index,
                                                            ) => {
                                                                const picked =
                                                                    index ===
                                                                    null
                                                                        ? ""
                                                                        : choicesFor(
                                                                              field.options,
                                                                              f.value,
                                                                          )[
                                                                              index
                                                                          ]
                                                                              .label;
                                                                setValue(
                                                                    key,
                                                                    picked,
                                                                    {
                                                                        shouldDirty: true,
                                                                        shouldValidate: true,
                                                                    },
                                                                );
                                                                if (
                                                                    key ===
                                                                        "held_as" &&
                                                                    picked !==
                                                                        JOINT_ACCOUNT &&
                                                                    picked !==
                                                                        FIRM_ACCOUNT
                                                                )
                                                                    changeLinkedPeople(
                                                                        {
                                                                            second_person_id:
                                                                                null,
                                                                            third_person_id:
                                                                                null,
                                                                        },
                                                                    );
                                                            }}
                                                        />
                                                    )}
                                                />
                                            ) : type === "date" ? (
                                                <Controller
                                                    name={key}
                                                    control={control}
                                                    render={({ field: f }) => (
                                                        <DateInput
                                                            id={inputId}
                                                            name={f.name}
                                                            value={
                                                                (f.value as
                                                                    | string
                                                                    | null) ??
                                                                ""
                                                            }
                                                            disabled={disabled}
                                                            required={
                                                                field.required
                                                            }
                                                            onChange={
                                                                f.onChange
                                                            }
                                                            onBlur={f.onBlur}
                                                        />
                                                    )}
                                                />
                                            ) : (
                                                <input
                                                    id={inputId}
                                                    type={
                                                        type === "money"
                                                            ? "text"
                                                            : [
                                                                    "number",
                                                                    "email",
                                                                    "url",
                                                                ].includes(type)
                                                              ? type
                                                              : "text"
                                                    }
                                                    inputMode={
                                                        type === "money"
                                                            ? "decimal"
                                                            : undefined
                                                    }
                                                    step={
                                                        type === "number"
                                                            ? 1
                                                            : undefined
                                                    }
                                                    min={field.min}
                                                    maxLength={
                                                        isCnicField(key)
                                                            ? 15
                                                            : field.max
                                                    }
                                                    disabled={disabled}
                                                    required={field.required}
                                                    {...(key ===
                                                    "display_sequence"
                                                        ? skipOnEnter
                                                        : {})}
                                                    {...inputProps(key)}
                                                />
                                            )}{" "}
                                            {errors[key] && (
                                                <span
                                                    className="field-error"
                                                    role="alert"
                                                >
                                                    {String(
                                                        errors[key]?.message,
                                                    )}
                                                </span>
                                            )}
                                        </fieldset>
                                    );
                                })}
                            </div>
                            {isCashEntry && (
                                <CashEntryNote
                                    values={values}
                                    saved={!!record}
                                />
                            )}
                            {group.box === "person" &&
                                (accountPeopleIds.length > 0 ||
                                    (isFirmAccount && !!values.company_id)) && (
                                    <PersonInfoRows
                                        ids={accountPeopleIds}
                                        people={linkedPeople}
                                        firmId={
                                            isFirmAccount
                                                ? Number(values.company_id) ||
                                                  null
                                                : null
                                        }
                                    />
                                )}
                        </section>
                    ))}
                </div>
                {mutation.error && <ErrorState error={mutation.error} />}
                {record &&
                    mutation.error instanceof ApiError &&
                    mutation.error.status === 409 && (
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={async () => {
                                if (
                                    !window.confirm(
                                        "Replace your unsaved fields with the latest saved record?",
                                    )
                                )
                                    return;
                                try {
                                    const latest = await managementApi<{
                                        data: RecordData;
                                    }>(
                                        `${endpoint(entity, parent)}/${record.id}`,
                                    );
                                    reset(
                                        Object.fromEntries(
                                            Object.entries(
                                                definition.fields,
                                            ).map(([key, field]) => [
                                                key,
                                                latest.data[key] ??
                                                    (field.type === "boolean"
                                                        ? false
                                                        : field.type === "list"
                                                          ? []
                                                          : field.type ===
                                                              "reference"
                                                            ? null
                                                            : ""),
                                            ]),
                                        ),
                                    );
                                    setEditVersion(latest.data.version);
                                    mutation.reset();
                                    toast.success(
                                        "Latest record loaded. Review before saving.",
                                    );
                                } catch (error) {
                                    toast.error((error as Error).message);
                                }
                            }}
                        >
                            <History className="mobile-action-icon" /> Reload
                            latest record
                        </button>
                    )}
                <div className="form-actions" hidden={hideActions}>
                    <span className="muted">
                        {isDirty
                            ? "You have unsaved changes"
                            : "All fields marked * are required"}
                    </span>
                    <div>
                        <button
                            type="button"
                            className="btn secondary"
                            onClick={() => onDone(false)}
                        >
                            <X className="mobile-action-icon" /> Cancel
                        </button>
                        <button
                            className="btn primary"
                            disabled={mutation.isPending || !!waiting}
                        >
                            {mutation.isPending ? (
                                <Spinner />
                            ) : (
                                <Check size={16} />
                            )}
                            Save {record ? "changes" : "record"}
                        </button>
                    </div>
                </div>
            </form>
            <Modal
                open={personQuick}
                onClose={() => setPersonQuick(false)}
                title="Create Person"
                wide
            >
                <RecordForm
                    entity="people"
                    defaults={personFromAccount}
                    onDone={(_saved, person) => {
                        setPersonQuick(false);
                        markStillDirty();
                        if (person && "person_id" in definition.fields)
                            changeReference("person_id", person.id);
                    }}
                />
            </Modal>
        </>
    );
}
