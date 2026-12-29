<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\Company;
use App\Models\ExpenseCategory;
use App\Models\LedgerEntry;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Models\RoleFieldPermission;
use Tests\ErpTestCase;

class CashTest extends ErpTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-08 12:00:00');
    }

    private function pindi(string $opening = '5000000.00', array $overrides = []): CashAccount
    {
        return CashAccount::factory()->create(['name' => 'Pindi Cash', 'opening_balance' => $opening, ...$overrides]);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function entry(CashAccount $account, string $type, string $amount, array $overrides = []): array
    {
        return ['entry_date' => '2026-12-08', 'type' => $type, 'cash_account_id' => $account->id, 'amount' => $amount, ...$overrides];
    }

    /** @return array<string, mixed> */
    private function balances(CashAccount $account): array
    {
        return collect($this->getJson('/api/v1/cash/summary')->assertOk()->json('data.accounts'))->firstWhere('id', $account->id);
    }

    /** Pays a party in cash, or receives cash from them, on their khata. */
    private function payment(?CashAccount $account, string $direction, string $amount, array $overrides = []): array
    {
        $party = Person::factory()->create(['name' => 'Nasir']);
        $khata = PersonClassification::factory()->create(['person_company_id' => PersonCompany::factory()->create(['person_id' => $party->id])->id]);

        return ['entry_date' => '2026-12-08', 'direction' => $direction, 'combine_bank' => false, 'combine_party' => false, 'lines' => [[
            'party_person_id' => $party->id, 'person_classification_id' => $khata->id, 'cash_account_id' => $account?->id, 'payment_mode' => 'cash', 'amount' => $amount,
        ]], ...$overrides];
    }

    public function test_amanat_stays_in_cash_in_hand_until_the_person_says_what_was_spent(): void
    {
        $this->administrator();
        $pindi = $this->pindi();
        $ali = Person::factory()->create(['name' => 'Ali']);
        $petrol = ExpenseCategory::factory()->create();

        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_GIVEN, '100000', ['person_id' => $ali->id]));
        $given = $this->balances($pindi);
        $this->assertSame(['4900000.00', '100000.00', '5000000.00'], [$given['office'], $given['amanat'], $given['total']]);
        $this->assertSame([['person_id' => $ali->id, 'person_name' => 'Ali', 'amount' => '100000.00']], $given['holders']);

        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_SPENT, '60000', ['person_id' => $ali->id, 'expense_category_id' => $petrol->id]));
        $spent = $this->balances($pindi);
        $this->assertSame(['4900000.00', '40000.00', '4940000.00'], [$spent['office'], $spent['amanat'], $spent['total']]);

        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_RETURNED, '40000', ['person_id' => $ali->id]));
        $returned = $this->balances($pindi);
        $this->assertSame(['4940000.00', '0.00', '4940000.00', []], [$returned['office'], $returned['amanat'], $returned['total'], $returned['holders']]);
    }

    public function test_every_type_moves_the_office_cash(): void
    {
        $this->administrator();
        $pindi = $this->pindi('1000.00');
        $sost = CashAccount::factory()->create(['company_id' => $pindi->company_id]);
        $china = CashAccount::factory()->create(['company_id' => $pindi->company_id, 'currency' => 'CNY']);
        $bank = PersonBankAccount::factory()->create();

        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '100', ['expense_category_id' => ExpenseCategory::factory()->create()->id]));
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::BANK_WITHDRAWAL, '500', ['person_bank_account_id' => $bank->id]));
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::BANK_DEPOSIT, '200', ['person_bank_account_id' => $bank->id]));
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::TRANSFER, '300', ['to_cash_account_id' => $sost->id, 'to_amount' => '999']));
        $this->postJson('/api/v1/cash-entries', $this->entry($pindi, CashEntry::TRANSFER, '400', ['to_cash_account_id' => $china->id]))->assertUnprocessable()->assertJsonValidationErrors('to_amount');
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::TRANSFER, '400', ['to_cash_account_id' => $china->id, 'to_amount' => '10.50']));

        $this->assertSame('500.00', $this->balances($pindi)['office']);
        $this->assertSame('300.00', $this->balances($sost)['office']);
        $this->assertSame('10.50', $this->balances($china)['office']);
    }

    public function test_cash_paid_and_received_on_a_khata_moves_the_cash_account(): void
    {
        $this->administrator();
        $pindi = $this->pindi('1000.00');

        $this->postJson('/api/v1/ledgers/vouchers', $this->payment(null, 'received', '500'))->assertUnprocessable()->assertJsonValidationErrors('lines.0.cash_account_id');
        $this->postJson('/api/v1/ledgers/vouchers', $this->payment(CashAccount::factory()->create(['currency' => 'CNY']), 'received', '500'))->assertUnprocessable()->assertJsonValidationErrors('lines.0.cash_account_id');
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->payment($pindi, 'received', '500'))->assertCreated()->assertJsonPath('data.lines.0.cash_account_name', 'Pindi Cash')->json('data');
        $this->postJson('/api/v1/ledgers/vouchers', $this->payment($pindi, 'paid', '200'))->assertCreated();
        $this->assertSame('1300.00', $this->balances($pindi)['office']);

        $this->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $saved['version']])->assertNoContent();
        $this->assertSame('800.00', $this->balances($pindi)['office']);
        $this->getJson('/api/v1/ledgers/bank-accounts')->assertOk()->assertJsonPath('data.cash_accounts.0.name', 'Pindi Cash')->assertJsonCount(1, 'data.cash_accounts');
    }

    public function test_an_old_cash_payment_can_be_given_its_cash_account_later(): void
    {
        $this->administrator();
        $pindi = $this->pindi('0.00');
        $payload = $this->payment($pindi, 'received', '500');
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $payload)->assertCreated()->json('data');
        LedgerEntry::whereKey($saved['lines'][0]['id'])->update(['cash_account_id' => null]);
        $this->travelTo('2026-12-30 12:00:00');
        $payload['lines'][0]['id'] = $saved['lines'][0]['id'];
        $url = "/api/v1/ledgers/vouchers/{$saved['id']}";
        $this->assertSame('0.00', $this->balances($pindi)['office']);

        $this->putJson($url, [...$payload, 'version' => 1, 'lines' => [[...$payload['lines'][0], 'cash_account_id' => null]]])->assertOk();
        $this->putJson($url, [...$payload, 'version' => 2])->assertOk();
        $this->assertSame('500.00', $this->balances($pindi)['office']);

        $other = CashAccount::factory()->create();
        $this->putJson($url, [...$payload, 'version' => 3, 'lines' => [[...$payload['lines'][0], 'cash_account_id' => $other->id]]])->assertUnprocessable();
    }

    public function test_each_type_asks_for_its_own_details_and_drops_the_rest(): void
    {
        $this->administrator();
        $pindi = $this->pindi();
        $elsewhere = CashAccount::factory()->create();
        $invalid = [
            'person_id' => $this->entry($pindi, CashEntry::AMANAT_GIVEN, '10'),
            'expense_category_id' => $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '10'),
            'person_bank_account_id' => $this->entry($pindi, CashEntry::BANK_DEPOSIT, '10'),
            'to_cash_account_id' => $this->entry($pindi, CashEntry::TRANSFER, '10'),
            'type' => $this->entry($pindi, 'Something Else', '10'),
            'amount' => $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '0'),
            'entry_date' => $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '10', ['entry_date' => '2026-12-09', 'expense_category_id' => ExpenseCategory::factory()->create()->id]),
        ];
        foreach ($invalid as $field => $payload) {
            $this->postJson('/api/v1/cash-entries', $payload)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        foreach ([$pindi, $elsewhere] as $target) {
            $this->postJson('/api/v1/cash-entries', $this->entry($pindi, CashEntry::TRANSFER, '10', ['to_cash_account_id' => $target->id]))->assertUnprocessable()->assertJsonValidationErrors('to_cash_account_id');
        }
        $this->assertSame(0, CashEntry::count());

        $saved = $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '10', ['person_id' => Person::factory()->create()->id, 'expense_category_id' => ExpenseCategory::factory()->create()->id]));
        $this->assertNull($saved['person_id']);
        $this->assertSame(auth()->user()->name, $saved['entered_by']);
    }

    public function test_money_on_a_closed_date_is_fixed_but_its_notes_are_not(): void
    {
        $this->administrator();
        $pindi = $this->pindi();
        $payload = $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '10', ['expense_category_id' => ExpenseCategory::factory()->create()->id]);
        $saved = $this->createRecord('cash-entries', $payload);
        $this->travelTo('2026-12-20 12:00:00');
        $url = "/api/v1/cash-entries/{$saved['id']}";

        $this->postJson('/api/v1/cash-entries', $payload)->assertUnprocessable()->assertJsonValidationErrors('entry_date');
        $this->putJson($url, [...$payload, 'amount' => '11', 'version' => 1])->assertUnprocessable()->assertJsonValidationErrors('entry_date');
        $this->putJson($url, [...$payload, 'entry_date' => '2026-12-20', 'version' => 1])->assertUnprocessable()->assertJsonValidationErrors('entry_date');
        $this->putJson($url, [...$payload, 'notes' => 'Lunch', 'version' => 1])->assertOk()->assertJsonPath('data.notes', 'Lunch');
        $this->deleteJson($url, ['version' => 2])->assertUnprocessable();
    }

    public function test_cash_accounts_keep_their_currency_and_company_once_used(): void
    {
        $this->administrator();
        $company = Company::factory()->create();
        $payload = ['name' => 'Pindi Cash', 'company_id' => $company->id, 'currency' => 'PKR', 'opening_balance' => null];
        $saved = $this->createRecord('cash-accounts', $payload);
        $this->assertSame('0.00', $saved['opening_balance']);
        $url = "/api/v1/cash-accounts/{$saved['id']}";
        $this->postJson('/api/v1/cash-accounts', [...$payload, 'name' => 'pindi cash'])->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson('/api/v1/cash-accounts', [...$payload, 'name' => 'Sost', 'opening_balance' => '-1'])->assertUnprocessable()->assertJsonValidationErrors('opening_balance');
        $this->putJson($url, [...$payload, 'currency' => 'CNY', 'version' => 1])->assertOk();
        $this->putJson($url, [...$payload, 'version' => 2])->assertOk();

        CashEntry::factory()->create(['cash_account_id' => $saved['id']]);
        $this->putJson($url, [...$payload, 'currency' => 'CNY', 'version' => 3])->assertUnprocessable()->assertJsonValidationErrors('currency');
        $this->putJson($url, [...$payload, 'company_id' => Company::factory()->create()->id, 'version' => 3])->assertUnprocessable()->assertJsonValidationErrors('company_id');
        $this->deleteJson($url, ['version' => 3])->assertUnprocessable();
    }

    public function test_the_cash_book_shows_running_balances_a_period_and_one_persons_amanat(): void
    {
        $this->administrator();
        $pindi = $this->pindi('1000.00');
        $ali = Person::factory()->create(['name' => 'Ali']);
        $category = ExpenseCategory::factory()->create(['name' => 'Toll'])->id;
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_GIVEN, '300', ['person_id' => $ali->id, 'entry_date' => '2026-12-06']));
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_SPENT, '100', ['person_id' => $ali->id, 'expense_category_id' => $category, 'entry_date' => '2026-12-07']));
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_GIVEN, '50', ['person_id' => Person::factory()->create()->id, 'entry_date' => '2026-12-07']));
        $this->postJson('/api/v1/ledgers/vouchers', $this->payment($pindi, 'received', '500'))->assertCreated();
        $url = "/api/v1/cash/accounts/{$pindi->id}/book";

        $book = $this->getJson($url)->assertOk()->assertJsonPath('meta.total', 4)->json('data');
        $this->assertSame(['700.00', '700.00', '650.00', '1150.00'], array_column($book['entries'], 'office_balance'));
        $this->assertSame(['1000.00', '900.00', '900.00', '1400.00'], array_column($book['entries'], 'total_balance'));
        $this->assertSame('Ali · Toll', $book['entries'][1]['details']);
        $this->assertStringStartsWith('Nasir', $book['entries'][3]['details']);
        $this->assertSame(['500.00', '100.00', '1150.00', '250.00', '1400.00'], [$book['summary']['total_in'], $book['summary']['total_out'], $book['summary']['closing_office'], $book['summary']['closing_amanat'], $book['summary']['closing_total']]);

        $period = $this->getJson("$url?from=2026-12-07&to=2026-12-07&order=desc")->assertOk()->assertJsonPath('meta.total', 2)->json('data');
        $this->assertSame(['700.00', '300.00', '1000.00', '900.00'], [$period['summary']['opening_office'], $period['summary']['opening_amanat'], $period['summary']['opening_total'], $period['summary']['closing_total']]);
        $this->assertSame('650.00', $period['entries'][0]['office_balance']);

        $person = $this->getJson("$url?person_id={$ali->id}")->assertOk()->assertJsonPath('data.person_name', 'Ali')->json('data');
        $this->assertSame(['300.00', '200.00'], array_column($person['entries'], 'held'));
        $this->assertSame(['opening_held' => '0.00', 'given' => '300.00', 'returned' => '0.00', 'spent' => '100.00', 'held' => '200.00'], $person['summary']);
        $this->getJson("$url?person_id={$ali->id}&from=2026-12-07")->assertOk()->assertJsonPath('data.summary.opening_held', '300.00')->assertJsonPath('data.summary.held', '200.00');
    }

    public function test_company_totals_keep_cash_bank_and_currencies_apart(): void
    {
        $this->administrator();
        $ute = Company::factory()->create(['name' => 'United Trade Express']);
        $this->pindi('700.00', ['company_id' => $ute->id]);
        CashAccount::factory()->create(['company_id' => $ute->id, 'opening_balance' => '300.00']);
        CashAccount::factory()->create(['company_id' => $ute->id, 'opening_balance' => '50.00', 'currency' => 'CNY']);
        PersonBankAccount::factory()->create(['company_id' => $ute->id, 'opening_balance' => '900.00', 'currency' => 'PKR']);
        PersonBankAccount::factory()->create(['company_id' => $ute->id, 'opening_balance' => '20.00', 'currency' => 'USD']);

        $rows = collect($this->getJson('/api/v1/cash/summary')->assertOk()->json('data.companies'))->where('company_id', $ute->id)->keyBy('currency');
        $this->assertSame(['1000.00', '900.00'], [$rows['PKR']['cash'], $rows['PKR']['bank']]);
        $this->assertSame(['50.00', '0.00'], [$rows['CNY']['cash'], $rows['CNY']['bank']]);
        $this->assertSame(['0.00', '20.00'], [$rows['USD']['cash'], $rows['USD']['bank']]);

        $company = collect($this->getJson('/api/v1/ledgers/companies')->assertOk()->assertJsonPath('data.cash_balances_shown', true)->json('data.companies'))->firstWhere('id', $ute->id);
        $this->assertSame(['1000.00', '900.00'], [$company['own']['cash_balance'], $company['own']['bank_balance']]);
    }

    public function test_rights_decide_what_is_shown(): void
    {
        $this->administrator();
        $pindi = $this->pindi();
        $this->createRecord('cash-entries', $this->entry($pindi, CashEntry::AMANAT_GIVEN, '100', ['person_id' => Person::factory()->create(['name' => 'Ali'])->id]));
        $this->postJson('/api/v1/ledgers/vouchers', $this->payment($pindi, 'received', '500'))->assertCreated();
        $url = "/api/v1/cash/accounts/{$pindi->id}/book";

        $this->actingAs($this->operator(['people.view'], 'Outsider'))->getJson('/api/v1/cash/summary')->assertForbidden();
        $viewer = $this->operator(['cash-accounts.view'], 'Balance viewer');
        $entries = $this->actingAs($viewer)->getJson($url)->assertOk()->json('data.entries');
        $this->assertSame([null, null], array_column($entries, 'details'));
        $this->assertSame([null, null], array_column($entries, 'voucher_id'));
        $this->actingAs($viewer)->getJson('/api/v1/cash/summary')->assertOk()->assertJsonPath('data.bank_balances_shown', false);
        $this->actingAs($viewer)->postJson('/api/v1/cash-entries', $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '1'))->assertForbidden();

        RoleFieldPermission::create(['role_id' => $viewer->role_id, 'entity' => 'cash-accounts', 'field' => 'opening_balance', 'access' => 'hidden']);
        $this->actingAs($viewer->fresh())->getJson($url)->assertForbidden();
    }

    public function test_cash_entries_can_be_exported_and_a_change_reverted(): void
    {
        $this->administrator();
        $pindi = $this->pindi();
        $payload = $this->entry($pindi, CashEntry::OFFICE_EXPENSE, '10', ['expense_category_id' => ExpenseCategory::factory()->create(['name' => 'Toll'])->id]);
        $saved = $this->createRecord('cash-entries', $payload);
        $this->putJson("/api/v1/cash-entries/{$saved['id']}", [...$payload, 'amount' => '25', 'version' => 1])->assertOk();

        $csv = $this->get('/api/v1/exports/cash-entries')->assertOk()->streamedContent();
        $this->assertStringContainsString('Pindi Cash', $csv);
        $this->assertStringContainsString('08/12/2026', $csv);
        $event = AuditEvent::where(['entity' => 'cash-entries', 'action' => 'update'])->latest('id')->firstOrFail();
        $this->assertArrayNotHasKey('updated_by', $event->changes);
        $this->postJson("/api/v1/audit/{$event->id}/revert", [])->assertSuccessful();
        $this->assertDatabaseHas('cash_entries', ['id' => $saved['id'], 'amount' => '10.00']);
    }
}
