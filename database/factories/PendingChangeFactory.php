<?php

namespace Database\Factories;

use App\Models\PendingChange;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<PendingChange> */
class PendingChangeFactory extends Factory
{
    protected $model = PendingChange::class;

    public function definition(): array
    {
        $name = strtoupper(fake()->unique()->word());

        return [
            'module' => 'items', 'modules' => ['items'], 'action' => 'create', 'entity' => 'items', 'record_id' => null, 'record_label' => $name,
            'method' => 'POST', 'path' => 'api/v1/items', 'payload' => ['name' => $name, 'status' => true], 'files' => null,
            'summary' => [['action' => 'create', 'entity' => 'items', 'record_id' => null, 'record_label' => $name, 'company_id' => null, 'changes' => ['name' => ['before' => null, 'after' => $name]]]],
            'inputter_id' => User::factory(), 'status' => PendingChange::PENDING,
        ];
    }
}
