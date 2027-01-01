import type { ArticleContent } from '../../contentTypes';

export const userManagementContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'User management lets administrators control who has access to the platform and what they can do. From the Settings page, you can manage your own profile, update security credentials and administer team members.',
    },
    {
      type: 'heading',
      id: 'settings-tabs',
      level: 2,
      text: 'Settings tabs',
    },
    {
      type: 'paragraph',
      text: 'The Settings page has several tabs for different configuration areas:',
    },
    {
      type: 'icon-cards',
      items: [
        {
          icon: 'User',
          title: 'Profile',
          description: 'Update your personal information and profile photo.',
        },
        {
          icon: 'Lock',
          title: 'Password',
          description: 'Change your account password and set up two-factor authentication.',
        },
        {
          icon: 'Users',
          title: 'Team',
          description: 'Manage team members, roles and invitations.',
        },
        {
          icon: 'Building2',
          title: 'Organization',
          description: 'Set the organization name, logo and defaults.',
        },
        {
          icon: 'Settings',
          title: 'Preferences',
          description: 'Set personal preferences like date format.',
        },
        {
          icon: 'Key',
          title: 'API keys',
          description: 'Manage API tokens for programmatic access.',
        },
        {
          icon: 'Globe',
          title: 'Webhooks',
          description: 'Tell another system when a record changes.',
        },
      ],
    },
    {
      type: 'heading',
      id: 'profile-settings',
      level: 2,
      text: 'Profile settings',
    },
    {
      type: 'paragraph',
      text: 'The Profile section is where you manage your personal account information.',
    },
    {
      type: 'heading',
      id: 'personal-info',
      level: 3,
      text: 'Personal information',
    },
    {
      type: 'paragraph',
      text: 'You can update the following:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name', text: 'Your first name (2-50 characters)' },
        { bold: 'Surname', text: 'Your last name (2-50 characters)' },
        { bold: 'Email', text: 'Your email address (read-only, can\'t be changed)' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click Save after making changes to update your profile.',
    },
    {
      type: 'heading',
      id: 'profile-photo',
      level: 3,
      text: 'Profile photo',
    },
    {
      type: 'paragraph',
      text: 'You can upload a profile photo that appears next to your name throughout the platform:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Change', text: 'Click **Change** to select a new photo from your computer' },
        { bold: 'Delete', text: 'Click **Delete**, then **Remove**, to remove your current photo' },
        { bold: 'Requirements', text: 'Recommended 200x200 pixels, max 5MB, PNG/JPG/GIF/SVG formats' },
      ],
    },
    {
      type: 'heading',
      id: 'delete-account',
      level: 3,
      text: 'Deleting your account',
    },
    {
      type: 'paragraph',
      text: 'You can\'t delete your own account. Ask an Admin to remove you in Settings > Team. That removes you from this organization; if it was your only organization, your account is deleted too. This can\'t be undone.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Admins can\'t delete their own account. Another Admin has to remove them in Settings > Team, and an organization must always keep at least one Admin.',
    },
    {
      type: 'heading',
      id: 'password',
      level: 2,
      text: 'Changing your password',
    },
    {
      type: 'paragraph',
      text: 'The Password section lets you update your account password. Changing it signs you out on your other devices and browsers, and disconnects the MCP clients you connected.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Go to Settings and select the Password section' },
        { text: 'Enter your current password in **Current password**' },
        { text: 'Enter your new password in **New password**' },
        { text: 'Enter it again in **Confirm new password**' },
        { text: 'Click **Save**, then **Save** again to confirm' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Password best practices',
      text: 'Your new password needs 8 to 128 characters, including an uppercase letter, a lowercase letter, a number and a special character. Change your password from time to time.',
    },
    {
      type: 'heading',
      id: 'two-factor-authentication',
      level: 2,
      text: 'Two-factor authentication',
    },
    {
      type: 'paragraph',
      text: 'Two-factor authentication adds a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy or 1Password) to your password sign-in. You turn it on in Settings, in the Password section.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Go to Settings and select the Password section' },
        { text: 'Under **Two-factor authentication (TOTP)**, click **Enable MFA**' },
        { text: 'Scan the QR code with your authenticator app, or type the manual key into it' },
        { text: 'Enter the 6-digit code the app shows and click **Verify & enable**' },
        { text: 'Save the 10 recovery codes, then click **Done**' },
      ],
    },
    {
      type: 'paragraph',
      text: 'From then on, after your password the sign-in page asks for a code from the app. If you lose the app, enter one of your recovery codes instead. Each recovery code works once.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Recovery codes are shown once',
      text: 'Keep the recovery codes somewhere safe. If you run low, click **Regenerate recovery codes**: you confirm with your password and a code, and the old codes stop working.',
    },
    {
      type: 'paragraph',
      text: 'To turn it off, click **Disable MFA** and confirm with your password and a code from the app or a recovery code. To move to a new authenticator app, turn it off first, then enable it again.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Two-factor authentication applies to password sign-in. When you sign in with Microsoft or your identity provider, that provider handles the second factor. A deployment can also require it for Admins, who then get a grace period (7 days by default) to set it up before sign-in asks for it.',
    },
    {
      type: 'heading',
      id: 'team-management',
      level: 2,
      text: 'Team management',
    },
    {
      type: 'paragraph',
      text: 'The Team section lets admins manage users in your organization.',
    },
    {
      type: 'heading',
      id: 'viewing-team',
      level: 3,
      text: 'Viewing team members',
    },
    {
      type: 'paragraph',
      text: 'The team table lists all users with the following information:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name', text: 'The user\'s full name' },
        { bold: 'Email', text: 'The user\'s email address' },
        { bold: 'Role', text: 'A dropdown with the user\'s role: a built-in role (Admin, Reviewer, Editor, Auditor) or one of your custom roles' },
        { bold: 'Created at and Last logged in', text: 'When the account was created and when the user last signed in' },
        { bold: 'Action', text: 'A delete button to remove the user' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/team-members.png',
      alt: 'Team members table showing users with their names, email addresses, roles, and action buttons, with filter tabs for All, Admin, Reviewer, Editor, and Auditor',
      caption: 'The Team section shows all team members with role filters and an option to invite new members.',
    },
    {
      type: 'paragraph',
      text: 'Use the filter buttons at the top to show all users or filter by role, including custom roles. Click column headers to sort the table. Invitations that haven\'t been accepted yet are listed under **Pending invitations**, where you can resend or revoke them.',
    },
    {
      type: 'heading',
      id: 'inviting-users',
      level: 3,
      text: 'Inviting new team members',
    },
    {
      type: 'paragraph',
      text: 'To invite a new user to your organization:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Invite team member**' },
        { text: 'Enter the user\'s name, surname and email address. The name is required' },
        { text: 'Select the role to assign: a built-in role (Admin, Reviewer, Editor or Auditor) or one of your custom roles' },
        { text: 'Click **Send Invite**' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/invite-member.png',
      alt: 'Invite new team member modal with fields for Name, Surname, Email, and Role selection dropdown',
      caption: 'Invite new team members by entering their details and selecting a role.',
    },
    {
      type: 'paragraph',
      text: 'The user gets an email with a link to join your organization. New users create their account from that link; people who already have a VerifyWise account join with it. If the email can\'t be sent, VerifyWise shows you a link to share with them instead.',
    },
    {
      type: 'heading',
      id: 'changing-roles',
      level: 3,
      text: 'Changing user roles',
    },
    {
      type: 'paragraph',
      text: 'To change a user\'s role:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Find the user in the team table' },
        { text: 'Click on the role dropdown in their row' },
        { text: 'Select the new role' },
        { text: 'The change saves automatically. The user is signed out on their next action and has the new role when they sign in again. You can\'t change the role of the organization\'s last Admin' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'You can\'t change your own role. Another admin has to update it for you.',
    },
    {
      type: 'heading',
      id: 'removing-users',
      level: 3,
      text: 'Removing team members',
    },
    {
      type: 'paragraph',
      text: 'To remove a user from your organization:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Find the user in the team table' },
        { text: 'Click the delete icon in the Action column' },
        { text: 'Confirm the deletion when prompted' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Removed users lose access to your organization right away. If they belong to other organizations, they keep access to those; if this was their only one, their account is deleted. You can\'t delete your own account from the Team section, and you can\'t remove the organization\'s last Admin.',
    },
    {
      type: 'paragraph',
      text: 'Use cases, vendors, risks, vendor risks, incidents and agent skills owned by or assigned to the user are left with no one in that role. The history of each one records the change.',
    },
    {
      type: 'heading',
      id: 'preferences',
      level: 2,
      text: 'Preferences',
    },
    {
      type: 'paragraph',
      text: 'The Preferences section lets you customize how information is displayed for your account.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Date format', text: 'Choose how dates appear throughout the platform: DD-MM-YYYY, MM-DD-YYYY, DD/MM/YY or MM/DD/YY' },
        { bold: 'Language', text: 'English, Deutsch, Français or Español' },
        { bold: 'Parallel agents', text: 'Lets the Advisor run independent sub-tasks in parallel for faster answers' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click Save after changing your preferences. Settings are stored and applied whenever you log in.',
    },
    {
      type: 'heading',
      id: 'interface-style',
      level: 3,
      text: 'Interface style',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise has a new look: updated colours, icons, corners and tabs. If you prefer the previous look, pick Classic under Interface style. The classic look stays available until January 2027.',
    },
    {
      type: 'paragraph',
      text: 'Two things work differently in the new look. Tables filter with chips above the list: click a chip, pick a value, and click the chip again to change or clear it. The classic look keeps the Filter button. Click a column heading to sort by it: one click sorts ascending, a second sorts descending, a third restores the original order. Group and Columns are the same in both looks.',
    },
    {
      type: 'paragraph',
      text: 'This setting applies straight away and reloads the page; you don\'t need to click Save. It is kept in this browser, so set it again on another browser or device.',
    },
    {
      type: 'heading',
      id: 'llm-keys',
      level: 2,
      text: 'LLM keys',
    },
    {
      type: 'paragraph',
      text: 'The Advisor and the AI features use the LLM key you add under **Settings → API keys**. When you save a key, VerifyWise sends one free request to the provider to check that the key works and can use the model you picked. If the provider refuses the key, the form says why under the field to fix and the key is not saved.',
    },
    {
      type: 'paragraph',
      text: 'To add a key, select the provider tile and paste the API key. VerifyWise asks the provider which chat models the key can use and lists them, with a model already picked. Pick another, or choose **Other** to type a model name. If the list cannot be loaded, type the model name instead. VerifyWise has tiles for Anthropic, OpenAI, Gemini, Mistral, xAI, Cohere, Groq, DeepSeek, Together, Fireworks and OpenRouter. None of them asks for a URL. Create the key on the provider\'s site:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: '**Gemini:** aistudio.google.com/app/apikey' },
        { text: '**Mistral:** console.mistral.ai/api-keys' },
        { text: '**xAI:** console.x.ai' },
        { text: '**Cohere:** dashboard.cohere.com/api-keys' },
        { text: '**Groq:** console.groq.com/keys' },
        { text: '**DeepSeek:** platform.deepseek.com/api_keys' },
        { text: '**Together:** api.together.ai/settings/api-keys' },
        { text: '**Fireworks:** fireworks.ai/account/api-keys' },
      ],
    },
    {
      type: 'paragraph',
      text: 'For any other OpenAI-compatible server, such as one you host yourself, choose **Custom** and enter its URL.',
    },
    {
      type: 'paragraph',
      text: 'An Anthropic key that is not tied to a workspace needs the workspace ID. Enter it in **Workspace ID** (it starts with `wrkspc_`), or create the key inside a workspace in the Anthropic Console. If VerifyWise cannot finish the check (the provider is unreachable, the key may not list models, or the provider or endpoint does not list the model), click **Save anyway** to save it as it is. When you edit a key and change its provider or endpoint URL, enter the API key again.',
    },
    {
      type: 'heading',
      id: 'faq',
      level: 2,
      text: 'Frequently asked questions',
    },
    {
      type: 'heading',
      id: 'faq-email',
      level: 3,
      text: 'Why can\'t I change my email address?',
    },
    {
      type: 'paragraph',
      text: 'Email addresses are used as unique identifiers and can\'t be changed after registration. If you need a different email, you\'ll have to create a new account.',
    },
    {
      type: 'heading',
      id: 'faq-invite-not-received',
      level: 3,
      text: 'A team member didn\'t receive their invitation email. What should I do?',
    },
    {
      type: 'paragraph',
      text: 'Ask them to check their spam or junk folder. If it\'s not there, go to Settings > Team and click **Resend invitation** next to their name under Pending invitations. Resending replaces the earlier link. Some organizations have email filtering that may block invitation emails.',
    },
    {
      type: 'heading',
      id: 'faq-who-can-invite',
      level: 3,
      text: 'Who can invite new team members?',
    },
    {
      type: 'paragraph',
      text: 'Only Admins can invite new team members, and only into their own organization. Editors, Reviewers and Auditors can\'t send invitations.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'settings',
          articleId: 'role-configuration',
          title: 'Roles and permissions',
          description: 'Understand roles and permissions',
        },
        {
          collectionId: 'settings',
          articleId: 'organization-settings',
          title: 'Organization settings',
          description: 'Configure organization details',
        },
      ],
    },
  ],
};
