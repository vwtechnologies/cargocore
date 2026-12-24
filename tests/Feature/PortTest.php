<?php

namespace Tests\Feature;

use App\Models\City;
use App\Models\Country;
use App\Models\Godown;
use App\Models\Port;
use Tests\ErpTestCase;

class PortTest extends ErpTestCase
{
    public function test_a_port_goes_from_one_country_to_another_in_a_city_of_the_to_country_with_its_closest_godown_and_transport_modes(): void
    {
        $this->administrator();
        $pakistan = Country::factory()->create(['name' => 'Pakistan']);
        $china = Country::factory()->create(['name' => 'China']);
        $sost = City::factory()->create(['name' => 'Sost', 'country_id' => $pakistan->id]);
        $godown = Godown::factory()->create(['name' => 'Gilgit Godown']);

        $port = $this->createRecord('ports', [
            'name' => 'Sost Dry Port', 'country_id' => $china->id, 'other_country_id' => $pakistan->id, 'city_id' => $sost->id,
            'godown_id' => $godown->id, 'transport_modes' => ['Land', 'Air'],
        ]);

        $this->assertStringStartsWith('PRT-', $port['code']);
        $data = $this->getJson('/api/v1/ports/'.$port['id'])->assertOk()->json('data');
        $this->assertSame(['Land', 'Air'], $data['transport_modes']);
        $this->assertSame('China', $data['country_name']);
        $this->assertSame('Pakistan', $data['other_country_name']);
        $this->assertSame('Sost', $data['city_name']);
        $this->assertSame('Gilgit Godown', $data['godown_name']);
        $this->getJson('/api/v1/ports?search=China')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.transport_modes', ['Land', 'Air']);
        $this->getJson('/api/v1/ports?search=Gilgit')->assertOk()->assertJsonCount(1, 'data');

        $this->putJson('/api/v1/ports/'.$port['id'], [
            'name' => 'Sost Dry Port', 'country_id' => $china->id, 'other_country_id' => $pakistan->id, 'city_id' => $sost->id,
            'godown_id' => null, 'transport_modes' => ['Sea'], 'version' => 1,
        ])->assertOk()->assertJsonPath('data.transport_modes', ['Sea'])->assertJsonPath('data.godown_id', null);
        $this->assertDatabaseHas('audit_events', ['entity' => 'ports', 'action' => 'update', 'record_id' => $port['id']]);
        $csv = $this->get('/api/v1/exports/ports')->assertOk()->streamedContent();
        $this->assertStringContainsString('"Port Code","Port Name","From Country","To Country","Port City","Closest Godown","Goods Come By",Status', $csv);
        $this->assertStringContainsString('"Sost Dry Port",China,Pakistan,Sost,,Sea,Active', $csv);
    }

    public function test_ports_need_known_transport_modes_two_different_countries_and_a_city_in_the_to_country(): void
    {
        $this->administrator();
        $city = City::factory()->create();
        $other = Country::factory()->create();
        $valid = ['name' => 'Port', 'country_id' => $other->id, 'other_country_id' => $city->country_id, 'city_id' => $city->id, 'transport_modes' => ['Sea']];

        $this->postJson('/api/v1/ports', ['name' => 'Empty'])->assertUnprocessable()
            ->assertJsonValidationErrors(['country_id', 'other_country_id', 'city_id', 'transport_modes']);
        $this->postJson('/api/v1/ports', ['transport_modes' => []] + $valid)->assertUnprocessable()->assertJsonValidationErrors('transport_modes');
        $this->postJson('/api/v1/ports', ['transport_modes' => ['Rail']] + $valid)->assertUnprocessable()->assertJsonValidationErrors('transport_modes.0');
        $this->postJson('/api/v1/ports', ['transport_modes' => ['Sea', 'Sea']] + $valid)->assertUnprocessable()->assertJsonValidationErrors('transport_modes.0');
        $this->postJson('/api/v1/ports', ['country_id' => $city->country_id] + $valid)->assertUnprocessable()->assertJsonValidationErrors('other_country_id');
        $this->postJson('/api/v1/ports', ['country_id' => $city->country_id, 'other_country_id' => $other->id] + $valid)->assertUnprocessable()->assertJsonValidationErrors('city_id');
        $this->createRecord('ports', $valid);
    }

    public function test_ports_saved_with_their_city_in_the_from_country_are_swapped_once(): void
    {
        $pakistan = Country::factory()->create(['name' => 'Pakistan']);
        $china = Country::factory()->create(['name' => 'China']);
        $sost = City::factory()->create(['name' => 'Sost', 'country_id' => $pakistan->id]);
        $old = Port::factory()->create(['country_id' => $pakistan->id, 'other_country_id' => $china->id, 'city_id' => $sost->id]);
        $new = Port::factory()->create();
        $newCountries = [(int) $new->country_id, (int) $new->other_country_id];
        $migration = require database_path('migrations/2026_12_24_103047_move_port_city_to_the_to_country.php');

        $migration->up();
        $migration->up();

        $this->assertSame([$china->id, $pakistan->id], [(int) $old->fresh()->country_id, (int) $old->fresh()->other_country_id]);
        $this->assertSame($newCountries, [(int) $new->fresh()->country_id, (int) $new->fresh()->other_country_id]);
    }

    public function test_countries_cities_and_godowns_used_by_a_port_cannot_be_deleted(): void
    {
        $this->administrator();
        $godown = Godown::factory()->create();
        $port = Port::factory()->create(['godown_id' => $godown->id]);

        $this->deleteJson('/api/v1/godowns/'.$godown->id, ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
        $this->deleteJson("/api/v1/countries/{$port->other_country_id}/cities/{$port->city_id}", ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
        $this->deleteJson('/api/v1/countries/'.$port->country_id, ['version' => 1])->assertUnprocessable()->assertJsonValidationErrors('record');
        $this->deleteJson('/api/v1/ports/'.$port->id, ['version' => 1])->assertNoContent();
    }

    public function test_ports_follow_the_ports_rights(): void
    {
        $this->seed();
        $port = Port::factory()->create();
        $viewer = $this->operator(['ports.view', 'geography.view', 'godowns.view'], 'Port Viewer');

        $this->actingAs($viewer)->getJson('/api/v1/ports')->assertOk()->assertJsonPath('data.0.id', $port->id);
        $this->actingAs($viewer)->postJson('/api/v1/ports', ['name' => 'Blocked'])->assertForbidden();
        $this->actingAs($this->operator(['godowns.view'], 'Godown Viewer'))->getJson('/api/v1/ports')->assertForbidden();
    }
}
