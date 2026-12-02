<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BusinessType;
use App\Models\Company;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Tests\ErpTestCase;

class PersonLinkTest extends ErpTestCase
{
    public function test_person_is_linked_to_existing_parties_and_shown_with_their_names(): void
    {
        $this->administrator();
        $bilal = Person::factory()->create(['name' => 'Bilal']);
        $ijaz = Person::factory()->create(['name' => 'Ijaz']);

        $nasir = $this->createRecord('people', ['name' => 'Nasir', 'linked_person_ids' => [$ijaz->id, $bilal->id]]);
        $this->assertSame('Nasir (Bilal, Ijaz)', $nasir['display_name']);
        $this->assertSame([$bilal->id, $ijaz->id], $nasir['linked_person_ids']);
        $this->assertSame('Bilal', $nasir['linked_people'][0]['name']);

        $this->getJson('/api/v1/people?search=Ijaz')->assertOk()->assertJsonFragment(['display_name' => 'Nasir (Bilal, Ijaz)']);
        $this->getJson("/api/v1/people/{$bilal->id}")->assertOk()->assertJsonPath('data.display_name', 'Bilal');

        $account = PersonBankAccount::factory()->create(['person_id' => $nasir['id']]);
        $this->getJson("/api/v1/bank-accounts/{$account->id}")->assertOk()->assertJsonPath('data.person_name', 'Nasir (Bilal, Ijaz)');

        $updated = $this->putJson("/api/v1/people/{$nasir['id']}", ['name' => 'Nasir', 'linked_person_ids' => [$ijaz->id], 'version' => $nasir['version']])->assertOk()->json('data');
        $this->assertSame('Nasir (Ijaz)', $updated['display_name']);
        $audit = AuditEvent::where('entity', 'people')->where('record_id', $nasir['id'])->where('action', 'update')->latest('id')->firstOrFail();
        $this->assertSame([$bilal->id, $ijaz->id], $audit->changes['linked_person_ids']['before']);
        $this->assertSame([$ijaz->id], $audit->changes['linked_person_ids']['after']);

        $unchanged = $this->putJson("/api/v1/people/{$nasir['id']}", ['name' => 'Nasir Khan', 'version' => $updated['version']])->assertOk()->json('data');
        $this->assertSame('Nasir Khan (Ijaz)', $unchanged['display_name']);

        $cleared = $this->putJson("/api/v1/people/{$nasir['id']}", ['name' => 'Nasir Khan', 'linked_person_ids' => [], 'version' => $unchanged['version']])->assertOk()->json('data');
        $this->assertSame('Nasir Khan', $cleared['display_name']);
    }

    public function test_links_must_be_other_active_people(): void
    {
        $this->administrator();
        $person = $this->createRecord('people', ['name' => 'Nasir']);
        $inactive = Person::factory()->create(['name' => 'Retired', 'status' => false]);
        $deleted = Person::factory()->create(['name' => 'Removed']);
        $deleted->delete();

        $this->putJson("/api/v1/people/{$person['id']}", ['name' => 'Nasir', 'linked_person_ids' => [$person['id']], 'version' => $person['version']])->assertUnprocessable()->assertJsonValidationErrors('linked_person_ids.0');
        $this->putJson("/api/v1/people/{$person['id']}", ['name' => 'Nasir', 'linked_person_ids' => [$deleted->id], 'version' => $person['version']])->assertUnprocessable()->assertJsonValidationErrors('linked_person_ids.0');
        $this->putJson("/api/v1/people/{$person['id']}", ['name' => 'Nasir', 'linked_person_ids' => [$inactive->id], 'version' => $person['version']])->assertUnprocessable()->assertJsonValidationErrors('linked_person_ids');
        $this->assertSame(0, Person::findOrFail($person['id'])->linkedPeople()->count());
    }

    public function test_link_kept_after_the_linked_person_is_deactivated(): void
    {
        $this->administrator();
        $bilal = Person::factory()->create(['name' => 'Bilal']);
        $nasir = $this->createRecord('people', ['name' => 'Nasir', 'linked_person_ids' => [$bilal->id]]);
        $bilal->update(['status' => false]);

        $this->putJson("/api/v1/people/{$nasir['id']}", ['name' => 'Nasir', 'linked_person_ids' => [$bilal->id], 'version' => $nasir['version']])->assertOk()
            ->assertJsonPath('data.display_name', 'Nasir (Bilal)')
            ->assertJsonPath('data.linked_people.0.status', false);
    }

    public function test_people_list_shows_the_active_companies_each_person_works_with(): void
    {
        $this->administrator();
        $person = Person::factory()->create(['name' => 'Nasir']);
        $zeta = Company::factory()->create(['name' => 'Zeta Freight']);
        $alpha = Company::factory()->create(['name' => 'Alpha Cargo']);
        $closed = Company::factory()->create(['name' => 'Closed Traders', 'status' => false]);
        $zetaLink = PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $zeta->id]);
        PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $alpha->id]);
        PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $closed->id]);
        $carry = BusinessType::firstOrCreate(['name' => 'Carry']);
        $role = PersonClassification::factory()->create(['person_company_id' => $zetaLink->id, 'business_type_id' => $carry->id]);
        PersonClassification::factory()->create(['person_company_id' => $zetaLink->id, 'status' => false]);

        $listed = collect($this->getJson('/api/v1/people?search=Nasir')->assertOk()->json('data'))->firstWhere('id', $person->id);
        $this->assertSame(['Alpha Cargo', 'Zeta Freight'], $listed['company_names']);
        $this->assertSame([$alpha->id, $zeta->id], array_column($listed['companies'], 'id'));
        $this->assertSame([], $listed['companies'][0]['roles']);
        $this->assertSame([['id' => $role->id, 'business_type_id' => $carry->id, 'name' => 'Carry']], $listed['companies'][1]['roles']);
    }
}
