import type { ArticleContent } from '../../contentTypes';

export const superAdminContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The super admin panel is a separate interface for managing organizations and users across the whole VerifyWise installation. Only super admins see it. It opens at /super-admin. A super admin who also belongs to an organization reaches it from the sidebar under **Settings → Super admin**.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Super admin only',
      text: 'This section only applies to super admins. Other users don\'t have access to this panel unless a super admin elects them.',
    },
    {
      type: 'heading',
      id: 'setup',
      level: 2,
      text: 'Setting up the super admin',
    },
    {
      type: 'paragraph',
      text: 'There is no sign-up for the super admin. The account is created once, when the installation is first set up, from two environment variables: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD. The password must be at least 8 characters. On first run these seed the first super admin account, and you log in with those credentials.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Adding more super admins',
      text: 'The first super admin is created at installation. After that, a super admin can make other existing users super admins from **Settings → Super Admins** with **Elect Super Admin**, and revoke them there. An elected super admin keeps their roles in their own organizations. You can\'t revoke yourself or the last super admin, and the super admin role can\'t be given through an invitation.',
    },
    {
      type: 'heading',
      id: 'setup-guide',
      level: 2,
      text: 'First-run setup guide',
    },
    {
      type: 'paragraph',
      text: 'Until the deployment is set up, the Organizations page shows a **Set up this deployment** checklist. Each step ticks off by itself when the work is done, in any order:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: '**Create your organization.** Most companies need one; add more only to keep groups fully separate.' },
        { text: '**Add the organization\'s first admin.** Invite them or create their account. They run the organization from then on. The step ticks off once they have joined.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The checklist disappears once both steps are done. Close it with the × to hide it sooner; **Show setup guide** brings it back. **How this deployment is organized** explains the difference between the super admin and organization admins.',
    },
    {
      type: 'heading',
      id: 'organizations',
      level: 2,
      text: 'Managing organizations',
    },
    {
      type: 'paragraph',
      text: 'The Organizations page lists all organizations in the system. For each one, you can see its name, its admins (the people to contact about it), its number of users with any pending invitations, and its creation date. "No admin yet" means nobody runs the organization. Search finds an organization by its name or by an admin\'s name or email. Click "View users" to see everyone in that organization, and **Create Organization** to add one, optionally with its first user.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Rename', text: 'Open the row\'s gear menu and choose **Rename**. Its members see the new name right away. The organization\'s own admins set its logo in Settings.' },
        { bold: 'Delete', text: 'Open the row\'s gear menu and choose **Delete**, then type the organization\'s name to confirm. This deletes every record in the organization; members with no other organization lose their account. It can\'t be undone.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'No access to an organization\'s records',
      text: 'The super admin panel manages organizations and their users. It doesn\'t open an organization\'s use cases, risks or other records. A super admin who is also a member of an organization works in it with the role they hold there.',
    },
    {
      type: 'heading',
      id: 'users',
      level: 2,
      text: 'Managing users',
    },
    {
      type: 'paragraph',
      text: 'The **Users** page shows every user across all organizations. You can:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Search and filter', text: 'Find users by name, email, organization or role, or filter the list by organization and role.' },
        { bold: 'Invite', text: 'Click "Invite user" to add someone to a specific organization with a role.' },
        { bold: 'Edit', text: 'Click a user row, or choose **Edit** in its gear menu, to change their name, email or role in that organization. Name and email apply in every organization the user belongs to. You can also edit a user from an organization\'s own users page.' },
        { bold: 'Reset password', text: 'Choose **Reset password** in the gear menu to create a password reset link for the user. See "Resetting someone\'s password" below.' },
        { bold: 'Remove from organization', text: 'Remove the user from that row\'s organization. If it is their only organization, their account is deleted too. You can\'t remove an organization\'s last Admin.' },
        { bold: 'Delete account', text: 'Delete the account itself: the person leaves every organization they belong to and can no longer sign in. You can\'t delete a super admin, or an organization\'s last Admin.' },
      ],
    },
    {
      type: 'heading',
      id: 'invite',
      level: 3,
      text: 'Inviting a user',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Invite user** on the Users page.' },
        { text: 'Enter the user\'s name, surname and email.' },
        { text: 'Select the organization they belong to.' },
        { text: 'Choose a role: Admin, Reviewer, Editor or Auditor. The super admin role cannot be assigned here.' },
        { text: 'Click **Send invite**. The user receives an invitation to set their own password.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If email isn\'t set up on this deployment, the invitation is still saved and VerifyWise shows its link instead. Copy it and send it to the person yourself.',
    },
    {
      type: 'heading',
      id: 'pending-invitations',
      level: 3,
      text: 'Pending invitations',
    },
    {
      type: 'paragraph',
      text: 'An organization\'s users page lists its pending invitations with their expiry dates; expired ones are marked. From an invitation\'s gear menu, **Resend invite** issues a new link with a fresh expiry and emails it (the old link stops working), and always shows the new link so you can copy it. **Revoke** cancels the invitation so its link stops working.',
    },
    {
      type: 'heading',
      id: 'reset-password',
      level: 3,
      text: 'Resetting someone\'s password',
    },
    {
      type: 'paragraph',
      text: 'When a user is locked out, choose **Reset password** in the gear menu of their row, on the Users page or on an organization\'s users page, then **Generate link**. You get a link that works once and expires after 7 days. A new link replaces any earlier one: generating another link, or the user requesting one with **Forgot password**, stops the previous link from working, and so does the user setting a new password. Click **Copy link** to copy it. If email is set up on your deployment, the link is also emailed to the user. If it isn\'t, send the link to them yourself, through a channel you trust. The user opens the link and chooses a new password, which signs them out everywhere.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Your own account and other super admins',
      text: 'You can\'t create a link for your own account: change your password in **Settings → Password**. You also can\'t create one for another super admin, so no super admin can take over another\'s account. A super admin who is locked out uses **Forgot password** on the login page.',
    },
    {
      type: 'heading',
      id: 'activity',
      level: 2,
      text: 'Activity',
    },
    {
      type: 'paragraph',
      text: 'The **Activity** page (/super-admin/activity) lists what super admins have done across the installation, newest first: organizations created, renamed and deleted; users invited, created, changed, removed and deleted; invitations resent and revoked; password reset links created; monitoring changes and monitoring tokens; and super admins elected or revoked. Each entry shows when it happened, who did it, a sentence describing the change (for example, "Changed Jane Doe\'s role in Acme from Editor to Admin") and the organization it touched.',
    },
    {
      type: 'paragraph',
      text: 'Under each name the entry says where the action came from: **Console** for this panel, **MCP** for a client such as Claude Code connected to the deployment, or **API token** for the super admin API. Filter the list by action or by super admin.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Kept as it was',
      text: 'Entries keep the names they had at the time, so they stay readable after a user or organization is renamed or deleted. Passwords and tokens are never recorded. Entries are kept indefinitely; there is no setting to delete them.',
    },
    {
      type: 'heading',
      id: 'settings',
      level: 2,
      text: 'Super admin settings',
    },
    {
      type: 'paragraph',
      text: 'The Settings page (/super-admin/settings) has six tabs: Profile and Password for your own account, Monitoring to send logs and metrics to a central observability stack, Super Admins to elect or revoke super admins, MCP to connect Claude Code, Claude or ChatGPT to the deployment and to see the call log of super admin calls that belong to no organization, and API keys to create tokens for the super admin API.',
    },
    {
      type: 'heading',
      id: 'roles',
      level: 2,
      text: 'Role reference',
    },
    {
      type: 'table',
      columns: [
        { key: 'role', label: 'Role', width: '25%' },
        { key: 'scope', label: 'Scope', width: '75%' },
      ],
      rows: [
        { role: 'Super admin', scope: 'Create and delete organizations, manage the users in every organization, elect other super admins, configure monitoring and see the activity log of super admin actions. No access to an organization\'s governance records.' },
        { role: 'Admin', scope: 'Full access within their own organization' },
        { role: 'Reviewer', scope: 'Read access plus approve/reject actions within their organization' },
        { role: 'Editor', scope: 'Read and write access within their organization' },
        { role: 'Auditor', scope: 'Read-only access for audit purposes' },
      ],
    },
  ],
};
