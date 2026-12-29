import { Download } from "./icons";

/** Lists that the server can export as CSV, matching `RecordExport::ENTITIES`. */
export type ExportEntity =
    | "companies"
    | "countries"
    | "banks"
    | "bank-accounts"
    | "employee-types"
    | "business-types"
    | "markas"
    | "items"
    | "godowns"
    | "ports"
    | "trade-parties"
    | "people"
    | "cash-accounts"
    | "expense-categories"
    | "cash-entries";

/** Downloads the whole list, inactive records included, as a CSV that opens in Excel. */
export function ExportCsvButton({
    entity,
    label,
}: {
    entity: ExportEntity;
    label: string;
}) {
    return (
        <a
            className="company-view-all-btn"
            href={`/api/v1/exports/${entity}`}
            download
            title={`Download every ${label} as a CSV file`}
            aria-label={`Export ${label} as CSV`}
        >
            <Download size={15} />
        </a>
    );
}
