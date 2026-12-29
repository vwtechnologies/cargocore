<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Money moving in, out of or inside a cash account. Cash received from or paid to a party is not one of these: it is
 * a payment entry on the party's khata, which names the cash account.
 *
 * Amanat is cash given to a person for expenses. It leaves the office but stays in the account's Cash in Hand under
 * the person's name until they return it or say what they spent it on.
 */
class CashEntry extends Record
{
    public const OFFICE_EXPENSE = 'Office Expense';

    public const AMANAT_GIVEN = 'Amanat Given';

    public const AMANAT_RETURNED = 'Amanat Returned';

    public const AMANAT_SPENT = 'Amanat Spent';

    public const BANK_WITHDRAWAL = 'Withdrawn from Bank';

    public const BANK_DEPOSIT = 'Deposited in Bank';

    public const TRANSFER = 'Transfer Between Cash';

    public const TYPES = [
        self::OFFICE_EXPENSE, self::AMANAT_GIVEN, self::AMANAT_RETURNED, self::AMANAT_SPENT,
        self::BANK_WITHDRAWAL, self::BANK_DEPOSIT, self::TRANSFER,
    ];

    /** What each type does to the cash in the office: 1 adds the amount, -1 takes it away. */
    public const OFFICE_EFFECT = [
        self::OFFICE_EXPENSE => -1, self::AMANAT_GIVEN => -1, self::AMANAT_RETURNED => 1, self::AMANAT_SPENT => 0,
        self::BANK_WITHDRAWAL => 1, self::BANK_DEPOSIT => -1, self::TRANSFER => -1,
    ];

    /** What each type does to the amanat the person holds. */
    public const HOLDER_EFFECT = [self::AMANAT_GIVEN => 1, self::AMANAT_RETURNED => -1, self::AMANAT_SPENT => -1];

    /** Types that say what the money was spent on. */
    public const EXPENSE_TYPES = [self::OFFICE_EXPENSE, self::AMANAT_SPENT];

    /** Relations shown on each entry. */
    public const DETAIL_RELATIONS = ['cashAccount', 'toCashAccount', 'person.linkedPeople', 'bankAccount.branch.bank', 'expenseCategory', 'creator:id,name'];

    public const BANK_TYPES = [self::BANK_WITHDRAWAL, self::BANK_DEPOSIT];

    /** Who entered and last changed it is kept by the audit history and shown as a name. */
    protected $hidden = ['deleted_at', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return [...parent::casts(), 'entry_date' => 'date:Y-m-d'];
    }

    public function cashAccount(): BelongsTo
    {
        return $this->belongsTo(CashAccount::class);
    }

    /** The cash account a transfer goes into. */
    public function toCashAccount(): BelongsTo
    {
        return $this->belongsTo(CashAccount::class, 'to_cash_account_id');
    }

    /** Whoever the amanat is with. */
    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function bankAccount(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'person_bank_account_id');
    }

    public function expenseCategory(): BelongsTo
    {
        return $this->belongsTo(ExpenseCategory::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
