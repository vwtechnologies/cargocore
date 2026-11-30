<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Role;
use App\Models\User;
use Tests\ErpTestCase;

class AppearanceSettingsTest extends ErpTestCase
{
    public function test_super_admin_saves_appearance_and_every_page_and_session_uses_it(): void
    {
        $this->administrator();
        $this->getJson('/api/v1/appearance')->assertOk()
            ->assertJsonPath('data.values', [])
            ->assertJsonPath('data.version', 0)
            ->assertJsonPath('data.fields.0.key', 'theme_color');

        $this->putJson('/api/v1/appearance', ['values' => ['theme_color' => '#AA3300', 'label_size' => 16, 'input_font' => 'georgia', 'text_color' => null], 'version' => 0])
            ->assertOk()
            ->assertJsonPath('data.values', ['theme_color' => '#aa3300', 'label_size' => 16, 'input_font' => 'georgia'])
            ->assertJsonPath('data.version', 1);
        $this->assertSame(['theme_color' => ['before' => null, 'after' => '#aa3300'], 'label_size' => ['before' => null, 'after' => 16], 'input_font' => ['before' => null, 'after' => 'georgia']], AuditEvent::where('entity', 'appearance')->sole()->changes);

        $this->getJson('/api/v1/session')->assertOk()
            ->assertJsonPath('appearance.--ap-theme-color', '#aa3300')
            ->assertJsonPath('appearance.--ap-label-size', '16px')
            ->assertJsonPath('appearance.--ap-input-font', 'Georgia, "Times New Roman", serif');
        $page = $this->get('/companies')->assertOk()->getContent();
        $this->assertStringContainsString('data-ap="theme-color label-size input-font"', $page);
        $this->assertStringContainsString('--ap-theme-color:#aa3300;--ap-label-size:16px;', $page);

        $this->putJson('/api/v1/appearance', ['values' => [], 'version' => 0])->assertStatus(409);
        $this->putJson('/api/v1/appearance', ['values' => [], 'version' => 1])->assertOk()->assertJsonPath('data.values', []);
        $this->assertStringNotContainsString('data-ap=', $this->get('/')->assertOk()->getContent());
    }

    public function test_values_are_validated_so_only_safe_css_reaches_the_page(): void
    {
        $this->administrator();
        $this->putJson('/api/v1/appearance', ['values' => ['theme_color' => 'red;}body{display:none', 'label_size' => 99, 'input_font' => 'Comic Sans', 'heading_size' => 13], 'version' => 0])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['values.theme_color', 'values.label_size', 'values.input_font', 'values.heading_size']);
        $this->putJson('/api/v1/appearance', ['values' => ['theme_color' => '#123456', 'unknown_setting' => 'x'], 'version' => 0])
            ->assertOk()->assertJsonPath('data.values', ['theme_color' => '#123456']);
    }

    public function test_only_super_admin_has_appearance_until_a_role_is_granted_it(): void
    {
        $this->administrator();
        $admin = User::factory()->create(['role_id' => Role::where('name', 'Admin')->firstOrFail()->id]);
        $this->assertFalse(Role::where('name', 'Admin')->firstOrFail()->permissions()->where('name', 'like', 'appearance.%')->exists());
        $this->actingAs($admin);
        $this->assertNotContains('appearance.view', $this->getJson('/api/v1/session')->assertOk()->json('permissions'));
        $this->getJson('/api/v1/appearance')->assertForbidden();
        $this->putJson('/api/v1/appearance', ['values' => [], 'version' => 0])->assertForbidden();

        $viewer = $this->operator(['appearance.view'], 'Appearance Viewer');
        $this->actingAs($viewer);
        $this->getJson('/api/v1/appearance')->assertOk();
        $this->putJson('/api/v1/appearance', ['values' => ['theme_color' => '#123456'], 'version' => 0])->assertForbidden();
    }
}
