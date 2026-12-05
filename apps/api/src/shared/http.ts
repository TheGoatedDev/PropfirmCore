export const httpDesc = {
    unauthorized: "You are not signed in, or the API key is missing or wrong.",
    forbidden: "You do not have permission to do this.",
    badRequest: "The request was malformed, such as JSON that does not parse.",
    invalid: "The request failed validation. See errors[] for each field.",
    notFound: "Nothing exists at this id.",
    exists: "A resource with this id already exists.",
    accepted: "Queued. GET the trading account for the settled book.",
    stateConflict:
        "The resource's current state does not allow this. See code.",
    bridgeFailed: "The broker bridge failed. Nothing settled; retry later.",
    unavailable: "The ingest bus is down. Try again.",
    conflict:
        "Trading is frozen until the pending payout is approved or rejected.",
    roleForbidden:
        "You do not have permission, or the Role is builtin, your own, or holds Permissions you do not.",
    preconditionFailed:
        "If-Match does not match the current ETag: someone changed it. GET it again.",
    preconditionRequired: "Send If-Match with the ETag from the last GET.",
    lastAdmin: "This would leave no unbanned Admin.",
    roleInUse: "Users still hold this Role. Move them to another Role first.",
    statusConflict:
        "The trading account's status does not allow this. Only active accounts can be failed; only failed accounts can be reactivated.",
} as const;

/** 201 response header: where the created resource lives. */
export const locationHeader = {
    Location: {
        description: "URL of the created resource.",
        schema: { type: "string" as const },
    },
};

/** Path under the current version, for a Location header. */
export const v1Path = (path: string) => `/v1${path}`;
