<?php

namespace App\Modules\Appearance;

use App\Models\Setting;
use Throwable;

/**
 * System-wide appearance: fonts, font sizes and colours for each part of the
 * interface. Every setting is optional; a blank setting keeps the built-in look.
 *
 * Saved values become CSS custom properties (--ap-{name}) plus a matching token
 * in the <html data-ap> attribute, which switches on the rules in app.css.
 */
class Appearance
{
    public const KEY = 'appearance';

    /**
     * @var array<string, array{label: string, description: string}>
     */
    public const GROUPS = [
        'theme' => ['label' => 'Theme Colours', 'description' => 'Brand colour, page and panel backgrounds, header bars and borders.'],
        'text' => ['label' => 'General Text', 'description' => 'The base font and size used across the whole system. Other sizes scale with it.'],
        'headings' => ['label' => 'Headings', 'description' => 'Page titles and section headings.'],
        'labels' => ['label' => 'Field Labels', 'description' => 'The labels above input fields.'],
        'inputs' => ['label' => 'Input Fields', 'description' => 'Text boxes, dropdowns and text areas.'],
        'tables' => ['label' => 'Tables & Lists', 'description' => 'Rows and column headings in lists and tables.'],
        'buttons' => ['label' => 'Buttons', 'description' => 'Action buttons such as Save, Edit and New.'],
        'menu' => ['label' => 'Navigation Menu', 'description' => 'The top menu, its dropdowns and the mobile side menu.'],
    ];

    /**
     * @var array<string, array{group: string, label: string, type: 'font'|'size'|'color', default: string|int, min?: int, max?: int}>
     */
    public const FIELDS = [
        'theme_color' => ['group' => 'theme', 'label' => 'Theme Colour', 'type' => 'color', 'default' => '#157a4f'],
        'page_background' => ['group' => 'theme', 'label' => 'Page Background', 'type' => 'color', 'default' => '#f7faf8'],
        'panel_background' => ['group' => 'theme', 'label' => 'Panel & Card Background', 'type' => 'color', 'default' => '#ffffff'],
        'header_background' => ['group' => 'theme', 'label' => 'Menu & Panel Header Background', 'type' => 'color', 'default' => '#002212'],
        'header_text' => ['group' => 'theme', 'label' => 'Panel Header Text Colour', 'type' => 'color', 'default' => '#ffffff'],
        'border_color' => ['group' => 'theme', 'label' => 'Border Colour', 'type' => 'color', 'default' => '#e2e9e5'],
        'text_font' => ['group' => 'text', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'text_size' => ['group' => 'text', 'label' => 'Font Size', 'type' => 'size', 'min' => 11, 'max' => 22, 'default' => 14],
        'text_color' => ['group' => 'text', 'label' => 'Text Colour', 'type' => 'color', 'default' => '#243a30'],
        'heading_font' => ['group' => 'headings', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'heading_size' => ['group' => 'headings', 'label' => 'Page Title Size', 'type' => 'size', 'min' => 14, 'max' => 40, 'default' => 22],
        'heading_color' => ['group' => 'headings', 'label' => 'Heading Colour', 'type' => 'color', 'default' => '#0f2519'],
        'label_font' => ['group' => 'labels', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'label_size' => ['group' => 'labels', 'label' => 'Font Size', 'type' => 'size', 'min' => 10, 'max' => 22, 'default' => 13],
        'label_color' => ['group' => 'labels', 'label' => 'Label Colour', 'type' => 'color', 'default' => '#243a30'],
        'input_font' => ['group' => 'inputs', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'input_size' => ['group' => 'inputs', 'label' => 'Font Size', 'type' => 'size', 'min' => 11, 'max' => 22, 'default' => 14],
        'input_color' => ['group' => 'inputs', 'label' => 'Text Colour', 'type' => 'color', 'default' => '#0f2519'],
        'input_background' => ['group' => 'inputs', 'label' => 'Background', 'type' => 'color', 'default' => '#ffffff'],
        'input_border' => ['group' => 'inputs', 'label' => 'Border Colour', 'type' => 'color', 'default' => '#cbd8d0'],
        'table_font' => ['group' => 'tables', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'table_size' => ['group' => 'tables', 'label' => 'Font Size', 'type' => 'size', 'min' => 10, 'max' => 20, 'default' => 13],
        'table_color' => ['group' => 'tables', 'label' => 'Text Colour', 'type' => 'color', 'default' => '#566960'],
        'button_font' => ['group' => 'buttons', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'button_size' => ['group' => 'buttons', 'label' => 'Font Size', 'type' => 'size', 'min' => 11, 'max' => 20, 'default' => 13],
        'menu_font' => ['group' => 'menu', 'label' => 'Font', 'type' => 'font', 'default' => 'tahoma'],
        'menu_size' => ['group' => 'menu', 'label' => 'Font Size', 'type' => 'size', 'min' => 11, 'max' => 22, 'default' => 14],
        'menu_color' => ['group' => 'menu', 'label' => 'Menu Text Colour', 'type' => 'color', 'default' => '#d6dcd9'],
    ];

    /**
     * Fonts installed on Windows and macOS, each with fallbacks so no download is needed.
     *
     * @var array<string, array{label: string, stack: string}>
     */
    public const FONTS = [
        'tahoma' => ['label' => 'Tahoma', 'stack' => 'Tahoma, Verdana, "DejaVu Sans", "Segoe UI", sans-serif'],
        'verdana' => ['label' => 'Verdana', 'stack' => 'Verdana, Geneva, "DejaVu Sans", sans-serif'],
        'system' => ['label' => 'System UI (Segoe UI / San Francisco)', 'stack' => 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'],
        'arial' => ['label' => 'Arial', 'stack' => 'Arial, Helvetica, "Liberation Sans", sans-serif'],
        'calibri' => ['label' => 'Calibri', 'stack' => 'Calibri, Carlito, "Segoe UI", Arial, sans-serif'],
        'trebuchet' => ['label' => 'Trebuchet MS', 'stack' => '"Trebuchet MS", "Lucida Grande", "Lucida Sans", sans-serif'],
        'georgia' => ['label' => 'Georgia', 'stack' => 'Georgia, "Times New Roman", serif'],
        'times' => ['label' => 'Times New Roman', 'stack' => '"Times New Roman", Times, "Liberation Serif", serif'],
        'courier' => ['label' => 'Courier New', 'stack' => '"Courier New", Courier, "Liberation Mono", monospace'],
        'consolas' => ['label' => 'Consolas', 'stack' => 'Consolas, ui-monospace, Menlo, "Liberation Mono", monospace'],
    ];

    /**
     * @return array<string, mixed>
     */
    public static function rules(): array
    {
        $rules = ['values' => 'present|array'];
        foreach (self::FIELDS as $key => $field) {
            $rules["values.$key"] = match ($field['type']) {
                'font' => ['nullable', 'string', 'in:'.implode(',', array_keys(self::FONTS))],
                'size' => ['nullable', 'integer', 'min:'.$field['min'], 'max:'.$field['max']],
                'color' => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            };
        }

        return $rules;
    }

    /**
     * Keeps only known, filled-in settings, with colours in lowercase.
     *
     * @param  array<string, mixed>  $values
     * @return array<string, string|int>
     */
    public static function clean(array $values): array
    {
        $clean = [];
        foreach (self::FIELDS as $key => $field) {
            $value = $values[$key] ?? null;
            if ($value === null || $value === '') {
                continue;
            }
            $clean[$key] = match ($field['type']) {
                'size' => (int) $value,
                'color' => strtolower((string) $value),
                'font' => (string) $value,
            };
        }

        return $clean;
    }

    public static function setting(): ?Setting
    {
        return Setting::where('key', self::KEY)->first();
    }

    /**
     * The saved settings. Falls back to the built-in look if they cannot be read
     * (for example before the settings migration has been run).
     *
     * @return array<string, string|int>
     */
    public static function current(): array
    {
        try {
            return self::clean(self::setting()?->value ?? []);
        } catch (Throwable) {
            return [];
        }
    }

    /**
     * @param  array<string, string|int>  $values
     * @return array<string, string>
     */
    public static function variables(array $values): array
    {
        $variables = [];
        foreach (self::clean($values) as $key => $value) {
            $variables['--ap-'.str_replace('_', '-', $key)] = match (self::FIELDS[$key]['type']) {
                'size' => $value.'px',
                'font' => self::FONTS[$value]['stack'],
                'color' => (string) $value,
            };
        }

        return $variables;
    }

    /**
     * The attributes for the <html> element, so the first paint already uses the saved look.
     *
     * @return array{tokens: string, style: string}
     */
    public static function document(): array
    {
        $variables = self::variables(self::current());
        $style = implode(';', array_map(fn (string $name, string $value): string => "$name:$value", array_keys($variables), $variables));

        return ['tokens' => implode(' ', array_map(fn (string $name): string => substr($name, 5), array_keys($variables))), 'style' => $style];
    }

    /**
     * @return array{values: array<string, string|int>, version: int, groups: array<string, array{label: string, description: string}>, fields: list<array<string, mixed>>, fonts: list<array{id: string, label: string, stack: string}>}
     */
    public static function payload(): array
    {
        $setting = self::setting();

        return [
            'values' => self::clean($setting?->value ?? []),
            'version' => $setting?->version ?? 0,
            'groups' => self::GROUPS,
            'fields' => array_map(fn (string $key, array $field): array => ['key' => $key] + $field, array_keys(self::FIELDS), self::FIELDS),
            'fonts' => array_map(fn (string $id, array $font): array => ['id' => $id] + $font, array_keys(self::FONTS), self::FONTS),
        ];
    }
}
