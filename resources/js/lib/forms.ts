/** Every right a form can have, in display order, with the name shown on screen. */
export const accessActions = [
    ["view", "Can View"],
    ["create", "Can Add"],
    ["update", "Can Edit"],
    ["delete", "Can Delete"],
    ["authorize_self", "Can Authorize Self Entry"],
    ["input_authorized", "Can Input Authorized"],
    ["authorize_others", "Can Be Authorizer for Another Inputter"],
    ["sensitive", "Can See Sensitive Values"],
    ["revert", "Can Revert Changes"],
] as const;

/** What each right lets the user do, shown in its (i) tooltip. */
export const accessActionHelp: Record<string, string> = {
    view: "Open this form and see its records. Without it the form is hidden from the menu (Not Accessible).",
    create: "Add new records in this form.",
    update: "Change existing records in this form.",
    delete: "Delete records in this form.",
    authorize_self:
        "Approve entries this user made themselves when they are waiting for approval.",
    input_authorized:
        "This user's own entries take effect at once, without waiting for someone to approve them.",
    authorize_others:
        "Approve or reject entries made by other users that are waiting for approval.",
    sensitive:
        "See values like CNIC, NTN, addresses and bank details in the audit history. Others see them as hidden.",
    revert: "Undo a recorded change from the audit history, one field or the whole change.",
};

/** What each form (permission module) is called on screen. */
export const formTitles: Record<string, string> = {
    companies: "Company & Sub-Company",
    geography: "Country & City",
    banks: "Banks, Branches & Officers",
    "employee-types": "Employee Type",
    markas: "Marka",
    people: "Person Information",
    associations: "Company Associations & Business Role Assignments",
    "employee-details": "Person Employee Details",
    "person-accounts": "Person Bank Accounts",
    "bank-statements": "Bank Statements",
    ledgers: "Ledger Entries",
    cheques: "Cheques",
    "cash-accounts": "Cash Accounts & Expense Categories",
    "cash-entries": "Cash Entries",
    documents: "Person Documents, Pictures & Signatures",
    "business-types": "Business Roles",
    items: "Items",
    godowns: "Godowns",
    ports: "Ports",
    "trade-parties": "Trade Parties",
    users: "User Management",
    roles: "System Roles & Permissions",
    audit: "Audit History",
    appearance: "Appearance Settings",
};

/** The forms each page holds; a page's access panel covers all of them. */
export const pageForms: Record<string, string[]> = {
    companies: ["companies"],
    countries: ["geography"],
    banks: ["banks"],
    "bank-accounts": ["person-accounts"],
    "employee-types": ["employee-types"],
    people: [
        "people",
        "associations",
        "employee-details",
        "person-accounts",
        "documents",
        "markas",
    ],
    "business-types": ["business-types"],
    markas: ["markas"],
    "bank-statements": ["bank-statements"],
    ledgers: ["ledgers"],
    cheques: ["cheques"],
    cash: ["cash-accounts", "cash-entries"],
    "cash-accounts": ["cash-accounts"],
    "expense-categories": ["cash-accounts"],
    "cash-entries": ["cash-entries"],
    items: ["items"],
    godowns: ["godowns"],
    ports: ["ports"],
    "trade-parties": ["trade-parties"],
    audit: ["audit"],
    appearance: ["appearance"],
};
