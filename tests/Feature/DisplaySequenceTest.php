<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\Item;
use App\Models\Person;
use App\Models\PersonContact;
use App\Models\SubItem;
use Tests\ErpTestCase;

class DisplaySequenceTest extends ErpTestCase
{
    public function test_new_records_go_last_and_lists_follow_the_display_sequence_not_the_id(): void
    {
        $this->administrator();
        $first = Item::factory()->create(['name' => 'First']);
        $second = Item::factory()->create(['name' => 'Second']);
        $this->assertSame([1, 2], [$first->display_sequence, $second->display_sequence]);

        $third = $this->createRecord('items', ['name' => 'Third']);
        $this->assertSame(3, $third['display_sequence']);

        $this->putJson('/api/v1/items/'.$first->id, ['name' => 'First', 'display_sequence' => 50, 'version' => 1])->assertOk()->assertJsonPath('data.display_sequence', 50);
        $this->getJson('/api/v1/items')->assertOk()->assertJsonPath('data.*.id', [$second->id, $third['id'], $first->id]);
        $this->getJson('/api/v1/items?sort=id')->assertOk()->assertJsonPath('data.*.id', [$first->id, $second->id, $third['id']]);
        $this->assertSame($first->id, $first->fresh()->id);
    }

    public function test_taking_a_used_number_slots_the_record_in_and_moves_the_following_records_down_to_the_first_gap(): void
    {
        $this->administrator();
        $people = collect([1, 2, 3, 7])->map(fn (int $sequence): Person => Person::factory()->create(['display_sequence' => $sequence]));

        $new = $this->createRecord('people', ['name' => 'Slotted Person', 'display_sequence' => 2]);

        $this->assertSame(2, $new['display_sequence']);
        $this->assertSame([1, 3, 4, 7], $people->map(fn (Person $person): int => $person->fresh()->display_sequence)->all());
        $this->assertSame([1, 2, 2, 1], $people->map(fn (Person $person): int => $person->fresh()->version)->all());
        $this->putJson('/api/v1/people/'.$people[1]->id, ['name' => 'Stale edit', 'version' => 1])->assertConflict();
        $this->getJson('/api/v1/people')->assertOk()->assertJsonPath('data.*.id', [$people[0]->id, $new['id'], $people[1]->id, $people[2]->id, $people[3]->id]);

        $this->putJson('/api/v1/people/'.$people[0]->id, ['name' => $people[0]->name, 'display_sequence' => 4, 'version' => 1])->assertOk();
        $this->assertSame([4, 3, 5, 7], $people->map(fn (Person $person): int => $person->fresh()->display_sequence)->all());
        $this->assertSame(2, Person::find($new['id'])->display_sequence);
    }

    public function test_child_lists_are_numbered_within_their_parent(): void
    {
        $this->administrator();
        $firstItem = Item::factory()->create();
        $secondItem = Item::factory()->create();
        SubItem::factory()->create(['item_id' => $firstItem->id]);
        $other = SubItem::factory()->create(['item_id' => $secondItem->id]);

        $added = $this->createRecord('items/'.$firstItem->id.'/sub-items', ['name' => 'Added sub-item']);
        $this->assertSame(2, $added['display_sequence']);
        $this->createRecord('items/'.$firstItem->id.'/sub-items', ['name' => 'Slotted sub-item', 'display_sequence' => 1]);
        $this->assertSame(1, $other->fresh()->display_sequence);
        $this->assertSame(1, $other->fresh()->version);

        $person = Person::factory()->create();
        PersonContact::factory()->count(2)->create(['person_id' => $person->id]);
        $this->assertSame([1, 2], PersonContact::where('person_id', $person->id)->orderBy('id')->pluck('display_sequence')->all());

        $bank = Bank::factory()->create();
        $this->assertSame(1, BankBranch::factory()->create(['bank_id' => $bank->id])->display_sequence);
        $this->assertSame(1, BankBranch::factory()->create()->display_sequence);
        $this->assertSame(2, BankBranch::factory()->create(['bank_id' => $bank->id])->display_sequence);
    }

    public function test_the_display_sequence_must_be_a_positive_whole_number_and_deleted_records_are_slotted_back_on_restore(): void
    {
        $this->administrator();
        $this->postJson('/api/v1/items', ['name' => 'Zero', 'display_sequence' => 0])->assertUnprocessable()->assertJsonValidationErrors('display_sequence');
        $this->postJson('/api/v1/items', ['name' => 'Text', 'display_sequence' => 'first'])->assertUnprocessable()->assertJsonValidationErrors('display_sequence');

        $deleted = Item::factory()->create();
        $kept = Item::factory()->create();
        $this->deleteJson('/api/v1/items/'.$deleted->id, ['version' => 1])->assertNoContent();
        $taken = $this->createRecord('items', ['name' => 'Took the first place', 'display_sequence' => 1]);
        $this->assertSame(2, $kept->fresh()->display_sequence);

        $audit = AuditEvent::where('entity', 'items')->where('record_id', $deleted->id)->where('action', 'delete')->firstOrFail();
        $this->postJson('/api/v1/audit/'.$audit->id.'/revert')->assertCreated();
        $this->assertSame(1, $deleted->fresh()->display_sequence);
        $this->assertSame([2, 3], [Item::find($taken['id'])->display_sequence, $kept->fresh()->display_sequence]);
    }
}
