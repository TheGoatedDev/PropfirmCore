# New rows get CUID2 ids; existing ids stay

The API standard uses raw CUID2 strings for ids. Tables already held text ids in other formats, and those ids are in URLs, broker books (a Loopback login is the account id) and bridge calls.

New rows get a CUID2 from `@paralleldrive/cuid2`, set as the column default in `packages/db`. Existing rows keep their ids. Id columns stay `text`, so both formats live in one column, and nothing parses an id.

Ordering never uses the id alone. Lists that page by time sort by `(createdAt, id)`, so mixed id formats only break ties.

Rejected: rewriting existing ids (breaks links held by brokers and bookmarks, and every foreign key would move), and a type prefix on ids.
