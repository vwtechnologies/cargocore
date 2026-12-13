<?php

namespace App\Models;

use App\Modules\Access\FieldAccess;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    protected $guarded = ['id'];

    /** @var array<string, true>|null */
    private ?array $effective = null;

    /** @var array<string, array<string, string>>|null */
    private ?array $fieldRules = null;

    protected $attributes = ['must_change_password' => false];

    protected $hidden = ['password', 'remember_token', 'two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at', 'must_change_password'];

    protected function casts(): array
    {
        return ['password' => 'hashed', 'email_verified_at' => 'datetime', 'two_factor_confirmed_at' => 'datetime', 'status' => 'boolean', 'must_change_password' => 'boolean', 'version' => 'integer'];
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function companies(): BelongsToMany
    {
        return $this->belongsToMany(Company::class);
    }

    public function isSuperAdmin(): bool
    {
        return $this->role?->name === 'Super Admin' && $this->role->status;
    }

    /** Admins and Super Admins are the only users who see form access and authorization. */
    public function isAdministrator(): bool
    {
        return in_array($this->role?->name, ['Super Admin', 'Admin'], true) && $this->role->status;
    }

    public function permissionOverrides(): HasMany
    {
        return $this->hasMany(UserPermissionOverride::class);
    }

    /**
     * The rights the role gives, with this user's own overrides applied. Super Admin is not limited by this list.
     *
     * @return list<string>
     */
    public function effectivePermissions(): array
    {
        $permissions = array_fill_keys($this->role?->permissions->pluck('name')->all() ?? [], true);
        foreach ($this->permissionOverrides()->with('permission')->get() as $override) {
            $permissions[$override->permission->name] = $override->allowed;
        }

        return array_keys(array_filter($permissions));
    }

    /** Checked against the database on every request, so a changed right applies to the user's next save. */
    public function permits(string $permission): bool
    {
        if (! $this->status || ! $this->role?->status) {
            return false;
        }
        if ($this->isSuperAdmin()) {
            return true;
        }
        $this->effective ??= array_fill_keys($this->effectivePermissions(), true);

        return isset($this->effective[$permission]);
    }

    /**
     * The fields this user can only read or cannot see, keyed by form and field. Worked out once per request.
     *
     * @return array<string, array<string, string>>
     */
    public function fieldRules(): array
    {
        if (! $this->status || ! $this->role?->status) {
            return [];
        }

        return $this->fieldRules ??= FieldAccess::rulesFor($this);
    }

    /** Forgets the rights worked out for this request, after they were changed. */
    public function forgetPermissions(): static
    {
        $this->effective = null;
        $this->fieldRules = null;
        $this->unsetRelation('role');

        return $this;
    }
}
