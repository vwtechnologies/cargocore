<?php

namespace Tests\Feature;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\BusinessType;
use App\Models\City;
use App\Models\Company;
use App\Models\Country;
use App\Models\Person;
use App\Models\Role;
use App\Models\User;
use Tests\ErpTestCase;

/**
 * Inactive records stay on the records that already use them, but are never offered in a dropdown
 * or accepted as a new choice in a create or update form.
 */
class InactiveOptionsTest extends ErpTestCase
{
    public function test_dropdown_lookups_leave_out_inactive_records(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $closedCountry = Country::factory()->create(['status' => false]);
        $city = City::factory()->create(['country_id' => $country->id]);
        $closedCity = City::factory()->create(['country_id' => $country->id, 'status' => false]);
        $bank = Bank::factory()->create(['country_id' => $country->id]);
        $closedBank = Bank::factory()->create(['country_id' => $country->id, 'status' => false]);
        $branch = BankBranch::factory()->create(['bank_id' => $bank->id, 'city_id' => $city->id]);
        $closedBranch = BankBranch::factory()->create(['bank_id' => $bank->id, 'city_id' => $city->id, 'status' => false]);
        $person = Person::factory()->create();
        $closedPerson = Person::factory()->create(['status' => false]);
        $type = BusinessType::factory()->create();
        $closedType = BusinessType::factory()->create(['status' => false]);

        foreach ([
            'countries' => [$country, $closedCountry], 'cities' => [$city, $closedCity], 'banks' => [$bank, $closedBank],
            'branches' => [$branch, $closedBranch], 'people' => [$person, $closedPerson], 'business-types' => [$type, $closedType],
        ] as $entity => [$active, $inactive]) {
            $ids = array_column($this->getJson("/api/v1/{$entity}?context=lookup&status=1&per_page=100")->assertOk()->json('data'), 'id');
            $this->assertContains($active->id, $ids, $entity);
            $this->assertNotContains($inactive->id, $ids, $entity);
            $this->getJson("/api/v1/{$entity}?context=lookup&status=1&id={$inactive->id}")->assertOk()->assertJsonCount(0, 'data');
        }
    }

    public function test_inactive_records_cannot_be_chosen_on_create_or_update_but_stay_on_older_records(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $closedCountry = Country::factory()->create(['status' => false]);
        $city = City::factory()->create(['country_id' => $country->id]);
        $closedCity = City::factory()->create(['country_id' => $country->id, 'status' => false]);

        $this->postJson('/api/v1/people', ['name' => 'New Person', 'city_id' => $closedCity->id])->assertUnprocessable()->assertJsonValidationErrors(['city_id' => 'Select an active record.']);
        $this->postJson('/api/v1/banks', ['name' => 'New Bank', 'country_id' => $closedCountry->id])->assertUnprocessable()->assertJsonValidationErrors('country_id');

        $person = $this->createRecord('people', ['name' => 'Older Person', 'city_id' => $city->id]);
        $city->update(['status' => false]);
        $this->putJson("/api/v1/people/{$person['id']}", ['name' => 'Older Person Renamed', 'city_id' => $city->id, 'version' => $person['version']])->assertOk()->assertJsonPath('data.city_id', $city->id);
        $this->putJson("/api/v1/people/{$person['id']}", ['name' => 'Older Person Renamed', 'city_id' => $closedCity->id, 'version' => $person['version'] + 1])->assertUnprocessable()->assertJsonValidationErrors('city_id');
    }

    public function test_saved_choices_are_still_found_by_id_after_they_become_inactive(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $otherCountry = Country::factory()->create();
        $closedCity = City::factory()->create(['country_id' => $country->id, 'status' => false]);
        $closedPerson = Person::factory()->create(['status' => false]);

        $this->getJson("/api/v1/cities?context=lookup&status=1&include_inactive=1&id={$closedCity->id}&country_id={$country->id}")->assertOk()
            ->assertJsonPath('data.0.id', $closedCity->id)->assertJsonPath('data.0.status', false);
        $this->getJson("/api/v1/people?context=lookup&status=1&include_inactive=1&ids={$closedPerson->id}")->assertOk()->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/cities?context=lookup&status=1&include_inactive=1&id={$closedCity->id}&country_id={$otherCountry->id}")->assertOk()->assertJsonCount(0, 'data');
        $ids = array_column($this->getJson('/api/v1/cities?context=lookup&status=1&include_inactive=1&per_page=100')->assertOk()->json('data'), 'id');
        $this->assertNotContains($closedCity->id, $ids);
    }

    public function test_users_keep_an_inactive_role_and_companies_they_already_have_but_cannot_be_given_new_ones(): void
    {
        $this->administrator();
        $role = Role::factory()->create(['name' => 'Old Clerk']);
        $closedRole = Role::factory()->create(['name' => 'Retired Clerk', 'status' => false]);
        $company = Company::factory()->create();
        $closedCompany = Company::factory()->create(['status' => false]);
        $user = User::factory()->create(['role_id' => $role->id, 'version' => 1]);
        $user->companies()->attach($company->id);
        $payload = ['name' => $user->name, 'username' => $user->username, 'role_id' => $role->id, 'company_ids' => [$company->id], 'status' => true];

        $this->putJson("/api/v1/users/{$user->id}", [...$payload, 'role_id' => $closedRole->id, 'version' => 1])->assertUnprocessable()->assertJsonValidationErrors(['role_id' => 'Select an active role.']);
        $this->putJson("/api/v1/users/{$user->id}", [...$payload, 'company_ids' => [$company->id, $closedCompany->id], 'version' => 1])->assertUnprocessable()->assertJsonValidationErrors('company_ids');

        $user->companies()->attach($closedCompany->id);
        $role->update(['status' => false]);
        $this->putJson("/api/v1/users/{$user->id}", [...$payload, 'name' => 'Renamed Clerk', 'version' => 1])->assertOk()->assertJsonPath('data.role_id', $role->id);
        $this->assertEqualsCanonicalizing([$company->id, $closedCompany->id], $user->fresh()->companies->modelKeys());
    }
}
