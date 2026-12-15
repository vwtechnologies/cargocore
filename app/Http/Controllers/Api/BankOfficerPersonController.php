<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Person;
use App\Models\PersonContact;
use App\Models\User;
use App\Modules\Shared\BankOfficerPeople;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Personal Info lookups for the officer rows in the bank section: who is already listed, and a person's contacts to
 * fill the row from. Both need the right to add or edit bank officers.
 */
class BankOfficerPersonController extends Controller
{
    /** People already in Personal Info with the typed name, number or email. */
    public function matches(Request $request): JsonResponse
    {
        $this->authorizeOfficers($request->user());
        $input = $request->validate([
            'name' => ['nullable', 'string', 'max:255'],
            'numbers' => ['sometimes', 'array', 'max:3'],
            'numbers.*' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'string', 'max:255'],
        ]);

        return response()->json(['data' => BankOfficerPeople::matches($input['name'] ?? null, $input['numbers'] ?? [], $input['email'] ?? null)]);
    }

    /** A person's active contacts, to fill an officer row with their numbers and email. */
    public function contacts(Request $request, Person $person): JsonResponse
    {
        $this->authorizeOfficers($request->user());

        return response()->json(['data' => $person->contacts()->where('status', true)->orderBy('id')->get()
            ->map(fn (PersonContact $contact): array => [
                'id' => $contact->id,
                'label' => $contact->label,
                'mobile' => $contact->mobile,
                'phone' => $contact->phone,
                'other_number' => $contact->other_number,
                'email' => $contact->email,
            ])->values()->all()]);
    }

    private function authorizeOfficers(User $user): void
    {
        abort_unless($user->permits('banks.create') || $user->permits('banks.update'), 403, 'You do not have permission for this action.');
    }
}
