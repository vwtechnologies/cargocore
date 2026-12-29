import { FieldGate } from "../components/FieldGate";
import {
    DisplaySequenceField,
    sequencePayload,
    type SequenceInput,
} from "../components/DisplaySequence";
import { withoutLockedFields } from "../lib/fieldAccess";
import {
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
    type Ref,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../lib/toast";
import { ReferenceSelect } from "../components/ReferenceSelect";
import { DateInput } from "../components/DateInput";
import { ErrorState, StatusIndicator } from "../components/ui";
import { User, Image, History } from "../components/icons";
import { api, managementApi } from "../lib/api";
import { useDirtyForm } from "../lib/dirty";
import { useSession } from "../lib/session";
import { ApiError, type RecordData } from "../lib/types";
import { Documents } from "./PersonSections";
import type { PersonActions } from "./PeoplePage";

const empty = {
    name: "",
    father_husband_name: "",
    mother_name: "",
    cnic: "",
    passport_number: "",
    date_of_birth: "",
    gender: "",
    city_id: null as unknown,
    ntn: "",
    strn: "",
    comments: "",
    status: true,
    is_employee: false,
    linked_person_ids: [] as number[],
    display_sequence: "" as SequenceInput,
};
type EmployeeResponse = {
    data: (RecordData & { types: { id: number; name: string }[] }) | null;
    eligible: boolean;
};
type EmployeeDraft = { types: number[]; original: number[]; version: number };
const genderOptions = ["Male", "Female"];
/** Shows legacy values such as "MALE" as the matching option ("Male"). */
function canonicalGender(value: string): string {
    return (
        genderOptions.find(
            (option) => option.toLowerCase() === value.toLowerCase(),
        ) ?? value
    );
}
function fields(person?: RecordData) {
    return Object.fromEntries(
        Object.entries(empty).map(([key, fallback]) => [
            key,
            key === "gender"
                ? canonicalGender(String(person?.[key] ?? ""))
                : key === "date_of_birth"
                  ? String(person?.[key] ?? "").slice(0, 10)
                  : key === "linked_person_ids"
                    ? (
                          (person?.linked_person_ids as number[] | undefined) ??
                          []
                      )
                          .map(Number)
                          .sort((a, b) => a - b)
                    : (person?.[key] ?? fallback),
        ]),
    );
}
export function PersonBasic({
    person,
    editing,
    creating,
    actions,
    onEditingChange,
    onSaved,
}: {
    person?: RecordData;
    editing: boolean;
    creating: boolean;
    actions: Ref<PersonActions>;
    onEditingChange: (value: boolean) => void;
    onSaved: (record: RecordData) => void;
}) {
    const { session } = useSession();
    const cache = useQueryClient();
    const [form, setForm] = useState(() => fields(person));
    const [snapshot, setSnapshot] = useState(person);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [conflict, setConflict] = useState(false);
    const [employeeDraft, setEmployeeDraft] = useState<EmployeeDraft | null>(
        null,
    );
    const canViewEmployee = session.permissions.includes(
        "employee-details.view",
    );
    const employee = useQuery({
        queryKey: ["employee", person?.id],
        queryFn: () =>
            managementApi<EmployeeResponse>(
                `/api/v1/people/${person!.id}/employee`,
            ),
        enabled: !!person && canViewEmployee,
    });
    const employeeProfile = employee.data?.data;
    const employeeTypes =
        employeeDraft?.types ??
        employeeProfile?.types.map((type) => type.id) ??
        [];
    const canManageEmployee =
        canViewEmployee &&
        session.permissions.includes(
            `employee-details.${employeeProfile ? "update" : "create"}`,
        ) &&
        (!person || (employee.isSuccess && !employee.isFetching));
    const employeeDirty =
        !!employeeDraft &&
        JSON.stringify([...employeeDraft.types].sort((a, b) => a - b)) !==
            JSON.stringify([...employeeDraft.original].sort((a, b) => a - b));
    const formRef = useRef<HTMLFormElement>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (creating) nameRef.current?.focus();
    }, [creating]);
    const previousEditing = useRef(false);
    useEffect(() => {
        if (!editing || !previousEditing.current) {
            setForm(fields(person));
            setSnapshot(person);
            setErrors({});
            setConflict(false);
            setEmployeeDraft(null);
        }
        previousEditing.current = editing;
    }, [editing, person]);
    const dirty =
        editing &&
        (JSON.stringify(form) !== JSON.stringify(fields(snapshot)) ||
            (!!form.is_employee && employeeDirty));
    useDirtyForm(dirty);
    const save = useMutation({
        mutationFn: async () => {
            if (!formRef.current?.reportValidity())
                throw new Error("Complete the required personal details.");
            const { is_employee, ...personal } = form;
            return api<{ data: RecordData }>(
                `/api/v1/people${creating ? "" : `/${person!.id}`}`,
                {
                    method: creating ? "POST" : "PUT",
                    body: JSON.stringify(
                        withoutLockedFields(session.fields, "people", {
                            ...personal,
                            ...(canViewEmployee
                                ? { is_employee: !!is_employee }
                                : {}),
                            ...(is_employee && employeeDirty && employeeDraft
                                ? {
                                      employee: {
                                          type_ids: employeeDraft.types,
                                          version: employeeDraft.version,
                                      },
                                  }
                                : {}),
                            name: String(form.name).trim(),
                            cnic: form.cnic || null,
                            passport_number:
                                String(form.passport_number).trim() || null,
                            date_of_birth: form.date_of_birth || null,
                            gender: form.gender || null,
                            city_id: form.city_id || null,
                            linked_person_ids: form.linked_person_ids,
                            display_sequence: sequencePayload(
                                form.display_sequence as SequenceInput,
                            ),
                            ...(form.city_id ? { place: null } : {}),
                            ...(creating ? {} : { version: snapshot!.version }),
                        }),
                    ),
                },
            );
        },
        onSuccess: (response) => {
            cache.invalidateQueries({
                queryKey: ["employee", response.data.id],
            });
            setEmployeeDraft(null);
            onSaved(response.data);
            toast.success(
                creating ? "Person created" : "Personal details saved",
            );
        },
        onError: (error) => {
            if (error instanceof ApiError) {
                setErrors(error.errors);
                setConflict(error.status === 409);
            }
            toast.error(error.message);
        },
    });
    const reload = useMutation({
        mutationFn: async () => {
            const [response, details] = await Promise.all([
                managementApi<{ data: RecordData }>(
                    `/api/v1/people/${person!.id}`,
                ),
                canViewEmployee
                    ? managementApi<EmployeeResponse>(
                          `/api/v1/people/${person!.id}/employee`,
                      )
                    : Promise.resolve(null),
            ]);
            if (details) cache.setQueryData(["employee", person!.id], details);
            return response;
        },
        onSuccess: (response) => {
            cache.setQueryData(
                ["person-workspace", String(person!.id)],
                response,
            );
            setSnapshot(response.data);
            setForm(fields(response.data));
            setErrors({});
            setConflict(false);
            setEmployeeDraft(null);
        },
        onError: (error) => toast.error(error.message),
    });
    useImperativeHandle(actions, () => ({
        save: () => {
            if (editing && !save.isPending) save.mutate();
        },
        cancel: () => {
            setForm(fields(snapshot));
            onEditingChange(false);
            setErrors({});
            setConflict(false);
            setEmployeeDraft(null);
        },
    }));
    const canEdit =
        editing &&
        (creating
            ? session.entities.people.capabilities.create
            : session.entities.people.capabilities.update);
    const linkedPeople =
        (snapshot?.linked_people as
            { id: number; name: string; status: boolean }[] | undefined) ?? [];
    const linkedNames = Object.fromEntries(
        linkedPeople.map((linked) => [linked.id, linked.name]),
    );
    function update(key: string, value: unknown) {
        setForm((current) => ({ ...current, [key]: value }));
    }
    const inputs = [
        ["name", "Full Name"],
        ["father_husband_name", "Father / Husband Name"],
        ["mother_name", "Mother Name"],
        ["cnic", "CNIC"],
        ["passport_number", "Passport Number"],
        ["date_of_birth", "Date Of Birth"],
        ["gender", "Gender"],
        ["city_id", "Place"],
        ["ntn", "NTN"],
        ["strn", "STRN"],
    ];
    return (
        <>
            <section className="company-card person-basic-card">
                <div className="person-section-heading">
                    <User size={17} />
                    <h3>Personal Details</h3>
                </div>
                <div className="person-basic-layout">
                    <form
                        ref={formRef}
                        className="person-basic-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (canEdit) save.mutate();
                        }}
                    >
                        <fieldset
                            disabled={save.isPending || reload.isPending}
                            className="inline-cell-fields"
                        >
                            <div className="person-fields-grid">
                                {inputs.map(([key, label]) => (
                                    <FieldGate
                                        key={key}
                                        entity="people"
                                        field={key}
                                    >
                                        <div
                                            className="company-field"
                                            key={key}
                                        >
                                            <label htmlFor={`person-${key}`}>
                                                {label}
                                                {key === "name" && (
                                                    <span className="required-star">
                                                        {" "}
                                                        *
                                                    </span>
                                                )}
                                            </label>
                                            {key === "gender" ? (
                                                <select
                                                    id={`person-${key}`}
                                                    value={String(form[key])}
                                                    disabled={!canEdit}
                                                    onChange={(event) =>
                                                        update(
                                                            key,
                                                            event.target.value,
                                                        )
                                                    }
                                                >
                                                    <option value="">
                                                        Select gender
                                                    </option>
                                                    {[
                                                        ...genderOptions,
                                                        ...(![
                                                            "",
                                                            ...genderOptions,
                                                        ].includes(
                                                            String(form.gender),
                                                        )
                                                            ? [
                                                                  String(
                                                                      form.gender,
                                                                  ),
                                                              ]
                                                            : []),
                                                    ].map((value) => (
                                                        <option
                                                            key={value}
                                                            value={value}
                                                        >
                                                            {value}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : key === "city_id" ? (
                                                !canEdit ? (
                                                    <div className="person-readonly-value">
                                                        {String(
                                                            snapshot?.city_id
                                                                ? (snapshot.city_name ??
                                                                      "Unavailable")
                                                                : (snapshot?.place ??
                                                                      "—"),
                                                        )}
                                                    </div>
                                                ) : (
                                                    <ReferenceSelect
                                                        entity="cities"
                                                        label="Place"
                                                        id={`person-${key}`}
                                                        value={form.city_id}
                                                        onChange={(value) =>
                                                            update(key, value)
                                                        }
                                                        showCode={false}
                                                    />
                                                )
                                            ) : key === "date_of_birth" ? (
                                                <DateInput
                                                    id={`person-${key}`}
                                                    aria-label={label}
                                                    readOnly={!canEdit}
                                                    value={String(form[key])}
                                                    max={new Date().toLocaleDateString(
                                                        "en-CA",
                                                    )}
                                                    aria-describedby={
                                                        errors[key]
                                                            ? `person-error-${key}`
                                                            : undefined
                                                    }
                                                    onChange={(value) =>
                                                        update(key, value)
                                                    }
                                                />
                                            ) : (
                                                <input
                                                    id={`person-${key}`}
                                                    aria-label={label}
                                                    ref={
                                                        key === "name"
                                                            ? nameRef
                                                            : undefined
                                                    }
                                                    type="text"
                                                    readOnly={!canEdit}
                                                    value={String(form[key])}
                                                    required={key === "name"}
                                                    maxLength={
                                                        key === "cnic"
                                                            ? 15
                                                            : key === "ntn" ||
                                                                key ===
                                                                    "strn" ||
                                                                key ===
                                                                    "passport_number"
                                                              ? 50
                                                              : 255
                                                    }
                                                    inputMode={
                                                        key === "cnic"
                                                            ? "numeric"
                                                            : undefined
                                                    }
                                                    aria-invalid={!!errors[key]}
                                                    aria-describedby={
                                                        errors[key]
                                                            ? `person-error-${key}`
                                                            : undefined
                                                    }
                                                    onChange={(event) =>
                                                        update(
                                                            key,
                                                            event.target.value,
                                                        )
                                                    }
                                                />
                                            )}
                                            {errors[key] && (
                                                <span
                                                    className="field-error"
                                                    role="alert"
                                                    id={`person-error-${key}`}
                                                >
                                                    {errors[key].join(" ")}
                                                </span>
                                            )}
                                        </div>
                                    </FieldGate>
                                ))}
                                <div className="company-field person-linked-parties">
                                    <label htmlFor="person-linked-parties">
                                        Linked Parties
                                    </label>
                                    {canEdit ? (
                                        <ReferenceSelect
                                            id="person-linked-parties"
                                            label="Linked Parties"
                                            entity="people"
                                            multiple
                                            showCode={false}
                                            clearUnavailable={false}
                                            exclude={
                                                person
                                                    ? [Number(person.id)]
                                                    : []
                                            }
                                            knownNames={linkedNames}
                                            value={form.linked_person_ids}
                                            onChange={(value) =>
                                                update(
                                                    "linked_person_ids",
                                                    (value as number[])
                                                        .map(Number)
                                                        .sort((a, b) => a - b),
                                                )
                                            }
                                        />
                                    ) : (
                                        <div className="person-readonly-value">
                                            {linkedPeople.length
                                                ? linkedPeople.map((linked) => (
                                                      <span
                                                          key={linked.id}
                                                          className={`value-chip${linked.status ? "" : " inactive"}`}
                                                          title={
                                                              linked.status
                                                                  ? undefined
                                                                  : "Inactive person"
                                                          }
                                                      >
                                                          {linked.name}
                                                      </span>
                                                  ))
                                                : "—"}
                                        </div>
                                    )}
                                    <small className="field-hint">
                                        Existing parties this person is linked
                                        to. They show after the name, such as
                                        Nasir (Bilal, Ijaz).
                                    </small>
                                    {(errors.linked_person_ids ||
                                        errors["linked_person_ids.0"]) && (
                                        <span
                                            className="field-error"
                                            role="alert"
                                        >
                                            {[
                                                ...(errors.linked_person_ids ??
                                                    []),
                                                ...Object.entries(errors)
                                                    .filter(([key]) =>
                                                        key.startsWith(
                                                            "linked_person_ids.",
                                                        ),
                                                    )
                                                    .flatMap(
                                                        ([, messages]) =>
                                                            messages,
                                                    ),
                                            ].join(" ")}
                                        </span>
                                    )}
                                </div>
                                <FieldGate entity="people" field="comments">
                                    <div className="company-field person-comments">
                                        <label htmlFor="person-comments">
                                            Comments / Notes
                                        </label>
                                        <textarea
                                            id="person-comments"
                                            rows={4}
                                            maxLength={10000}
                                            value={String(form.comments)}
                                            readOnly={!canEdit}
                                            onChange={(event) =>
                                                update(
                                                    "comments",
                                                    event.target.value,
                                                )
                                            }
                                        />
                                    </div>
                                </FieldGate>
                                <DisplaySequenceField
                                    entity="people"
                                    id="person-display_sequence"
                                    value={
                                        form.display_sequence as SequenceInput
                                    }
                                    onChange={(next) =>
                                        update("display_sequence", next)
                                    }
                                    readOnly={!canEdit}
                                    errors={errors.display_sequence}
                                />
                                <FieldGate entity="people" field="status">
                                    <div className="company-toggle-row">
                                        <span className="company-toggle-label">
                                            Status
                                        </span>
                                        <div className="company-toggle-switch">
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-label="Person status"
                                                aria-checked={!!form.status}
                                                disabled={!canEdit}
                                                className={`switch-track ${form.status ? "active" : ""}`}
                                                onClick={() =>
                                                    update(
                                                        "status",
                                                        !form.status,
                                                    )
                                                }
                                            >
                                                <span className="switch-knob" />
                                            </button>
                                            <StatusIndicator
                                                active={!!form.status}
                                            />
                                            <span>
                                                {form.status
                                                    ? "Active"
                                                    : "Inactive"}
                                            </span>
                                        </div>
                                    </div>
                                </FieldGate>
                                {canViewEmployee && (
                                    <>
                                        <FieldGate
                                            entity="people"
                                            field="is_employee"
                                        >
                                            <div className="company-field person-employee-selection">
                                                <label htmlFor="person-is-employee">
                                                    Employee
                                                </label>
                                                <label className="person-employee-checkbox">
                                                    <input
                                                        id="person-is-employee"
                                                        type="checkbox"
                                                        aria-label="Employee"
                                                        checked={
                                                            !!form.is_employee
                                                        }
                                                        disabled={
                                                            !canEdit ||
                                                            !canManageEmployee
                                                        }
                                                        onChange={(event) =>
                                                            update(
                                                                "is_employee",
                                                                event.target
                                                                    .checked,
                                                            )
                                                        }
                                                    />
                                                    This Person Is An Employee
                                                </label>
                                            </div>
                                        </FieldGate>
                                        {!!form.is_employee && (
                                            <div className="company-field person-employee-types">
                                                <label htmlFor="person-employee-types">
                                                    Employee Types
                                                </label>
                                                {canEdit ? (
                                                    <ReferenceSelect
                                                        id="person-employee-types"
                                                        label="Employee Types"
                                                        entity="employee-types"
                                                        multiple
                                                        showCode={false}
                                                        disabled={
                                                            !canManageEmployee ||
                                                            !form.status
                                                        }
                                                        value={employeeTypes}
                                                        onChange={(value) =>
                                                            setEmployeeDraft(
                                                                (current) => ({
                                                                    types: value as number[],
                                                                    original:
                                                                        current?.original ??
                                                                        employeeProfile?.types.map(
                                                                            (
                                                                                type,
                                                                            ) =>
                                                                                type.id,
                                                                        ) ??
                                                                        [],
                                                                    version:
                                                                        current?.version ??
                                                                        employeeProfile?.version ??
                                                                        0,
                                                                }),
                                                            )
                                                        }
                                                    />
                                                ) : (
                                                    <div className="person-readonly-value">
                                                        {employee.isPending
                                                            ? "Loading…"
                                                            : employeeProfile
                                                                    ?.types
                                                                    .length
                                                              ? employeeProfile.types.map(
                                                                    (type) => (
                                                                        <span
                                                                            key={
                                                                                type.id
                                                                            }
                                                                            className="value-chip"
                                                                        >
                                                                            {
                                                                                type.name
                                                                            }
                                                                        </span>
                                                                    ),
                                                                )
                                                              : "—"}
                                                    </div>
                                                )}
                                                {errors[
                                                    "employee.type_ids"
                                                ] && (
                                                    <span
                                                        className="field-error"
                                                        role="alert"
                                                    >
                                                        {errors[
                                                            "employee.type_ids"
                                                        ].join(" ")}
                                                    </span>
                                                )}
                                                {Object.entries(errors)
                                                    .filter(([key]) =>
                                                        key.startsWith(
                                                            "employee.type_ids.",
                                                        ),
                                                    )
                                                    .map(([key, messages]) => (
                                                        <span
                                                            key={key}
                                                            className="field-error"
                                                            role="alert"
                                                        >
                                                            {messages.join(" ")}
                                                        </span>
                                                    ))}
                                            </div>
                                        )}
                                        {!form.is_employee &&
                                            employeeProfile && (
                                                <p className="section-note person-comments">
                                                    Previous employee details
                                                    are retained.
                                                </p>
                                            )}
                                        {employee.error && (
                                            <ErrorState
                                                error={employee.error}
                                            />
                                        )}
                                    </>
                                )}
                            </div>
                        </fieldset>
                        {conflict && (
                            <div className="notice" role="alert">
                                This person changed after editing began. Your
                                draft is kept.
                                <button
                                    type="button"
                                    className="btn small"
                                    disabled={reload.isPending}
                                    onClick={() => reload.mutate()}
                                >
                                    <History size={14} />
                                    Reload and review
                                </button>
                            </div>
                        )}
                        {save.error && !Object.keys(errors).length && (
                            <ErrorState error={save.error} />
                        )}
                    </form>
                    <aside className="person-images">
                        {person ? (
                            <Documents person={person.id} imagesOnly />
                        ) : (
                            <>
                                <div className="person-upload-placeholder">
                                    <Image size={30} />
                                    <strong>Profile picture</strong>
                                </div>
                                <div className="person-upload-placeholder signature">
                                    <Image size={25} />
                                    <strong>Signature</strong>
                                </div>
                                <small>Save the person to upload images.</small>
                            </>
                        )}
                    </aside>
                </div>
            </section>
            {person && session.permissions.includes("documents.view") && (
                <details className="person-identification">
                    <summary>Identification documents</summary>
                    <Documents person={person.id} />
                </details>
            )}
        </>
    );
}
