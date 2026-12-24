<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A company we trade with as an exporter, consignee, beneficiary and/or client. The party is a company from Companies
 * with its party types; its address, contacts, owners and bank accounts are the company's own, so forms that use the
 * party (such as the IFI form) fill in from the company and its owners.
 */
class TradeParty extends Record
{
    use HasDisplaySequence;

    public const PARTY_TYPES = ['Exporter', 'Consignee', 'Beneficiary', 'Client'];

    /** What is loaded to describe the party's company: its contacts, emails, addresses and owners. */
    public const DETAIL_RELATIONS = ['company.contacts', 'company.emails', 'company.addresses.city', 'company.addresses.country', 'company.owners.person.contacts'];

    protected function casts(): array
    {
        return [...parent::casts(), 'party_types' => 'array'];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
