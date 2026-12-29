import type { ReactNode } from "react";

/**
 * A titled part of a hand-built record form, styled like the sections RecordForm draws.
 * A section whose fields are all hidden from the user, or all empty in the read-only view, hides its title too.
 */
export function FormSection({
    title,
    className = "marka-fields-grid",
    children,
}: {
    title: string;
    /** The page's own field grid class; empty for a part that is not a list of fields. */
    className?: string;
    children: ReactNode;
}) {
    return (
        <section className="form-field-section form-section">
            <h3>{title}</h3>
            <div className={`${className} form-section-fields`.trim()}>
                {children}
            </div>
        </section>
    );
}
