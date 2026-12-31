/** Put on a field that Enter should pass over, such as the display sequence. It can still be clicked or tabbed into. */
export const skipOnEnter = { "data-skip-enter": true };

/** The field Enter moves to from the current one, passing over fields marked with `skipOnEnter`. */
export function nextFieldOnEnter(
    fields: HTMLElement[],
    current: HTMLElement,
): HTMLElement | undefined {
    const index = fields.indexOf(current);
    return index === -1
        ? undefined
        : fields
              .slice(index + 1)
              .find((field) => !("skipEnter" in field.dataset));
}
