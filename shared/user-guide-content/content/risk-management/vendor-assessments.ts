import type { ArticleContent } from '../../contentTypes';

export const vendorAssessmentsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'A vendor assessment is a questionnaire you send to a person at a vendor. That person answers it and uploads supporting files in the vendor portal, a separate page that needs no VerifyWise account. You read the answers and the files on the assessment once it is submitted.',
    },
    {
      type: 'paragraph',
      text: 'Assessments are part of the **Vendor assessments** extension. An Admin enables it on the **Extensions** page; until then the Assessments tab is hidden. See [[Extensions]](integrations/extensions).',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Before you enable it',
      text: 'Invitations are sent by email and link to your VerifyWise address. The extension can only be enabled on a deployment that has its app address and an email provider set up. The Extensions page says which of the two is missing.',
    },
    {
      type: 'heading',
      id: 'questionnaires',
      level: 2,
      text: 'Questionnaires',
    },
    {
      type: 'paragraph',
      text: 'Open **Vendors** > **Assessments** and select **Questionnaires**. The list starts with one built-in questionnaire, **AI vendor due diligence**, which you can use as it is, edit or duplicate. Select **New questionnaire** to build your own.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Sections', text: 'A questionnaire is split into sections. The vendor answers one section at a time. Add, rename, reorder and delete sections above the questions.' },
        { bold: 'Questions', text: 'Add a question from the field types on the left: short text, long text, number, date, dropdown, multi-select and checkbox. Select a question to set its label, help text, options and whether it is required.' },
        { bold: 'Evidence', text: 'For each question, choose whether the vendor can or must upload files with the answer. For a dropdown or multi-select you can require files only for certain answers, for example only when the vendor answers "Yes". **What to upload** tells the vendor which document you expect.' },
        { bold: 'Suggested risks', text: 'For a dropdown or multi-select question, tick an answer to attach a vendor risk to it: a description, an impact, an action plan, a likelihood and a severity. When a vendor picks that answer, the risk is suggested on the assessment for your team to review. The vendor never sees it.' },
        { bold: 'Framework references', text: 'Notes such as a clause number, one per line. Your team sees them next to the answer. The vendor never sees them.' },
        { bold: 'Preview as vendor', text: 'Shows the questionnaire as the vendor contact sees it. Nothing you enter in the preview is saved.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'An assessment keeps the questions it was sent with. Editing a questionnaire changes only the assessments you send afterwards. A questionnaire that an assessment uses cannot be deleted; archive it instead, which takes it out of the list for new assessments.',
    },
    {
      type: 'heading',
      id: 'sending',
      level: 2,
      text: 'Sending an assessment',
    },
    {
      type: 'ordered-list',
      items: [
        { bold: 'New assessment', text: 'On the Assessments tab, select **New assessment**.' },
        { bold: 'Vendor and questionnaire', text: 'Choose the vendor and the questionnaire. If the vendor has AI apps, you can name the one the assessment is about.' },
        { bold: 'Contact', text: 'Enter the name and email address of the person at the vendor. The invitation and every sign-in code go to this address.' },
        { bold: 'Due date', text: 'The date you want the answers by.' },
        { bold: 'Send or save', text: '**Send** emails the invitation at once. **Save draft** keeps the assessment for later; a draft needs only the vendor and the questionnaire, and the vendor sees nothing of it.' },
      ],
    },
    {
      type: 'heading',
      id: 'statuses',
      level: 2,
      text: 'Statuses',
    },
    {
      type: 'table',
      columns: [
        { key: 'status', label: 'Status' },
        { key: 'meaning', label: 'What it means' },
      ],
      rows: [
        { status: 'Draft', meaning: 'Not sent yet. You can still change every field.' },
        { status: 'Sent', meaning: 'The invitation was emailed. The contact has not saved an answer yet.' },
        { status: 'In progress', meaning: 'The contact has started answering.' },
        { status: 'Submitted', meaning: 'The contact submitted the answers. They can no longer change them.' },
        { status: 'Cancelled', meaning: 'You cancelled the assessment. The contact can no longer open it.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'An assessment that is past its due date while the vendor still has to answer is marked **Overdue**. Use the filters above the table to list assessments by status, vendor, questionnaire, due date or overdue.',
    },
    {
      type: 'heading',
      id: 'invitation',
      level: 2,
      text: 'The invitation link',
    },
    {
      type: 'paragraph',
      text: 'The invitation email holds a personal link that works for 30 days. The Invitation column shows whether the link is active, expired or revoked. Open the menu at the end of a row for these actions:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Send a new link', text: 'Emails a new link, valid for 30 days. The link sent before stops working. Use it when the link expired or the email was lost.' },
        { bold: 'Revoke link', text: 'Stops the link at once and signs the contact out of the portal. Answers saved so far are kept, and you can send a new link later.' },
        { bold: 'Cancel assessment', text: 'Closes the assessment for the vendor. This cannot be undone.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'To send the questionnaire to a different person, revoke the link, then create a new assessment for the new contact.',
    },
    {
      type: 'heading',
      id: 'answers',
      level: 2,
      text: 'Reading the answers',
    },
    {
      type: 'paragraph',
      text: 'Select a row to open the assessment. The top of the page shows the contact, the dates and the state of the invitation. Once the vendor has submitted, the answers show by section, with the vendor\'s notes, your framework references and the files uploaded for each question. Select **Download** to save a file.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Files are not scanned for malware',
      text: 'VerifyWise checks the type and size of each uploaded file, but does not scan files for malware. Treat a file from a vendor as you would an email attachment from outside your organization.',
    },
    {
      type: 'paragraph',
      text: 'Files uploaded by a vendor stay on the assessment. They do not appear in the file manager, the evidence hub or search.',
    },
    {
      type: 'heading',
      id: 'review',
      level: 2,
      text: 'Deciding on an assessment',
    },
    {
      type: 'paragraph',
      text: 'A submitted assessment waits for a decision. An Admin or a Reviewer sees three actions at the top of the assessment:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Approve', text: 'Closes the assessment as approved. The vendor is marked as **Reviewed**, with you as the reviewer and the next review date you choose (a year ahead unless you change it).' },
        { bold: 'Reject', text: 'Closes the assessment as rejected. A reason is required. The vendor is marked as **Requires follow-up**.' },
        { bold: 'Ask to clarify', text: 'Opens the questionnaire again for the contact. Write a message, and optionally add the questions you want looked at again, each with what you ask.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Approve and reject have two notes. The **internal note** (the reason, when you reject) is for your team only and never reaches the vendor. The **note for the vendor** is sent to the contact by email and shown in the vendor portal. A decision cannot be undone.',
    },
    {
      type: 'paragraph',
      text: 'The contact is told of every decision by email. If that email cannot be sent, the decision is still saved and the page says so, so you can tell the contact yourself.',
    },
    {
      type: 'heading',
      id: 'suggested-risks',
      level: 2,
      text: 'Suggested risks',
    },
    {
      type: 'paragraph',
      text: 'Once a vendor submits, the assessment shows a **Suggested risks** section above the answers. Each suggestion names the question it rests on and quotes the answer. Nothing is added to the vendor risk register by itself: select **Preview suggested risk** to open the vendor risk form with the suggestion filled in, change what is not right and save, or select **Dismiss** and give a reason. A dismissed suggestion does not come back in a later round. The same suggestions are listed for all vendors on **Vendors** > **Suggested risks**, where **Source** narrows the list to research or questionnaires.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'From answer options', text: 'A risk you attached to an answer in the questionnaire is suggested whenever a vendor picks that answer. This always works and uses no AI.' },
        { bold: 'From AI', text: 'Off by default. An Admin turns on **Suggest risks with AI** on **Extensions** > **Vendor assessments**. The answers of each submitted questionnaire are then sent to the language model of your organization\'s LLM key, which suggests up to 10 risks, each quoting the answer it rests on. Each submission is one model call, billed to that key. The contact\'s name and email are never sent.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'AI suggestions are written by a language model and can be wrong, so check the quoted answers before you add one. If the analysis fails, or your organization has no LLM key, the section says so and an Admin or Editor can select **Run AI analysis** to try again; the suggestions from answer options are there either way. While the AI switch is on, the invitation email and the vendor portal tell the contact that an AI system may help review their answers and that a person makes every decision.',
    },
    {
      type: 'heading',
      id: 'clarification',
      level: 2,
      text: 'Clarification rounds',
    },
    {
      type: 'paragraph',
      text: 'When you ask to clarify, the contact gets an email with a new link and your message. The link sent before stops working. In the portal the earlier answers are filled in, the questions you added are marked with what you ask, and the contact changes what is needed and submits again.',
    },
    {
      type: 'paragraph',
      text: 'Each submission is a round. On the assessment, choose a round to read its answers. An answer that differs from the round before is marked **Changed in this round**, and a file uploaded in an earlier round stays with its question. Earlier rounds are kept as they were submitted. You can ask to clarify as often as needed.',
    },
    {
      type: 'heading',
      id: 'reassess',
      level: 2,
      text: 'Reassessing a vendor',
    },
    {
      type: 'paragraph',
      text: 'On an approved or rejected assessment, **Reassess** creates a new draft for the same vendor, questionnaire and contact. Set a due date, change the contact if needed, and send it. The contact finds the answers of the earlier assessment filled in and only has to update them; files are uploaded again where a question needs them. The new assessment lists the earlier ones under **Earlier assessments**.',
    },
    {
      type: 'paragraph',
      text: 'When you edit a vendor, its **Assessments** tab lists all assessments of that vendor with their status.',
    },
    {
      type: 'heading',
      id: 'reminders',
      level: 2,
      text: 'Reminders',
    },
    {
      type: 'paragraph',
      text: 'While the vendor still has to answer, the contact gets a reminder by email three days before the due date, on the due date, and once more a week after it. Each reminder is sent once. Reminders stop when the questionnaire is submitted or the assessment is cancelled.',
    },
    {
      type: 'heading',
      id: 'retention',
      level: 2,
      text: 'How long assessments are kept',
    },
    {
      type: 'paragraph',
      text: 'Assessments are kept indefinitely unless an Admin chooses otherwise. On **Extensions** > **Vendor assessments**, **Keep closed assessments for** sets a period from 1 to 10 years. Approved, rejected and cancelled assessments are then deleted that long after they were closed, with their answers and files. Assessments that are still open are never deleted. Each deletion is recorded in the audit ledger.',
    },
    {
      type: 'heading',
      id: 'roles',
      level: 2,
      text: 'Who can do what',
    },
    {
      type: 'table',
      columns: [
        { key: 'action', label: 'Action' },
        { key: 'roles', label: 'Roles' },
      ],
      rows: [
        { action: 'Enable or disable the extension', roles: 'Admin, or a custom role with the extensions permission' },
        { action: 'See assessments, answers and files', roles: 'Everyone who can see vendors' },
        { action: 'Build and edit questionnaires', roles: 'Admin, Editor' },
        { action: 'Create, send, resend, revoke, cancel and reassess assessments', roles: 'Admin, Editor' },
        { action: 'Approve, reject or ask to clarify', roles: 'Admin, Reviewer' },
        { action: 'Add a suggested risk to the register, dismiss one, run the AI analysis again', roles: 'Admin, Editor' },
        { action: 'Turn AI suggestions on or off', roles: 'Admin, or a custom role with the extensions permission' },
        { action: 'Set how long closed assessments are kept', roles: 'Admin, or a custom role with the extensions permission' },
      ],
    },
    {
      type: 'heading',
      id: 'disabling',
      level: 2,
      text: 'Disabling the extension',
    },
    {
      type: 'paragraph',
      text: 'When an Admin disables Vendor assessments, the Assessments tab is hidden and invitation links stop working for vendor contacts. Questionnaires, assessments, answers and files are kept, and links work again when the extension is enabled again, as long as they have not expired.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        { collectionId: 'risk-management', articleId: 'vendor-portal', title: 'The vendor portal', description: 'What your vendor contact sees and does.' },
        { collectionId: 'risk-management', articleId: 'vendor-management', title: 'Vendor management', description: 'Add vendors and track their review.' },
        { collectionId: 'integrations', articleId: 'extensions', title: 'Extensions', description: 'Enable and disable built-in extensions.' },
      ],
    },
  ],
};
