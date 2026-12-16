import type { ArticleContent } from '../../contentTypes';

export const singleSignOnContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Single sign-on (SSO) lets people sign in to VerifyWise with the account they already use at work instead of a separate password. VerifyWise supports two kinds of provider. Each organization sets up its own:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Microsoft Entra ID', text: 'Sign-in with Microsoft work accounts.' },
        { bold: 'OpenID Connect', text: 'Sign-in with any OpenID Connect provider, such as Okta, Google Workspace, Auth0, Keycloak or Ping.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'You can turn on both at once, which helps while you change providers. On the login page, people choose their organization. They then see one button for each method that organization has turned on.',
    },
    {
      type: 'heading',
      id: 'accessing-sso-settings',
      level: 2,
      text: 'Opening the SSO settings',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, under **Workspace**, open **Settings** and select **Settings**' },
        { text: 'Select the **SSO** tab' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The tab has an **Entra ID SSO configuration** section and an **OpenID Connect SSO configuration** section, each with its own configuration form. In the Entra ID section, turn sign-in on with the **Enable SSO** button under **Enable Entra ID SSO** (it becomes **Disable SSO** once on). In the OpenID Connect section, use the **Enable OpenID Connect sign-in** switch.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Only Admins can configure single sign-on. If you don\'t see the **SSO** tab, single sign-on is not turned on for your VerifyWise installation. See Self-hosted installations below.',
    },
    {
      type: 'heading',
      id: 'microsoft-entra-id',
      level: 2,
      text: 'Microsoft Entra ID',
    },
    {
      type: 'paragraph',
      text: 'In the Azure portal, open **Microsoft Entra ID**, then **App registrations**. Select your app or create one. Under **Authentication**, add a redirect URI that points to your VerifyWise address:',
    },
    {
      type: 'code',
      code: 'https://<your VerifyWise address>/auth/microsoft/callback',
    },
    {
      type: 'paragraph',
      text: 'Then fill in the Microsoft Entra ID section in VerifyWise:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Tenant id', text: 'Shown on the Overview page of Microsoft Entra ID.' },
        { bold: 'Client id', text: 'The Application (client) ID of your app registration.' },
        { bold: 'Client secret', text: 'A client secret created under **Certificates & secrets** in your app registration.' },
        { bold: 'Cloud environment', text: 'Azure Public Cloud, or Azure Government.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Select **Save configuration**, then **Enable SSO**. With Microsoft sign-in, the role comes from the app role in the person\'s token (Admin, Reviewer, Editor or Auditor). VerifyWise applies it at every sign-in. Without an app role, the person gets Editor.',
    },
    {
      type: 'heading',
      id: 'openid-connect',
      level: 2,
      text: 'OpenID Connect',
    },
    {
      type: 'paragraph',
      text: 'Any provider that supports OpenID Connect works. First register VerifyWise as an app at your provider, using this redirect URI (the OpenID Connect section shows it with a **Copy** button):',
    },
    {
      type: 'code',
      code: 'https://<your VerifyWise address>/auth/oidc/callback',
    },
    {
      type: 'paragraph',
      text: 'The provider gives you an issuer URL, a client ID and a client secret. Enter them in the OpenID Connect section:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '25%' },
        { key: 'description', label: 'What to enter' },
      ],
      rows: [
        { field: 'Issuer URL', description: 'Your provider\'s issuer address. It must start with https://. VerifyWise reads the provider\'s settings from this address when you save. If it can\'t reach them, the configuration isn\'t saved.' },
        { field: 'Client ID', description: 'The client ID of the app you registered.' },
        { field: 'Client secret', description: 'The client secret of that app. Once saved, it\'s never shown again; leave the field blank to keep it. If you change the issuer URL or the client ID, enter the secret again.' },
        { field: 'Button label', description: 'Optional. The login button reads "Sign in with" followed by this label, for example "Sign in with Okta". Without a label, it reads "Sign in with SSO".' },
        { field: 'Extra scopes', description: 'Optional. Scopes to request on top of openid, email and profile, separated by spaces, for example groups.' },
        { field: 'Groups claim', description: 'Optional. The name of the claim that lists the person\'s groups. Defaults to groups.' },
        { field: 'Default role', description: 'The role a new person gets when none of their groups is in the role mapping. Defaults to Editor.' },
        { field: 'Role mapping', description: 'Optional. Pairs of a group name from your provider and a VerifyWise role. Up to 50 rows.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Select **Save configuration**, then turn on **Enable OpenID Connect sign-in**. You can turn on the switch once a configuration is saved.',
    },
    {
      type: 'heading',
      id: 'role-mapping',
      level: 3,
      text: 'Role mapping',
    },
    {
      type: 'paragraph',
      text: 'Role mapping sets a person\'s VerifyWise role from the groups your provider sends:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Exact names', text: 'A group name must match what the provider sends exactly, including upper and lower case.' },
        { bold: 'Highest role wins', text: 'When a person is in several mapped groups, they get the highest of those roles: Admin, then Reviewer, then Editor, then Auditor.' },
        { bold: 'Applied at every sign-in', text: 'When a person joins or leaves a group at your provider, their role changes the next time they sign in.' },
        { bold: 'No mapped group', text: 'A person already in the organization keeps their current role, including a role an Admin set in VerifyWise. A new person gets the default role.' },
        { bold: 'The last Admin keeps the Admin role', text: 'Role mapping never takes the Admin role away from the organization\'s last Admin. A wrong mapping can\'t lock every Admin out of these settings.' },
      ],
    },
    {
      type: 'heading',
      id: 'okta',
      level: 2,
      text: 'Setting up Okta',
    },
    {
      type: 'paragraph',
      text: 'In the Okta Admin Console (menu names can differ a little between Okta versions):',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Go to **Applications** and select **Create App Integration**' },
        { text: 'Choose **OIDC - OpenID Connect** as the sign-in method and **Web Application** as the application type, then select **Next**' },
        { text: 'Name the integration, for example VerifyWise. Keep **Authorization Code** as the grant type' },
        { text: 'Under **Sign-in redirect URIs**, enter `https://<your VerifyWise address>/auth/oidc/callback`' },
        { text: 'Under **Assignments**, choose the people or groups who may sign in to VerifyWise, then save' },
        { text: 'Copy the **Client ID** and the **Client secret** from the app\'s **General** tab' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The issuer URL depends on which Okta authorization server you use:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Org authorization server', text: 'Your Okta address, such as `https://your-company.okta.com`.' },
        { bold: 'Custom authorization server', text: 'Its issuer URI, such as `https://your-company.okta.com/oauth2/default`. Okta shows it under **Security**, then **API**.' },
      ],
    },
    {
      type: 'heading',
      id: 'okta-groups',
      level: 3,
      text: 'Sending groups for role mapping',
    },
    {
      type: 'paragraph',
      text: 'Okta only sends groups when you ask it to. With the org authorization server:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open the app\'s **Sign On** tab and edit the **OpenID Connect ID Token** section' },
        { text: 'Set **Groups claim type** to **Filter**' },
        { text: 'Name the claim `groups` and choose a filter, for example **Matches regex** with `.*` for every group, or a narrower filter such as **Starts with** `VerifyWise`' },
        { text: 'Save, then enter `groups` under **Extra scopes** in VerifyWise' },
      ],
    },
    {
      type: 'paragraph',
      text: 'With a custom authorization server, add the claim on the server instead. Under **Security**, then **API**, open the server. On the **Claims** tab, add a `groups` claim for the **ID Token** (**Always**) with value type **Groups**. Use a filter like the one above.',
    },
    {
      type: 'callout',
      variant: 'tip',
      text: 'Okta sends group names as they appear in Okta, so copy them into the role mapping exactly, including capital letters.',
    },
    {
      type: 'heading',
      id: 'signing-in',
      level: 2,
      text: 'How people sign in',
    },
    {
      type: 'paragraph',
      text: 'On the login page, a person picks their organization, then selects **Sign in with Microsoft** or **Sign in with** your OpenID Connect label. Sign-in finishes in a pop-up window. The list shows only organizations that turned SSO on.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'First sign-in', text: 'Creates the person\'s VerifyWise account in that organization. If they were invited, they get the role from the invitation; otherwise they get their mapped role, or the default role.' },
        { bold: 'Verified email', text: 'For OpenID Connect, the provider must send a verified email address. Otherwise sign-in is refused.' },
        { bold: 'Existing accounts', text: 'People who already sign in to VerifyWise with a password, or with Microsoft, keep signing in that way. Signing in through OpenID Connect with the same email address is refused.' },
        { bold: 'Other organizations', text: 'An account created through OpenID Connect joins another organization when that organization invites it and uses the same OpenID Connect provider, at its next sign-in there.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If a person loses access at your provider, they can no longer sign in to VerifyWise. Their VerifyWise account remains until an Admin removes it from **Settings → Team**.',
    },
    {
      type: 'heading',
      id: 'self-hosted',
      level: 2,
      text: 'Self-hosted installations',
    },
    {
      type: 'paragraph',
      text: 'If you run VerifyWise yourself, single sign-on has to be turned on for the server. Set these variables for the backend and restart it:',
    },
    {
      type: 'code',
      language: 'bash',
      code: 'SSO_ENABLED=true\n# Random key of 32 characters or more. It encrypts the client secrets you save.\nSSO_SECRET=<output of: openssl rand -hex 32>',
    },
    {
      type: 'paragraph',
      text: 'Keep `SSO_SECRET` the same from then on: if it changes, the saved client secrets can no longer be read and have to be entered again. For OpenID Connect, the VerifyWise server also needs outbound HTTPS access to your provider\'s issuer URL.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'settings',
          articleId: 'user-management',
          title: 'User management',
          description: 'Invite people and manage their roles',
        },
        {
          collectionId: 'settings',
          articleId: 'role-configuration',
          title: 'Roles and permissions',
          description: 'What each built-in role can do',
        },
      ],
    },
  ],
};
