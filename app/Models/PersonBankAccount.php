<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PersonBankAccount extends Record
{
    use HasDisplaySequence;

    /** @var list<string> */
    public const CATEGORIES = ['is_cheque', 'is_beneficiary', 'is_employee', 'is_company', 'is_our_account', 'is_other'];

    /** The categories in the order they are shown everywhere: our account, cheque, beneficiary, employee, company, other. */
    public const CATEGORIES_IN_ORDER = ['is_our_account', 'is_cheque', 'is_beneficiary', 'is_employee', 'is_company', 'is_other'];

    /** @var list<string> How often the bank emails a statement; more than one can be ticked. */
    public const STATEMENT_PERIODS = ['Per Transaction', 'Monthly', 'Quarterly', 'Half Yearly', 'Yearly'];

    /** @var list<string> Which transactions the bank sends an SMS alert for. */
    public const SMS_ALERTS = ['Essential', 'All Transactions'];

    public const HELD_INDIVIDUAL = 'Individual';

    public const HELD_JOINT = 'Joint Account';

    public const HELD_FIRM = 'Company / Firm Account';

    /** @var list<string> Who holds the account: one person, several people together, or a company / firm. */
    public const HOLDING_TYPES = [self::HELD_INDIVIDUAL, self::HELD_JOINT, self::HELD_FIRM];

    /** @var list<string> The people linked from Person Info. The first is the main holder, whom statements and ledgers follow. */
    public const LINKED_PEOPLE = ['person_id', 'second_person_id', 'third_person_id'];

    /** @var list<string> The CNICs typed on the account as the bank has them. */
    public const CNICS = ['account_holder_cnic', 'authorized_signatory_cnic', 'second_signatory_cnic', 'third_signatory_cnic'];

    /** @var list<string> How a signatory operates the account. */
    public const SIGNATORY_TYPES = ['Single Primary', 'Joint Primary', 'Joint Secondary', 'Joint Both Must', 'Mandate'];

    /** @var list<string> The names that make up the account's signatories. */
    public const SIGNATORY_NAMES = ['authorized_signatory_name', 'second_signatory_name', 'third_signatory_name'];

    /** @var list<string> Whose signatures the bank needs on a cheque when there is more than one signatory. */
    public const SIGNING_RULES = ['Any One Can Sign', 'Both / All Must Sign'];

    /** @var list<string> */
    public const BANKING_STATUSES = ['Activated', 'Not Activated', 'Temporarily Blocked', 'Blocked'];

    /** @var list<string> The internet banking logins active on the account; more than one can be ticked. */
    public const BANKING_TYPES = ['Normal', 'App', 'Web', 'Business', 'Corporate'];

    /** @var list<string> */
    public const BANKING_LINKS = ['internet_banking_link_1', 'internet_banking_link_2', 'internet_banking_link_3'];

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            ...array_fill_keys(self::CATEGORIES, 'boolean'),
            'opening_balance_date' => 'date:Y-m-d',
            'account_opening_date' => 'date:Y-m-d',
            'sms_number_1_with_balance' => 'boolean',
            'sms_number_2_with_balance' => 'boolean',
            'email_statement_periods' => 'array',
            'internet_banking_types' => 'array',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function companyAddress(): BelongsTo
    {
        return $this->belongsTo(CompanyAddress::class);
    }

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function secondPerson(): BelongsTo
    {
        return $this->belongsTo(Person::class, 'second_person_id');
    }

    public function thirdPerson(): BelongsTo
    {
        return $this->belongsTo(Person::class, 'third_person_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(BankBranch::class, 'bank_branch_id');
    }

    public function statements(): HasMany
    {
        return $this->hasMany(BankStatement::class);
    }
}
