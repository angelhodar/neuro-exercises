# Accounts and permissions

## Accounts

Users sign in with email and password. Public sign-up is disabled; administrators provision accounts.

PR previews may enable token-protected smoke-test provisioning of fixed synthetic ordinary accounts. This cannot create administrators or recover existing accounts, and is unavailable in production. See [deployment](deployment.md).

After database setup, verify that `DATABASE_URL` points to the intended database and create the first administrator:

```bash
pnpm run db:bootstrap-admin
```

Provide the bootstrap email, name, and password through the environment and remove those credentials after provisioning. See [local development](local-development.md).

The bootstrap creates credentials safely without overwriting an existing account. It refuses to promote an existing non-admin or create another initial administrator when one already exists. It is not a password-reset or account-recovery tool.

## Permissions

- **Platform administrators** manage user accounts.
- **Organization owners and administrators** manage their organizations within their assigned permissions.
- **Exercise creators and platform administrators** can edit an exercise and access its authoring previews.
- **Requirements drafts and patient records** are scoped to their creators.

Organization membership does not automatically make every resource shared with that organization, nor does it establish complete tenant isolation.

New organizations record who created them. Management permissions still follow membership roles. Existing organizations without a recorded creator keep their current permissions, and removing a creator's account does not delete the organization.

## Server-side checks

Sensitive actions revalidate sessions and permissions rather than trusting a navigation redirect or cached role alone. Logged-in access to a page is not sufficient authorization for every operation behind it.

The app's account-provisioning and membership actions emit unsampled audit events for success, failure, and denial. Membership events include an organization ID only after the server verifies management access. Review organization events in context with that organization filter. These events currently use application logs; a dedicated audit store, access policy, and retention policy are still needed before relying on them as a formal audit trail. The events do not cover every Better Auth endpoint.

## Email and recovery

Invitation acceptance requires verified ownership of the recipient email. Email delivery, verification, and self-service recovery still need a complete operational setup. Creating an invitation record should not be mistaken for sending a usable invitation email.

Existing regression tests cover important boundaries, but are not a comprehensive security audit. See [known gaps](known-gaps.md) before expanding access.
