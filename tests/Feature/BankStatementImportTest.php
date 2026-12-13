<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BankStatement;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\ErpTestCase;

class BankStatementImportTest extends ErpTestCase
{
    /** @var array{person_id?: int} */
    private array $owner = [];

    private const CSV = "Date,Description,Debit,Credit,Balance\n01/10/2026,Opening deposit,,5000.00,5000.00\n";

    /**
     * A bank account of a person, which the next payloads import statements for.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function importAccount(array $attributes = []): PersonBankAccount
    {
        $account = PersonBankAccount::factory()->create($attributes);
        $this->owner = $this->statementOwner($account);

        return $account;
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = [], ?array $lines = null): array
    {
        return array_replace($this->owner, [
            'file' => UploadedFile::fake()->createWithContent('october.csv', self::CSV),
            'period_from' => '2026-10-01',
            'period_to' => '2026-10-31',
            'category' => 'is_our_account',
            'notes' => 'October statement',
            'column_mapping' => json_encode(['transaction_date' => 'Date', 'description' => 'Description']),
            'lines' => json_encode($lines ?? [
                ['transaction_date' => '2026-10-01', 'value_date' => null, 'description' => 'Opening deposit', 'reference' => '', 'debit' => null, 'credit' => '5000.00', 'balance' => '5000.00'],
                ['transaction_date' => '2026-10-05', 'value_date' => '2026-10-06', 'description' => 'Cheque 1001', 'reference' => '1001', 'debit' => '1200.5', 'credit' => null, 'balance' => '3799.50'],
                ['transaction_date' => '2026-10-31', 'value_date' => null, 'description' => 'Profit', 'reference' => null, 'debit' => null, 'credit' => '0.10', 'balance' => '3799.60'],
            ]),
        ], $overrides);
    }

    public function test_statement_is_imported_with_lines_totals_file_and_audit(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = $this->importAccount(['is_our_account' => true, 'is_cheque' => true]);

        $statement = $this->post("/api/v1/bank-accounts/{$account->id}/statements", $this->payload(), ['Accept' => 'application/json'])->assertCreated()
            ->assertJsonPath('data.line_count', 3)
            ->assertJsonPath('data.total_debit', '1200.50')
            ->assertJsonPath('data.total_credit', '5000.10')
            ->assertJsonPath('data.opening_balance', '0.00')
            ->assertJsonPath('data.closing_balance', '3799.60')
            ->assertJsonPath('data.category', 'is_our_account')
            ->assertJsonPath('data.original_name', 'october.csv')
            ->assertJsonMissingPath('data.path')
            ->json('data');

        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.imported_by_name', auth()->user()->name);
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements/{$statement['id']}")->assertOk()
            ->assertJsonCount(3, 'data.lines')
            ->assertJsonPath('data.lines.1.reference', '1001')
            ->assertJsonPath('data.lines.1.value_date', '2026-10-06')
            ->assertJsonPath('data.lines.1.debit', '1200.50')
            ->assertJsonPath('data.lines.0.reference', null);
        $download = $this->get("/api/v1/bank-accounts/{$account->id}/statements/{$statement['id']}/download")->assertOk();
        $this->assertSame(self::CSV, $download->streamedContent());
        $this->assertStringContainsString('october.csv', (string) $download->headers->get('Content-Disposition'));
        $this->assertSame(['import', 'download'], AuditEvent::where('entity', 'bank-statements')->orderBy('id')->pluck('action')->all());

        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $this->payload(), ['Accept' => 'application/json'])->assertUnprocessable();
        $this->deleteJson("/api/v1/bank-accounts/{$account->id}/statements/{$statement['id']}", ['version' => 99])->assertStatus(409);
        $this->deleteJson("/api/v1/bank-accounts/{$account->id}/statements/{$statement['id']}", ['version' => 1])->assertNoContent();
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertOk()->assertJsonCount(0, 'data');
        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $this->payload(), ['Accept' => 'application/json'])->assertCreated();
    }

    public function test_rows_categories_and_files_are_checked_before_anything_is_stored(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = $this->importAccount(['is_our_account' => true]);
        $url = "/api/v1/bank-accounts/{$account->id}/statements";
        $headers = ['Accept' => 'application/json'];
        $line = ['transaction_date' => '2026-10-02', 'value_date' => null, 'description' => 'Fee', 'reference' => null, 'debit' => '10.00', 'credit' => null, 'balance' => null];

        $this->post($url, $this->payload(['category' => 'is_cheque']), $headers)->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->post($url, $this->payload(['category' => '']), $headers)->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->post($url, $this->payload(['category' => ['is_our_account']]), $headers)->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->post($url, $this->payload(['period_to' => '2026-09-30']), $headers)->assertUnprocessable()->assertJsonValidationErrors('period_to');
        $this->post($url, $this->payload(['file' => UploadedFile::fake()->createWithContent('fake.pdf', 'not a pdf')]), $headers)->assertUnprocessable();
        $this->post($url, $this->payload(['file' => UploadedFile::fake()->createWithContent('photo.png', 'x')]), $headers)->assertUnprocessable()->assertJsonValidationErrors('file');

        $errors = $this->post($url, $this->payload([], [
            ['transaction_date' => '2026-11-01'] + $line,
            ['debit' => null] + $line,
            ['debit' => '-5'] + $line,
            ['description' => ''] + $line,
            ['debit' => '1,000'] + $line,
        ]), $headers)->assertUnprocessable()->json('errors');
        $this->assertSame('Row 1: the date is after the statement period.', $errors['lines.0.transaction_date'][0]);
        $this->assertSame('Row 2: enter a debit or a credit amount.', $errors['lines.1.debit'][0]);
        $this->assertArrayHasKey('lines.2.debit', $errors);
        $this->assertArrayHasKey('lines.3.description', $errors);
        $this->assertArrayHasKey('lines.4.debit', $errors);
        $this->post($url, $this->payload([], []), $headers)->assertUnprocessable();

        $this->assertSame(0, BankStatement::count());
        $this->assertSame([], Storage::disk('local')->allFiles());

        $pdf = UploadedFile::fake()->createWithContent('october.pdf', "%PDF-1.4\n%test");
        $this->post($url, $this->payload(['file' => $pdf], [$line]), $headers)->assertCreated()->assertJsonPath('data.mime_type', 'application/pdf')->assertJsonPath('data.opening_balance', null);
        $this->assertCount(1, Storage::disk('local')->allFiles());
    }

    public function test_account_without_categories_cannot_import_statements(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = $this->importAccount();
        $payload = $this->payload();
        $url = "/api/v1/bank-accounts/{$account->id}/statements";
        $this->post($url, $payload, ['Accept' => 'application/json'])->assertUnprocessable()
            ->assertJsonValidationErrors(['category' => 'This bank account has no account category. Edit the bank account and tick its account categories first.']);
        unset($payload['category']);
        $this->post($url, $payload, ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->assertSame(0, BankStatement::count());
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_overview_lists_every_account_with_categories_and_statement_counts(): void
    {
        $this->administrator();
        $withStatements = PersonBankAccount::factory()->create(['account_title' => 'Alpha Current', 'is_our_account' => true, 'is_cheque' => true]);
        $empty = PersonBankAccount::factory()->create(['account_title' => 'Beta Payroll', 'is_employee' => true]);
        BankStatement::factory()->create(['person_bank_account_id' => $withStatements->id, 'category' => 'is_our_account', 'period_from' => '2026-09-01', 'period_to' => '2026-09-30']);
        BankStatement::factory()->create(['person_bank_account_id' => $withStatements->id, 'category' => 'is_cheque', 'period_from' => '2026-10-01', 'period_to' => '2026-10-31']);
        BankStatement::factory()->create(['person_bank_account_id' => $withStatements->id, 'period_from' => '2026-11-01', 'period_to' => '2026-11-30'])->delete();

        $accounts = collect($this->getJson('/api/v1/bank-statements/accounts')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame(2, $accounts[$withStatements->id]['statements_count']);
        $this->assertStringStartsWith('2026-10-31', $accounts[$withStatements->id]['statements_max_period_to']);
        $this->assertTrue($accounts[$withStatements->id]['is_our_account']);
        $this->assertTrue($accounts[$withStatements->id]['is_cheque']);
        $this->assertSame(0, $accounts[$empty->id]['statements_count']);
        $this->assertTrue($accounts[$empty->id]['is_employee']);
        $this->assertArrayHasKey('bank_name', $accounts[$empty->id]);
        $this->assertSame($withStatements->person->name, $accounts[$withStatements->id]['person_name']);
        $this->assertArrayNotHasKey('person', $accounts[$withStatements->id]);
        $this->assertEquals(['is_cheque' => 1, 'is_our_account' => 1], $accounts[$withStatements->id]['statement_categories']);
        $this->assertEquals([], $accounts[$empty->id]['statement_categories']);

        $this->actingAs($this->operator(['person-accounts.view'], 'Accounts Only'));
        $this->getJson('/api/v1/bank-statements/accounts')->assertForbidden();
    }

    public function test_admin_has_statement_access_and_other_roles_need_it_granted(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = PersonBankAccount::factory()->create(['is_our_account' => true]);
        $statement = BankStatement::factory()->create(['person_bank_account_id' => $account->id]);
        $this->assertEqualsCanonicalizing(['bank-statements.view', 'bank-statements.create', 'bank-statements.delete', 'bank-statements.authorize_self', 'bank-statements.input_authorized', 'bank-statements.authorize_others'], Role::where('name', 'Admin')->firstOrFail()->permissions()->where('name', 'like', 'bank-statements.%')->pluck('name')->all());

        $this->actingAs(User::factory()->create(['role_id' => Role::where('name', 'Admin')->firstOrFail()->id]));
        $this->assertContains('bank-statements.create', $this->getJson('/api/v1/session')->assertOk()->json('permissions'));
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($this->operator(['person-accounts.view', 'bank-statements.view'], 'Statement Viewer'));
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertOk();
        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $this->payload(), ['Accept' => 'application/json'])->assertForbidden();
        $this->deleteJson("/api/v1/bank-accounts/{$account->id}/statements/{$statement->id}", ['version' => 1])->assertForbidden();

        $this->actingAs($this->operator(['person-accounts.view'], 'Accounts Only'));
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertForbidden();

        $this->actingAs($this->operator(['bank-statements.view'], 'Statements Only'));
        $this->getJson("/api/v1/bank-accounts/{$account->id}/statements")->assertForbidden();
    }

    public function test_statement_is_imported_for_the_accounts_person_without_a_business_role(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = $this->importAccount(['is_our_account' => true]);
        $url = "/api/v1/bank-accounts/{$account->id}/statements";
        $headers = ['Accept' => 'application/json'];
        $other = Person::factory()->create();

        $this->post($url, $this->payload(['person_id' => null]), $headers)->assertUnprocessable()->assertJsonValidationErrors('person_id');
        $this->post($url, $this->payload(['person_id' => $other->id]), $headers)->assertUnprocessable()->assertJsonValidationErrors('person_id');
        $this->assertSame(0, BankStatement::count());

        $statement = $this->post($url, $this->payload(['person_classification_id' => PersonClassification::factory()->create()->id]), $headers)->assertCreated()
            ->assertJsonPath('data.person_id', $account->person_id)
            ->assertJsonPath('data.person_name', $account->person->name)
            ->assertJsonMissingPath('data.person_classification_id')
            ->assertJsonMissingPath('data.business_role_name')
            ->json('data');
        $this->assertDatabaseHas('bank_statements', ['id' => $statement['id'], 'person_classification_id' => null]);
        $this->getJson($url)->assertOk()->assertJsonMissingPath('data.0.business_role_name');
    }

    public function test_inactive_people_and_bank_accounts_are_not_offered_or_accepted_for_new_imports(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = $this->importAccount(['account_title' => 'Active Current', 'is_our_account' => true]);
        $closed = PersonBankAccount::factory()->create(['person_id' => $account->person_id, 'account_title' => 'Closed Savings', 'is_our_account' => true, 'status' => false]);
        $headers = ['Accept' => 'application/json'];

        $options = $this->getJson("/api/v1/bank-statements/people/{$account->person_id}/import-options")->assertOk()->json('data');
        $this->assertSame(['Active Current'], array_column($options['accounts'], 'account_title'));
        $this->post("/api/v1/bank-accounts/{$closed->id}/statements", $this->payload(), $headers)->assertUnprocessable()
            ->assertJsonValidationErrors(['person_bank_account_id' => 'This bank account is inactive. Statements can only be imported into an active bank account.']);

        $account->person->update(['status' => false]);
        $this->getJson("/api/v1/bank-statements/people/{$account->person_id}/import-options")->assertUnprocessable()
            ->assertJsonFragment(['message' => 'This person is inactive. Statements can only be imported for an active person.']);
        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $this->payload(), $headers)->assertUnprocessable()
            ->assertJsonValidationErrors(['person_id' => 'This person is inactive. Statements can only be imported for an active person.']);
        $this->assertSame(0, BankStatement::count());
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_import_options_list_the_persons_bank_accounts_with_their_categories(): void
    {
        $this->administrator();
        $account = $this->importAccount(['account_title' => 'Nasir Current', 'is_our_account' => true]);
        PersonBankAccount::factory()->create(['account_title' => 'Someone Else']);

        $options = $this->getJson("/api/v1/bank-statements/people/{$account->person_id}/import-options")->assertOk()->json('data');
        $this->assertSame($account->person_id, $options['person']['id']);
        $this->assertSame(['Nasir Current'], array_column($options['accounts'], 'account_title'));
        $this->assertTrue($options['accounts'][0]['is_our_account']);
        $this->assertArrayHasKey('bank_name', $options['accounts'][0]);
        $this->assertArrayNotHasKey('roles', $options);

        $this->actingAs($this->operator(['person-accounts.view', 'bank-statements.view', 'people.view'], 'Statement Viewer'));
        $this->getJson("/api/v1/bank-statements/people/{$account->person_id}/import-options")->assertForbidden();
    }
}
