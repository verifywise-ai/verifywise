import type { ArticleContent } from '../../contentTypes';

export const vendorPortalContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The vendor portal is where a contact at a vendor answers a questionnaire you sent. It is a separate page: the contact needs no VerifyWise account and sees nothing of your organization but the one questionnaire. This article describes what the contact sees, so you can answer their questions.',
    },
    {
      type: 'paragraph',
      text: 'If your organization has AI suggestions switched on for vendor assessments, the invitation email and the portal tell the contact that an AI system may help review their answers and that a person makes every decision.',
    },
    {
      type: 'heading',
      id: 'signing-in',
      level: 2,
      text: 'Signing in',
    },
    {
      type: 'ordered-list',
      items: [
        { bold: 'Open the link', text: 'The invitation email holds a personal link. It works for 30 days.' },
        { bold: 'Ask for a code', text: 'The portal shows part of the email address the invitation went to. The contact selects **Send me a code**, and a 6-digit code is emailed to that address.' },
        { bold: 'Enter the code', text: 'The code works for 10 minutes. After five wrong tries it stops working and a new one is needed. A new code can be asked for after one minute, up to five an hour.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'A session lasts two hours. After that the contact opens the link again and asks for a new code. Nothing is lost: answers are saved as they are written.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Only the invited address can sign in',
      text: 'The code always goes to the address on the assessment. Forwarding the invitation email does not let someone else in, unless they can read that mailbox. To invite another person, create a new assessment for them.',
    },
    {
      type: 'heading',
      id: 'answering',
      level: 2,
      text: 'Answering',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Sections', text: 'The questionnaire shows one section at a time, with a count of answered questions. The contact moves with Back and Next, or picks a section from the list.' },
        { bold: 'Saving', text: 'Answers are saved a moment after they are written. The page shows **Saved** when they are. The contact can close the page and continue later, on any device, with the same link.' },
        { bold: 'Notes', text: 'Every question has an optional note for context the answer does not hold.' },
        { bold: 'Files', text: 'Where you allowed or required evidence, the contact uploads files under the question: PDF, PNG, JPG, DOCX, XLSX, TXT or CSV, up to 10 MB each, at most 10 files per question and 100 MB for the questionnaire. A file can be removed until the questionnaire is submitted.' },
        { bold: 'Language', text: 'The portal is available in English, German, French and Spanish. The questions themselves show as you wrote them.' },
      ],
    },
    {
      type: 'heading',
      id: 'submitting',
      level: 2,
      text: 'Submitting',
    },
    {
      type: 'paragraph',
      text: 'The last step, **Review and submit**, lists every required question without an answer and every question that still needs a file, each with a link to it. The contact confirms that the answers are complete and correct, then submits. After that the answers and files can no longer be changed.',
    },
    {
      type: 'paragraph',
      text: 'The person who created the assessment and the person the vendor is assigned to get a notification and an email when a questionnaire is submitted. The contact can open the link again to read what they sent.',
    },
    {
      type: 'heading',
      id: 'after-submitting',
      level: 2,
      text: 'After submitting',
    },
    {
      type: 'paragraph',
      text: 'When you approve or reject the assessment, the contact gets an email with the outcome and the note you wrote for the vendor. The portal shows the same. Your internal note is never shown.',
    },
    {
      type: 'paragraph',
      text: 'When you ask to clarify, the contact gets an email with a new link. After signing in, they see your message above the questionnaire, with a button for each question you marked. Their earlier answers and files are in place. They change what is needed and submit again. Files from an earlier submission can no longer be removed, but new ones can be added.',
    },
    {
      type: 'paragraph',
      text: 'Around the due date the contact gets reminder emails. A reminder does not hold the link; the contact opens the portal with the link in the most recent email that held one.',
    },
    {
      type: 'heading',
      id: 'problems',
      level: 2,
      text: 'When the link does not work',
    },
    {
      type: 'paragraph',
      text: 'The portal shows the same message, "This link does not work", for every link it cannot open. It does not say why, so that a stranger learns nothing from trying links. The usual reasons:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'The link is older than 30 days.' },
        { text: 'You sent a new link, which replaced it, or you revoked it. Asking to clarify also sends a new link.' },
        { text: 'You cancelled the assessment.' },
        { text: 'The link was cut off when it was copied.' },
        { text: 'The Vendor assessments extension is disabled.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'In each case except a cancelled assessment, **Send a new link** on the assessment gets the contact back in. See [[Vendor assessments]](risk-management/vendor-assessments).',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        { collectionId: 'risk-management', articleId: 'vendor-assessments', title: 'Vendor assessments', description: 'Build questionnaires, send them and read the answers.' },
      ],
    },
  ],
};
