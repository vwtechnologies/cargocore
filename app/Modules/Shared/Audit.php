<?php

namespace App\Modules\Shared;

use App\Models\AuditEvent;
use App\Models\User;
use Illuminate\Support\Facades\Auth;

/**
 * Writes the audit history. Every change keeps each field's value before and after.
 *
 * - Secrets (passwords, tokens, two-factor codes) are never stored, only that they changed.
 * - Sensitive values (identity numbers, bank details, contact details, salaries…) are stored in full so a change can
 *   be reverted, and are shown only to users with the "Can See Sensitive Values" audit right.
 * - Anything written while a revert runs is recorded as a "revert" that points to the change it undid.
 */
class Audit
{
    /** Stored only as "[secret]". */
    public const SECRET_FIELDS = ['password', 'password_confirmation', 'remember_token', 'two_factor_secret', 'two_factor_recovery_codes', 'weboc_password', 'psw_password', 'portal_password'];

    /** Stored in full and masked for users without audit.sensitive. */
    public const SENSITIVE_FIELDS = ['path', 'sha256', 'cnic', 'ntn', 'strn', 'account_number', 'iban', 'document_number', 'salary', 'opening_balance', 'address', 'phone', 'mobile', 'email', 'contact_number', 'number', 'address_line_1', 'address_line_2', 'weboc_id', 'psw_id', 'phone_numbers', 'contact_numbers', 'mobile_numbers', 'comments', 'account_holder_cnic', 'account_ntn', 'authorized_signatory_cnic', 'second_signatory_cnic', 'third_signatory_cnic', 'mother_name', 'trade_hub_contact', 'trade_hub_email', 'trade_hub_address', 'mobile_number', 'mobile_number_2', 'contact_number_1', 'contact_number_2', 'contact_number_3', 'sms_number_1', 'sms_number_2', 'account_email', 'internet_banking_link_1', 'internet_banking_link_2', 'internet_banking_link_3', 'internet_banking_username'];

    /** What is stored in place of a secret. */
    public const SECRET = '[secret]';

    /** What older history holds where a value was not recorded. */
    public const REDACTED = '[redacted]';

    /** What users without audit.sensitive see in place of a sensitive value. */
    public const HIDDEN = '[hidden]';

    private static ?int $revertingFrom = null;

    /** @var ?list<AuditEvent> The entries written while a save is being checked for authorization. */
    private static ?array $captured = null;

    /** @var ?array{inputter_id: int, authorizer_id: int, pending_change_id: int} The held change being applied, if any. */
    private static ?array $authorizing = null;

    public static function record(string $action, string $entity, ?int $recordId, array $before = [], array $after = [], ?int $companyId = null, ?string $label = null, ?int $actorId = null): AuditEvent
    {
        $changes = [];
        foreach (array_unique([...array_keys($before), ...array_keys($after)]) as $key) {
            if (in_array($key, ['created_at', 'updated_at', 'default_guard', 'primary_guard'], true) || ($before[$key] ?? null) === ($after[$key] ?? null)) {
                continue;
            }
            $secret = in_array($key, self::SECRET_FIELDS, true);
            $changes[$key] = ['before' => $secret ? self::SECRET : ($before[$key] ?? null), 'after' => $secret ? self::SECRET : ($after[$key] ?? null)];
        }

        $event = AuditEvent::create([
            'user_id' => $actorId ?? self::$authorizing['inputter_id'] ?? Auth::id(), 'company_id' => $companyId, 'action' => self::$revertingFrom ? 'revert' : $action, 'entity' => $entity,
            'record_id' => $recordId, 'record_label' => $label, 'changes' => $changes, 'reverted_from_id' => self::$revertingFrom,
            'pending_change_id' => self::$authorizing['pending_change_id'] ?? null, 'authorized_by' => self::$authorizing['authorizer_id'] ?? null,
            'ip_address' => app()->runningInConsole() ? null : request()->ip(),
        ]);
        if (self::$captured !== null) {
            self::$captured[] = $event;
        }

        return $event;
    }

    /**
     * Runs a save and returns its result with the history entries it wrote, so the save can be held for authorization.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return array{0: T, 1: list<AuditEvent>}
     */
    public static function capturing(callable $callback): array
    {
        $previous = self::$captured;
        self::$captured = [];
        try {
            $result = $callback();

            return [$result, self::$captured];
        } finally {
            self::$captured = $previous;
        }
    }

    /**
     * Applies a held change so its history entries name the inputter as the one who made it and the authorizer as the
     * one who approved it.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public static function authorizing(int $pendingChangeId, int $inputterId, int $authorizerId, callable $callback): mixed
    {
        $previous = self::$authorizing;
        self::$authorizing = ['inputter_id' => $inputterId, 'authorizer_id' => $authorizerId, 'pending_change_id' => $pendingChangeId];
        try {
            return $callback();
        } finally {
            self::$authorizing = $previous;
        }
    }

    /**
     * Runs a revert so everything it writes to the history is recorded as a revert of the given change.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public static function reverting(int $eventId, callable $callback): mixed
    {
        $previous = self::$revertingFrom;
        self::$revertingFrom = $eventId;
        try {
            return $callback();
        } finally {
            self::$revertingFrom = $previous;
        }
    }

    public static function isSensitive(string $key): bool
    {
        return in_array($key, self::SENSITIVE_FIELDS, true);
    }

    /** Whether the history holds the real value, so it can be shown and restored. */
    public static function isRecorded(mixed $value): bool
    {
        return $value !== self::SECRET && $value !== self::REDACTED;
    }

    /**
     * The changes as the viewer may see them: sensitive values are hidden unless they hold audit.sensitive.
     *
     * @param  array<string, array{before: mixed, after: mixed}>  $changes
     * @return array<string, array{before: mixed, after: mixed}>
     */
    public static function visibleChanges(array $changes, User $viewer): array
    {
        if ($viewer->permits('audit.sensitive')) {
            return $changes;
        }
        foreach ($changes as $key => $change) {
            if (self::isSensitive($key)) {
                $changes[$key] = [
                    'before' => self::mask($change['before'] ?? null),
                    'after' => self::mask($change['after'] ?? null),
                ];
            }
        }

        return $changes;
    }

    private static function mask(mixed $value): mixed
    {
        return $value === null || $value === '' || ! self::isRecorded($value) ? $value : self::HIDDEN;
    }
}
