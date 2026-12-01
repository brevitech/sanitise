export const DEFAULT_POLICY_MARKDOWN = `---
policy_name: Institutional Document Sanitisation
version: 1.0
---

# Redaction Rules

## REDACT
- Personal names
- Email addresses
- Phone numbers
- Residential addresses
- Bank account identifiers
- Personal identification numbers
- Passwords and access credentials
- IP addresses

## REVIEW
- Organisation names
- Locations
- Dates
- URLs and usernames
- Other potentially sensitive references

## RETAIN
- Public information
- Generic technical terminology
- Non-sensitive institutional references
`;
