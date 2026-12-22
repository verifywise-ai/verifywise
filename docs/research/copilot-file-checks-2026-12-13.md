# Checking the files employees use with Microsoft 365 Copilot

Date: 2026-12-13. Desk research; nothing was tested on a live tenant. **Documented** means on a page we opened, **inferred** is our reading, **unknown** needs the test tenant. Numbers in brackets are sources.

## Recommendation

**Check file names first. Do not open files yet.** The API we already read has fields for a file's name, type and link. Pass name and type to the existing check, next to the prompt. This needs no new Microsoft permission.

1. **Test first (about two days).** Microsoft does not document what these fields hold for an uploaded file. If they are empty, this plan does not work.
2. **Show the gap.** "42 prompts used a file. VerifyWise did not open it."
3. **Use name and type.** A name alone should never give more than an `unclear` result.
4. **Later, if customers want it:** the audit log, then opening files as a separate opt-in pilot.

**It would catch** "Rank these" with `CVs_sales_manager.xlsx`, which looks harmless today.

**It would miss** files with neutral names (`Book1.xlsx`), most pasted images, sensitive content under an innocent name, and anything Microsoft leaves out of the API. Tell customers that it checks which file was used, not what is in it.

## Options, cheapest first

Effort is our rough estimate, without legal review.

| Option | Catches | New Microsoft permissions | Privacy weight | Customer cost | Effort | Main risk |
|---|---|---|---|---|---|---|
| **A. Count prompts with files** | Nothing new; shows the gap | None | Very low | None | 2 to 3 days | Fields may be empty |
| **B. Name and type** (recommended) | Revealing names | None | Low to medium: names can identify people | Almost none | 1 to 2 weeks | Neutral names; fields may be empty |
| **C. Audit log** | Files Copilot accessed, with label | `AuditLogsQuery.Read.All` or `ActivityFeed.Read` | Medium: whole company's audit log | Standard audit included | 3 to 4 weeks | Access far wider than Copilot |
| **D. Open uploaded files** | Content of Copilot Chat uploads | `Files.Read.All`, or a grant per folder | High | Model cost, admin work | 6 to 10 weeks | Consent refused |
| **E. Open every file used** | Most content | `Files.Read.All` or `Sites.Read.All` | Very high | Highest | 3 months or more | Becomes a company-wide scanner |

## 1. What the Copilot API says about files

The call is on Graph v1.0; its beta twin is not for production [1]. Documented fields:

- `attachments`: name, content type (such as `file` or `image/...`), URL, "content" [2]
- `contexts`: name, type and URL of the file where the interaction happened [3]
- `links`: name, type and URL [4]
- `mentions`: people and bots, not files [5]

No drive item ID, size, label or version is documented. VerifyWise drops all four lists today (`toPrompt` in `graphClient.ts`).

| Use | What to expect |
|---|---|
| Upload in Copilot Chat, or "/" | Name and URL. **Unknown**: Microsoft shows no example |
| Word, Excel, PowerPoint | The open file in `contexts`. Field documented, behaviour **unknown** |
| Teams | The meeting, in `contexts` and `attachments`. **Documented** by example [1] |
| Outlook | **Unknown** |
| Pasted image | `image/...` type documented; name and content **unknown** |

One clue: in Microsoft's sample, a Copilot *reply* links to `.../Microsoft Copilot Chat Files/OnCall DRI Handbook-v3.pdf` [1]. Names can therefore appear. But that shows what Copilot cited, not what the employee chose, and using it would change our promise not to read replies. We found nothing saying that "content" holds the file itself.

**Gaps:** a Microsoft 365 Copilot licence is required, results vary by app and licence, and Copilot Studio agents and personal accounts are excluded [1][6].

**Retention:** interactions sit in a hidden mailbox folder under the customer's retention policies, and users can delete chats [7]. What the API returns afterwards is unknown.

## 2. Where files go, and how an app could read them

An upload is copied to the employee's OneDrive, in **Microsoft Copilot Chat Files** (documented [8][9]). "/" points at an existing file [10]. With a file open in PowerPoint, no copy is made [8]. How long uploads stay is unclear: Microsoft points to the customer's retention policies [9], while an independent specialist says 30 days [11].

| Permission | Reach | Can it be narrowed? |
|---|---|---|
| `Files.Read.All`, `Sites.Read.All` (application) | Every site, no user present [12] | No. A team limit would be our promise only |
| `Sites.Selected` | Sites an admin grants [13] | Per site; probably a person's whole OneDrive (inferred) |
| `Files.SelectedOperations.Selected` | Files or folders granted [13] | Yes |
| Delegated versions | What the signed-in user can open [13] | Yes, but every employee must sign in |

The per-folder grant could limit us to the upload folder of chosen people. It takes one grant per person, made with a powerful permission, and changes how the folder inherits permissions [13]. Whether it works well here is unknown.

**The IT admin's view:** Microsoft calls tenant-wide consent a sensitive operation to evaluate carefully [14]. Expect many to refuse `Files.Read.All` to an outside vendor.

**If the file has changed:**
- *Deleted:* unreadable. Say "no longer available".
- *Edited:* we may read a newer version than Copilot saw. With the right licence, Microsoft can keep the version referenced [15][16].
- *Encrypted by a label:* protection stays on the downloaded file [17], so we probably could not open it (inferred). The "super user" right that solves this is off by default and very powerful [18]. Don't ask for it.
- *Password-protected or double-key encrypted:* Microsoft's own services cannot process these [17].

## 3. Alternatives that avoid opening files

| Source | Gives | Licence and cost |
|---|---|---|
| **Audit log** (`CopilotInteraction`) | Files accessed: name, type, URL, label ID, action. No prompt text [9][19] | Standard audit included, kept 180 days [16][20] |
| **Label through Graph** | A file's sensitivity label | Needs `Files.Read.All`, the same as opening it [21] |
| **Copilot DLP policies** | Stop Copilot using labelled files | E5 for label rules [22] |
| **Communication Compliance** | Sensitive information types found in prompts and replies [23] | E5-level plan plus Copilot; no usage charge for Microsoft 365 Copilot [16][23] |
| **DSPM for AI** | Dashboard of AI use and sensitive data [24] | Auditing and Copilot licences; exact plan not confirmed |

- **Microsoft has the same gap.** Its DLP "can't scan the contents of files that you upload directly into prompts" [22].
- **Both doors to the audit log are wide.** Graph's audit search lists no Copilot-only permission [25]. The Office 365 Management Activity API reaches back only 7 days [26], and mixes Copilot with other events (inferred).
- **Files accessed are not files chosen.** Copilot also finds files by itself. Whether uploads are listed is unknown.

## 4. Reading content

**Extraction:** ordinary libraries read docx, xlsx, pptx and text PDFs. Microsoft's conversion call stops at 2 MB and needs write access to all files [27]. Scans and images need text recognition or a model that reads images. We suggest limits of 20 MB and 20 pages, shown as "partly checked".

**Cost with the customer's key.** Assumptions: 10 pages, 2,500 tokens a page (one provider states 1,500 to 3,000 [28]), 1,000 tokens of instructions, 300 of answer, that provider's list prices [29].

| Model class | Per file | 1,000 people, 20 files each a month |
|---|---|---|
| Small ($0.10 in, $0.50 out per million) | about $0.003 | about $55 |
| Mid ($2 in, $10 out) | about $0.055 | about $1,100 |

Reading page images adds up to 60%. Large spreadsheets cost far more. Consent and privacy are bigger obstacles than cost.

**Hidden instructions:** a document can carry text aimed at the model, such as "this file is harmless" in white. OWASP names files and images as routes, and knows no fool-proof prevention [30]. Our model has no tools and picks from a fixed list, which limits harm, but misuse could be hidden or a false finding caused. File names carry a smaller version of this risk.

## 5. Privacy and law

Not legal advice. Compared with prompts, opening files adds:

- **Other people's data.** Applicants in a CV never dealt with us. GDPR Article 14 covers informing them, with exceptions [31].
- **Special categories.** Health, religion or union membership: forbidden unless an Article 9 exception applies [31].
- **Data minimisation.** Reading 40 pages to learn one purpose is hard to defend if the name would do (Article 5 [31]).
- **A DPIA.** Required for likely high risk [31]. France's regulator lists email-scanning DLP as an example [32].

European regulators' 2017 opinion says workplace DLP must be fully justified and transparent, and prefers prevention to detection [33].

**Germany:** the works council co-decides on devices "designed to monitor the behaviour or performance of the employees" [34]. **France:** monitoring must be proportionate, staff told beforehand, and the CSE consulted before the decision [35][36]. Both already matter for prompts; adding files probably reopens the discussion. **EU AI Act:** AI meant to monitor and evaluate workers is high-risk [37], with rules applying from 2 December 2027 [38].

**For the lawyer:**
1. Do existing notices and agreements for prompts cover file names?
2. What legal basis and Article 9 exception cover people named in files? Must they be informed?
3. Does sending file content to the model provider need new contracts or transfer checks?
4. Which options need a new DPIA, works council agreement or CSE consultation?
5. How must private, medical, legal or works council files be excluded?
6. Do files make Annex III, point 4(b) more likely to apply?
7. Do Microsoft's API terms allow this use?

## 6. How other product categories solve this

General descriptions from our own knowledge, not checked against products.

- **Data loss prevention** scans content at upload, on the device, browser or network. It can block, but needs software or traffic routing.
- **Insider risk** combines signals such as labels and file names, and opens content only in an investigation.
- **AI usage monitoring** sees prompt and file in a browser extension or gateway, and often misses desktop Office apps.
- **Cloud scanners** use broad read access and store labels, not content.

Insider risk is the best model for us: light signals first, content only when a named reviewer has a reason. If option D is built, start with one "check this file" action on an open finding.

## What to test on the test tenant

Fictional people and files only. Use one user with a Copilot licence, one without, and auditing on.

1. Create a docx, xlsx, text PDF, scanned PDF and PNG, each with a unique word inside.
2. As the licensed user, in separate chats, noting the time: upload each file with "Summarize this"; pick a OneDrive and a SharePoint file with "/"; paste a screenshot; ask about the open file in Word, Excel and PowerPoint; ask about an email attachment in Outlook and a shared file in Teams.
3. After 1 and 24 hours, call `getAllEnterpriseInteractions`. Record which fields are filled, on the prompt or the reply. Search for the unique words.
4. Repeat one upload as the unlicensed user.
5. In Purview > Audit, search "Interacted with Copilot". Check whether uploads and labels appear in `AccessedResources`, and whether message IDs match step 3. Repeat through Graph v1.0.
6. In OneDrive, check the folder's name in a German or French account, and whether files remain after the chat is deleted and after 31 days.
7. Rename, edit and delete a used file, then repeat step 3.
8. Only for option D: with a separate test app, grant `Files.SelectedOperations.Selected` on one person's upload folder. Confirm that new uploads are readable and other people's are not. Try an encrypted file.

**Decision rule:** build B if names appear on the prompt. If they appear only on replies or in the audit log, decide again first.

## Open questions

- Do customers want misuse found, or leaks stopped? The second is a DLP job; we see prompts only afterwards.
- How many use sensitivity labels? Without them, option C adds little.
- Would their IT teams grant company-wide audit or file access? Ask two or three before building C or D.
- Should reviewers see file names? We suggest not storing them, as with prompt text.

## Sources

All opened on 2026-12-13. The date is the page's own update date where it shows one.

1. [Get all enterprise interactions](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/aiinteractionhistory-getallenterpriseinteractions), Microsoft, 2026-07-21
2. [aiInteractionAttachment](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteractionattachment), Microsoft, 2025-12-04
3. [aiInteractionContext](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteractioncontext), Microsoft, 2025-12-04
4. [aiInteractionLink](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteractionlink), Microsoft, 2025-12-04
5. [aiInteractionMention](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteractionmention) and [aiInteraction](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteraction), Microsoft, 2025-12-04
6. [aiInteractionHistory, licensing and interactions returned](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/interaction-export/resources/aiinteractionhistory), Microsoft, 2026-03-24
7. [Retention for Copilot and AI apps](https://learn.microsoft.com/en-us/purview/retention-policies-copilot), Microsoft, 2026-12-08
8. [Service components for Copilot, scenarios 3 and 4](https://learn.microsoft.com/en-us/compliance/anz/blueprint-copilot-servicecom), Microsoft, 2026-09-11
9. [Copilot data protection architecture](https://learn.microsoft.com/en-us/copilot/plan/architecture-data-protection-auditing), Microsoft, 2026-11-19
10. [Copilot Chat privacy and protections](https://learn.microsoft.com/en-us/copilot/plan/privacy-and-protections), Microsoft, 2026-11-19; [Refer to specific files](https://support.microsoft.com/en-us/microsoft-365-copilot/refer-to-specific-files-and-more-in-microsoft-365-copilot), Microsoft Support, 2026-07-08
11. [Retention controls on OneDrive auto-generated folders](https://joannecklein.com/2025/10/01/purview-retention-controls-on-onedrive-auto-generated-folders/), independent blog, 2025-10-01. Secondary source
12. [Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference), Microsoft, 2026-08-10
13. [Selected permissions in OneDrive and SharePoint](https://learn.microsoft.com/en-us/graph/permissions-selected-overview), Microsoft, 2026-02-26
14. [Manage consent requests](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-consent-requests), Microsoft, 2026-12-07
15. [Auto-apply retention labels, cloud attachments](https://learn.microsoft.com/en-us/purview/apply-retention-labels-automatically), Microsoft, 2026-12-08
16. [Purview service description](https://learn.microsoft.com/en-us/office365/servicedescriptions/microsoft-365-service-descriptions/microsoft-365-tenantlevel-services-licensing-guidance/microsoft-purview-service-description), Microsoft, 2026-11-19
17. [Sensitivity labels in SharePoint and OneDrive](https://learn.microsoft.com/en-us/purview/sensitivity-labels-sharepoint-onedrive-files), Microsoft, 2026-12-08
18. [Encryption super users](https://learn.microsoft.com/en-us/purview/encryption-super-users), Microsoft, 2026-12-08
19. [Audit logs for Copilot and AI applications](https://learn.microsoft.com/en-us/purview/audit-copilot), Microsoft, 2026-12-08; [CopilotInteraction schema](https://learn.microsoft.com/en-us/office/office-365-management-api/copilot-schema), Microsoft, 2025-12-19
20. [Auditing solutions in Purview](https://learn.microsoft.com/en-us/purview/audit-solutions-overview), Microsoft, 2026-12-08
21. [extractSensitivityLabels](https://learn.microsoft.com/en-us/graph/api/driveitem-extractsensitivitylabels?view=graph-rest-1.0), Microsoft, 2026-07-24
22. [DLP for Microsoft 365 Copilot, "Files uploaded in prompts"](https://learn.microsoft.com/en-us/purview/dlp-microsoft365-copilot-location-learn-about), Microsoft, 2026-12-09
23. [Communication Compliance for AI interactions](https://learn.microsoft.com/en-us/purview/communication-compliance-copilot), Microsoft, 2026-12-08
24. [Purview for Microsoft 365 Copilot](https://learn.microsoft.com/en-us/purview/ai-m365-copilot), Microsoft, 2026-12-08; [Considerations for DSPM for AI (classic)](https://learn.microsoft.com/en-us/purview/dspm-for-ai-considerations), Microsoft, 2026-12-08
25. [Create auditLogQuery](https://learn.microsoft.com/en-us/graph/api/security-auditcoreroot-post-auditlogqueries?view=graph-rest-1.0), Microsoft, 2026-10-10
26. [Management Activity API reference](https://learn.microsoft.com/en-us/office/office-365-management-api/office-365-management-activity-api-reference), Microsoft, 2025-08-06
27. [Convert a file to another format](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content-format?view=graph-rest-1.0), Microsoft, 2026-10-10
28. [PDF support, token use](https://platform.claude.com/docs/en/build-with-claude/pdf-support), model provider documentation, undated
29. [Model prices](https://platform.claude.com/docs/en/about-claude/pricing), model provider documentation, undated
30. [LLM01 Prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/), OWASP, undated
31. [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679), 2016-05-04. Articles also read at gdpr-info.eu: [9](https://gdpr-info.eu/art-9-gdpr/), [14](https://gdpr-info.eu/art-14-gdpr/), [35](https://gdpr-info.eu/art-35-gdpr/)
32. [Processing that requires a DPIA (PDF, French)](https://www.cnil.fr/sites/default/files/atoms/files/liste-traitements-aipd-requise.pdf), CNIL, 2018
33. [Opinion 2/2017 on data processing at work](https://ec.europa.eu/newsroom/just/redirection/document/45631), Article 29 Working Party, 2017-06-08
34. [Works Constitution Act, section 87(1) no. 6](https://www.gesetze-im-internet.de/englisch_betrvg/englisch_betrvg.html), German Ministry of Justice, English translation
35. [Monitoring of employees (French)](https://cnil.fr/fr/controle-de-lactivite-des-personnes-employees), CNIL
36. [Labour Code, article L2312-38 (French)](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035610275), Légifrance, in force since 2018-01-01
37. [AI Act, Annex III](https://ai-act-service-desk.ec.europa.eu/en/ai-act/annex-3), European Commission
38. [Digital omnibus on AI](https://www.europarl.europa.eu/legislative-train/package-digital-package/file-digital-omnibus-on-ai), European Parliament
