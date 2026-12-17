<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\BankOfficer;
use App\Models\Person;
use App\Models\PersonContact;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Validator;

/**
 * Keeps bank officers and Personal Info in step.
 *
 * - Every officer is a person in Personal Info. A new name typed in the bank section creates that person, after
 *   warning when someone with the same name, number or email is already there.
 * - The officer's numbers and email live on one of the person's contacts as well. Saving the officer updates that
 *   contact, and saving the contact in Personal Info updates the officer.
 * - Each side follows the other form's permissions: changing a contact from the bank section needs the right to add
 *   or edit people and to edit those contact fields, and changing an officer from Personal Info needs the right to
 *   edit banks and those officer fields.
 */
final class BankOfficerPeople
{
    /** Officer fields and the person contact fields that hold the same values. */
    public const CONTACT_FIELDS = ['contact_number' => 'mobile', 'contact_number_2' => 'phone', 'contact_number_3' => 'other_number', 'email' => 'email'];

    /**
     * Takes the officer-only options out of a save's input, so they don't reach the officer record.
     *
     * @param  array<string, mixed>  $input
     * @return array{new_person_name: ?string, allow_duplicate_person: bool, contact_chosen: bool, person_contact_id: ?int}
     */
    public static function takeOptions(array &$input): array
    {
        $options = Validator::make($input, [
            'new_person_name' => ['nullable', 'string', 'max:255'],
            'allow_duplicate_person' => ['sometimes', 'boolean'],
            'person_contact_id' => ['nullable', 'integer'],
        ])->validate();
        $contactChosen = array_key_exists('person_contact_id', $input);
        unset($input['new_person_name'], $input['allow_duplicate_person'], $input['person_contact_id']);
        $name = preg_replace('/\s+/u', ' ', trim((string) ($options['new_person_name'] ?? '')));

        return [
            'new_person_name' => $name === '' ? null : $name,
            'allow_duplicate_person' => (bool) ($options['allow_duplicate_person'] ?? false),
            'contact_chosen' => $contactChosen,
            'person_contact_id' => isset($options['person_contact_id']) ? (int) $options['person_contact_id'] : null,
        ];
    }

    /**
     * Adds a typed officer name to Personal Info and returns the new person's id.
     *
     * Refuses with code `duplicate_person` and the matching people when someone with the same name, number or email
     * already exists, unless the user confirmed that this is a different person.
     *
     * @param  array<string, mixed>  $input  the officer row, for its numbers and email
     */
    public static function createPerson(User $user, string $name, bool $allowDuplicate, array $input): int
    {
        Access::authorize($user, 'people', 'create');
        if ($blocked = FieldAccess::blockingRequiredField($user, 'people')) {
            DomainRules::fail('person_id', 'You can\'t add people, because '.$blocked.' is hidden or read-only for you in Personal Info.');
        }
        if (! $allowDuplicate) {
            $matches = self::matches($user, $name, array_map(fn (string $field): mixed => $input[$field] ?? null, ['contact_number', 'contact_number_2', 'contact_number_3']), $input['email'] ?? null);
            if ($matches !== []) {
                $message = count($matches) === 1
                    ? $matches[0]['name'].' ('.$matches[0]['code'].') is already in Personal Info. Select them instead, or confirm this is a different person.'
                    : 'People with this name, number or email are already in Personal Info. Select one of them instead, or confirm this is a different person.';
                throw new HttpResponseException(response()->json([
                    'message' => $message,
                    'code' => 'duplicate_person',
                    'errors' => ['person_id' => [$message]],
                    'duplicates' => $matches,
                ], 422));
            }
        }
        $person = new Person(['name' => $name, 'status' => true]);
        $person->save();
        $person->code = 'PER-'.str_pad((string) $person->id, 6, '0', STR_PAD_LEFT);
        $person->save();
        Audit::record('create', 'people', $person->id, [], $person->toArray(), null, $person->name);

        return $person->id;
    }

    /**
     * People already in Personal Info with the same name (ignoring case and spacing), or with a contact that has
     * one of these numbers (ignoring spaces and dashes) or this email. The detail leaves out contact fields hidden
     * for the user.
     *
     * @param  list<mixed>  $numbers
     * @return list<array{id: int, code: ?string, name: string, status: bool, detail: ?string, matched_on: string}>
     */
    public static function matches(User $user, ?string $name, array $numbers, mixed $email): array
    {
        $name = mb_strtolower(preg_replace('/\s+/u', ' ', trim((string) $name)));
        $digits = array_values(array_unique(array_filter(
            array_map(fn (mixed $number): string => preg_replace('/\D+/', '', (string) $number), $numbers),
            fn (string $number): bool => strlen($number) >= 7,
        )));
        $email = is_string($email) && trim($email) !== '' ? mb_strtolower(trim($email)) : null;
        if ($name === '' && $digits === [] && $email === null) {
            return [];
        }
        $contactMatches = function (Builder $contact) use ($digits, $email): void {
            $contact->where(function (Builder $query) use ($digits, $email): void {
                foreach ($digits as $number) {
                    foreach (['mobile', 'phone', 'other_number'] as $column) {
                        $query->orWhereRaw("REGEXP_REPLACE(COALESCE($column, ''), '[^0-9]', '') = ?", [$number]);
                    }
                }
                if ($email !== null) {
                    $query->orWhereRaw('LOWER(email) = ?', [$email]);
                }
            });
        };

        return Person::query()
            ->where(function (Builder $query) use ($name, $digits, $email, $contactMatches): void {
                if ($name !== '') {
                    $query->whereRaw("LOWER(REGEXP_REPLACE(TRIM(name), '[[:space:]]+', ' ')) = ?", [$name]);
                }
                if ($digits !== [] || $email !== null) {
                    $query->orWhereHas('contacts', $contactMatches);
                }
            })
            ->with(['contacts' => fn ($query) => $query->where('status', true)->orderBy('id')])
            ->orderByDesc('status')->orderBy('name')->limit(5)->get()
            ->map(function (Person $person) use ($name, $user): array {
                $contact = $person->contacts->first();
                $contact = $contact ? self::visibleContact($user, $contact) : null;

                return [
                    'id' => $person->id,
                    'code' => $person->code,
                    'name' => $person->displayName(),
                    'status' => (bool) $person->status,
                    'detail' => $contact ? (implode(' · ', array_filter([$contact['mobile'] ?? null, $contact['phone'] ?? null, $contact['other_number'] ?? null, $contact['email'] ?? null])) ?: null) : null,
                    'matched_on' => mb_strtolower(preg_replace('/\s+/u', ' ', trim($person->name))) === $name ? 'name' : 'contact',
                ];
            })->values()->all();
    }

    /**
     * The contact's label, numbers and email that the user can see.
     *
     * @return array{id: int, label?: ?string, mobile?: ?string, phone?: ?string, other_number?: ?string, email?: ?string}
     */
    public static function visibleContact(User $user, PersonContact $contact): array
    {
        return FieldAccess::strip($user, 'contacts', [
            'id' => $contact->id,
            'label' => $contact->label,
            'mobile' => $contact->mobile,
            'phone' => $contact->phone,
            'other_number' => $contact->other_number,
            'email' => $contact->email,
        ]);
    }

    /**
     * Saves the officer's numbers and email to the person's contact and returns the contact to link.
     *
     * - A contact the user picked in the row is used when it belongs to the officer's person.
     * - Otherwise the officer keeps its linked contact, unless the officer now points to another person.
     * - With no linked contact, a new one named after the bank and branch is added, when there is anything to keep.
     * - With every number and the email cleared, the officer is unlinked and the contact is left as it is.
     * - Changing the contact needs People Edit, adding one needs People Add, and each changed contact field must be
     *   editable for the user.
     *
     * @param  array<string, mixed>  $data  the validated officer row
     * @param  array{contact_chosen: bool, person_contact_id: ?int}  $options
     */
    public static function syncContact(User $user, ?BankOfficer $record, array $data, array $options): ?int
    {
        $personId = (int) $data['person_id'];
        $values = [];
        foreach (self::CONTACT_FIELDS as $officerField => $contactField) {
            $value = trim((string) ($data[$officerField] ?? ''));
            $values[$contactField] = $value === '' ? null : $value;
        }
        $contactId = $options['contact_chosen']
            ? $options['person_contact_id']
            : ($record && (int) $record->person_id === $personId ? $record->person_contact_id : null);
        $contact = $contactId ? PersonContact::where('person_id', $personId)->lockForUpdate()->find($contactId) : null;
        if ($options['contact_chosen'] && $contactId && ! $contact) {
            DomainRules::fail('person_contact_id', 'Select one of this person\'s contacts.');
        }
        if (! array_filter($values)) {
            return null;
        }
        if ($contact) {
            $before = $contact->toArray();
            $contact->fill($values);
            if ($contact->isDirty()) {
                Access::authorize($user, 'people', 'update');
                self::checkFields($user, 'contacts', array_keys($contact->getDirty()), array_flip(self::CONTACT_FIELDS), 'in Personal Info');
                $contact->version++;
                $contact->save();
                Audit::record('update', 'contacts', $contact->id, $before, $contact->toArray(), null, $contact->label);
            }

            return $contact->id;
        }
        Access::authorize($user, 'people', 'create');
        self::checkFields($user, 'contacts', array_keys(array_filter($values, fn (mixed $value): bool => $value !== null)), array_flip(self::CONTACT_FIELDS), 'in Personal Info');
        $bank = Bank::find($data['bank_id']);
        $branch = empty($data['bank_branch_id']) ? null : BankBranch::find($data['bank_branch_id']);
        $contact = new PersonContact($values + [
            'person_id' => $personId,
            'label' => mb_substr(($bank?->name ?? 'Bank').' - '.($branch?->name ?? 'Bank-wide'), 0, 80),
            'status' => true,
        ]);
        $contact->save();
        Audit::record('create', 'contacts', $contact->id, [], $contact->toArray(), null, $contact->label);

        return $contact->id;
    }

    /**
     * Copies a person contact's numbers and email to the officer rows that use it. Changing an officer needs Banks
     * Edit, and each changed officer field must be editable for the user.
     */
    public static function syncOfficers(User $user, PersonContact $contact): void
    {
        foreach (BankOfficer::where('person_contact_id', $contact->id)->lockForUpdate()->get() as $officer) {
            $before = $officer->toArray();
            foreach (self::CONTACT_FIELDS as $officerField => $contactField) {
                $officer->setAttribute($officerField, $contact->getAttribute($contactField));
            }
            if ($officer->isDirty()) {
                Access::authorize($user, 'banks', 'update');
                self::checkFields($user, 'officers', array_keys($officer->getDirty()), self::CONTACT_FIELDS, 'for this person\'s bank officer role');
                $officer->version++;
                $officer->save();
                Audit::record('update', 'officers', $officer->id, $before, $officer->toArray(), null, $officer->designation);
            }
        }
    }

    /** Unlinks a deleted contact from its officer rows, and records it. The officers keep their numbers and email. */
    public static function unlinkContact(int $contactId): void
    {
        foreach (BankOfficer::where('person_contact_id', $contactId)->lockForUpdate()->get() as $officer) {
            $before = $officer->toArray();
            $officer->person_contact_id = null;
            $officer->version++;
            $officer->save();
            Audit::record('update', 'officers', $officer->id, $before, $officer->toArray(), null, $officer->designation);
        }
    }

    /**
     * Refuses a change to fields the user can only read or cannot see in the other form.
     *
     * @param  list<string>  $changed  the fields changed in that form
     * @param  array<string, string>  $errorKeys  each of those fields and the field of the form being saved that holds it
     */
    private static function checkFields(User $user, string $entity, array $changed, array $errorKeys, string $where): void
    {
        $fields = EntityRegistry::get($entity)['fields'];
        foreach ($changed as $field) {
            if (isset($errorKeys[$field]) && FieldAccess::access($user, $entity, $field) !== FieldAccess::EDIT) {
                DomainRules::fail($errorKeys[$field], 'You can\'t change '.$fields[$field]['label'].' '.$where.'.');
            }
        }
    }
}
