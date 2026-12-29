<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Bank;
use App\Models\City;
use App\Models\Country;
use Tests\ErpTestCase;

class DuplicateCityAndBranchCodesTest extends ErpTestCase
{
    public function test_a_branch_code_is_blocked_when_another_branch_of_the_same_bank_uses_it(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $city = City::factory()->create(['country_id' => $country->id]);
        $bank = Bank::factory()->create(['country_id' => $country->id]);
        $otherBank = Bank::factory()->create(['country_id' => $country->id]);
        $branch = ['country_id' => $country->id, 'city_id' => $city->id];
        $this->createRecord('banks/'.$bank->id.'/branches', $branch + ['name' => 'Main', 'branch_code' => '0005']);

        $this->postJson('/api/v1/banks/'.$bank->id.'/branches', $branch + ['name' => 'Second', 'branch_code' => ' 0005 '])
            ->assertUnprocessable()->assertJsonValidationErrors(['branch_code' => 'Branch code 0005 is already used by Main of this bank.']);
        $this->createRecord('banks/'.$otherBank->id.'/branches', $branch + ['name' => 'Other Bank Main', 'branch_code' => '0005']);
        $second = $this->createRecord('banks/'.$bank->id.'/branches', $branch + ['name' => 'Second', 'branch_code' => '0006']);
        $this->createRecord('banks/'.$bank->id.'/branches', $branch + ['name' => 'No Code']);
        $this->createRecord('banks/'.$bank->id.'/branches', $branch + ['name' => 'Also No Code']);

        $this->putJson('/api/v1/banks/'.$bank->id.'/branches/'.$second['id'], $branch + ['name' => 'Second', 'branch_code' => '0005', 'version' => $second['version']])
            ->assertUnprocessable()->assertJsonValidationErrors('branch_code');
        $this->putJson('/api/v1/banks/'.$bank->id.'/branches/'.$second['id'], $branch + ['name' => 'Second Renamed', 'branch_code' => '0006', 'version' => $second['version']])
            ->assertOk();
    }

    public function test_a_city_name_or_short_name_is_blocked_when_another_city_of_the_same_country_uses_it(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $otherCountry = Country::factory()->create();
        $cities = 'countries/'.$country->id.'/cities';
        $this->createRecord($cities, ['name' => 'Karachi', 'short_name_1' => 'KHI', 'short_name_2' => 'KAR']);

        $this->postJson('/api/v1/'.$cities, ['name' => ' karachi '])
            ->assertUnprocessable()->assertJsonValidationErrors(['name' => 'A city named karachi already exists in this country.']);
        $this->postJson('/api/v1/'.$cities, ['name' => 'Kharian', 'short_name_1' => 'khi'])
            ->assertUnprocessable()->assertJsonValidationErrors(['short_name_1' => 'Short name khi is already used by Karachi in this country.']);
        $this->postJson('/api/v1/'.$cities, ['name' => 'Kharian', 'short_name_2' => 'KHI'])
            ->assertUnprocessable()->assertJsonValidationErrors('short_name_2');
        $this->postJson('/api/v1/'.$cities, ['name' => 'Kharian', 'short_name_1' => 'KAR'])
            ->assertUnprocessable()->assertJsonValidationErrors('short_name_1');
        $this->postJson('/api/v1/'.$cities, ['name' => 'Kharian', 'short_name_1' => 'KHN', 'short_name_2' => 'khn'])
            ->assertUnprocessable()->assertJsonValidationErrors(['short_name_2' => 'Short name 2 must be different from short name 1.']);

        $this->createRecord('countries/'.$otherCountry->id.'/cities', ['name' => 'Karachi', 'short_name_1' => 'KHI']);
        $lahore = $this->createRecord($cities, ['name' => 'Lahore', 'short_name_1' => 'LHE']);
        $this->createRecord($cities, ['name' => 'Multan']);
        $this->createRecord($cities, ['name' => 'Quetta']);

        $this->putJson('/api/v1/'.$cities.'/'.$lahore['id'], ['code' => $lahore['code'], 'name' => 'Lahore', 'short_name_1' => 'KHI', 'version' => $lahore['version']])
            ->assertUnprocessable()->assertJsonValidationErrors('short_name_1');
        $this->putJson('/api/v1/'.$cities.'/'.$lahore['id'], ['code' => $lahore['code'], 'name' => 'Lahore', 'short_name_1' => 'LHE', 'short_name_2' => 'LHR', 'version' => $lahore['version']])
            ->assertOk()->assertJsonPath('data.short_name_2', 'LHR');
    }

    public function test_a_deleted_city_cannot_be_restored_when_another_city_now_uses_its_short_name(): void
    {
        $this->administrator();
        $country = Country::factory()->create();
        $cities = 'countries/'.$country->id.'/cities';
        $old = $this->createRecord($cities, ['name' => 'Islamabad', 'short_name_1' => 'ISB']);
        $this->deleteJson('/api/v1/'.$cities.'/'.$old['id'], ['version' => $old['version']])->assertNoContent();
        $this->createRecord($cities, ['name' => 'Islamabad Capital', 'short_name_1' => 'ISB']);

        $audit = AuditEvent::where('entity', 'cities')->where('action', 'delete')->where('record_id', $old['id'])->firstOrFail();
        $this->postJson('/api/v1/audit/'.$audit->id.'/revert')->assertUnprocessable()->assertJsonValidationErrors('short_name_1');
        $this->assertSoftDeleted('cities', ['id' => $old['id']]);
    }
}
