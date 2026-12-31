<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\City;
use App\Models\Country;
use App\Models\EmployeeType;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Modules\Shared\RecordExport;
use Tests\ErpTestCase;

class RecordExportTest extends ErpTestCase
{
    /**
     * @return array{headers: array<string, string>, rows: list<array<string, string>>, raw: string}
     */
    private function export(string $entity): array
    {
        $response = $this->get("/api/v1/exports/{$entity}")->assertOk();
        $raw = $response->streamedContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF", $raw);
        $this->assertStringContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('.csv', (string) $response->headers->get('Content-Disposition'));
        $lines = array_map(fn (string $line): array => str_getcsv($line, escape: ''), preg_split("/\r?\n/", trim(substr($raw, 3))));
        $headings = array_shift($lines);

        return ['headers' => $headings, 'rows' => array_map(fn (array $line): array => array_combine($headings, $line), $lines), 'raw' => $raw];
    }

    public function test_countries_export_one_row_per_city_and_keep_countries_without_cities(): void
    {
        $this->administrator();
        $country = Country::factory()->create(['name' => 'Exportland', 'code' => 'EXP']);
        City::factory()->create(['country_id' => $country->id, 'name' => 'Alpha City', 'code' => 'ALP']);
        City::factory()->create(['country_id' => $country->id, 'name' => 'Beta City', 'code' => 'BET', 'status' => false]);
        Country::factory()->create(['name' => 'Emptyland', 'code' => 'EMP', 'status' => false]);

        $rows = collect($this->export('countries')['rows']);
        $this->assertSame(['Alpha City', 'Beta City'], $rows->where('Country', 'Exportland')->pluck('City')->all());
        $this->assertSame('Inactive', $rows->firstWhere('City', 'Beta City')['City Status']);
        $empty = $rows->where('Country', 'Emptyland')->values();
        $this->assertCount(1, $empty);
        $this->assertSame('', $empty[0]['City']);
        $this->assertSame('Inactive', $empty[0]['Country Status']);
        $this->assertSame('export', AuditEvent::where('entity', 'countries')->latest('id')->value('action'));
    }

    public function test_banks_export_their_branches_and_bank_accounts_list_categories(): void
    {
        $this->administrator();
        $bank = Bank::factory()->create(['name' => 'Export Bank', 'swift_code' => 'EXPBPKKA']);
        $city = City::factory()->create(['name' => 'Branch Town']);
        $branch = BankBranch::factory()->create(['bank_id' => $bank->id, 'city_id' => $city->id, 'name' => 'Main Branch', 'branch_code' => '0042']);
        PersonBankAccount::factory()->create(['bank_branch_id' => $branch->id, 'account_title' => '=HYPERLINK("x")', 'is_our_account' => true, 'is_cheque' => true]);

        $banks = collect($this->export('banks')['rows'])->where('Bank Name', 'Export Bank')->values();
        $this->assertCount(1, $banks);
        $this->assertSame(['Main Branch', 'Branch Town', '0042', 'EXPBPKKA'], [$banks[0]['Branch Name'], $banks[0]['City'], $banks[0]['Branch Number'], $banks[0]['SWIFT Code']]);

        $account = collect($this->export('bank-accounts')['rows'])->firstWhere('Bank', 'Export Bank');
        $this->assertSame('\'=HYPERLINK("x")', $account['Account Title']);
        $this->assertSame('Our Account, Cheque', $account['Categories']);
        $this->assertSame('Main Branch', $account['Branch']);
    }

    public function test_a_cnic_is_exported_with_dashes_and_found_with_or_without_them(): void
    {
        $this->administrator();
        $person = Person::factory()->create(['name' => 'Asif Khan', 'cnic' => '4210112345671']);
        Person::factory()->create(['name' => 'Bilal', 'cnic' => null]);
        $this->assertStringContainsString('42101-1234567-1', json_encode($this->export('people'), JSON_THROW_ON_ERROR));

        foreach (['42101-1234567-1', '4210112345671', '42101-12'] as $search) {
            $this->getJson('/api/v1/people?search='.$search)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $person->id);
        }
    }

    public function test_every_list_exports_and_named_lists_include_inactive_records(): void
    {
        $this->administrator();
        EmployeeType::factory()->create(['name' => 'Retired Type', 'status' => false]);
        foreach (RecordExport::ENTITIES as $entity) {
            $this->assertSame(RecordExport::definition($entity)['headings'], $this->export($entity)['headers'], $entity);
        }
        $this->assertSame('Inactive', collect($this->export('employee-types')['rows'])->firstWhere('Employee Type', 'Retired Type')['Status']);
    }

    public function test_export_needs_view_permission_and_a_known_list(): void
    {
        $this->administrator();
        $this->getJson('/api/v1/exports/users')->assertNotFound();

        $this->actingAs($this->operator(['banks.view'], 'Bank Viewer'));
        $this->get('/api/v1/exports/banks')->assertOk();
        $this->getJson('/api/v1/exports/countries')->assertForbidden();
        $this->getJson('/api/v1/exports/companies')->assertForbidden();
    }

    public function test_cells_neutralise_formulas_but_keep_numbers(): void
    {
        $this->assertSame("'=1+1", RecordExport::cell('=1+1'));
        $this->assertSame("'@SUM(A1)", RecordExport::cell('@SUM(A1)'));
        $this->assertSame('-250.00', RecordExport::cell('-250.00'));
        $this->assertSame('+923001234567', RecordExport::cell('+923001234567'));
        $this->assertSame('+92 51 5591 4400', RecordExport::cell('+92 51 5591 4400'));
        $this->assertSame("'+92 51 HYPERLINK(1)", RecordExport::cell('+92 51 HYPERLINK(1)'));
        $this->assertSame("'-2+cmd|' /C calc'!A0", RecordExport::cell("-2+cmd|' /C calc'!A0"));
        $this->assertSame('Yes', RecordExport::cell(true));
        $this->assertSame('', RecordExport::cell(null));
    }
}
