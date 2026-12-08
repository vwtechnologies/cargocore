<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Godown;
use App\Models\Item;
use App\Models\StockMovement;
use App\Models\SubCompany;
use App\Models\SubItem;
use Tests\ErpTestCase;

class GodownStockTest extends ErpTestCase
{
    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function movement(Company $company, Item $item, array $overrides = []): array
    {
        return ['movement_date' => '2026-12-08', 'direction' => 'in', 'company_id' => $company->id, 'item_id' => $item->id, 'quantity' => '100', ...$overrides];
    }

    public function test_stock_in_links_the_company_to_the_godown_and_using_up_its_stock_removes_the_link(): void
    {
        $this->administrator();
        $godown = Godown::factory()->create();
        $company = Company::factory()->create(['name' => 'Alpha Traders']);
        $sub = SubCompany::factory()->create(['company_id' => $company->id, 'name' => 'Alpha Port']);
        $item = Item::factory()->create(['name' => 'Rice']);
        $bag = SubItem::factory()->create(['item_id' => $item->id, 'name' => '50 kg bag']);
        $url = "/api/v1/godowns/{$godown->id}/stock-movements";

        $this->postJson($url, $this->movement($company, $item, ['sub_company_id' => $sub->id, 'sub_item_id' => $bag->id, 'quantity' => '120.5']))->assertCreated()
            ->assertJsonPath('data.balances.0.company_name', 'Alpha Traders')
            ->assertJsonPath('data.balances.0.sub_company_name', 'Alpha Port')
            ->assertJsonPath('data.balances.0.sub_item_name', '50 kg bag')
            ->assertJsonPath('data.balances.0.quantity', '120.5');
        $this->assertDatabaseHas('company_godown', ['godown_id' => $godown->id, 'company_id' => $company->id]);
        $this->assertDatabaseHas('godown_sub_company', ['godown_id' => $godown->id, 'sub_company_id' => $sub->id]);

        $this->postJson($url, $this->movement($company, $item, ['direction' => 'out', 'sub_company_id' => $sub->id, 'sub_item_id' => $bag->id, 'quantity' => '121']))
            ->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->postJson($url, $this->movement($company, $item, ['direction' => 'out', 'quantity' => '1']))
            ->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->postJson($url, $this->movement($company, $item, ['direction' => 'out', 'sub_company_id' => $sub->id, 'sub_item_id' => $bag->id, 'quantity' => '120.5']))->assertCreated()
            ->assertJsonPath('data.balances', [])
            ->assertJsonCount(2, 'data.movements');

        $this->assertDatabaseMissing('company_godown', ['godown_id' => $godown->id, 'company_id' => $company->id]);
        $this->assertDatabaseMissing('godown_sub_company', ['godown_id' => $godown->id, 'sub_company_id' => $sub->id]);
        $this->assertSame(2, StockMovement::where('godown_id', $godown->id)->count());
        $this->deleteJson("/api/v1/godowns/{$godown->id}", ['version' => 1])->assertStatus(422);
    }

    public function test_stock_needs_active_companies_and_items_of_the_right_parent_and_the_godown_update_permission(): void
    {
        $this->seed();
        $godown = Godown::factory()->create();
        $company = Company::factory()->create();
        $item = Item::factory()->create();
        $url = "/api/v1/godowns/{$godown->id}/stock-movements";
        $clerk = $this->operator(['godowns.view', 'godowns.update'], 'Store keeper');

        $this->actingAs($this->operator(['godowns.view']))->postJson($url, $this->movement($company, $item))->assertForbidden();
        $this->actingAs($clerk)->postJson($url, $this->movement(Company::factory()->create(['status' => false]), $item))->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->actingAs($clerk)->postJson($url, $this->movement($company, $item, ['sub_company_id' => SubCompany::factory()->create()->id]))->assertUnprocessable()->assertJsonValidationErrors('sub_company_id');
        $this->actingAs($clerk)->postJson($url, $this->movement($company, $item, ['sub_item_id' => SubItem::factory()->create()->id]))->assertUnprocessable()->assertJsonValidationErrors('sub_item_id');
        $this->actingAs($clerk)->postJson($url, $this->movement($company, $item, ['quantity' => '0']))->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->actingAs($clerk)->postJson($url, $this->movement($company, $item))->assertCreated()->assertJsonPath('data.can_move', true);
        $this->actingAs($this->operator(['godowns.view'], 'Viewer'))->getJson("/api/v1/godowns/{$godown->id}/stock")->assertOk()
            ->assertJsonPath('data.balances.0.quantity', '100')
            ->assertJsonPath('data.can_move', false);
    }
}
