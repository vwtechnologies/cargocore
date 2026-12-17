<?php

namespace Tests\Feature;

use App\Models\City;
use App\Models\Company;
use App\Models\Godown;
use App\Models\Item;
use App\Models\SubCompany;
use App\Models\SubItem;
use App\Models\UserFieldPermission;
use Tests\ErpTestCase;

class ItemAndGodownTest extends ErpTestCase
{
    public function test_items_get_a_system_code_and_can_be_searched_updated_and_deactivated(): void
    {
        $this->administrator();

        $item = $this->createRecord('items', ['name' => 'Cotton Bales', 'description' => 'Raw cotton, 170 kg bales', 'code' => 'TYPED']);

        $this->assertSame('ITM-'.str_pad((string) $item['id'], 6, '0', STR_PAD_LEFT), $item['code']);
        $this->postJson('/api/v1/items', ['name' => '', 'description' => 'No name'])->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->getJson('/api/v1/items?search=170 kg')->assertOk()->assertJsonPath('data.0.id', $item['id']);
        $this->putJson('/api/v1/items/'.$item['id'], ['name' => 'Cotton Bales', 'description' => null, 'status' => false, 'version' => 1])
            ->assertOk()->assertJsonPath('data.status', false)->assertJsonPath('data.code', $item['code']);
        $this->getJson('/api/v1/items?context=lookup')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/items?context=management')->assertOk()->assertJsonCount(1, 'data');
        $this->assertDatabaseHas('audit_events', ['entity' => 'items', 'action' => 'update', 'record_id' => $item['id']]);
    }

    public function test_godowns_have_a_city_and_address_and_link_companies_and_their_sub_companies(): void
    {
        $this->administrator();
        $city = City::factory()->create(['name' => 'Karachi']);
        $alpha = Company::factory()->create(['name' => 'Alpha Cargo']);
        $beta = Company::factory()->create(['name' => 'Beta Freight']);
        $alphaPort = SubCompany::factory()->create(['company_id' => $alpha->id, 'name' => 'Alpha Port']);

        $godown = $this->createRecord('godowns', [
            'name' => 'Port Qasim Godown', 'country_id' => $city->country_id, 'city_id' => $city->id, 'address' => 'Plot 4, Port Qasim',
            'company_ids' => [$alpha->id, $beta->id], 'sub_company_ids' => [$alphaPort->id],
        ]);

        $this->assertStringStartsWith('GDN-', $godown['code']);
        $data = $this->getJson('/api/v1/godowns/'.$godown['id'])->assertOk()->json('data');
        $this->assertSame('Karachi', $data['city_name']);
        $this->assertSame($city->country_id, $data['country_id']);
        $this->assertSame(['Alpha Cargo', 'Beta Freight'], array_column($data['companies'], 'name'));
        $this->assertSame([$alphaPort->id], $data['sub_company_ids']);
        $this->assertSame('Alpha Cargo', $data['sub_companies'][0]['company_name']);
        $this->getJson('/api/v1/godowns?search=Karachi')->assertOk()->assertJsonCount(1, 'data');

        $this->putJson('/api/v1/godowns/'.$godown['id'], ['name' => 'Port Qasim Godown', 'country_id' => $city->country_id, 'city_id' => $city->id, 'company_ids' => [$beta->id], 'sub_company_ids' => [$alphaPort->id], 'version' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('sub_company_ids');
        $this->putJson('/api/v1/godowns/'.$godown['id'], ['name' => 'Port Qasim Godown', 'country_id' => $city->country_id, 'city_id' => $city->id, 'company_ids' => [$beta->id], 'sub_company_ids' => [], 'version' => 1])
            ->assertOk()->assertJsonPath('data.company_ids', [$beta->id])->assertJsonPath('data.sub_company_ids', []);
        $this->putJson('/api/v1/godowns/'.$godown['id'], ['name' => 'Port Qasim Godown', 'country_id' => $city->country_id, 'city_id' => $city->id, 'address' => 'Plot 5, Port Qasim', 'version' => 2])
            ->assertOk()->assertJsonPath('data.address', 'Plot 5, Port Qasim')->assertJsonPath('data.company_ids', [$beta->id]);
        $this->postJson('/api/v1/godowns', ['name' => 'No City'])->assertUnprocessable()->assertJsonValidationErrors(['country_id', 'city_id']);
        $this->postJson('/api/v1/godowns', ['name' => 'Wrong Country', 'country_id' => City::factory()->create()->country_id, 'city_id' => $city->id])
            ->assertUnprocessable()->assertJsonValidationErrors('city_id');
        $this->deleteJson('/api/v1/companies/'.$beta->id, ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
        $this->deleteJson('/api/v1/godowns/'.$godown['id'], ['version' => 3])->assertNoContent();
        $this->assertDatabaseMissing('company_godown', ['godown_id' => $godown['id']]);
    }

    public function test_godowns_keep_inactive_links_they_already_have_but_cannot_be_given_new_ones(): void
    {
        $this->administrator();
        $godown = Godown::factory()->create();
        $kept = Company::factory()->create();
        $keptSub = SubCompany::factory()->create(['company_id' => $kept->id]);
        $godown->companies()->attach($kept->id);
        $godown->subCompanies()->attach($keptSub->id);
        $kept->update(['status' => false]);
        $closed = Company::factory()->create(['status' => false]);
        $payload = ['name' => $godown->name, 'country_id' => $godown->city->country_id, 'city_id' => $godown->city_id, 'version' => 1];

        $this->putJson('/api/v1/godowns/'.$godown->id, $payload + ['company_ids' => [$kept->id, $closed->id], 'sub_company_ids' => [$keptSub->id]])
            ->assertUnprocessable()->assertJsonValidationErrors('company_ids');
        $this->putJson('/api/v1/godowns/'.$godown->id, $payload + ['company_ids' => [$kept->id], 'sub_company_ids' => [$keptSub->id]])
            ->assertOk()->assertJsonPath('data.companies.0.status', false)->assertJsonPath('data.sub_company_ids', [$keptSub->id]);
    }

    public function test_items_and_godowns_need_their_own_permissions(): void
    {
        $this->seed();
        $city = City::factory()->create();

        $this->actingAs($this->operator(['companies.view']))->getJson('/api/v1/items')->assertForbidden();
        $this->actingAs($this->operator(['companies.view'], 'Clerk'))->postJson('/api/v1/godowns', ['name' => 'Main', 'city_id' => $city->id])->assertForbidden();
        $this->actingAs($this->operator(['items.view', 'items.create'], 'Store keeper'))->postJson('/api/v1/items', ['name' => 'Rice'])->assertCreated();
        $this->actingAs($this->operator(['godowns.view', 'godowns.create', 'geography.view'], 'Godown keeper'))->postJson('/api/v1/godowns', ['name' => 'Main', 'country_id' => $city->country_id, 'city_id' => $city->id])->assertCreated();
    }

    public function test_items_have_sub_items_with_their_own_codes(): void
    {
        $this->administrator();
        $item = $this->createRecord('items', ['name' => 'Rice']);
        $other = Item::factory()->create();

        $basmati = $this->createRecord('items/'.$item['id'].'/sub-items', ['name' => 'Basmati', 'description' => 'Long grain']);
        $this->assertSame('SIT-'.str_pad((string) $basmati['id'], 6, '0', STR_PAD_LEFT), $basmati['code']);
        $this->assertSame($item['id'], $basmati['item_id']);
        $this->createRecord('items/'.$item['id'].'/sub-items', ['name' => 'Sella']);
        $this->postJson('/api/v1/items/'.$item['id'].'/sub-items', ['name' => 'Basmati'])->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson('/api/v1/items/'.$other->id.'/sub-items', ['name' => 'Basmati'])->assertCreated();
        $this->postJson('/api/v1/items/'.$item['id'].'/sub-items', ['name' => ''])->assertUnprocessable()->assertJsonValidationErrors('name');

        $this->getJson('/api/v1/items/'.$item['id'].'/sub-items')->assertOk()->assertJsonCount(2, 'data');
        $this->getJson('/api/v1/items/'.$item['id'].'/sub-items?search=Long grain')->assertOk()->assertJsonCount(1, 'data');
        $this->putJson('/api/v1/items/'.$item['id'].'/sub-items/'.$basmati['id'], ['name' => 'Super Basmati', 'description' => null, 'status' => false, 'version' => 1])
            ->assertOk()->assertJsonPath('data.name', 'Super Basmati')->assertJsonPath('data.code', $basmati['code']);
        $this->getJson('/api/v1/items/'.$other->id.'/sub-items/'.$basmati['id'])->assertNotFound();

        $this->deleteJson('/api/v1/items/'.$item['id'], ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
        $this->assertStringContainsString('Super Basmati', $this->get('/api/v1/exports/items')->assertOk()->streamedContent());
        $this->deleteJson('/api/v1/items/'.$item['id'].'/sub-items/'.$basmati['id'], ['version' => 2])->assertNoContent();
        $this->assertSoftDeleted(SubItem::class, ['id' => $basmati['id']]);
        $this->actingAs($this->operator(['items.view', 'items.create'], 'Store keeper'))->postJson('/api/v1/items/'.$item['id'].'/sub-items', ['name' => 'Brown'])->assertCreated();
        $this->actingAs($this->operator(['godowns.view'], 'Godown viewer'))->getJson('/api/v1/items/'.$item['id'].'/sub-items')->assertForbidden();
    }

    public function test_sub_items_keep_a_default_carry_rate_and_mall_rate_that_start_at_zero(): void
    {
        $this->administrator();
        $item = $this->createRecord('items', ['name' => 'Fabric']);

        $crinkle = $this->createRecord('items/'.$item['id'].'/sub-items', ['name' => 'Crinkle']);
        $this->assertSame(['0.00', '0.00'], [$crinkle['carry_rate'], $crinkle['mall_rate']]);
        $chiffon = $this->createRecord('items/'.$item['id'].'/sub-items', ['name' => 'Chiffon', 'carry_rate' => '1250.5', 'mall_rate' => '980']);
        $this->assertSame(['1250.50', '980.00'], [$chiffon['carry_rate'], $chiffon['mall_rate']]);

        $this->putJson('/api/v1/items/'.$item['id'].'/sub-items/'.$chiffon['id'], ['name' => 'Chiffon', 'carry_rate' => null, 'mall_rate' => '', 'version' => 1])
            ->assertOk()->assertJsonPath('data.carry_rate', '0.00')->assertJsonPath('data.mall_rate', '0.00');
        $this->postJson('/api/v1/items/'.$item['id'].'/sub-items', ['name' => 'Boski', 'carry_rate' => '-5', 'mall_rate' => '1.234'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.carry_rate.0', 'Carry rate can\'t be negative.')
            ->assertJsonValidationErrors('mall_rate');
    }

    public function test_carry_and_mall_rates_follow_the_users_field_rules(): void
    {
        $this->seed();
        $item = Item::factory()->create();
        $subItem = SubItem::create(['item_id' => $item->id, 'name' => 'Chiffon', 'carry_rate' => '1250.00', 'mall_rate' => '980.00', 'status' => true])->fresh();
        $clerk = $this->operator(['items.view', 'items.update'], 'Store clerk');
        UserFieldPermission::create(['user_id' => $clerk->id, 'entity' => 'sub-items', 'field' => 'carry_rate', 'access' => 'read']);
        UserFieldPermission::create(['user_id' => $clerk->id, 'entity' => 'sub-items', 'field' => 'mall_rate', 'access' => 'hidden']);
        $this->actingAs($clerk->fresh());
        $url = '/api/v1/items/'.$item->id.'/sub-items/'.$subItem->id;

        $row = $this->getJson($url)->assertOk()->json('data');
        $this->assertSame('1250.00', $row['carry_rate']);
        $this->assertArrayNotHasKey('mall_rate', $row);
        $this->putJson($url, ['name' => 'Chiffon', 'carry_rate' => '1500', 'version' => $subItem->version])
            ->assertUnprocessable()->assertJsonValidationErrors('carry_rate');
        $this->putJson($url, ['name' => 'Silk Chiffon', 'carry_rate' => '1250.00', 'mall_rate' => '0', 'version' => $subItem->version])->assertOk();
        $this->assertSame(['Silk Chiffon', '1250.00', '980.00'], [$subItem->fresh()->name, $subItem->fresh()->carry_rate, $subItem->fresh()->mall_rate]);
    }

    public function test_items_and_godowns_can_be_exported_as_csv(): void
    {
        $this->administrator();
        $godown = Godown::factory()->create(['name' => 'East Godown']);
        $godown->companies()->attach(Company::factory()->create(['name' => 'Gamma Lines'])->id);
        $this->createRecord('items', ['name' => 'Wheat']);

        $this->assertStringContainsString('Wheat', $this->get('/api/v1/exports/items')->assertOk()->streamedContent());
        $this->assertStringContainsString('Gamma Lines', $this->get('/api/v1/exports/godowns')->assertOk()->streamedContent());
    }
}
