<?php

namespace Tests\Feature;

use App\Models\BankBranch;
use App\Models\City;
use App\Models\Company;
use App\Models\CompanyAddress;
use App\Models\CompanyContact;
use App\Models\CompanyEmail;
use App\Models\CompanyOwner;
use App\Models\Person;
use App\Models\PersonContact;
use App\Models\TradeParty;
use Tests\ErpTestCase;

class TradePartyTest extends ErpTestCase
{
    public function test_a_trade_party_is_a_company_with_its_types_and_fills_in_the_company_and_owner_details(): void
    {
        $this->administrator();
        $company = $this->silkRoad();

        $party = $this->createRecord('trade-parties', ['company_id' => $company->id, 'party_types' => ['Exporter', 'Beneficiary']]);

        $this->assertStringStartsWith('TRP-', $party['code']);
        $data = $this->getJson('/api/v1/trade-parties/'.$party['id'])->assertOk()->json('data');
        $this->assertSame(['Exporter', 'Beneficiary'], $data['party_types']);
        $this->assertSame('Silk Road Traders', $data['company_name']);
        $this->assertSame('China', $data['country_name']);
        $this->assertSame('0991-555', $data['telephone']);
        $this->assertSame('Li Wei', $data['owner_name']);
        $details = $data['company'];
        $this->assertSame('Market Road', $details['address']);
        $this->assertSame(['China', 'Urumqi', '830000'], [$details['country_name'], $details['city_name'], $details['postal_code']]);
        $this->assertSame(['0991-558', 'trade@silkroad.test', '1234567-8', '17-00-1234'], [$details['fax_number'], $details['email'], $details['ntn'], $details['strn']]);
        $this->assertSame([['title' => 'OFFICE', 'number' => '0991-556']], $details['contacts']);
        $this->assertCount(1, $details['owners']);
        $this->assertSame(['name' => 'Li Wei', 'designation' => 'DIRECTOR', 'cnic' => '3520212345671', 'passport_number' => 'EH1234567', 'mobile' => '0300-1234567', 'email' => 'li@example.com'], array_intersect_key($details['owners'][0], array_flip(['name', 'designation', 'cnic', 'passport_number', 'mobile', 'email'])));
        $this->getJson('/api/v1/trade-parties/companies/'.$company->id)->assertOk()->assertJsonPath('data.name', 'Silk Road Traders')->assertJsonPath('data.owners.0.passport_number', 'EH1234567');

        $harbour = Company::factory()->create(['name' => 'Harbour Consignee']);
        $this->createRecord('trade-parties', ['company_id' => $harbour->id, 'party_types' => ['Consignee']]);
        $this->getJson('/api/v1/trade-parties?party_type=Exporter')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.company_name', 'Silk Road Traders');
        $this->getJson('/api/v1/trade-parties?party_type=Consignee')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.company_name', 'Harbour Consignee');
        $this->getJson('/api/v1/trade-parties?party_type=Shipper')->assertUnprocessable();
        $this->getJson('/api/v1/trade-parties?search=Harbour')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/trade-parties')->assertOk()->assertJsonPath('data.0.company_name', 'Silk Road Traders')->assertJsonPath('data.1.company_name', 'Harbour Consignee');

        $this->putJson('/api/v1/trade-parties/'.$party['id'], ['company_id' => $company->id, 'party_types' => ['Client'], 'version' => 1])
            ->assertOk()->assertJsonPath('data.party_types', ['Client']);
        $this->assertDatabaseHas('audit_events', ['entity' => 'trade-parties', 'action' => 'update', 'record_id' => $party['id']]);

        $csv = $this->get('/api/v1/exports/trade-parties')->assertOk()->streamedContent();
        $this->assertStringContainsString('"Party Code","Company Name","Party Type",Address,Country,City,"Postal Code",Telephone,Fax,Email,NTN,STRN,Owner,"Owner CNIC","Owner Passport",Status', $csv);
        $this->assertStringContainsString('"Silk Road Traders",Client,"Market Road",China,Urumqi,830000,0991-555,0991-558,trade@silkroad.test,1234567-8,17-00-1234,"Li Wei",35202-1234567-1,EH1234567,Active', $csv);
    }

    public function test_a_trade_party_needs_an_active_company_not_already_a_party_and_a_known_type(): void
    {
        $this->administrator();
        $company = Company::factory()->create();

        $this->postJson('/api/v1/trade-parties', ['party_types' => ['Exporter']])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->postJson('/api/v1/trade-parties', ['company_id' => $company->id])->assertUnprocessable()->assertJsonValidationErrors('party_types');
        $this->postJson('/api/v1/trade-parties', ['company_id' => $company->id, 'party_types' => []])->assertUnprocessable()->assertJsonValidationErrors('party_types');
        $this->postJson('/api/v1/trade-parties', ['company_id' => $company->id, 'party_types' => ['Shipper']])->assertUnprocessable()->assertJsonValidationErrors('party_types.0');
        $inactive = Company::factory()->create(['status' => false]);
        $this->postJson('/api/v1/trade-parties', ['company_id' => $inactive->id, 'party_types' => ['Exporter']])->assertUnprocessable()->assertJsonValidationErrors('company_id');

        $this->createRecord('trade-parties', ['company_id' => $company->id, 'party_types' => ['Exporter']]);
        $this->postJson('/api/v1/trade-parties', ['company_id' => $company->id, 'party_types' => ['Client']])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->deleteJson('/api/v1/companies/'.$company->id, ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
    }

    public function test_a_trade_partys_bank_accounts_are_its_companys_accounts_with_currency_swift_and_branch_code(): void
    {
        $this->administrator();
        $company = Company::factory()->create(['name' => 'Silk Road Traders']);
        TradeParty::factory()->create(['company_id' => $company->id, 'party_types' => ['Beneficiary']]);
        $branch = BankBranch::factory()->create(['branch_code' => '0451']);
        $branch->bank->update(['swift_code' => 'HABBPKKA']);

        $account = $this->createRecord('bank-accounts', [
            'account_title' => 'Silk Road Traders', 'account_number' => '00123456', 'currency' => 'USD', 'company_id' => $company->id, 'is_company' => true, 'is_beneficiary' => true,
            'country_id' => $branch->city->country_id, 'city_id' => $branch->city_id, 'bank_id' => $branch->bank_id, 'bank_branch_id' => $branch->id,
        ]);

        $this->assertSame('USD', $account['currency']);
        $this->getJson('/api/v1/bank-accounts?company_id='.$company->id)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.company_name', 'Silk Road Traders')->assertJsonPath('data.0.swift_code', 'HABBPKKA')->assertJsonPath('data.0.branch_code', '0451');

        $csv = $this->get('/api/v1/exports/bank-accounts')->assertOk()->streamedContent();
        $this->assertStringContainsString('"Account Type","A/C Currency",Bank', $csv);
        $this->assertStringContainsString('USD', $csv);
    }

    public function test_trade_parties_follow_the_trade_party_rights(): void
    {
        $this->seed();
        $party = TradeParty::factory()->create();
        $viewer = $this->operator(['trade-parties.view', 'companies.view'], 'Party Viewer');

        $this->actingAs($viewer)->getJson('/api/v1/trade-parties')->assertOk()->assertJsonPath('data.0.id', $party->id);
        $this->actingAs($viewer)->getJson('/api/v1/trade-parties/companies/'.$party->company_id)->assertOk();
        $this->actingAs($viewer)->postJson('/api/v1/trade-parties', ['company_id' => Company::factory()->create()->id, 'party_types' => ['Exporter']])->assertForbidden();
        $this->actingAs($this->operator(['godowns.view', 'companies.view'], 'Godown Viewer'))->getJson('/api/v1/trade-parties')->assertForbidden();
        $this->actingAs($this->operator(['godowns.view', 'companies.view'], 'Godown Viewer Two'))->getJson('/api/v1/trade-parties/companies/'.$party->company_id)->assertForbidden();
    }

    /** A company with a primary address, an office number, an email and a primary owner from People. */
    private function silkRoad(): Company
    {
        $company = Company::factory()->create([
            'name' => 'Silk Road Traders', 'address' => 'Market Road', 'contact_number' => '0991-555', 'fax_number' => '0991-558', 'ntn' => '1234567-8', 'strn' => '17-00-1234',
        ]);
        $urumqi = City::factory()->create(['name' => 'Urumqi']);
        $urumqi->country->update(['name' => 'China']);
        CompanyAddress::factory()->create(['company_id' => $company->id, 'is_primary' => true, 'country_id' => $urumqi->country_id, 'city_id' => $urumqi->id, 'postal_code' => '830000']);
        CompanyContact::factory()->create(['company_id' => $company->id, 'title' => 'OFFICE', 'number' => '0991-556', 'is_primary' => true]);
        CompanyEmail::factory()->create(['company_id' => $company->id, 'email' => 'trade@silkroad.test', 'is_primary' => true]);
        $owner = Person::factory()->create(['name' => 'Li Wei', 'cnic' => '3520212345671', 'passport_number' => 'EH1234567']);
        PersonContact::factory()->create(['person_id' => $owner->id, 'mobile' => null, 'email' => null]);
        PersonContact::factory()->create(['person_id' => $owner->id, 'mobile' => '0300-1234567', 'email' => 'li@example.com']);
        CompanyOwner::factory()->create(['company_id' => $company->id, 'person_id' => $owner->id]);

        return $company;
    }
}
