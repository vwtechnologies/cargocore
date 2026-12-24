<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A port's city now belongs to its second country: the first is where goods come from (From) and the second is where
 * they arrive (To). Ports saved earlier have their city in the first country, so their two countries are swapped.
 */
return new class extends Migration
{
    public function up(): void
    {
        $this->swapWhereCityIsIn('country_id');
    }

    public function down(): void
    {
        $this->swapWhereCityIsIn('other_country_id');
    }

    /** Swaps the two countries of every port whose city is in the given country column. */
    private function swapWhereCityIsIn(string $column): void
    {
        DB::table('ports')->join('cities', 'cities.id', '=', 'ports.city_id')->whereColumn('cities.country_id', "ports.$column")
            ->select('ports.id', 'ports.country_id', 'ports.other_country_id')->orderBy('ports.id')->get()
            ->each(fn (object $port) => DB::table('ports')->where('id', $port->id)->update(['country_id' => $port->other_country_id, 'other_country_id' => $port->country_id]));
    }
};
