import type { ArticleContent } from '../../contentTypes';

export const useCasesContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'A use case is how you describe an AI system and what it does inside your organization. Think of it as the container that holds everything together: risks, frameworks, assessments, controls, vendor relationships, and linked models all hang off a use case.',
    },
    {
      type: 'paragraph',
      text: 'Every use case gets a unique ID (UC-1, UC-2, UC-3 and so on) and follows the AI system from scoping through deployment. You set its risk classification, assign someone to own it, attach compliance frameworks and build up a risk register, all from one place.',
    },
    {
      type: 'heading',
      id: 'creating-a-use-case',
      level: 2,
      text: 'Creating a use case',
    },
    {
      type: 'paragraph',
      text: 'Head to the Use cases page and hit New use case. You might see a short screening step asking whether the project involves AI. Answer or skip it. The creation form comes next.',
    },
    {
      type: 'heading',
      id: 'required-fields',
      level: 3,
      text: 'What you need to fill in',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Title', text: 'A short name, up to 64 characters.' },
        { bold: 'Goal', text: 'What the AI system is supposed to accomplish, up to 256 characters.' },
        { bold: 'Owner', text: 'Who is responsible. They get an email when you assign them.' },
        { bold: 'External owner', text: 'Choose this in the owner list when the person responsible has no VerifyWise account, and enter their name and email. They get email notices only. They have no login and no access to VerifyWise, and the use case shows as "Name (external)".' },
        { bold: 'Start date', text: 'When work started or is expected to start.' },
        { bold: 'AI risk classification', text: 'Pick one: Prohibited, High risk, Limited risk, Minimal risk, or Out of scope. This drives how much oversight the EU AI Act expects. Not sure? Use the risk classification wizard described below.' },
        { bold: 'High-risk roles', text: 'Your organization\'s EU AI Act role for the AI system: Provider, Deployer or both. Choose both when you build the system and also use it yourself. The use case then lists the requirements of both roles, and compliance progress, readiness and reports count them.' },
        { bold: 'Geography', text: 'Where the system operates: Global, Europe, North America, South America, Asia, or Africa.' },
        { bold: 'Target industry', text: 'The sector where the AI system is used.' },
      ],
    },
    {
      type: 'heading',
      id: 'optional-fields',
      level: 3,
      text: 'Optional fields',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Description', text: 'A longer explanation of the system and how it works.' },
        { bold: 'Team members', text: 'Other people who need access. The owner is added automatically.' },
        { bold: 'Status', text: 'Starts at "Not started." You can also choose In progress, Under review, Completed, Closed, On hold, or Rejected.' },
        { bold: 'Approval workflow', text: 'If your organization requires sign-off before work begins, pick a workflow here. Frameworks won\'t be created until the use case is approved. You can also attach one later from the Overview tab.' },
      ],
    },
    {
      type: 'heading',
      id: 'frameworks',
      level: 3,
      text: 'Attaching frameworks',
    },
    {
      type: 'paragraph',
      text: 'During creation you can pick which compliance frameworks apply in the **Applicable regulations (optional)** field. All frameworks are built in, from EU AI Act to HIPAA, PCI-DSS and NYC Local Law 144, so there is nothing to install. You can add or remove frameworks later from the use case\'s **Frameworks/regulations** tab with **Manage frameworks/regulations**. See **Adding frameworks** for the full list and the rules.',
    },
    {
      type: 'paragraph',
      text: 'Frameworks can be scoped to one use case (project-based) or shared across the whole organization. Go with project-based when different AI systems face different regulatory requirements.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'When an approval workflow is assigned, framework creation waits until the use case clears approval. You can still edit basic fields in the meantime.',
    },
    {
      type: 'heading',
      id: 'use-case-defaults',
      level: 3,
      text: 'Default region and frameworks',
    },
    {
      type: 'paragraph',
      text: 'Admins can set a default region and default frameworks under Settings, Organization, **Defaults for new use cases**. A new project-based use case opens with them filled in, for example Europe with the EU AI Act. People can still change both before they save. The defaults fill only fields nobody has touched yet. They never change existing use cases.',
    },
    {
      type: 'image',
      src: '/images/user-guide/use-case-defaults-settings.png',
      alt: 'Defaults for new use cases section in organization settings with a region and default frameworks selected',
      caption: 'The defaults in organization settings.',
    },
    {
      type: 'image',
      src: '/images/user-guide/new-use-case-prefilled.png',
      alt: 'New use case form with the region and applicable regulations already filled in from the defaults',
      caption: 'A new use case with the region and frameworks already filled in.',
    },
    {
      type: 'heading',
      id: 'use-case-templates',
      level: 3,
      text: 'Starting from a template',
    },
    {
      type: 'paragraph',
      text: 'At the top of the creation form, **Start from a template** lists your organization\'s own templates first, under **Your templates**, then six built-in templates under **Built-in**: Resume screening, Credit scoring of individuals, Student assessment and exam proctoring, Customer support chatbot, Payment fraud detection and Internal knowledge assistant. The two group names show only when both kinds exist. The form starts with **Blank use case**. A line under the picker says where templates come from: Admins get a link to **Settings → Use case templates** that opens in a new tab, so the form they started is kept, and everyone else is told their Admin adds them.',
    },
    {
      type: 'paragraph',
      text: 'A template fills in the description, goal, target industry and AI risk classification, and adds its recommended frameworks to the ones already selected; it never removes a framework. A template that suggests high-risk roles sets them (the three high-risk built-in templates set Deployer); otherwise the roles stay as they are. EU AI Act needs at least one high-risk role, so when it is selected and no role is, the preview asks you to choose one. The title, owner, team, start date and region stay as you set them. Nothing is saved until you create the use case, and you can change any field before that.',
    },
    {
      type: 'paragraph',
      text: 'When a template is chosen, a preview shows the suggested risk classification and the recommended frameworks. For a built-in template it also shows the reason for the classification and likely risks from the MIT and IBM risk catalogs; those are for reference only and are not added to the risk register.',
    },
    {
      type: 'paragraph',
      text: 'Your own templates work differently on save. The preview lists **Risks added to the risk register**, and when you create the use case those risks are created in the register, linked to the new use case. Each risk is owned by the use case owner, or by you when the use case has an external owner. Its mitigation fields are empty. If you remove a framework from the form before saving, it stays removed. If the use case goes to an approval request, the risks are still created and the frameworks wait for approval.',
    },
    {
      type: 'paragraph',
      text: 'A use case made from one of your templates remembers it. The use case table has a **Template** column that shows the template name, and it stays empty for use cases made from a built-in template or from scratch. If the use case has a user owner other than you, they get one notification saying how many risks were added.',
    },
    {
      type: 'paragraph',
      text: 'Choosing another template replaces what the previous template filled in, except for fields you changed yourself. Choosing **Blank use case** again puts back the values those fields had before you picked a template, including the frameworks, except for fields you changed yourself. Templates are offered only when you create a use case, not when you edit one. Admins build and maintain your templates in **Settings**, under **Use case templates** (see Organization settings in the Settings & configuration guide).',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'The suggested risk classification is a starting point. Once the use case is created, confirm it with **Calculate your AI risk classification** on its **Settings** tab (the EU AI Act risk classification wizard described below).',
    },
    {
      type: 'heading',
      id: 'use-case-view',
      level: 2,
      text: 'Inside a use case',
    },
    {
      type: 'paragraph',
      text: 'Click a use case to open it. The detail view is split into tabs.',
    },
    {
      type: 'heading',
      id: 'overview-tab',
      level: 3,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The landing tab. Shows the use case details, which frameworks are linked, a breakdown of risk levels and the AI apps linked to the use case.',
    },
    {
      type: 'heading',
      id: 'risks-tab',
      level: 3,
      text: 'Use case risks',
    },
    {
      type: 'paragraph',
      text: 'A risk register scoped to this use case. Add a risk with Suggest risks with AI: review a suggestion, then add it to the register. To edit or delete a risk, open the Risk management page. Each risk can be tied to specific framework controls and assessments. A badge on the tab shows the count.',
    },
    {
      type: 'paragraph',
      text: 'A risk you add here is also listed on the Risk management page with the risks of other use cases.',
    },
    {
      type: 'paragraph',
      text: 'Under the use case risks, a second table lists the risks from linked models and vendors. A risk appears there when its model or vendor is linked to this use case, and each row says where it comes from: "From model" or "From vendor", with a link to that record. You edit these risks on the Model inventory and Vendors pages. When one of them is already the parent of a risk of this use case, the row names that risk after "Linked to". The count on the tab and the summary tiles cover the use case risks only.',
    },
    {
      type: 'heading',
      id: 'linked-models-tab',
      level: 3,
      text: 'Linked models',
    },
    {
      type: 'paragraph',
      text: 'Which AI models from your inventory are tied to this use case. To link or unlink a model, edit it in the model inventory and change its **Used in use cases** field. The connection makes it clear to auditors which models serve which business processes.',
    },
    {
      type: 'heading',
      id: 'frameworks-tab',
      level: 3,
      text: 'Frameworks and regulations',
    },
    {
      type: 'paragraph',
      text: 'Each framework has its own sub-tabs. For the EU AI Act, Requirements tracks progress against its requirements, Assessments tracks questionnaire-style evaluations and AI readiness scores the controls. Completion percentages update automatically as you work through items.',
    },
    {
      type: 'paragraph',
      text: 'AI readiness scores how ready each control is for an audit. All, Public and Private filter the results: public ones everyone in your organization can see, private ones only you can see. With Private selected, Calculate readiness saves a private result, and with Public a public one; an existing result switches to that choice. With All selected, an existing result keeps its visibility and a new one is public. Reports leave out private results, even when you run the report yourself, so use Public for readiness you want in a report. Calculating takes the permission to edit frameworks (Admins and Editors by default). To remove a result, use the delete button on its card. You can delete your own results, and an Admin can also delete anyone\'s public result.',
    },
    {
      type: 'heading',
      id: 'ce-marking-tab',
      level: 3,
      text: 'CE marking',
    },
    {
      type: 'paragraph',
      text: 'For AI systems that require a CE mark under the EU AI Act. This tab appears on use cases that have the EU AI Act and walks through the conformity assessment steps. On a use case without the EU AI Act it is hidden, unless it already holds saved work: then it stays, with a note that it applies when the EU AI Act is added. The FRIA tab follows the same rule.',
    },
    {
      type: 'heading',
      id: 'activity-tab',
      level: 3,
      text: 'Activity',
    },
    {
      type: 'paragraph',
      text: 'A chronological log of every change made to the use case: who changed what, when, and the old and new values. Changes to the use case category, purpose, audience and deployment context are logged too. A save only logs the fields whose values changed. Useful for audits and internal reviews.',
    },
    {
      type: 'heading',
      id: 'raci-tab',
      level: 3,
      text: 'RACI',
    },
    {
      type: 'paragraph',
      text: 'Use this tab to see who is responsible, accountable, consulted and informed for the use case. Organizational use cases do not have it. Most roles fill in from data you already keep and change when that data changes:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Accountable', text: 'The use case owner, including an external owner.' },
        { bold: 'Responsible', text: 'Team members other than the owner. People assigned to an open task linked to one of the use case\'s framework controls also get this role. Completed or deleted tasks do not count. Tasks linked only to a vendor, model or policy do not count either.' },
        { bold: 'Consulted', text: 'Approvers in the use case\'s active approval workflow.' },
        { bold: 'Informed', text: 'Set by hand only.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Hover over a filled role to see where it came from. Admins and Editors can select a role to add or remove it. **Add person** gives another person in the organization a role. Other users see the matrix read-only. An external owner\'s row cannot be changed.',
    },
    {
      type: 'paragraph',
      text: 'Removing a role overrides the data that gave it. Select the role again to restore it. A warning appears when no person or more than one person is accountable. You can save either way. Use the export menu to download the matrix.',
    },
    {
      type: 'heading',
      id: 'monitoring-tab',
      level: 3,
      text: 'Monitoring',
    },
    {
      type: 'paragraph',
      text: 'Post-market monitoring for deployed AI systems. Set up the monitoring questionnaire and its recurring check cycles, and view the reports.',
    },
    {
      type: 'heading',
      id: 'settings-tab',
      level: 3,
      text: 'Settings',
    },
    {
      type: 'paragraph',
      text: 'Change the basics (title, goal, status), transfer ownership, manage team members, add or remove frameworks, or delete the use case. Every edit gets recorded in the activity log.',
    },
    {
      type: 'paragraph',
      text: 'Saving only changes the fields you edited. The AI risk classification and high-risk roles show only while the EU AI Act is selected. When it is not, saving keeps them as they are, so a classification set by an intake form or the API is not lost. The classification list has Prohibited, High risk, Limited risk, Minimal risk, GPAI, General risk and Out of scope.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Deleting a use case cannot be undone. Any pending approval requests get withdrawn automatically.',
    },
    {
      type: 'paragraph',
      text: 'Deleting a use case keeps its risks in the risk register. A risk that was linked only to this use case is then linked to none, so everyone in the organization can see it while it is active. When there are such risks, the delete dialog says how many and gives you a choice. **Archive these risks** is selected by default: the risks are archived as the use case is deleted, and an archived risk with no use case link is visible only to Admins, its action owner and its approver. **Keep them visible to everyone** deletes the use case and leaves the risks active. **Show risk names** lists them. To keep a risk active and private, cancel and link it to another use case first. If the dialog cannot check the risks, it says that risks linked only to this use case may become visible to everyone and still offers the same choice. The archive and the delete happen together, so if either fails, nothing changes and the dialog shows an error. Deleting an organizational project from the Framework page uses the same dialog. Deleting a use case through the AI advisor or the Jira Assets integration archives these risks as well. The AI advisor deletes a use case only for a user whose role can archive risks.',
    },
    {
      type: 'heading',
      id: 'risk-classification-wizard',
      level: 2,
      text: 'EU AI Act risk classification wizard',
    },
    {
      type: 'paragraph',
      text: 'When the EU AI Act is one of the use case\'s frameworks, the **Settings** tab shows a **Calculate your AI risk classification** link next to the AI risk classification field. It opens a questionnaire that follows the EU AI Act: scope (Article 2), the prohibited practices (Article 5), products covered by Annex I and the high-risk areas of Annex III (Article 6, including the Article 6(3) exemption), and the transparency obligations of Article 50. Each answer decides which question comes next, and the role question asks whether you are the provider, the deployer or both. The follow-up questions for each Annex III area accept several answers, and any listed use you choose makes the system high risk.',
    },
    {
      type: 'paragraph',
      text: 'The result shows one of five levels: Prohibited, High risk, Limited risk, Minimal risk or **Out of scope** (systems developed and put into service only for scientific research and development, or still being researched, tested or developed before they are placed on the market or put into service). Below the level you see the reasons, each with its article and, where one applies, the date it applies from, and the obligations that follow for your roles and for the route that made the system high risk.',
    },
    {
      type: 'paragraph',
      text: 'Saving sets the use case\'s AI risk classification and, when you answered the role question, its high-risk roles. The change history records both. VerifyWise keeps every saved classification. The wizard opens with your unsaved draft if there is one, otherwise with the answers from the most recent saved classification. A use case created from an intake form with the EU AI Act risk step starts with the submitter\'s answers.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Only Admins and Editors see the link and can save a classification. VerifyWise refuses a save from a Reviewer or Auditor.',
    },
    {
      type: 'heading',
      id: 'approval-workflows',
      level: 2,
      text: 'Approval workflows',
    },
    {
      type: 'paragraph',
      text: 'Some organizations need sign-off before a use case moves forward. If you assign an approval workflow, during creation or later from the Overview tab, here is what happens while it is pending:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'All tabs of the use case are disabled, Overview and Settings included. You can still edit the basic fields (title, goal, description, status) with the edit action in the use case list.' },
        { text: 'Framework creation is held back until approval comes through' },
        { text: 'A rejection keeps the tabs locked and updates the status accordingly' },
      ],
    },
    {
      type: 'paragraph',
      text: 'After approval, the deferred frameworks get created and all tabs open up.',
    },
    {
      type: 'paragraph',
      text: 'The workflow must be active, made for use cases, and have an approver on every step. Otherwise the use case is not saved and the form shows why on the **Approval workflow** field.',
    },
    {
      type: 'paragraph',
      text: 'While a request is pending or after it is rejected, only people who manage approval workflows can change or remove the workflow. If you sent the request, withdraw it from the approval request instead. After a rejection, anyone who can edit the use case can send it for approval again under the same workflow (see below). Removing the workflow from a rejected use case does not create its frameworks. They wait until a new review approves it. Workflow changes show up in the use case\'s history.',
    },
    {
      type: 'heading',
      id: 'attach-workflow',
      level: 3,
      text: 'Attaching a workflow to an existing use case',
    },
    {
      type: 'paragraph',
      text: 'The lifecycle panel on a use case\'s Overview tab has an **Approval workflow** field. It shows the attached workflow, or None, and the approval status while a request is pending or after a rejection. Choose **Attach workflow** or **Change workflow**, pick a workflow and save.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Saving a new workflow sends the use case for approval. A planned use case moves to In review until the request is approved or rejected. If the workflow has an auto-approve risk level and the use case\'s risk classification is at or below it, the request is approved at once.' },
        { text: 'Changing the workflow withdraws a pending request and opens a new one under the new workflow.' },
        { text: 'Picking **None** removes the workflow and withdraws a pending request.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Anyone who can change the use case lifecycle can attach a workflow. While a request is pending or rejected, only people who manage approval workflows can change it, and the field says so.',
    },
    {
      type: 'paragraph',
      text: 'People who manage approval workflows see **Create workflow** under the workflow field, in this dialog and in the create use case form. It opens the workflow form with the entity set to Use case, and the new workflow is selected once you save it. The dialog also links to **Manage approval workflows**. When there are no use case workflows yet, the field says so. Everyone else is asked to get an Admin to create one.',
    },
    {
      type: 'heading',
      id: 'resubmit-for-approval',
      level: 3,
      text: 'Resubmitting a rejected use case',
    },
    {
      type: 'paragraph',
      text: 'When a use case\'s approval request is rejected, the requester is notified, and the notification opens the use case. Make the changes the approvers asked for, then choose **Resubmit for approval** next to the **Approval workflow** field on the Overview tab and confirm. A new request goes to the same workflow\'s approvers, and a planned use case moves to In review until the request is approved or rejected. A resubmitted use case is never approved automatically, even if the workflow has an auto-approve risk level: a person rejected it, so a person reviews it again.',
    },
    {
      type: 'paragraph',
      text: 'Anyone who can edit the use case and works on it (its owner, a team member, a member of a group attached to it, or an Admin) can resubmit it. You do not need to manage approval workflows, because the workflow stays the same. The option appears only after a rejection and only while the workflow is still active. If the workflow has been archived, or can no longer review use cases, ask someone who manages approval workflows to change it. The resubmission shows up in the use case\'s history.',
    },
    {
      type: 'heading',
      id: 'lifecycle',
      level: 2,
      text: 'Lifecycle: in review, planned, live, retired',
    },
    {
      type: 'paragraph',
      text: 'The Use cases page splits the inventory into four tabs, each with a count. The lifecycle stage is separate from the status field. Keep using the status to track the work.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'In review', text: 'An approval request is open, or an intake request is waiting for a decision. Intake requests are listed under the search bar, and **Review** opens the submission. The use cases waiting for a decision follow under their own Use cases heading when intake requests are listed. People who can manage intake forms see every request; everyone else sees only the requests they submitted. The search covers them too, but the export leaves them out. The use case is created only when the request is approved. It then arrives as planned. Rejected and superseded requests are not shown. Days in review count from the first time a request was submitted.' },
        { bold: 'Planned', text: 'Approved, or created without an approval workflow, but not in use yet.' },
        { bold: 'Live', text: 'In use. The owner recorded a go-live date.' },
        { bold: 'Retired', text: 'No longer in use. It stays in the inventory with its history.' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/use-cases-in-review-intake.png',
      alt: 'In review tab with an Intake requests table above the use cases waiting for an approval decision',
      caption: 'The In review tab. Intake requests are listed first, with the number of days each one has waited.',
    },
    {
      type: 'image',
      src: '/images/user-guide/use-cases-lifecycle-tabs.png',
      alt: 'Use cases page with the In review, Planned, Live and Retired tabs. The Live tab lists 4 use cases and one is marked Stale',
      caption: 'The Live tab. Transaction fraud scoring is marked Stale because nobody has confirmed it recently.',
    },
    {
      type: 'paragraph',
      text: 'Open a use case to move it along. On the Overview tab, choose **Mark as live** and pick the go-live date (today or earlier), or choose **Retire**. A planned use case that never launches can be retired too. A use case with an approval workflow cannot be marked as live until a review approves it, so not while its request is pending, was rejected or was withdrawn. A rejected use case stays rejected until a new review approves it: choose **Resubmit for approval** to send it to the same workflow again, or, if an admin removed its workflow, attach one and get it approved first. The same panel holds the department. The dashboard uses it to group live use cases.',
    },
    {
      type: 'image',
      src: '/images/user-guide/use-case-mark-as-live.png',
      alt: 'Mark as live dialog with a go-live date picker',
      caption: 'Marking a use case as live records the go-live date.',
    },
    {
      type: 'paragraph',
      text: 'Admins, Editors and the use case owner can change the lifecycle. Auditors cannot, even when they own the use case.',
    },
    {
      type: 'heading',
      id: 'still-live-check',
      level: 3,
      text: 'Still-live check',
    },
    {
      type: 'paragraph',
      text: 'The owner of a live use case confirms from time to time that it is still in use. If nobody confirms it within the check interval, it gets a Stale marker in the list. Its owner gets an email asking them to confirm it or retire it, once per interval until someone acts. To confirm, choose **Confirm still live** on the Overview tab. An external owner cannot sign in to confirm, so their email names a colleague to contact, and someone with edit access confirms or retires the use case for them.',
    },
    {
      type: 'image',
      src: '/images/user-guide/use-case-stale.png',
      alt: 'Overview tab of a live use case with a warning that nobody has confirmed it is still live, and Confirm still live and Retire buttons',
      caption: 'A stale use case. The owner confirms it is still live or retires it.',
    },
    {
      type: 'paragraph',
      text: 'Admins set the interval under Settings, Organization, Still-live check: every 30, 90 or 180 days. The default is 90 days. The same setting covers AI apps.',
    },
    {
      type: 'image',
      src: '/images/user-guide/still-live-check-settings.png',
      alt: 'Still-live check section in organization settings with the Ask owners to confirm dropdown set to every 90 days',
      caption: 'One interval for the whole organization.',
    },
    {
      type: 'paragraph',
      text: 'The dashboard shows the count per stage and what went live or was retired this quarter. It also groups live use cases by department, risk tier or regulation. A separate card lists the stale entries. **Time in review** gives the median and average number of days approved intake requests waited for a decision over the last 12 months.',
    },
    {
      type: 'image',
      src: '/images/user-guide/use-case-lifecycle-dashboard.png',
      alt: 'Dashboard cards for the use case lifecycle, this quarter, time in review, live use cases by department and stale use cases',
      caption: 'The lifecycle cards on the dashboard.',
    },
    {
      type: 'heading',
      id: 'list-view',
      level: 2,
      text: 'Working with the list',
    },
    {
      type: 'paragraph',
      text: 'The main page shows every non-organizational use case. A few tools help you find what you need:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Search', text: 'Looks through use case titles and UC IDs.' },
        { bold: 'Filter', text: 'Narrow by risk level, owner, status, or start date. In the new look, pick a filter chip above the table and choose a value, and use the search box to find a use case by name; in the classic look, the Filter button also filters by name.' },
        { bold: 'Columns', text: 'Show or hide columns: UC ID, title, risk classification, role, start date, last updated.' },
      ],
    },
    {
      type: 'heading',
      id: 'export',
      level: 3,
      text: 'Export',
    },
    {
      type: 'paragraph',
      text: 'Pull the full list into CSV, Excel or PDF. The export covers UC ID, title, risk level, role, start date, last updated, owner, and status.',
    },
    {
      type: 'heading',
      id: 'linked-ai-apps',
      level: 2,
      text: 'Linking AI apps',
    },
    {
      type: 'paragraph',
      text: 'Link a use case to the AI apps it relies on, so each one shows the other. A use case shows its links in the **Linked AI apps** card on the **Overview** tab. An AI app shows them under **Linked use cases** on its detail page. Organizational use cases cannot be linked. Neither can use cases whose approval is pending or rejected. Changing links takes edit rights on AI apps, which Admins and Editors have by default.',
    },
    {
      type: 'paragraph',
      text: 'To start a new AI app from a use case:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'On the **Overview** tab, select **Create AI app from this use case**.' },
        { text: 'Keep the suggested name or enter another. AI app names must be unique.' },
        { text: 'Select **Create AI app**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'You get a draft AI app linked to the use case, with its description, its owner and the models on its **Linked models** tab copied over. If the owner has no account in your organization, for example an external owner, you become the owner of the AI app.',
    },
    {
      type: 'paragraph',
      text: 'To link an existing AI app, open its detail page and select **Add use case** under **Linked use cases**. Select the X next to a use case to remove the link.',
    },
    {
      type: 'heading',
      id: 'roles-and-permissions',
      level: 2,
      text: 'Who can do what',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Admin', text: 'Everything. Create, edit, delete, manage settings, handle approvals.' },
        { bold: 'Editor', text: 'Create and edit use cases, add frameworks and risks.' },
        { bold: 'Reviewer', text: 'Read. Approves or rejects when named as an approver in an approval workflow.' },
        { bold: 'Auditor', text: 'Read only.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Your role sets what you can do. Your connection to the use case sets which use cases you can do it on:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Admins', text: 'Every use case in the organization.' },
        { bold: 'The owner and team members', text: 'Open the use case and do what their role allows.' },
        { bold: 'Assignees of a linked task', text: 'Open the use case read-only, while they are assigned to a task linked to one of its framework controls.' },
        { bold: 'Approvers', text: 'Open the use case read-only, while they are approvers in its active approval workflow.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Other users cannot open or change the use case, including Editors. Assignees and approvers do not see it in their use case list. To link a task to a framework control, you need access to that control\'s use case.',
    },
    {
      type: 'paragraph',
      text: 'Access to a use case also decides which of its risks you see. Owners, team members and group members see the risks linked to it. On that use case, task assignees and approvers see only the risks they own or approve. See **Who can see a risk** in Risk assessment.',
    },
    {
      type: 'heading',
      id: 'notifications',
      level: 2,
      text: 'When you get notified',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Someone assigns you as owner' },
        { text: 'You are added as a team member (email varies by role)' },
        { text: 'An approval request changes status' },
        { text: 'A new use case is created (Slack, if your organization has it connected)' },
        { text: 'A live use case you own has not been confirmed within the check interval' },
      ],
    },
    {
      type: 'heading',
      id: 'connections',
      level: 2,
      text: 'Where use cases plug in',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Risk management', text: 'Risks created inside a use case feed into the global register. You can also link existing risks from the risk management page.' },
        { bold: 'Frameworks', text: 'Compliance progress is tracked per use case. Controls and assessments stay scoped to the use case they belong to.' },
        { bold: 'Model inventory', text: 'Link models so there is a clear trail from business process to underlying AI.' },
        { bold: 'AI apps', text: 'Link the AI apps a use case relies on, or create a draft AI app from the use case.' },
        { bold: 'Vendors', text: 'Vendor risks can be tied to specific use cases.' },
        { bold: 'Dashboard', text: 'The main dashboard rolls up data from every use case: compliance progress, risk distribution, task status.' },
        { bold: 'Evidence hub', text: 'Attach evidence items to use cases for audit readiness.' },
      ],
    },
    {
      type: 'heading',
      id: 'best-practices',
      level: 2,
      text: 'Practical tips',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Keep it one-to-one. One AI system, one use case. Bundling unrelated systems together confuses auditors and weakens your compliance posture.' },
        { text: 'Classify risk early. The EU AI Act classification shapes how much documentation and oversight you need. Fix it at the start rather than retrofitting later.' },
        { text: 'Pick the right owner. They get the notifications and carry the accountability. Choose someone who actually has authority over the AI system, not just a name on paper.' },
        { text: 'Attach frameworks on day one. Tracking compliance from the beginning is always easier than catching up.' },
      ],
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'risk-management',
          articleId: 'risk-assessment',
          title: 'Conducting risk assessments',
          description: 'How to identify and evaluate risks within your use cases',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'model-inventory',
          title: 'Model inventory',
          description: 'Track and manage the AI models behind your use cases',
        },
        {
          collectionId: 'compliance',
          articleId: 'eu-ai-act',
          title: 'EU AI Act compliance',
          description: 'How risk classification maps to regulatory requirements',
        },
        {
          collectionId: 'compliance',
          articleId: 'adding-frameworks',
          title: 'Adding frameworks',
          description: 'Add built-in frameworks to a use case and work through their requirements',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'intake-forms',
          title: 'Intake forms',
          description: 'Set up intake workflows for new AI project submissions',
        },
      ],
    },
  ],
};
