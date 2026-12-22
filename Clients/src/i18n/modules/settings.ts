// settings strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "Suggest risks with AI": "Risiken mit KI vorschlagen",
  "When on, the answers of each submitted questionnaire are sent to the language model of your organization's LLM key, which suggests risks for a person to accept or dismiss. Each submission is one model call, billed to that key. The vendor is told that an AI system may process the answers. The contact's name and email are never sent.":
    "Wenn eingeschaltet, werden die Antworten jedes eingereichten Fragebogens an das Sprachmodell des LLM-Schlüssels Ihrer Organisation gesendet, das Risiken vorschlägt, die ein Mensch annimmt oder verwirft. Jede Einreichung ist ein Modellaufruf, der über diesen Schlüssel abgerechnet wird. Dem Anbieter wird mitgeteilt, dass ein KI-System die Antworten verarbeiten kann. Name und E-Mail-Adresse der Kontaktperson werden nie gesendet.",
  "Keep closed assessments for": "Abgeschlossene Bewertungen aufbewahren für",
  "Approved, rejected and cancelled assessments are deleted this long after they were closed, with their answers and evidence files. Open assessments are never deleted.":
    "Genehmigte, abgelehnte und abgebrochene Bewertungen werden nach dieser Zeit ab ihrem Abschluss gelöscht, samt Antworten und Nachweisdateien. Offene Bewertungen werden nie gelöscht.",
  "1 year": "1 Jahr",
  "2 years": "2 Jahre",
  "3 years": "3 Jahre",
  "5 years": "5 Jahre",
  "7 years": "7 Jahre",
  "10 years": "10 Jahre",
  "Vendor assessments": "Anbieterbewertungen",
  "Send a due diligence questionnaire to a vendor contact, who answers it and uploads evidence in a separate portal.":
    "Senden Sie einen Due-Diligence-Fragebogen an eine Kontaktperson beim Anbieter, die ihn in einem separaten Portal beantwortet und Nachweise hochlädt.",
  "Vendor assessments enabled.": "Anbieterbewertungen aktiviert.",
  "Vendor assessments disabled.": "Anbieterbewertungen deaktiviert.",
  "The Assessments tab is hidden in Vendors, and invitation links stop working for vendor contacts. Questionnaires, assessments, answers and evidence are kept.":
    "Der Tab „Bewertungen“ wird unter Anbieter ausgeblendet, und Einladungslinks funktionieren für Kontaktpersonen der Anbieter nicht mehr. Fragebögen, Bewertungen, Antworten und Nachweise bleiben erhalten.",
  "Vendors → Assessments": "Anbieter → Bewertungen",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set, so invitation links cannot be built. Ask the person who runs this deployment to set it.":
    "Anbieterbewertungen können noch nicht aktiviert werden. Die App-Adresse (FRONTEND_URL) ist nicht festgelegt, daher können keine Einladungslinks erstellt werden. Bitten Sie die Person, die diese Installation betreibt, sie festzulegen.",
  "Vendor assessments cannot be enabled yet. Email is not set up, so invitations and sign-in codes cannot be sent. Ask the person who runs this deployment to set it up.":
    "Anbieterbewertungen können noch nicht aktiviert werden. E-Mail ist nicht eingerichtet, daher können keine Einladungen und Anmeldecodes gesendet werden. Bitten Sie die Person, die diese Installation betreibt, E-Mail einzurichten.",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set and email is not set up, so invitations cannot be sent. Ask the person who runs this deployment to set both.":
    "Anbieterbewertungen können noch nicht aktiviert werden. Die App-Adresse (FRONTEND_URL) ist nicht festgelegt und E-Mail ist nicht eingerichtet, daher können keine Einladungen gesendet werden. Bitten Sie die Person, die diese Installation betreibt, beides einzurichten.",
  "Choose": "Auswählen",
  "Choose a project and issue type to map statuses.":
    "Wählen Sie ein Projekt und einen Vorgangstyp, um Status zuzuordnen.",
  "Choose a use case": "Anwendungsfall auswählen",
  "Choose an incident type": "Vorfallstyp auswählen",
  "Choose an issue type": "Vorgangstyp auswählen",
  "Could not load the Jira incidents settings. Reload the page to try again.":
    "Die Einstellungen für Jira-Vorfälle konnten nicht geladen werden. Laden Sie die Seite neu, um es erneut zu versuchen.",
  "Could not load the sync activity.":
    "Die Synchronisierungsaktivität konnte nicht geladen werden.",
  "Import only issues with this label. Leave empty to import every issue.":
    "Nur Vorgänge mit diesem Label importieren. Leer lassen, um alle Vorgänge zu importieren.",
  "Jira to VerifyWise": "Jira nach VerifyWise",
  "VerifyWise to Jira": "VerifyWise nach Jira",
  "No sync activity yet": "Noch keine Synchronisierungsaktivität",
  "Save the connection to choose a Jira project.":
    "Speichern Sie die Verbindung, um ein Jira-Projekt auszuwählen.",
  "Save the connection to map Jira priorities.":
    "Speichern Sie die Verbindung, um Jira-Prioritäten zuzuordnen.",
  "Don't change Jira": "Jira nicht ändern",
  "Event": "Ereignis",
  "Jira issue": "Jira-Vorgang",
  "Imported": "Importiert",
  "Status from Jira": "Status aus Jira",
  "Status to Jira": "Status nach Jira",
  "Jira left unchanged": "Jira unverändert gelassen",
  "Enter your Jira site URL": "Geben Sie die URL Ihrer Jira-Website ein",
  "Enter the service account email": "Geben Sie die E-Mail des Dienstkontos ein",
  "Enter the API token": "Geben Sie das API-Token ein",
  "Enter the API token again after changing the site URL or email":
    "Geben Sie das API-Token nach einer Änderung der Website-URL oder E-Mail erneut ein",
  "Map every Jira status": "Ordnen Sie jeden Jira-Status zu",
  "Enter the reporter": "Geben Sie den Meldenden ein",
  "Could not test the connection to Jira.": "Die Verbindung zu Jira konnte nicht getestet werden.",
  "Could not load the options from Jira.": "Die Optionen aus Jira konnten nicht geladen werden.",
  "Enabled — risks include monetary estimates based on the FAIR model: annual loss expectancy, residual risk after controls, and return on mitigation investment.":
    "Aktiviert — Risiken enthalten monetäre Schätzungen auf Basis des FAIR-Modells: erwarteter Jahresverlust, Restrisiko nach Maßnahmen und Rendite der Risikominderung.",
  "Disabled — risks use qualitative scoring only, based on severity and likelihood.":
    "Deaktiviert — Risiken verwenden nur eine qualitative Bewertung auf Basis von Schweregrad und Eintrittswahrscheinlichkeit.",
  "Add item": "Element hinzufügen",
  "Confirm logo removal": "Entfernen des Logos bestätigen",
  "Bulk upload": "Massen-Upload",
  "Skipped": "Übersprungen",
  "Owner name": "Name des Verantwortlichen",
  "No default": "Kein Standard",
  "PII detected": "Personenbezogene Daten erkannt",
  "Evaluation": "Bewertung",
  "Dataset Bulk Upload": "Massen-Upload für Datensätze",
  "Comma-separated column names containing PII":
    "Kommagetrennte Spaltennamen mit personenbezogenen Daten",
  "Features": "Funktionen",
  "API Keys": "API-Schlüssel",
  "LLM Keys": "LLM-Schlüssel",
  "Audit ledger": "Prüfjournal",
  "Manage your profile, security, team members, and application preferences.":
    "Verwalten Sie Ihr Profil, die Sicherheit, Teammitglieder und Anwendungseinstellungen.",
  "Date format": "Datumsformat",
  "Language": "Sprache",
  "Select a language": "Sprache auswählen",
  "Header name": "Header-Name",
  "Confirm new password": "Neues Passwort bestätigen",
  "Confirm save": "Speichern bestätigen",
  "Could not copy the link. Select it and copy it manually.":
    "Der Link konnte nicht kopiert werden. Markieren Sie ihn und kopieren Sie ihn manuell.",
  "Invitation link": "Einladungslink",
  "Share the invitation link": "Einladungslink teilen",
  "The email service is unavailable, so the invitation could not be resent. Links sent earlier no longer work. Share this link with the invitee instead.":
    "Der E-Mail-Dienst ist nicht verfügbar, daher konnte die Einladung nicht erneut gesendet werden. Zuvor gesendete Links funktionieren nicht mehr. Teilen Sie stattdessen diesen Link mit der eingeladenen Person.",
  "The invitation was created, but the email could not be sent. Share this link with the invitee so they can create an account.":
    "Die Einladung wurde erstellt, aber die E-Mail konnte nicht gesendet werden. Teilen Sie diesen Link mit der eingeladenen Person, damit sie ein Konto erstellen kann.",
  "The invitation email could not be sent": "Die Einladungs-E-Mail konnte nicht gesendet werden",
  "Create New API Key": "Neuen API-Schlüssel erstellen",
  "Create new key": "Neuen Schlüssel erstellen",
  "Delete API Key": "API-Schlüssel löschen",
  "Revoke API Key": "API-Schlüssel widerrufen",
  "Filter and export": "Filtern und exportieren",
  "Invite team member": "Teammitglied einladen",
  "Remove profile photo": "Profilbild entfernen",
  "Resend invitation": "Einladung erneut senden",
  "Revoke invitation": "Einladung widerrufen",
  "Save retention settings": "Aufbewahrungseinstellungen speichern",
  "Advisor": "Berater",
  "All entity types": "Alle Entitätstypen",
  "All entry types": "Alle Eintragstypen",
  "Current password": "Aktuelles Passwort",
  "Entity ID": "Entitäts-ID",
  "Hash": "Hash",
  "Immutable records": "Unveränderliche Datensätze",
  "New password": "Neues Passwort",
  "Notification": "Benachrichtigung",
  "Search user...": "Benutzer suchen...",
  "User preferences set successfully.": "Benutzereinstellungen erfolgreich festgelegt.",
  "User preferences updated successfully.": "Benutzereinstellungen erfolgreich aktualisiert.",
  "Failed to update User preferences. Please try again.":
    "Aktualisierung der Benutzereinstellungen fehlgeschlagen. Bitte erneut versuchen.",
  "Tamper-proof audit ledger": "Manipulationssicheres Prüfjournal",
  "Username": "Benutzername",
  "What gets logged?": "Was wird protokolliert?",
  "No audit ledger entries found.": "Keine Prüfjournal-Einträge gefunden.",
  "Exporting...": "Export läuft...",
  "I copied the key": "Ich habe den Schlüssel kopiert",
  "Loading roles...": "Rollen werden geladen...",
  "Use the filters above to narrow entries by action type, user, or entity. Export filtered results for audit reporting.":
    "Nutzen Sie die Filter oben, um Einträge nach Aktionstyp, Benutzer oder Entität einzugrenzen. Gefilterte Ergebnisse für die Prüfberichterstattung exportieren.",
  "Every create, update, and delete action across your workspace is recorded here with a timestamp, user, and entity reference.":
    "Jede Erstell-, Aktualisierungs- und Löschaktion in Ihrem Arbeitsbereich wird hier mit Zeitstempel, Benutzer und Entitätsreferenz aufgezeichnet.",
  "Organization Logo": "Organisationslogo",
  "Organization details": "Organisationsdetails",
  "Your organization's name and logo.": "Name und Logo Ihrer Organisation.",
  "Display": "Anzeige",
  "Applied to every new file upload that does not set its own retention or expiry. Uploaders can override this per file from the File Manager metadata editor at any time.":
    "Gilt für jeden neuen Datei-Upload, der keine eigene Aufbewahrung oder kein eigenes Ablaufdatum festlegt. Hochladende können dies jederzeit pro Datei im Metadaten-Editor des File Managers überschreiben.",
  "Selected Logo Preview": "Vorschau des ausgewählten Logos",
  "e.g. My Organization": "z. B. Meine Organisation",
  "e.g. Production API Key": "z. B. Produktions-API-Schlüssel",
  "e.g., 1.0": "z. B. 1.0",
  "Group by": "Gruppieren nach",
  "Description (optional)": "Beschreibung (optional)",
  "API key created": "API-Schlüssel erstellt",
  "Add header": "Header hinzufügen",
  "Analyzing files...": "Dateien werden analysiert...",
  "Are you sure you want to remove your profile photo?":
    "Möchten Sie Ihr Profilbild wirklich entfernen?",
  "Are you sure you want to save the changes?": "Möchten Sie die Änderungen wirklich speichern?",
  "Batch defaults (apply to all files)": "Batch-Standardwerte (gelten für alle Dateien)",
  "Configure which features are enabled for your organization":
    "Konfigurieren Sie, welche Funktionen für Ihre Organisation aktiviert sind",
  "Create a new API key for programmatic access to your account.":
    "Erstellen Sie einen neuen API-Schlüssel für programmgesteuerten Zugriff auf Ihr Konto.",
  "Custom headers": "Benutzerdefinierte Header",
  "Dataset metadata": "Datensatz-Metadaten",
  "Drag & drop files here, or click to browse": "Dateien hier ablegen oder klicken zum Durchsuchen",
  "Enter the exact model ID from your provider's documentation":
    "Geben Sie die genaue Modell-ID aus der Dokumentation Ihres Anbieters ein",
  "Enter the exact model ID supported by your endpoint":
    "Geben Sie die genaue Modell-ID ein, die von Ihrem Endpunkt unterstützt wird",
  "Expiration": "Ablauf",
  "Get your API key from": "Holen Sie Ihren API-Schlüssel von",
  "Manage your LLM keys for access to VerifyWise Advisor.":
    "Verwalten Sie Ihre LLM-Schlüssel für den Zugriff auf den VerifyWise-Berater.",
  "No LLM keys yet": "Noch keine LLM-Schlüssel",
  "Only admins can change this setting.": "Nur Administratoren können diese Einstellung ändern.",
  "OpenAI-compatible endpoint (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)":
    "OpenAI-kompatibler Endpunkt (LiteLLM, vLLM, Ollama, Azure OpenAI usw.)",
  "Quantitative Risk Assessment": "Quantitative Risikobewertung",
  "Loading models…": "Modelle werden geladen…",
  "Enter the API key to load the models it can use.":
    "Geben Sie den API-Schlüssel ein, um die Modelle zu laden, die er nutzen kann.",
  "Enter the endpoint URL and API key to load the models they offer.":
    "Geben Sie die Endpunkt-URL und den API-Schlüssel ein, um die verfügbaren Modelle zu laden.",
  "Showing the first models only. Use Other to enter a different one.":
    "Es werden nur die ersten Modelle angezeigt. Wählen Sie Andere, um ein anderes einzugeben.",
  "Couldn't load models. Enter the model name instead.":
    "Die Modelle konnten nicht geladen werden. Geben Sie stattdessen den Modellnamen ein.",
  "No chat models found for this key. Enter the model name.":
    "Für diesen Schlüssel wurden keine Chat-Modelle gefunden. Geben Sie den Modellnamen ein.",
  "Skip this file": "Diese Datei überspringen",
  "Waiting...": "Wartet...",
  "Add your first LLM API key to enable access to your VerifyWise Advisor.":
    "Fügen Sie Ihren ersten LLM-API-Schlüssel hinzu, um den Zugriff auf den VerifyWise-Berater zu aktivieren.",
  "Are you sure you want to remove the organization logo? This action cannot be undone.":
    "Möchten Sie das Organisationslogo wirklich entfernen? Diese Aktion kann nicht rückgängig gemacht werden.",
  "Create your first API key to enable programmatic access to your account":
    "Erstellen Sie Ihren ersten API-Schlüssel, um den programmatischen Zugriff auf Ihr Konto zu aktivieren",
  "API keys are managed by Admins": "API-Schlüssel werden von Admins verwaltet",
  "Only Admins can see and create API keys.":
    "Nur Admins können API-Schlüssel sehen und erstellen.",
  "Customize your display and notification preferences":
    "Passen Sie Ihre Anzeige- und Benachrichtigungseinstellungen an",
  "Deutsch": "Deutsch",
  "Enable or disable optional platform features":
    "Optionale Plattformfunktionen aktivieren oder deaktivieren",
  "English": "Englisch",
  "Event log": "Ereignisprotokoll",
  "Failed to delete account. Please try again.":
    "Konto konnte nicht gelöscht werden. Bitte versuchen Sie es erneut.",
  "Generate keys for programmatic API access":
    "Schlüssel für programmatischen API-Zugriff generieren",
  "Ledger is empty": "Hauptbuch ist leer",
  "Manage team members and their roles": "Teammitglieder und ihre Rollen verwalten",
  "Manage your API keys for programmatic access to VerifyWise features":
    "Verwalten Sie Ihre API-Schlüssel für den programmatischen Zugriff auf VerifyWise-Funktionen",
  "New options can't receive answers until they are saved. Remove these answers now, or save the new options first and move the answers later.":
    "Neue Optionen können erst nach dem Speichern Antworten erhalten. Entfernen Sie diese Antworten jetzt oder speichern Sie zuerst die neuen Optionen und verschieben Sie die Antworten danach.",
  "Custom field": "Benutzerdefiniertes Feld",
  "Option label": "Optionsbezeichnung",
  "Move option up": "Option nach oben",
  "Move option down": "Option nach unten",
  "Used by {count}": "Verwendet von {count}",
  "Every option needs a label and a score.":
    "Jede Option braucht eine Bezeichnung und eine Punktzahl.",
  "Option labels must be unique.": "Optionsbezeichnungen müssen eindeutig sein.",
  "Choose what happens to answers": "Festlegen, was mit den Antworten geschieht",
  "Records use the options you removed. Move their answers to another option, or remove them.":
    "Datensätze verwenden die entfernten Optionen. Verschieben Sie ihre Antworten zu einer anderen Option oder entfernen Sie sie.",
  "Remove from records": "Aus Datensätzen entfernen",
  "These answers will be deleted and can't be restored.":
    "Diese Antworten werden gelöscht und können nicht wiederhergestellt werden.",
  "This field is required, so these records will need a new answer.":
    "Dieses Feld ist ein Pflichtfeld, daher brauchen diese Datensätze eine neue Antwort.",
  "Choose an option for each removed option.": "Wählen Sie für jede entfernte Option eine Option.",
  "{option} is used by {count} {records}. Choose what happens to these answers:":
    "{option} wird von {count} {records} verwendet. Legen Sie fest, was mit diesen Antworten geschieht:",
  "This field has a value on {count} {records}.":
    "Dieses Feld hat einen Wert in {count} {records}.",
  "Organization name and general settings": "Organisationsname und allgemeine Einstellungen",
  "Password updated successfully.": "Passwort erfolgreich aktualisiert.",
  "Tamper-proof log of all platform changes":
    "Manipulationssicheres Protokoll aller Plattformänderungen",
  "Tamper-proof, hash-chained log of all platform changes for compliance auditing":
    "Manipulationssicheres, hash-verkettetes Protokoll aller Plattformänderungen für Compliance-Audits",
  "User session not found. Please log in again.":
    "Benutzersitzung nicht gefunden. Bitte erneut anmelden.",
  "Version control": "Versionskontrolle",
  "AI Approval Rules": "AI Approval Rules",
  "AI approval rules": "KI-Genehmigungsregeln",
  "Add Rule": "Add Rule",
  "Auto-Approve": "Auto-Approve",
  "Auto-Reject": "Auto-Reject",
  "Conditions (JSON)": "Conditions (JSON)",
  "Configure auto-approve, require-approval, and auto-reject rules for AI operations":
    "Configure auto-approve, require-approval, and auto-reject rules for AI operations",
  "Create a custom rule": "Create a custom rule",
  "Decision": "Decision",
  "No approval rules configured.": "No approval rules configured.",
  "Require Approval": "Require Approval",
  "Choose a project": "Projekt auswählen",
  "Define organization-specific fields on entities like Vendors, Policies, etc.":
    "Definieren Sie organisationsspezifische Felder für Entitäten wie Anbieter, Richtlinien usw.",
  "Only Admins can manage custom fields.":
    "Nur Administratoren können benutzerdefinierte Felder verwalten.",
  "Edit field": "Feld bearbeiten",
  "Delete custom field": "Benutzerdefiniertes Feld löschen",
  "Field key": "Feldschlüssel",
  "Field type": "Feldtyp",
  "Options (one per line)": "Optionen (eine pro Zeile)",
  "Configure single sign-on with Microsoft Entra ID or OpenID Connect":
    "Single Sign-on mit Microsoft Entra ID oder OpenID Connect konfigurieren",
  "Entra ID SSO configuration": "Entra ID SSO-Konfiguration",
  "Enable Entra ID SSO": "Entra ID SSO aktivieren",
  "Issuer URL is required": "Die Issuer-URL ist erforderlich",
  "Client ID is required": "Die Client-ID ist erforderlich",
  "Client secret is required": "Das Client-Secret ist erforderlich",
  "Every mapping needs a group name": "Jede Zuordnung braucht einen Gruppennamen",
  "Button label must be {max} characters or fewer":
    "Die Schaltflächenbeschriftung darf höchstens {max} Zeichen lang sein",
  "Could not save the configuration": "Die Konfiguration konnte nicht gespeichert werden",
  "Could not update the sign-in status": "Der Anmeldestatus konnte nicht aktualisiert werden",
  "Some changes are not saved yet. Save again to keep them.":
    "Einige Änderungen sind noch nicht gespeichert. Speichern Sie erneut, um sie zu übernehmen.",
  "Could not load the OpenID Connect settings. Reload the page to try again.":
    "Die OpenID-Connect-Einstellungen konnten nicht geladen werden. Laden Sie die Seite neu, um es erneut zu versuchen.",
  "Saved. Leave blank to keep it.": "Gespeichert. Leer lassen, um es beizubehalten.",
  "Remove mapping": "Zuordnung entfernen",
  "Copy redirect URI": "Redirect-URI kopieren",
  "Role for mapping {number}": "Rolle für Zuordnung {number}",
  "Client ID": "Client-ID",
  "Works with any OpenID Connect provider, such as Okta. Register this redirect URI in your provider, then enter the issuer URL and the client credentials it gives you.":
    "Funktioniert mit jedem OpenID-Connect-Anbieter, zum Beispiel Okta. Registrieren Sie diese Redirect-URI bei Ihrem Anbieter und geben Sie dann die Issuer-URL und die Client-Zugangsdaten ein, die Sie erhalten.",
  "Group names must match your provider exactly, including case. If a person is in several groups, the highest role wins.":
    "Gruppennamen müssen genau mit denen Ihres Anbieters übereinstimmen, auch in der Groß- und Kleinschreibung. Gehört eine Person zu mehreren Gruppen, gilt die höchste Rolle.",
  "Lets people in this organization sign in with your OpenID Connect provider. Configuration must be saved before enabling.":
    "Ermöglicht den Personen in dieser Organisation, sich mit Ihrem OpenID-Connect-Anbieter anzumelden. Die Konfiguration muss vor der Aktivierung gespeichert sein.",
  "Add mapping": "Zuordnung hinzufügen",
  "Button label": "Schaltflächenbeschriftung",
  "Default role": "Standardrolle",
  "Enable OpenID Connect sign-in": "OpenID-Connect-Anmeldung aktivieren",
  "Enter it again if you change the issuer URL or client ID.":
    "Geben Sie es erneut ein, wenn Sie die Issuer-URL oder die Client-ID ändern.",
  "Enter the client ID": "Client-ID eingeben",
  "Enter the client secret": "Client-Secret eingeben",
  "Extra scopes": "Zusätzliche Scopes",
  "Group name": "Gruppenname",
  "Group name from your provider": "Gruppenname Ihres Anbieters",
  "Groups claim": "Gruppen-Claim",
  "Issuer URL": "Issuer-URL",
  "OpenID Connect SSO configuration": "OpenID-Connect-SSO-Konfiguration",
  "Redirect URI": "Redirect-URI",
  "Role mapping": "Rollenzuordnung",
  "Separated by spaces. openid, email and profile are always requested.":
    "Durch Leerzeichen getrennt. openid, email und profile werden immer angefordert.",
  'Shown on the login page as "Sign in with ...".':
    "Wird auf der Anmeldeseite als „Anmelden mit ...“ angezeigt.",
  "The address that serves your provider's discovery document.":
    "Die Adresse, unter der das Discovery-Dokument Ihres Anbieters bereitgestellt wird.",
  "Used when none of the mappings below match.":
    "Wird verwendet, wenn keine der folgenden Zuordnungen passt.",
  "Cloud environment": "Cloud-Umgebung",
  "Azure Public Cloud": "Azure Public Cloud",
  "Azure Government": "Azure Government",
  "Tenant id": "Mandanten-ID",
  "Enter your Azure AD Tenant ID": "Geben Sie Ihre Azure AD-Mandanten-ID ein",
  "Found in Azure Portal > Microsoft Entra ID > Overview > Tenant ID":
    "Zu finden im Azure-Portal > Microsoft Entra ID > Übersicht > Mandanten-ID",
  "Client id": "Client-ID",
  "Enter your Application (client) ID": "Geben Sie Ihre Anwendungs-(Client-)ID ein",
  "Client secret": "Client-Geheimnis",
  "Enter your client secret": "Geben Sie Ihr Client-Geheimnis ein",
  "Parallel agents": "Parallele Agenten",
  "Interface style": "Darstellung",
  "Select a style": "Stil auswählen",
  "New style": "Neuer Stil",
  "Classic": "Klassisch",
  "Your browser is blocking site storage, so the interface style can't be saved. Allow site data for VerifyWise and try again.":
    "Ihr Browser blockiert den Websitespeicher, daher kann die Darstellung nicht gespeichert werden. Erlauben Sie Websitedaten für VerifyWise und versuchen Sie es erneut.",
  "The classic look stays available until January 2027. Changing this reloads the page.":
    "Die klassische Darstellung bleibt bis Januar 2027 verfügbar. Eine Änderung lädt die Seite neu.",
  "Accordion": "Akkordeon",
  "Accordion view": "Akkordeon-Ansicht",
  "Add approver": "Genehmigenden hinzufügen",
  "Add checklist item...": "Checklistenpunkt hinzufügen...",
  "Add new phase": "Neue Phase hinzufügen",
  "Add to Slack": "Zu Slack hinzufügen",
  "Artifact location:": "Artefakt-Speicherort:",
  "Assign frameworks in the Frameworks/regulations tab.":
    "Weisen Sie Rahmenwerke im Tab Rahmenwerke/Regulierungen zu.",
  "Automatically sync data from Jira on a schedule":
    "Daten von Jira automatisch nach einem Zeitplan synchronisieren",
  "Azure created": "In Azure erstellt",
  "Azure modified": "In Azure geändert",
  "Back to model inventory": "Zurück zum Modellinventar",
  "Back to extensions": "Zurück zu den Erweiterungen",
  "Basic information": "Grundinformationen",
  "Bulk import risks from an Excel file using the provided template":
    "Risiken aus einer Excel-Datei mit der bereitgestellten Vorlage massenweise importieren",
  "Capacity": "Kapazität",
  "Channel": "Kanal",
  "Click to upload documents": "Zum Hochladen von Dokumenten klicken",
  "Could not remove the file. Try again.":
    "Die Datei konnte nicht entfernt werden. Versuchen Sie es erneut.",
  "Could not upload the file. Try again.":
    "Die Datei konnte nicht hochgeladen werden. Versuchen Sie es erneut.",
  "Not saved. Try again.": "Nicht gespeichert. Versuchen Sie es erneut.",
  "Where it shows up": "Wo es erscheint",
  "Could not change this extension. Try again.":
    "Diese Erweiterung konnte nicht geändert werden. Versuchen Sie es erneut.",
  "AI risks → Add new risk → Import from Excel":
    "KI-Risiken → Neues Risiko hinzufügen → Aus Excel importieren",
  "Datasets → Bulk upload": "Datensätze → Massen-Upload",
  "Frameworks → Manage frameworks → Import framework from Excel":
    "Rahmenwerke → Rahmenwerke verwalten → Rahmenwerk aus Excel importieren",
  "Import framework from Excel": "Rahmenwerk aus Excel importieren",
  "Configuration saved.": "Konfiguration gespeichert.",
  "Configure model lifecycle": "Modelllebenszyklus konfigurieren",
  "Configure phases": "Phasen konfigurieren",
  "Connect to your Jira Service Management Assets to import AI systems as use cases.":
    "Verbinden Sie sich mit Ihren Jira Service Management Assets, um KI-Systeme als Anwendungsfälle zu importieren.",
  "Create phase": "Phase erstellen",
  "Created in Jira": "In Jira erstellt",
  "Created:": "Erstellt:",
  "Delete item": "Element löschen",
  "Delete phase": "Phase löschen",
  "Delete this item? This cannot be undone.":
    "Dieses Element löschen? Diese Aktion kann nicht rückgängig gemacht werden.",
  "Delete this phase and all its items? This cannot be undone.":
    "Diese Phase und alle zugehörigen Elemente löschen? Diese Aktion kann nicht rückgängig gemacht werden.",
  "Deployment type": "Bereitstellungstyp",
  "Disable": "Deaktivieren",
  "Download the Excel template with dropdown menus for enum fields and sample data.":
    "Laden Sie die Excel-Vorlage mit Dropdown-Menüs für Aufzählungsfelder und Beispieldaten herunter.",
  "Download the template, fill it with your risk data, and upload to create risks in bulk":
    "Laden Sie die Vorlage herunter, füllen Sie sie mit Ihren Risikodaten aus und laden Sie sie hoch, um Risiken in großen Mengen zu erstellen",
  "Edit phase name": "Phasenname bearbeiten",
  "Embeddings": "Embeddings",
  "Enable and configure integrations for your organization.":
    "Aktivieren und konfigurieren Sie Integrationen für Ihre Organisation.",
  "Automatic sync refreshes use cases you have imported. It does not import new objects or remove any.":
    "Die automatische Synchronisierung aktualisiert importierte Anwendungsfälle. Sie importiert keine neuen Objekte und entfernt keine.",
  "Could not load the saved Jira connection. Reload the page to change the sync settings.":
    "Die gespeicherte Jira-Verbindung konnte nicht geladen werden. Laden Sie die Seite neu, um die Synchronisierungseinstellungen zu ändern.",
  "Could not save the schema and object type. Try again.":
    "Schema und Objekttyp konnten nicht gespeichert werden. Versuchen Sie es erneut.",
  "More objects exist in Jira than are shown here.":
    "In Jira gibt es mehr Objekte, als hier angezeigt werden.",
  "Missing in Jira": "Fehlt in Jira",
  "Missing since": "Fehlt seit",
  "These use cases and all their data in VerifyWise will be permanently deleted. This cannot be undone.":
    "Diese Anwendungsfälle und alle zugehörigen Daten in VerifyWise werden dauerhaft gelöscht. Dies kann nicht rückgängig gemacht werden.",
  "Remove selected use cases": "Ausgewählte Anwendungsfälle entfernen",
  "Use cases to remove:": "Zu entfernende Anwendungsfälle:",
  "Select all missing use cases": "Alle fehlenden Anwendungsfälle auswählen",
  "The removal was interrupted; nothing was removed. Try again.":
    "Das Entfernen wurde unterbrochen; es wurde nichts entfernt. Versuchen Sie es erneut.",
  "Importing objects": "Objekte werden importiert",
  "Removing use cases": "Anwendungsfälle werden entfernt",
  "Error details": "Fehlerdetails",
  "Experiment ID:": "Experiment-ID:",
  "Experiment information": "Experimentinformationen",
  "Experiment name:": "Experimentname:",
  "Extension not found.": "Erweiterung nicht gefunden.",
  "Framework completion status": "Fertigstellungsstatus des Rahmenwerks",
  "GPT models": "GPT-Modelle",
  "Import & sync": "Import & Synchronisierung",
  "This file has more than 5000 rows. Split it into smaller files and import each one.":
    "Diese Datei hat mehr als 5000 Zeilen. Teilen Sie sie in kleinere Dateien auf und importieren Sie jede einzeln.",
  "Import from Excel": "Aus Excel importieren",
  "Import risks from Excel": "Risiken aus Excel importieren",
  "Imported use cases": "Importierte Anwendungsfälle",
  "Imported from JIRA Assets": "Aus JIRA Assets importiert",
  "Imported from Jira Assets": "Aus Jira Assets importiert",
  "Item name": "Elementname",
  "Jira Assets object": "Jira-Assets-Objekt",
  "Jira base URL": "Jira-Basis-URL",
  "Select Cloud for *.atlassian.net, or Data Center for self-hosted Jira":
    "Wählen Sie Cloud für *.atlassian.net oder Data Center für selbst gehostetes Jira",
  "Insight object schema ID": "Insight-Objektschema-ID",
  "Password / token": "Passwort / Token",
  "Use your Jira password or personal access token":
    "Verwenden Sie Ihr Jira-Passwort oder Ihr persönliches Zugriffstoken",
  "Connection successful. Click 'Save configuration' to proceed to step 2.":
    "Verbindung erfolgreich. Klicken Sie auf „Konfiguration speichern“, um mit Schritt 2 fortzufahren.",
  "Failed to load Jira objects": "Jira-Objekte konnten nicht geladen werden",
  "Error loading Jira data:": "Fehler beim Laden der Jira-Daten:",
  "Post-market monitoring is managed through your Jira workflow. This use case was imported from Jira Assets and monitoring data should be tracked in your Jira instance.":
    "Die Post-Market-Überwachung wird über Ihren Jira-Workflow verwaltet. Dieser Anwendungsfall wurde aus Jira Assets importiert, und Überwachungsdaten sollten in Ihrer Jira-Instanz erfasst werden.",
  "To configure post-market monitoring for this AI system, update the monitoring attributes in Jira Assets. Changes will sync automatically.":
    "Um die Post-Market-Überwachung für dieses KI-System zu konfigurieren, aktualisieren Sie die Überwachungsattribute in Jira Assets. Änderungen werden automatisch synchronisiert.",
  "No MLflow models have been synced yet. Configure the integration and click Sync to pull the latest models.":
    "Es wurden noch keine MLflow-Modelle synchronisiert. Konfigurieren Sie die Integration und klicken Sie auf Synchronisieren, um die neuesten Modelle abzurufen.",
  "Details synced from MLflow for this model version.":
    "Aus MLflow synchronisierte Details zu dieser Modellversion.",
  "Jira Cloud (Atlassian-hosted)": "Jira Cloud (von Atlassian gehostet)",
  "Jira Data Center / Server (self-hosted)": "Jira Data Center / Server (selbst gehostet)",
  "Jira key": "Jira-Schlüssel",
  "Jira object key": "Jira-Objektschlüssel",
  "Key attributes": "Schlüsselattribute",
  "Last updated in Jira": "Zuletzt aktualisiert in Jira",
  "Last synced": "Zuletzt synchronisiert",
  "Lifecycle progress": "Lebenszyklusfortschritt",
  "Lifecycle stage": "Lebenszyklusstadium",
  "Loading MLflow data...": "MLflow-Daten werden geladen...",
  "Model not found": "Modell nicht gefunden",
  "Move item down": "Element nach unten verschieben",
  "Move item up": "Element nach oben verschieben",
  "Move phase down": "Phase nach unten verschieben",
  "Move phase up": "Phase nach oben verschieben",
  "No attributes available": "Keine Attribute verfügbar",
  "Ask an Admin to set up Azure AI Foundry.":
    "Bitten Sie einen Admin, Azure AI Foundry einzurichten.",
  "Ask an Admin to set up MLflow.": "Bitten Sie einen Admin, MLflow einzurichten.",
  "Configure the Azure AI Foundry extension to start syncing model deployments.":
    "Konfigurieren Sie die Azure AI Foundry-Erweiterung, um Modellbereitstellungen zu synchronisieren.",
  "Configure the MLflow extension to start syncing live data.":
    "Konfigurieren Sie die MLflow-Erweiterung, um Live-Daten zu synchronisieren.",
  "No MLflow models have been synced yet.": "Es wurden noch keine MLflow-Modelle synchronisiert.",
  "No deployments synced yet.": "Noch keine Bereitstellungen synchronisiert.",
  "No deployments synced yet. Click Sync to pull model deployments from Azure AI Foundry.":
    "Noch keine Bereitstellungen synchronisiert. Klicken Sie auf Synchronisieren, um Modellbereitstellungen aus Azure AI Foundry abzurufen.",
  "No frameworks assigned to this use case yet.":
    "Diesem Anwendungsfall wurden noch keine Rahmenwerke zugewiesen.",
  "No items configured for this phase": "Für diese Phase sind keine Elemente konfiguriert",
  "No lifecycle phases configured yet. Click the button below to add phases.":
    "Es sind noch keine Lebenszyklusphasen konfiguriert. Klicken Sie auf die Schaltfläche unten, um Phasen hinzuzufügen.",
  "No lifecycle phases configured. Contact an administrator to set up the model lifecycle.":
    "Keine Lebenszyklusphasen konfiguriert. Wenden Sie sich an einen Administrator, um den Modelllebenszyklus einzurichten.",
  "No lifecycle phases yet. An Admin can add them.":
    "Noch keine Lebenszyklusphasen. Ein Admin kann sie hinzufügen.",
  "No use case found": "Kein Anwendungsfall gefunden",
  "Object type": "Objekttyp",
  "Object type (AI systems)": "Objekttyp (KI-Systeme)",
  "Phase name": "Phasenname",
  "Publisher": "Herausgeber",
  "RAI policy": "RAI-Richtlinie",
  "Rate limits": "Ratenbegrenzungen",
  "Remove approver": "Genehmigenden entfernen",
  "Remove item": "Element entfernen",
  "Reset": "Zurücksetzen",
  "Row": "Zeile",
  "Run ID:": "Ausführungs-ID:",
  "Save phase name": "Phasennamen speichern",
  "Schema": "Schema",
  "Select a phase from the sidebar": "Wählen Sie eine Phase aus der Seitenleiste",
  "Staging": "Staging",
  "Step 1: Connection settings": "Schritt 1: Verbindungseinstellungen",
  "Step 2: Select schema & object type": "Schritt 2: Schema und Objekttyp auswählen",
  "Step 3: Import risks": "Schritt 3: Risiken importieren",
  "Step 3: Sync settings": "Schritt 3: Synchronisierungseinstellungen",
  "Stepper": "Stepper",
  "Stepper view": "Stepper-Ansicht",
  "Succeeded": "Erfolgreich",
  "Sync": "Synchronisieren",
  "Sync status": "Synchronisierungsstatus",
  "Test connection": "Verbindung testen",
  "Testing...": "Wird getestet...",
  "Text area": "Textbereich",
  "This use case is imported from Jira and is read-only":
    "Dieser Anwendungsfall wurde aus Jira importiert und ist schreibgeschützt",
  "Total deployments": "Bereitstellungen insgesamt",
  "UC-ID": "UC-ID",
  "Upload your Excel file with risk data.": "Laden Sie Ihre Excel-Datei mit Risikodaten hoch.",
  "Version:": "Version:",
  "View lifecycle": "Lebenszyklus anzeigen",
  "Default retention policy": "Standard-Aufbewahrungsrichtlinie",
  "File retention": "Dateiaufbewahrung",
  "Audit records": "Auditdatensätze",
  "Audit ledger, event log, change history, AI Advisor actions, file access logs, MCP calls":
    "Audit-Ledger, Ereignisprotokoll, Änderungshistorie, Aktionen des KI-Advisors, Dateizugriffsprotokolle, MCP-Aufrufe",
  "AI Gateway guardrail logs": "Guardrail-Protokolle des AI Gateway",
  "AI Gateway spend logs": "Kostenprotokolle des AI Gateway",
  "Agent Control logs": "Agent-Control-Protokolle",
  "Tool-call logs and decided approvals": "Tool-Call-Protokolle und entschiedene Genehmigungen",
  "Model risk metrics": "Modellrisiko-Kennzahlen",
  "Default for new files; each file can set its own":
    "Standard für neue Dateien; jede Datei kann einen eigenen festlegen",
  "Shadow AI events": "Shadow-AI-Ereignisse",
  "Shadow AI daily rollups": "Shadow-AI-Tagesaggregate",
  "Shadow AI alert history": "Shadow-AI-Alarmverlauf",
  "Copilot usage findings": "Feststellungen zur Copilot-Nutzung",
  "Flagged prompts, without their text; findings keep their numbers":
    "Markierte Prompts ohne ihren Text; Feststellungen behalten ihre Zahlen",
  "Flagged prompts older than {period} will be deleted permanently at the next daily cleanup. Findings keep their numbers. Deleted records cannot be restored.":
    "Markierte Prompts, die älter als {period} sind, werden bei der nächsten täglichen Bereinigung dauerhaft gelöscht. Feststellungen behalten ihre Zahlen. Gelöschte Datensätze können nicht wiederhergestellt werden.",
  "For prompts from before checking began, the period starts with their check.":
    "Bei Prompts aus der Zeit vor Beginn der Prüfung zählt die Frist ab ihrer Prüfung.",
  "Read-only": "Schreibgeschützt",
  "Server logs": "Serverprotokolle",
  "Self-hosted application logs": "Protokolle selbst gehosteter Anwendungen",
  "How long each kind of record is kept": "Wie lange jede Art von Datensatz aufbewahrt wird",
  "{count} year": "{count} Jahr",
  "{count} years": "{count} Jahre",
  "{count} month": "{count} Monat",
  "{count} months": "{count} Monate",
  "{count} day": "{count} Tag",
  "{count} days": "{count} Tage",
  "Indefinitely": "Unbegrenzt",
  "Archived, not deleted": "Archiviert, nicht gelöscht",
  "Rotated daily": "Täglich rotiert",
  "{date} · {count} removed": "{date} · {count} entfernt",
  "Purge refused: internal key not configured":
    "Löschung abgelehnt: interner Schlüssel nicht konfiguriert",
  "Purge refused: internal key rejected": "Löschung abgelehnt: interner Schlüssel nicht akzeptiert",
  "{date} · {count} removed (more pending)": "{date} · {count} entfernt (weitere ausstehend)",
  "Records": "Datensätze",
  "Kept for": "Aufbewahrt für",
  "Automatic deletion": "Automatische Löschung",
  "Last cleanup": "Letzte Bereinigung",
  "Unavailable": "Nicht verfügbar",
  "Set by deployment: {setting}": "Durch die Bereitstellung festgelegt: {setting}",
  "Edit retention: {name}": "Aufbewahrung bearbeiten: {name}",
  "Records before {date} removed by retention policy":
    "Datensätze vor dem {date} wurden durch die Aufbewahrungsrichtlinie entfernt",
  "Audit records before {date} were removed by the retention policy.":
    "Auditdatensätze vor dem {date} wurden durch die Aufbewahrungsrichtlinie entfernt.",
  "Keep for (days)": "Aufbewahren für (Tage)",
  "Keep for (months)": "Aufbewahren für (Monate)",
  "At least {min} months.": "Mindestens {min} Monate.",
  "{period} (deployment default)": "{period} (Standard der Bereitstellung)",
  "From {min} to {max} days.": "Von {min} bis {max} Tagen.",
  "Leave empty or enter 0 to keep indefinitely. Maximum {max}.":
    "Leer lassen oder 0 eingeben, um unbegrenzt aufzubewahren. Maximum {max}.",
  "Enter 0 to keep indefinitely. Minimum {min}, maximum {max}.":
    "0 eingeben, um unbegrenzt aufzubewahren. Minimum {min}, Maximum {max}.",
  "Retention settings could not be loaded.":
    "Die Aufbewahrungseinstellungen konnten nicht geladen werden.",
  "Extension": "Erweiterung",
  "Configure and enable this extension.": "Konfigurieren und aktivieren Sie diese Erweiterung.",
  // Groups and custom roles (#5253)
  "Add a whole group to the use case in one step.":
    "Fügen Sie eine ganze Gruppe in einem Schritt zum Anwendungsfall hinzu.",
  "Allow": "Erlauben",
  "Could not update the use case": "Der Anwendungsfall konnte nicht aktualisiert werden",
  "Create teams and grant them use-case access in one step. Members of a group attached to a use case can see and work on it.":
    "Erstellen Sie Teams und gewähren Sie ihnen in einem Schritt Zugriff auf Anwendungsfälle. Mitglieder einer Gruppe, die einem Anwendungsfall zugeordnet ist, können ihn sehen und bearbeiten.",
  "Custom role": "Benutzerdefinierte Rolle",
  "Delete group": "Gruppe löschen",
  "Delete this group?": "Diese Gruppe löschen?",
  "Edit group": "Gruppe bearbeiten",
  "Edit what each custom role is allowed to do":
    "Legen Sie fest, was jede benutzerdefinierte Rolle tun darf",
  "Every group member can see and work on the use case.":
    "Jedes Gruppenmitglied kann den Anwendungsfall sehen und bearbeiten.",
  "Failed to load groups.": "Gruppen konnten nicht geladen werden.",
  "The group was created, but its members were not saved. Select Save to try again.":
    "Die Gruppe wurde erstellt, aber ihre Mitglieder wurden nicht gespeichert. Wählen Sie Speichern, um es erneut zu versuchen.",
  "Groups": "Gruppen",
  "Bundle users into teams to give them use-case access together":
    "Benutzer zu Teams bündeln, um ihnen gemeinsam Zugriff auf Anwendungsfälle zu geben",
  "Loading groups": "Gruppen werden geladen",
  "Members": "Mitglieder",
  "You don't have access to this section.": "Sie haben keinen Zugriff auf diesen Bereich.",
  "No groups yet.": "Noch keine Gruppen.",
  "No members found": "Keine Mitglieder gefunden",
  "No groups yet. Groups are managed in Settings → Groups.":
    "Noch keine Gruppen. Gruppen werden unter Einstellungen → Gruppen verwaltet.",
  "Groups bundle users so you can add a whole team to a use case in one step.":
    "Gruppen fassen Benutzer zusammen, sodass Sie ein ganzes Team in einem Schritt zu einem Anwendungsfall hinzufügen können.",
  "Loading members...": "Mitglieder werden geladen...",
  "New group": "Neue Gruppe",
  "No groups yet. Create one to grant a whole team access to a use case.":
    "Noch keine Gruppen. Erstellen Sie eine, um einem ganzen Team Zugriff auf einen Anwendungsfall zu geben.",
  "Only Admins can manage roles.": "Nur Administratoren können Rollen verwalten.",
  "Roles and permissions": "Rollen und Berechtigungen",
  "Save permissions": "Berechtigungen speichern",
  "Select groups": "Gruppen auswählen",
  "Select members": "Mitglieder auswählen",
  "What is this group responsible for?": "Wofür ist diese Gruppe zuständig?",
  "Create a role, choose what it can do, then assign it to people in the Team tab.":
    "Erstellen Sie eine Rolle, legen Sie fest, was sie darf, und weisen Sie sie dann im Tab „Team“ Personen zu.",
  "Delete role": "Rolle löschen",
  "Loading permissions": "Berechtigungen werden geladen",
  "Loading roles": "Rollen werden geladen",
  "New role": "Neue Rolle",
  "No custom roles yet": "Noch keine benutzerdefinierten Rollen",
  "What this role is for": "Wofür diese Rolle gedacht ist",
  "Connect a Slack channel and choose which VerifyWise notifications it receives.":
    "Verbinden Sie einen Slack-Kanal und wählen Sie, welche VerifyWise-Benachrichtigungen er erhält.",
  "Connection removed.": "Verbindung entfernt.",
  "Edit routing": "Weiterleitung bearbeiten",
  "No Slack connections yet": "Noch keine Slack-Verbindungen",
  "Notification routing": "Benachrichtigungsweiterleitung",
  "Notification routing saved.": "Benachrichtigungsweiterleitung gespeichert.",
  "Posts only its owner's events until you save its routing.":
    "Sendet nur die Ereignisse seines Eigentümers, bis Sie die Weiterleitung speichern.",
  "Remove Slack connection?": "Slack-Verbindung entfernen?",
  "Select Add to Slack to connect a channel.":
    'Wählen Sie "Add to Slack", um einen Kanal zu verbinden.',
  "Slack connected.": "Slack verbunden.",
  "Slack did not connect. Select Add to Slack to try again.":
    'Slack wurde nicht verbunden. Wählen Sie "Add to Slack", um es erneut zu versuchen.',
  "Slack sign-in needs session storage, which this browser blocks.":
    "Die Slack-Anmeldung benötigt den Sitzungsspeicher, den dieser Browser blockiert.",
  "Slack was not connected: the request was cancelled.":
    "Slack wurde nicht verbunden: Die Anfrage wurde abgebrochen.",
  "Team name": "Teamname",
  "The Slack client ID is not configured.": "Die Slack-Client-ID ist nicht konfiguriert.",
  "This Slack sign-in could not be verified. Select Add to Slack to try again.":
    'Diese Slack-Anmeldung konnte nicht bestätigt werden. Wählen Sie "Add to Slack", um es erneut zu versuchen.',
  "Unlinked connections": "Nicht verknüpfte Verbindungen",
  "Connecting Slack...": "Slack wird verbunden...",
  "Loading Slack connections...": "Slack-Verbindungen werden geladen...",
  "Turn off": "Ausschalten",
  "Turn on": "Einschalten",
  "Could not load the Slack connections.": "Die Slack-Verbindungen konnten nicht geladen werden.",
  "Could not connect Slack. Select Add to Slack to try again.":
    'Slack konnte nicht verbunden werden. Wählen Sie "Add to Slack", um es erneut zu versuchen.',
  "Connection turned off.": "Verbindung ausgeschaltet.",
  "Connection turned on.": "Verbindung eingeschaltet.",
  "Could not update the connection.": "Die Verbindung konnte nicht aktualisiert werden.",
  "Could not save the notification routing.":
    "Die Benachrichtigungsweiterleitung konnte nicht gespeichert werden.",
  "Could not remove the connection.": "Die Verbindung konnte nicht entfernt werden.",
  "{channel} in {team} stops receiving VerifyWise notifications.":
    "{channel} in {team} erhält keine VerifyWise-Benachrichtigungen mehr.",
  "This removes {channel} in {team}. It sends nothing now.":
    "Dadurch wird {channel} in {team} entfernt. Die Verbindung sendet derzeit nichts.",
  "Edit routing for {channel}": "Weiterleitung für {channel} bearbeiten",
  "Turn off {channel}": "{channel} ausschalten",
  "Turn on {channel}": "{channel} einschalten",
  "Remove {channel}": "{channel} entfernen",
  "Choose which notifications {channel} in {team} receives.":
    "Wählen Sie, welche Benachrichtigungen {channel} in {team} erhält.",
  "Saving makes this connection post events for the whole organization, not only its owner's.":
    "Nach dem Speichern sendet diese Verbindung Ereignisse der gesamten Organisation, nicht nur die ihres Eigentümers.",
  "These connections were created before connections belonged to an organization. They send nothing. Remove them, then add Slack again if you still need it.":
    "Diese Verbindungen wurden erstellt, bevor Verbindungen zu einer Organisation gehörten. Sie senden nichts. Entfernen Sie sie und fügen Sie Slack erneut hinzu, wenn Sie es noch benötigen.",
  "Membership and roles": "Mitgliedschaft und Rollen",
  "Projects and organizations": "Projekte und Organisationen",
  "Policy reminders and status": "Richtlinienerinnerungen und -status",
  "Evidence and task alerts": "Nachweis- und Aufgabenwarnungen",
  "Control or policy changes": "Kontroll- oder Richtlinienänderungen",
  // Extension settings: secrets, status and the disable confirmation.
  "Disabled": "Deaktiviert",
  "Disable this extension?": "Diese Erweiterung deaktivieren?",
  "This applies to everyone in this organization.": "Dies gilt für alle in dieser Organisation.",
  "Stored. Leave blank to keep it.": "Gespeichert. Leer lassen, um den Wert zu behalten.",
  "Will be removed when you save.": "Wird beim Speichern entfernt.",
  "Password and token fields are stored encrypted.":
    "Passwort- und Token-Felder werden verschlüsselt gespeichert.",
  "Slack notifications stop for this organization. Connections and routing are kept.":
    "Slack-Benachrichtigungen werden für diese Organisation beendet. Verbindungen und Weiterleitungen bleiben erhalten.",
  "The MLflow tab and sync are hidden in Model inventory. Synced models and settings are kept.":
    "Der MLflow-Tab und die Synchronisierung werden im Modellinventar ausgeblendet. Synchronisierte Modelle und Einstellungen bleiben erhalten.",
  "The Azure AI Foundry tab and sync are hidden in Model inventory, and agent discovery stops pulling Azure agents. Synced records and settings are kept.":
    "Der Azure AI Foundry-Tab und die Synchronisierung werden im Modellinventar ausgeblendet, und die Agentenerkennung ruft keine Azure-Agenten mehr ab. Synchronisierte Datensätze und Einstellungen bleiben erhalten.",
  "Model lifecycle pages are hidden. Phases, answers and approvals are kept.":
    "Die Seiten zum Modelllebenszyklus werden ausgeblendet. Phasen, Antworten und Genehmigungen bleiben erhalten.",
  "Import from Excel is hidden in Risk management. Imported risks are kept.":
    "Der Import aus Excel wird im Risikomanagement ausgeblendet. Importierte Risiken bleiben erhalten.",
  "Sync with Jira Assets stops. Imported use cases and settings are kept.":
    "Die Synchronisierung mit Jira Assets wird beendet. Importierte Anwendungsfälle und Einstellungen bleiben erhalten.",
  "Import and status sync with Jira stop, and Jira links are hidden on incidents. Imported incidents and settings are kept.":
    "Import und Statussynchronisierung mit Jira werden beendet, und Jira-Links werden bei Vorfällen ausgeblendet. Importierte Vorfälle und Einstellungen bleiben erhalten.",
  "Bulk upload is hidden in Datasets. Uploaded datasets are kept.":
    "Der Massen-Upload wird bei den Datensätzen ausgeblendet. Hochgeladene Datensätze bleiben erhalten.",
  "Import from Excel is hidden in Frameworks, and imported frameworks can no longer be added to use cases. Imported frameworks already added to a use case can still be assessed.":
    "Der Import aus Excel wird bei den Frameworks ausgeblendet, und importierte Frameworks können keinen Anwendungsfällen mehr hinzugefügt werden. Importierte Frameworks, die bereits einem Anwendungsfall hinzugefügt wurden, können weiterhin bewertet werden.",
  "Its features are hidden for this organization. Settings and data are kept.":
    "Ihre Funktionen werden für diese Organisation ausgeblendet. Einstellungen und Daten bleiben erhalten.",
  // Extension catalog text from the database (names, descriptions, categories,
  // configuration fields; see Extensions/catalogCopy.ts) and the extension
  // pages' counts and causes, which sit in their own text nodes.
  "Risk import": "Risikoimport",
  "Dataset bulk upload": "Massen-Upload von Datensätzen",
  "Jira incidents": "Jira-Vorfälle",
  "Framework import": "Rahmenwerk-Import",
  "Send notifications about membership and role changes, use cases, policy reviews and deadlines to your Slack workspace.":
    "Senden Sie Benachrichtigungen zu Mitgliedschafts- und Rollenänderungen, Anwendungsfällen, Richtlinienüberprüfungen und Fristen an Ihren Slack-Workspace.",
  "Track and manage machine learning experiments, models, and deployments with comprehensive ML lifecycle management.":
    "Verfolgen und verwalten Sie Machine-Learning-Experimente, Modelle und Bereitstellungen mit umfassendem ML-Lebenszyklusmanagement.",
  "Import and manage AI model deployments from Microsoft Azure AI Foundry.":
    "Importieren und verwalten Sie KI-Modellbereitstellungen aus Microsoft Azure AI Foundry.",
  "Track AI model lifecycle phases from registration through monitoring with configurable phases, approval workflows, and compliance documentation":
    "Verfolgen Sie die Lebenszyklusphasen von KI-Modellen von der Registrierung bis zur Überwachung, mit konfigurierbaren Phasen, Genehmigungsworkflows und Compliance-Dokumentation",
  "Import risks from Excel files for bulk risk creation and management.":
    "Importieren Sie Risiken aus Excel-Dateien, um viele Risiken auf einmal anzulegen und zu verwalten.",
  "Import AI Systems from Jira Service Management Assets as use cases.":
    "Importieren Sie KI-Systeme aus Jira Service Management Assets als Anwendungsfälle.",
  "Upload multiple CSV/XLSX datasets with metadata, PII detection, and batch processing":
    "Laden Sie mehrere CSV-/XLSX-Datensätze mit Metadaten, PII-Erkennung und Stapelverarbeitung hoch",
  "Import AI incidents logged in Jira and keep their status in sync.":
    "Importieren Sie in Jira erfasste KI-Vorfälle und halten Sie ihren Status synchron.",
  "Import your own framework (topics and subtopics) from an Excel file, then add it to use cases and assess it.":
    "Importieren Sie Ihr eigenes Rahmenwerk (Themen und Unterthemen) aus einer Excel-Datei, fügen Sie es dann Anwendungsfällen hinzu und bewerten Sie es.",
  "ML Ops": "ML Ops",
  "Data management": "Datenverwaltung",
  "Tracking server URL": "Tracking-Server-URL",
  "Authentication method": "Authentifizierungsmethode",
  "Request timeout (seconds)": "Zeitlimit für Anfragen (Sekunden)",
  "Project endpoint": "Projekt-Endpunkt",
  "Subscription ID": "Abonnement-ID",
  "Resource group": "Ressourcengruppe",
  "Basic (username / password)": "Basic (Benutzername / Passwort)",
  "Token": "Token",
  "Base URL of your MLflow tracking server.": "Basis-URL Ihres MLflow-Tracking-Servers.",
  "Required when authentication method is Basic.":
    "Erforderlich, wenn die Authentifizierungsmethode Basic ist.",
  "Required when authentication method is Basic. Stored encrypted.":
    "Erforderlich, wenn die Authentifizierungsmethode Basic ist. Wird verschlüsselt gespeichert.",
  "Required when authentication method is Token. Stored encrypted.":
    "Erforderlich, wenn die Authentifizierungsmethode Token ist. Wird verschlüsselt gespeichert.",
  "Optional — required only when using the Azure Resource Manager API.":
    "Optional – nur erforderlich, wenn Sie die Azure Resource Manager API verwenden.",
  "Configure to enable": "Zum Aktivieren konfigurieren",
  "Configuration required": "Konfiguration erforderlich",
  "Enable failed": "Aktivierung fehlgeschlagen",
  "Disable failed": "Deaktivierung fehlgeschlagen",
  "Test failed": "Test fehlgeschlagen",
  "Failed to load extension": "Erweiterung konnte nicht geladen werden",
  "Slack enabled.": "Slack aktiviert.",
  "MLflow enabled.": "MLflow aktiviert.",
  "Azure AI Foundry enabled.": "Azure AI Foundry aktiviert.",
  "Model lifecycle enabled.": "Modelllebenszyklus aktiviert.",
  "Risk import enabled.": "Risikoimport aktiviert.",
  "Jira Assets enabled.": "Jira Assets aktiviert.",
  "Dataset bulk upload enabled.": "Massen-Upload von Datensätzen aktiviert.",
  "Jira incidents enabled.": "Jira-Vorfälle aktiviert.",
  "Framework import enabled.": "Rahmenwerk-Import aktiviert.",
  "Slack disabled.": "Slack deaktiviert.",
  "MLflow disabled.": "MLflow deaktiviert.",
  "Azure AI Foundry disabled.": "Azure AI Foundry deaktiviert.",
  "Model lifecycle disabled.": "Modelllebenszyklus deaktiviert.",
  "Risk import disabled.": "Risikoimport deaktiviert.",
  "Jira Assets disabled.": "Jira Assets deaktiviert.",
  "Dataset bulk upload disabled.": "Massen-Upload von Datensätzen deaktiviert.",
  "Jira incidents disabled.": "Jira-Vorfälle deaktiviert.",
  "Framework import disabled.": "Rahmenwerk-Import deaktiviert.",
  "Set the phases and items each model goes through. Changes save as you make them.":
    "Legen Sie die Phasen und Elemente fest, die jedes Modell durchläuft. Änderungen werden sofort gespeichert.",
  "Sync failed. Showing cached data.":
    "Synchronisierung fehlgeschlagen. Zwischengespeicherte Daten werden angezeigt.",
  "Failed to sync with MLflow server. Showing cached data.":
    "Synchronisierung mit dem MLflow-Server fehlgeschlagen. Zwischengespeicherte Daten werden angezeigt.",
  "Importing...": "Wird importiert...",
  "Uploading files...": "Dateien werden hochgeladen...",
  "Upload complete": "Upload abgeschlossen",
  "unsupported type (only CSV, XLSX, XLS)": "nicht unterstützter Typ (nur CSV, XLSX, XLS)",
  "exceeds 30MB limit": "überschreitet das Limit von 30 MB",
  "Maximum 20 files allowed. Extra files were not added.":
    "Maximal 20 Dateien erlaubt. Weitere Dateien wurden nicht hinzugefügt.",
  "Import completed": "Import abgeschlossen",
  "Nothing was imported": "Es wurde nichts importiert",
  "Fix the rows below in your file and upload it again.":
    "Korrigieren Sie die unten aufgeführten Zeilen in Ihrer Datei und laden Sie sie erneut hoch.",
  "Failed to import risks": "Risiken konnten nicht importiert werden",
  "Check the risks list before you import this file again.":
    "Prüfen Sie die Risikoliste, bevor Sie diese Datei erneut importieren.",
  "Import risks": "Risiken importieren",
  "Review the preview above, then select Import risks to create them.":
    "Prüfen Sie die Vorschau oben und wählen Sie dann Risiken importieren, um sie anzulegen.",
  "Upload an Excel file first to enable import.":
    "Laden Sie zuerst eine Excel-Datei hoch, um den Import zu aktivieren.",
  "Select files": "Dateien auswählen",
  "Review metadata": "Metadaten prüfen",
  "Unable to reach the MLflow backend.": "Das MLflow-Backend ist nicht erreichbar.",
  "MLflow server is not reachable.": "Der MLflow-Server ist nicht erreichbar.",
  "Unable to reach the Azure AI Foundry backend.":
    "Das Azure AI Foundry-Backend ist nicht erreichbar.",
  "Sync completed: {counts}": "Synchronisierung abgeschlossen: {counts}",
  "Sync completed: no changes": "Synchronisierung abgeschlossen: keine Änderungen",
  "{count} use case created": "{count} Anwendungsfall erstellt",
  "{count} use cases created": "{count} Anwendungsfälle erstellt",
  "{count} use case updated": "{count} Anwendungsfall aktualisiert",
  "{count} use cases updated": "{count} Anwendungsfälle aktualisiert",
  "{count} use case imported": "{count} Anwendungsfall importiert",
  "{count} use cases imported": "{count} Anwendungsfälle importiert",
  "{count} incident imported": "{count} Vorfall importiert",
  "{count} incidents imported": "{count} Vorfälle importiert",
  "{count} status from Jira": "{count} Status aus Jira",
  "{count} statuses from Jira": "{count} Status aus Jira",
  "{count} status to Jira": "{count} Status nach Jira",
  "{count} statuses to Jira": "{count} Status nach Jira",
  "{count} conflict": "{count} Konflikt",
  "{count} conflicts": "{count} Konflikte",
  "{count} error": "{count} Fehler",
  "{count} errors": "{count} Fehler",
  "{count} issue deleted in Jira": "{count} Vorgang in Jira gelöscht",
  "{count} issues deleted in Jira": "{count} Vorgänge in Jira gelöscht",
  "Kept {kept}; {overwritten} was overwritten":
    "{kept} beibehalten; {overwritten} wurde überschrieben",
  "{percent}% complete ({filled}/{total} items)":
    "{percent} % abgeschlossen ({filled}/{total} Elemente)",
  "{percent}% complete": "{percent} % abgeschlossen",
  "{phase}: {filled}/{total} items": "{phase}: {filled}/{total} Elemente",
  "Configured phases ({count} active)": "Konfigurierte Phasen ({count} aktiv)",
  "{count} item": "{count} Element",
  "{count} items": "{count} Elemente",
  "{framework} completion status": "Abschlussstatus von {framework}",
  "Synced": "Synchronisiert",
  "Last sync: {date}": "Letzte Synchronisierung: {date}",
  "Select all ({count} available)": "Alle auswählen ({count} verfügbar)",
  "Import selected ({count})": "Ausgewählte importieren ({count})",
  "Jira attributes ({count})": "Jira-Attribute ({count})",
  "Jira attributes ({count}, {filled} with a value)": "Jira-Attribute ({count}, {filled} mit Wert)",
  "Maximum {max} files allowed. Extra files were not added.":
    "Maximal {max} Dateien erlaubt. Weitere Dateien wurden nicht hinzugefügt.",
  "{count} row": "{count} Zeile",
  "{count} rows": "{count} Zeilen",
  "{count} column": "{count} Spalte",
  "{count} columns": "{count} Spalten",
  "{count} file uploaded": "{count} Datei hochgeladen",
  "{count} files uploaded": "{count} Dateien hochgeladen",
  "{count} file failed to upload": "{count} Datei konnte nicht hochgeladen werden",
  "{count} files failed to upload": "{count} Dateien konnten nicht hochgeladen werden",
  "{name} enabled.": "{name} aktiviert.",
  "{name} disabled.": "{name} deaktiviert.",
  "Failed to download template": "Vorlage konnte nicht heruntergeladen werden",
  "Error parsing Excel file": "Fehler beim Lesen der Excel-Datei",
  "{count} risk imported": "{count} Risiko importiert",
  "{count} risks imported": "{count} Risiken importiert",
  "Showing the first 10 of {count} errors": "Die ersten 10 von {count} Fehlern werden angezeigt",
  "Preview ({count} risk found)": "Vorschau ({count} Risiko gefunden)",
  "Preview ({count} risks found)": "Vorschau ({count} Risiken gefunden)",
  "Showing the first 5 of {count} risks": "Die ersten 5 von {count} Risiken werden angezeigt",
  "Excel file is empty or invalid": "Die Excel-Datei ist leer oder ungültig",
  "No data to import. Please upload a valid Excel file.":
    "Keine Daten zum Importieren. Laden Sie eine gültige Excel-Datei hoch.",
  "Please upload an Excel file (.xlsx)": "Laden Sie eine Excel-Datei (.xlsx) hoch",
  "Search API key": "Such-API-Schlüssel",
  "Vendor research searches the news with Brave when the research key is not an Anthropic key. Without a Brave key, news comes from the GDELT Project, which sometimes refuses requests.":
    "Die Anbieterrecherche durchsucht die Nachrichten mit Brave, wenn der Rechercheschlüssel kein Anthropic-Schlüssel ist. Ohne Brave-Schlüssel stammen die Nachrichten vom GDELT Project, das Anfragen manchmal ablehnt.",
  "Brave Search · ending in {last4}": "Brave Search · endet auf {last4}",
  "Brave Search": "Brave Search",
  "Not set": "Nicht festgelegt",
  "Replace key": "Schlüssel ersetzen",
  "Add key": "Schlüssel hinzufügen",
  "Brave search key": "Brave-Suchschlüssel",
  "Vendor research searches the news with this key.":
    "Die Anbieterrecherche durchsucht die Nachrichten mit diesem Schlüssel.",
  "Get a key at brave.com/search/api": "Einen Schlüssel erhalten Sie unter brave.com/search/api",
  "Brave charges about $5 per 1,000 searches after $5 of free credit a month. A research run makes about 20 to 30.":
    "Brave berechnet etwa 5 $ pro 1.000 Suchen nach einem kostenlosen Guthaben von 5 $ pro Monat. Eine Recherche macht etwa 20 bis 30.",
  "Brave rejected this key. Check that you copied all of it.":
    "Brave hat diesen Schlüssel abgelehnt. Prüfen Sie, ob Sie ihn vollständig kopiert haben.",
  "Could not reach Brave to check this key.":
    "Brave konnte nicht erreicht werden, um diesen Schlüssel zu prüfen.",
  "Could not save the key. Try again.":
    "Der Schlüssel konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Save anyway": "Trotzdem speichern",
  "Brave search key saved.": "Brave-Suchschlüssel gespeichert.",
  "Brave search key removed.": "Brave-Suchschlüssel entfernt.",
  "Remove the Brave search key?": "Brave-Suchschlüssel entfernen?",
  "Vendor research will search the news with the GDELT Project instead.":
    "Die Anbieterrecherche durchsucht die Nachrichten dann stattdessen mit dem GDELT Project.",
  "Could not load the search key.": "Der Suchschlüssel konnte nicht geladen werden.",
  "Loading the search key": "Suchschlüssel wird geladen",
  "Workspace ID": "Workspace-ID",
  "Only for keys that are not tied to a workspace.":
    "Nur für Schlüssel, die keinem Workspace zugeordnet sind.",
  "Workspace ID cannot contain spaces.": "Die Workspace-ID darf keine Leerzeichen enthalten.",
  "Checking key…": "Schlüssel wird geprüft…",
  "Could not reach Anthropic to check this key.":
    "Anthropic war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach OpenAI to check this key.":
    "OpenAI war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach OpenRouter to check this key.":
    "OpenRouter war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach the endpoint to check this key.":
    "Der Endpunkt war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Gemini to check this key.":
    "Gemini war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Mistral to check this key.":
    "Mistral war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach xAI to check this key.":
    "xAI war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Cohere to check this key.":
    "Cohere war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Groq to check this key.":
    "Groq war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach DeepSeek to check this key.":
    "DeepSeek war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Together to check this key.":
    "Together war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Could not reach Fireworks to check this key.":
    "Fireworks war nicht erreichbar, um diesen Schlüssel zu prüfen.",
  "Paste your Gemini API key": "Fügen Sie Ihren Gemini-API-Schlüssel ein",
  "Paste your Mistral API key": "Fügen Sie Ihren Mistral-API-Schlüssel ein",
  "Paste your xAI API key": "Fügen Sie Ihren xAI-API-Schlüssel ein",
  "Paste your Cohere API key": "Fügen Sie Ihren Cohere-API-Schlüssel ein",
  "Paste your Groq API key": "Fügen Sie Ihren Groq-API-Schlüssel ein",
  "Paste your DeepSeek API key": "Fügen Sie Ihren DeepSeek-API-Schlüssel ein",
  "Paste your Together API key": "Fügen Sie Ihren Together-API-Schlüssel ein",
  "Paste your Fireworks API key": "Fügen Sie Ihren Fireworks-API-Schlüssel ein",
  // LLM key form: model and provider names stay as they are.
  "Command A": "Command A",
  "Command A Reasoning": "Command A Reasoning",
  "DeepSeek Flash": "DeepSeek Flash",
  "DeepSeek V4 Pro": "DeepSeek V4 Pro",
  "DeepSeek V4.1 Flash": "DeepSeek V4.1 Flash",
  "GLM 5.3 Flash": "GLM 5.3 Flash",
  "GPT-OSS 20B": "GPT-OSS 20B",
  "Kimi K3": "Kimi K3",
  "Kimi K3.1 Pro": "Kimi K3.1 Pro",
  "Qwen3.6 Plus": "Qwen3.6 Plus",
  "Command R": "Command R",
  "Command R+": "Command R+",
  "Command R7B": "Command R7B",
  "Fireworks": "Fireworks",
  "GPT-OSS 120B": "GPT-OSS 120B",
  "Together": "Together",
  "Mistral Large (latest)": "Mistral Large (neueste)",
  "You changed the provider or endpoint, so enter the API key again.":
    "Sie haben den Anbieter oder den Endpunkt geändert. Geben Sie den API-Schlüssel daher erneut ein.",
  "Suggest evidence when a framework is added":
    "Nachweise vorschlagen, wenn ein Framework hinzugefügt wird",
  "Checks the use case's analyzed files against the new framework's requirements, using your organization's LLM key. When off, nothing runs until someone clicks Analyze and match.":
    "Prüft die analysierten Dateien des Anwendungsfalls anhand der Anforderungen des neuen Frameworks und verwendet dazu den LLM-Schlüssel Ihrer Organisation. Ist die Option aus, läuft nichts, bis jemand auf „Analysieren und abgleichen“ klickt.",
  // Use case templates (Settings → Use case templates).
  "Potential impact can't be longer than 255 characters.":
    "Die potenzielle Auswirkung darf nicht länger als 255 Zeichen sein.",
  "Use case templates": "Anwendungsfallvorlagen",
  "Starting points for new use cases, with frameworks and risks":
    "Ausgangspunkte für neue Anwendungsfälle, mit Rahmenwerken und Risiken",
  "Your organization's starting points for new use cases. Changes reach existing use cases only when you add missing items to them.":
    "Die Ausgangspunkte Ihrer Organisation für neue Anwendungsfälle. Änderungen erreichen bestehende Anwendungsfälle erst, wenn Sie ihnen fehlende Elemente hinzufügen.",
  "Templates prefill a new use case with your frameworks and risks.":
    "Vorlagen füllen einen neuen Anwendungsfall mit Ihren Rahmenwerken und Risiken vor.",
  "The templates could not be loaded.": "Die Vorlagen konnten nicht geladen werden.",
  "Search templates": "Vorlagen durchsuchen",
  "No templates match your search.": "Keine Vorlagen entsprechen Ihrer Suche.",
  "Used by": "Verwendet von",
  "{n} use case": "{n} Anwendungsfall",
  "{n} use cases": "{n} Anwendungsfälle",
  "Review missing items": "Fehlende Elemente prüfen",
  "Review missing items: {name}": "Fehlende Elemente prüfen: {name}",
  "Edit template": "Vorlage bearbeiten",
  "Edit template: {name}": "Vorlage bearbeiten: {name}",
  "Delete template": "Vorlage löschen",
  "Delete template: {name}": "Vorlage löschen: {name}",
  "No use case uses this template.": "Kein Anwendungsfall verwendet diese Vorlage.",
  "{n} use case uses this template. It keeps its frameworks and risks and loses only the link.":
    "{n} Anwendungsfall verwendet diese Vorlage. Er behält seine Rahmenwerke und Risiken und verliert nur die Verknüpfung.",
  "{n} use cases use this template. They keep their frameworks and risks and lose only the link.":
    "{n} Anwendungsfälle verwenden diese Vorlage. Sie behalten ihre Rahmenwerke und Risiken und verlieren nur die Verknüpfung.",
  "A new use case made from this template starts with these values.":
    "Ein neuer Anwendungsfall aus dieser Vorlage beginnt mit diesen Werten.",
  "Enter a template name": "Geben Sie einen Vorlagennamen ein",
  "Use at most {max} characters": "Verwenden Sie höchstens {max} Zeichen",
  "Enter a risk name": "Geben Sie einen Risikonamen ein",
  "The template could not be saved.": "Die Vorlage konnte nicht gespeichert werden.",
  "Select frameworks": "Rahmenwerke auswählen",
  "No risks yet. Each risk is added to the risk register of a new use case.":
    "Noch keine Risiken. Jedes Risiko wird dem Risikoregister eines neuen Anwendungsfalls hinzugefügt.",
  "risk {n}": "Risiko {n}",
  "Hide details of {name}": "Details von {name} ausblenden",
  "Show details of {name}": "Details von {name} anzeigen",
  "Move {name} up": "{name} nach oben verschieben",
  "Move {name} down": "{name} nach unten verschieben",
  "Remove {name}": "{name} entfernen",
  "Select categories": "Kategorien auswählen",
  "Add risk": "Risiko hinzufügen",
  "A template holds at most {max} risks.": "Eine Vorlage enthält höchstens {max} Risiken.",
  "Potential impact": "Potenzielle Auswirkung",
  "Rare": "Selten",
  "Unlikely": "Unwahrscheinlich",
  "Possible": "Möglich",
  "Likely": "Wahrscheinlich",
  "Almost Certain": "Nahezu sicher",
  "Missing items: {name}": "Fehlende Elemente: {name}",
  "Use cases made from this template that lack some of its frameworks or risks. Ticked items are added.":
    "Anwendungsfälle aus dieser Vorlage, denen einige ihrer Rahmenwerke oder Risiken fehlen. Markierte Elemente werden hinzugefügt.",
  "Framework {id}": "Rahmenwerk {id}",
  "Risk {id}": "Risiko {id}",
  "Use case {id}": "Anwendungsfall {id}",
  "The items could not be added.": "Die Elemente konnten nicht hinzugefügt werden.",
  "The missing items could not be loaded.": "Die fehlenden Elemente konnten nicht geladen werden.",
  "Every use case from this template has all its items.":
    "Jeder Anwendungsfall aus dieser Vorlage hat alle ihre Elemente.",
  "{n} use case is missing items": "{n} Anwendungsfall fehlen Elemente",
  "{n} use cases are missing items": "{n} Anwendungsfällen fehlen Elemente",
  "Add selected": "Ausgewählte hinzufügen",
  "{n} use case updated": "{n} Anwendungsfall aktualisiert",
  "{n} use cases updated": "{n} Anwendungsfälle aktualisiert",
  "Approval pending: frameworks not added": "Genehmigung ausstehend: Rahmenwerke nicht hinzugefügt",
  "Approval rejected": "Genehmigung abgelehnt",
  "Approval withdrawn": "Genehmigung zurückgezogen",
  "Retired": "Außer Betrieb",
  "No longer uses this template": "Verwendet diese Vorlage nicht mehr",
  "Could not be updated": "Konnte nicht aktualisiert werden",
  "{reason}: frameworks not added": "{reason}: Rahmenwerke nicht hinzugefügt",
  "Frameworks not added: {names}": "Rahmenwerke nicht hinzugefügt: {names}",
  "Some frameworks not added: {names}": "Einige Rahmenwerke nicht hinzugefügt: {names}",
  "Unknown user": "Unbekannter Benutzer",
  "Need help finding these values? Visit Azure Portal → Microsoft Entra ID → App registrations → [Your App]. Under Authentication → Redirect URIs, register exactly this URL: {url}":
    "Brauchen Sie Hilfe beim Finden dieser Werte? Öffnen Sie Azure Portal → Microsoft Entra ID → App registrations → [Ihre App]. Registrieren Sie unter Authentication → Redirect URIs genau diese URL: {url}",
  "Found in Azure Portal > App registrations > [Your App] > Application (client) ID":
    "Zu finden im Azure-Portal > App registrations > [Ihre App] > Application (client) ID",
  "Enable SSO authentication for this organization. Configuration must be saved before enabling.":
    "SSO-Authentifizierung für diese Organisation aktivieren. Die Konfiguration muss vor dem Aktivieren gespeichert werden.",
  "Enable SSO": "SSO aktivieren",
  "Disable SSO": "SSO deaktivieren",
  // Copilot usage extension
  "Copilot usage": "Copilot-Nutzung",
  "Reads the prompts of the teams you choose on a schedule and checks them against your sensitive uses. Prompt text is never stored.":
    "Liest regelmäßig die Prompts der ausgewählten Teams und prüft sie anhand Ihrer sensiblen Nutzungen. Der Text der Prompts wird nie gespeichert.",
  "Copilot usage enabled.": "Copilot-Nutzung aktiviert.",
  "Copilot usage disabled.": "Copilot-Nutzung deaktiviert.",
  "The Microsoft 365 connection did not finish. Try again.":
    "Die Verbindung mit Microsoft 365 wurde nicht abgeschlossen. Versuchen Sie es erneut.",
  "Microsoft sign-in was cancelled.": "Die Microsoft-Anmeldung wurde abgebrochen.",
  "Microsoft sign-in did not finish. Try again.":
    "Die Microsoft-Anmeldung wurde nicht abgeschlossen. Versuchen Sie es erneut.",
  "The permission was declined. Your existing connection was kept.":
    "Die Berechtigung wurde abgelehnt. Ihre bestehende Verbindung wurde beibehalten.",
  "The page was not opened because its address is not a Microsoft sign-in address.":
    "Die Seite wurde nicht geöffnet, weil ihre Adresse keine Microsoft-Anmeldeadresse ist.",
  "Connecting to Microsoft 365...": "Verbindung mit Microsoft 365 wird hergestellt...",
  "Microsoft 365 is connected.": "Microsoft 365 ist verbunden.",
  "The permission is not active in Microsoft 365 yet. Wait a few minutes, then check again.":
    "Die Berechtigung ist in Microsoft 365 noch nicht aktiv. Warten Sie einige Minuten und prüfen Sie dann erneut.",
  "The connection has not been checked yet.": "Die Verbindung wurde noch nicht geprüft.",
  "Microsoft 365 no longer allows VerifyWise to read the teams. Restore the permission there and check again, or connect again.":
    "Microsoft 365 erlaubt VerifyWise nicht mehr, die Teams zu lesen. Stellen Sie die Berechtigung dort wieder her und prüfen Sie erneut, oder verbinden Sie sich erneut.",
  "The connection needs attention. Check it again, or connect again.":
    "Die Verbindung erfordert Ihre Aufmerksamkeit. Prüfen Sie sie erneut oder verbinden Sie sich erneut.",
  "Microsoft 365 is not connected: the permission was declined.":
    "Microsoft 365 ist nicht verbunden: Die Berechtigung wurde abgelehnt.",
  "Microsoft 365 is not connected.": "Microsoft 365 ist nicht verbunden.",
  "The connection status is not known. Reload the page.":
    "Der Verbindungsstatus ist nicht bekannt. Laden Sie die Seite neu.",
  "Could not start the Microsoft sign-in. Try again.":
    "Die Microsoft-Anmeldung konnte nicht gestartet werden. Versuchen Sie es erneut.",
  "Checked. Nothing has changed.": "Geprüft. Es hat sich nichts geändert.",
  "Could not check the connection. Try again.":
    "Die Verbindung konnte nicht geprüft werden. Versuchen Sie es erneut.",
  "Could not disconnect Microsoft 365. Try again.":
    "Microsoft 365 konnte nicht getrennt werden. Versuchen Sie es erneut.",
  "Microsoft app registration": "Microsoft-App-Registrierung",
  "This deployment has no Microsoft app of its own. Register an app in Microsoft Entra for your organization and add it here.":
    "Diese Bereitstellung hat keine eigene Microsoft-App. Registrieren Sie in Microsoft Entra eine App für Ihre Organisation und fügen Sie sie hier hinzu.",
  "Application (client) ID": "Anwendungs-ID (Client)",
  "Certificate (PEM)": "Zertifikat (PEM)",
  "Private key (PEM)": "Privater Schlüssel (PEM)",
  "Redirect URI to add to the app:": "Umleitungs-URI, die der App hinzugefügt werden muss:",
  "Certificate thumbprint": "Zertifikat-Fingerabdruck",
  "Certificate expires": "Zertifikat läuft ab",
  "Save app registration": "App-Registrierung speichern",
  "Remove app registration": "App-Registrierung entfernen",
  "Remove the app registration? Copilot usage can't connect until you add one again.":
    "App-Registrierung entfernen? Die Copilot-Nutzung kann sich erst wieder verbinden, wenn Sie eine neue hinzufügen.",
  "While Microsoft 365 is connected you can replace the certificate and key. Disconnect first to change the client ID or remove the app registration.":
    "Solange Microsoft 365 verbunden ist, können Sie das Zertifikat und den Schlüssel ersetzen. Trennen Sie die Verbindung zuerst, um die Client-ID zu ändern oder die App-Registrierung zu entfernen.",
  "Disconnect Microsoft 365 before you change the app registration.":
    "Trennen Sie Microsoft 365, bevor Sie die App-Registrierung ändern.",
  "Add an app registration first": "Fügen Sie zuerst eine App-Registrierung hinzu",
  "Could not save the app registration. Try again.":
    "Die App-Registrierung konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Could not remove the app registration. Try again.":
    "Die App-Registrierung konnte nicht entfernt werden. Versuchen Sie es erneut.",
  "Copy is not available here. Select the address and copy it yourself.":
    "Kopieren ist hier nicht verfügbar. Markieren Sie die Adresse und kopieren Sie sie selbst.",
  "Tenant ID": "Mandanten-ID",
  "Connected by": "Verbunden von",
  "Connected on": "Verbunden am",
  "Microsoft's permission covers every user in your tenant. VerifyWise will read prompts only from the teams you choose below.":
    "Die Berechtigung von Microsoft umfasst alle Benutzer Ihres Mandanten. VerifyWise wird Prompts nur von den Teams lesen, die Sie unten auswählen.",
  "We have told our employees that their Copilot prompts will be checked.":
    "Wir haben unsere Mitarbeitenden darüber informiert, dass ihre Copilot-Prompts geprüft werden.",
  "Confirmed on {date}.": "Bestätigt am {date}.",
  "Check again": "Erneut prüfen",
  "Connect again": "Erneut verbinden",
  "Connect Microsoft 365": "Microsoft 365 verbinden",
  "Disconnect": "Trennen",
  "Disconnecting here does not remove the permission you gave in Microsoft 365.":
    "Durch das Trennen hier wird die in Microsoft 365 erteilte Berechtigung nicht entfernt.",
  "How to remove the permission in Microsoft 365":
    "So entfernen Sie die Berechtigung in Microsoft 365",
  "Disconnect Microsoft 365?": "Microsoft 365 trennen?",
  "This removes the connection, the teams and the records of checked and flagged prompts. Settings stay. If checks already ran and you connect again, prompts from before that are not checked.":
    "Dadurch werden die Verbindung, die Teams und die Aufzeichnungen zu geprüften und markierten Prompts entfernt. Die Einstellungen bleiben erhalten. Wenn bereits Prüfungen liefen und Sie sich erneut verbinden, werden Prompts aus der Zeit davor nicht geprüft.",
  "Could not load the Copilot usage settings.":
    "Die Einstellungen der Copilot-Nutzung konnten nicht geladen werden.",
  "When a check opens findings, these people are told in VerifyWise and by email. The message names the sensitive use and the team, never an employee or what was typed.":
    "Wenn eine Prüfung Feststellungen eröffnet, werden diese Personen in VerifyWise und per E-Mail informiert. Die Nachricht nennt die sensible Nutzung und das Team, nie Mitarbeitende oder den eingegebenen Text.",
  "Who is notified": "Wer benachrichtigt wird",
  "All Admins": "Alle Admins",
  "Only the Admins you choose": "Nur die Admins, die Sie auswählen",
  "Nobody is chosen.": "Niemand ist ausgewählt.",
  "Add an Admin": "Admin hinzufügen",
  "Choose an Admin": "Admin auswählen",
  "Also notify the owner of the sensitive use":
    "Auch die verantwortliche Person der sensiblen Nutzung benachrichtigen",
  "Notifications saved.": "Benachrichtigungen gespeichert.",
  "Could not save the notifications. Try again.":
    "Die Benachrichtigungen konnten nicht gespeichert werden. Versuchen Sie es erneut.",
  "Save notifications": "Benachrichtigungen speichern",
  "AI app": "KI-App",
  "LLM key": "LLM-Schlüssel",
  "Not selected": "Nicht ausgewählt",
  "Enter a whole number from 100 to 50,000": "Geben Sie eine ganze Zahl von 100 bis 50.000 ein",
  "Enter a whole number from 30 to 365": "Geben Sie eine ganze Zahl von 30 bis 365 ein",
  "Could not save the settings. Try again.":
    "Die Einstellungen konnten nicht gespeichert werden. Versuchen Sie es erneut.",
  "Could not load the AI apps. Reload the page.":
    "Die KI-Apps konnten nicht geladen werden. Laden Sie die Seite neu.",
  "Could not load the LLM keys. Reload the page.":
    "Die LLM-Schlüssel konnten nicht geladen werden. Laden Sie die Seite neu.",
  "Prompt text will be sent to {provider}.": "Der Text der Prompts wird an {provider} gesendet.",
  "Prompt text will be sent to the provider of this key.":
    "Der Text der Prompts wird an den Anbieter dieses Schlüssels gesendet.",
  "Daily limit (prompts)": "Tageslimit (Prompts)",
  "Retention (days)": "Aufbewahrung (Tage)",
  "Show employee names": "Namen der Mitarbeitenden anzeigen",
  "Also check earlier prompts": "Auch frühere Prompts prüfen",
  "Starts 24 hours after a person's first check. Earlier prompts use at most half of the daily limit, less what new prompts used that day. If new prompts use half every day, raise the limit.":
    "Beginnt 24 Stunden nach der ersten Prüfung einer Person. Frühere Prompts nutzen höchstens die Hälfte des Tageslimits, abzüglich dessen, was neue Prompts an diesem Tag verbraucht haben. Wenn neue Prompts täglich die Hälfte verbrauchen, erhöhen Sie das Limit.",
  "Earlier prompts count toward the daily limit. Once it is reached, new prompts wait until the next day, so a busy day can need a higher limit.":
    "Frühere Prompts zählen zum Tageslimit. Ist es erreicht, warten neue Prompts bis zum nächsten Tag. An Tagen mit vielen Prompts kann daher ein höheres Limit nötig sein.",
  "People who left a team and came back can be left out. For people added after Copilot usage was turned on or connected again, prompts from before that are left out.":
    "Personen, die ein Team verlassen haben und zurückgekehrt sind, können ausgenommen sein. Bei Personen, die nach dem erneuten Einschalten oder Verbinden von Copilot-Nutzung hinzukommen, sind Prompts aus der Zeit davor ausgenommen.",
  "Prompts sent before checking began for a person are not checked.":
    "Prompts, die vor Beginn der Prüfung für eine Person gesendet wurden, werden nicht geprüft.",
  "Check earlier prompts?": "Frühere Prompts prüfen?",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to {provider}. This also goes for people who join these teams later.":
    "Prompts, die die Personen in Ihren ausgewählten Teams in den {days} Tagen vor Beginn der Prüfung gesendet haben, werden an {provider} gesendet. Das gilt auch für Personen, die diesen Teams später beitreten.",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to the provider of your LLM key. This also goes for people who join these teams later.":
    "Prompts, die die Personen in Ihren ausgewählten Teams in den {days} Tagen vor Beginn der Prüfung gesendet haben, werden an den Anbieter Ihres LLM-Schlüssels gesendet. Das gilt auch für Personen, die diesen Teams später beitreten.",
  "Continue only if you have told your employees that earlier prompts are checked too.":
    "Fahren Sie nur fort, wenn Sie Ihre Mitarbeitenden darüber informiert haben, dass auch frühere Prompts geprüft werden.",
  "We told them, check earlier prompts": "Wir haben informiert, frühere Prompts prüfen",
  "Findings show who was involved. Check whether you need to agree this with a works council first.":
    "Feststellungen zeigen, wer beteiligt war. Prüfen Sie, ob Sie dies zuerst mit einem Betriebsrat abstimmen müssen.",
  "Save settings": "Einstellungen speichern",
  "Enter the group's object id, a UUID from Microsoft Entra":
    "Geben Sie die Objekt-ID der Gruppe ein, eine UUID aus Microsoft Entra",
  "Each group can be added only once": "Jede Gruppe kann nur einmal hinzugefügt werden",
  "Give each team a name of 1 to 120 characters":
    "Geben Sie jedem Team einen Namen mit 1 bis 120 Zeichen",
  "{name} added.": "{name} hinzugefügt.",
  "{name} removed.": "{name} entfernt.",
  "{name} is now team {position} of {total}.": "{name} ist jetzt Team {position} von {total}.",
  "Could not check this team. Try again.":
    "Dieses Team konnte nicht geprüft werden. Versuchen Sie es erneut.",
  "Teams saved.": "Teams gespeichert.",
  "Period": "Zeitraum",
  "Last 24 hours": "Letzte 24 Stunden",
  "All time": "Gesamter Zeitraum",
  "Prompts by app": "Prompts nach App",
  "Prompts by team": "Prompts nach Team",
  "No prompts in this period": "Keine Prompts in diesem Zeitraum",
  "Read from Microsoft on {date}.": "Von Microsoft gelesen am {date}.",
  "People left out, because a report reads up to 50 people: {count}.":
    "Ausgelassene Personen, da ein Bericht bis zu 50 Personen liest: {count}.",
  "Employee": "Mitarbeiter",
  "App": "App",
  "Search prompts or people": "Prompts oder Personen suchen",
  "Search prompts": "Prompts suchen",
  "All apps": "Alle Apps",
  "All teams": "Alle Teams",
  "No prompts match these filters": "Keine Prompts entsprechen diesen Filtern",
  "Refresh": "Aktualisieren",
  "Open Microsoft 365 Copilot": "Microsoft 365 Copilot öffnen",
  "See how the teams you chose use Microsoft 365 Copilot.":
    "Sehen Sie, wie die ausgewählten Teams Microsoft 365 Copilot nutzen.",
  "Copilot settings": "Copilot-Einstellungen",
  "Microsoft 365 is not connected. Connect it in Copilot settings.":
    "Microsoft 365 ist nicht verbunden. Verbinden Sie es in den Copilot-Einstellungen.",
  "No teams yet. Add one in Copilot settings.":
    "Noch keine Teams. Fügen Sie eines in den Copilot-Einstellungen hinzu.",
  "Reads the last 24 hours from Microsoft.": "Liest die letzten 24 Stunden von Microsoft.",
  "Reads the last 7 days from Microsoft.": "Liest die letzten 7 Tage von Microsoft.",
  "Reads the last 30 days from Microsoft.": "Liest die letzten 30 Tage von Microsoft.",
  "Reads all time, as far back as Microsoft still keeps prompts.":
    "Liest den gesamten Zeitraum, soweit Microsoft die Prompts noch aufbewahrt.",
  "Add and save a team first": "Fügen Sie zuerst ein Team hinzu und speichern Sie es",
  "Could not read the prompts. Try again.":
    "Die Prompts konnten nicht gelesen werden. Versuchen Sie es erneut.",
  "Copilot Chat": "Copilot-Chat",
  "Team not shown": "Team nicht angezeigt",
  "This list holds only the newest prompts of this period: {count} of {total}.":
    "Diese Liste enthält nur die neuesten Prompts dieses Zeitraums: {count} von {total}.",
  "(no text)": "(kein Text)",
  "Could not save the teams. Try again.":
    "Die Teams konnten nicht gespeichert werden. Versuchen Sie es erneut.",
  "Teams": "Teams",
  "Connect Microsoft 365 to choose the teams.":
    "Verbinden Sie Microsoft 365, um die Teams auszuwählen.",
  "A person in several groups counts in the first one on this list.":
    "Eine Person in mehreren Gruppen zählt in der ersten auf dieser Liste.",
  "You can change the teams once Microsoft 365 is connected again.":
    "Sie können die Teams ändern, sobald Microsoft 365 wieder verbunden ist.",
  "No teams yet. Nobody is covered.": "Noch keine Teams. Niemand ist erfasst.",
  "{count} member": "{count} Mitglied",
  "{count} members": "{count} Mitglieder",
  "Check members": "Mitglieder prüfen",
  "Check members of {name}": "Mitglieder prüfen: {name}",
  "Checking the members of {name}...": "Mitglieder werden geprüft: {name} ...",
  "You can cover up to 20 teams.": "Sie können bis zu 20 Teams erfassen.",
  "Group object ID": "Objekt-ID der Gruppe",
  "Add team": "Team hinzufügen",
  "Save teams": "Teams speichern",
  "This report saves nothing in VerifyWise, and each view is recorded in the audit log. Prompts can contain personal information.":
    "Dieser Bericht speichert nichts in VerifyWise, und jede Ansicht wird im Audit-Protokoll festgehalten. Prompts können personenbezogene Daten enthalten.",
  "Automatic checks": "Automatische Prüfung",
  "A sync reads the new prompts of your teams, and earlier ones if the settings include them. It sends them to the provider of your LLM key to check them, up to the daily limit.":
    "Eine Synchronisierung liest die neuen Prompts Ihrer Teams und, falls in den Einstellungen gewählt, auch frühere. Sie sendet sie zur Prüfung an den Anbieter Ihres LLM-Schlüssels, bis zum Tageslimit.",
  "Shorten the retention?": "Aufbewahrung verkürzen?",
  "You can change the period while the Copilot usage extension is on.":
    "Sie können den Zeitraum ändern, solange die Erweiterung „Copilot-Nutzung“ aktiviert ist.",
  "Last sync:": "Letzte Synchronisierung:",
  "The time limit was reached. The next sync goes on from there.":
    "Das Zeitlimit wurde erreicht. Die nächste Synchronisierung macht dort weiter.",
  "The daily limit was reached. The remaining prompts wait for the next day.":
    "Das Tageslimit wurde erreicht. Die übrigen Prompts warten bis zum nächsten Tag.",
  "Copilot usage was turned off during the sync.":
    "Die Copilot-Nutzung wurde während der Synchronisierung ausgeschaltet.",
  "Microsoft 365 no longer has the group of at least one team.":
    "In Microsoft 365 gibt es die Gruppe mindestens eines Teams nicht mehr.",
  "Microsoft 365 no longer gives VerifyWise the permissions it needs. Connect again to restore them.":
    "Microsoft 365 gibt VerifyWise nicht mehr die nötigen Berechtigungen. Verbinden Sie es erneut, um sie wiederherzustellen.",
  "Microsoft is temporarily unavailable. The next sync tries again.":
    "Microsoft ist vorübergehend nicht erreichbar. Die nächste Synchronisierung versucht es erneut.",
  "Microsoft did not complete the request.": "Microsoft hat die Anfrage nicht abgeschlossen.",
  "The language model did not answer. Check the LLM key in the settings.":
    "Das Sprachmodell hat nicht geantwortet. Prüfen Sie den LLM-Schlüssel in den Einstellungen.",
  "Copilot usage is not set up completely. Check its settings.":
    "Die Copilot-Nutzung ist nicht vollständig eingerichtet. Prüfen Sie die Einstellungen.",
  "The sync stopped because of an unexpected error.":
    "Die Synchronisierung wurde wegen eines unerwarteten Fehlers beendet.",
  "Another sync was running, so this one did not start.":
    "Eine andere Synchronisierung lief bereits, daher wurde diese nicht gestartet.",
  "The sync reported a problem.": "Die Synchronisierung hat ein Problem gemeldet.",
  "Microsoft 365 is not connected": "Microsoft 365 ist nicht verbunden",
  "Confirm the employee notice first": "Bestätigen Sie zuerst die Information der Mitarbeitenden",
  "Add a team first": "Fügen Sie zuerst ein Team hinzu",
  "Choose an LLM key first": "Wählen Sie zuerst einen LLM-Schlüssel",
  "Turn on at least one sensitive use first":
    "Schalten Sie zuerst mindestens eine sensible Nutzung ein",
  "Sync completed. No prompts were checked.":
    "Synchronisierung abgeschlossen. Es wurden keine Prompts geprüft.",
  "{count} prompt checked": "{count} Prompt geprüft",
  "{count} prompts checked": "{count} Prompts geprüft",
  "{count} prompt not checked": "{count} Prompt nicht geprüft",
  "{count} prompts not checked": "{count} Prompts nicht geprüft",
  "Delete records": "Datensätze löschen",
  "Prompt checks stop, and the Copilot usage page and settings are hidden. Prompts not checked yet, and those sent while it is off, are never checked, even after you turn it on again. For people already being checked, prompts from before their first check still are, if the settings include them. For people added later, nothing from before you turn it on again is checked. The Microsoft 365 connection, teams, settings, sensitive uses and findings are kept.":
    "Die Prüfung der Prompts stoppt, und die Copilot-Seite und die Einstellungen werden ausgeblendet. Noch nicht geprüfte Prompts und solche, die in dieser Zeit gesendet werden, werden nie geprüft, auch nicht nach dem erneuten Einschalten. Bei Personen, die bereits geprüft werden, werden Prompts aus der Zeit vor ihrer ersten Prüfung dann noch geprüft, falls die Einstellungen sie einschließen. Bei später hinzugefügten Personen wird nichts aus der Zeit vor dem erneuten Einschalten geprüft. Die Microsoft-365-Verbindung, Teams, Einstellungen, sensiblen Nutzungen und Feststellungen bleiben erhalten.",
  "Domain": "Domain",
  "Add domain": "Domain hinzufügen",
  "Email domains": "E-Mail-Domains",
  "People who type an email on these domains are sent to your single sign-on. Verify each domain with a DNS record.":
    "Personen, die eine E-Mail-Adresse mit diesen Domains eingeben, werden zu Ihrem Single Sign-on weitergeleitet. Bestätigen Sie jede Domain mit einem DNS-Eintrag.",
  "No domains yet. Add the domain your people sign in with.":
    "Noch keine Domains. Fügen Sie die Domain hinzu, mit der sich Ihre Leute anmelden.",
  "Verified": "Bestätigt",
  "Verify": "Bestätigen",
  "Verify {domain}": "{domain} bestätigen",
  "Remove {domain}": "{domain} entfernen",
  "Add this TXT record at your DNS provider, then select Verify.":
    "Fügen Sie diesen TXT-Eintrag bei Ihrem DNS-Anbieter hinzu und wählen Sie dann Bestätigen.",
  "Copy record name for {domain}": "Eintragsnamen für {domain} kopieren",
  "Copy record value for {domain}": "Eintragswert für {domain} kopieren",
  "Last checked {time}:": "Zuletzt geprüft {time}:",
  "record not found.": "Eintrag nicht gefunden.",
  "DNS lookup failed. Try again in a few minutes.":
    "DNS-Abfrage fehlgeschlagen. Versuchen Sie es in einigen Minuten erneut.",
  "another organization has verified this domain.":
    "eine andere Organisation hat diese Domain bestätigt.",
  "Add and verify your email domain. The organization list on the login page is going away.":
    "Fügen Sie Ihre E-Mail-Domain hinzu und bestätigen Sie sie. Die Organisationsliste auf der Anmeldeseite entfällt bald.",
  "Another organization has verified {domain}. Single sign-on by that domain goes to that organization.":
    "Eine andere Organisation hat {domain} bestätigt. Single Sign-on über diese Domain führt zu dieser Organisation.",
  "Remove domain": "Domain entfernen",
  "Remove {domain} from this organization?": "{domain} aus dieser Organisation entfernen?",
  "People on this domain will no longer find single sign-on from their email. They can still sign in with a password.":
    "Personen mit dieser Domain finden Single Sign-on nicht mehr über ihre E-Mail-Adresse. Sie können sich weiterhin mit einem Passwort anmelden.",
  "The DNS record you added, if any, is no longer needed.":
    "Der von Ihnen hinzugefügte DNS-Eintrag wird nicht mehr benötigt.",
  "Enter a valid domain, like example.com": "Geben Sie eine gültige Domain ein, z. B. example.com",
  "Free email domains can't be used for single sign-on":
    "Kostenlose E-Mail-Domains können nicht für Single Sign-on verwendet werden",
  "You can add up to 20 domains": "Sie können bis zu 20 Domains hinzufügen",
  "This domain is already added": "Diese Domain wurde bereits hinzugefügt",
  "Domain not found": "Domain nicht gefunden",
  "Could not add the domain": "Die Domain konnte nicht hinzugefügt werden",
  "Could not check the domain": "Die Domain konnte nicht geprüft werden",
  "Could not remove the domain": "Die Domain konnte nicht entfernt werden",
  "Too many checks. Try again in a few minutes.":
    "Zu viele Prüfungen. Versuchen Sie es in einigen Minuten erneut.",
  "Could not load the email domains. Reload the page to try again.":
    "Die E-Mail-Domains konnten nicht geladen werden. Laden Sie die Seite neu, um es erneut zu versuchen.",
  "No copy in the last 36 hours. Database cleanup waits until the copy catches up.":
    "Keine Kopie in den letzten 36 Stunden. Die Datenbankbereinigung wartet, bis die Kopie aufgeholt hat.",
  "The last copy failed: {error}. Database cleanup waits until the copy catches up.":
    "Die letzte Kopie ist fehlgeschlagen: {error}. Die Datenbankbereinigung wartet, bis die Kopie aufgeholt hat.",
  "Copied to your locked bucket through {time}.": "In Ihren gesperrten Bucket kopiert bis {time}.",
  "Removed AI Gateway logs and audit records stay in your locked bucket. Cleanup waits for the copy.":
    "Entfernte AI-Gateway-Logs und Audit-Datensätze bleiben in Ihrem gesperrten Bucket. Die Bereinigung wartet auf die Kopie.",
  "Learn more": "Mehr erfahren",
  "Nothing copied yet.": "Noch nichts kopiert.",
  "Copied to your locked bucket. Retention has since removed the newest copied entry.":
    "In Ihren gesperrten Bucket kopiert. Die Aufbewahrung hat den neuesten kopierten Eintrag inzwischen entfernt.",
  "Could not read the copy status.": "Der Status der Kopie konnte nicht gelesen werden.",
};

export const fr: Record<string, string> = {
  "Suggest risks with AI": "Suggérer des risques avec l'IA",
  "When on, the answers of each submitted questionnaire are sent to the language model of your organization's LLM key, which suggests risks for a person to accept or dismiss. Each submission is one model call, billed to that key. The vendor is told that an AI system may process the answers. The contact's name and email are never sent.":
    "Lorsque cette option est activée, les réponses de chaque questionnaire soumis sont envoyées au modèle de langage de la clé LLM de votre organisation, qui suggère des risques qu'une personne accepte ou rejette. Chaque soumission correspond à un appel au modèle, facturé sur cette clé. Le fournisseur est informé qu'un système d'IA peut traiter les réponses. Le nom et l'e-mail du contact ne sont jamais envoyés.",
  "Keep closed assessments for": "Conserver les évaluations clôturées pendant",
  "Approved, rejected and cancelled assessments are deleted this long after they were closed, with their answers and evidence files. Open assessments are never deleted.":
    "Les évaluations approuvées, rejetées et annulées sont supprimées après ce délai à compter de leur clôture, avec leurs réponses et leurs fichiers justificatifs. Les évaluations ouvertes ne sont jamais supprimées.",
  "1 year": "1 an",
  "2 years": "2 ans",
  "3 years": "3 ans",
  "5 years": "5 ans",
  "7 years": "7 ans",
  "10 years": "10 ans",
  "Vendor assessments": "Évaluations des fournisseurs",
  "Send a due diligence questionnaire to a vendor contact, who answers it and uploads evidence in a separate portal.":
    "Envoyez un questionnaire de diligence raisonnable à un contact chez le fournisseur, qui y répond et importe des justificatifs dans un portail séparé.",
  "Vendor assessments enabled.": "Évaluations des fournisseurs activées.",
  "Vendor assessments disabled.": "Évaluations des fournisseurs désactivées.",
  "The Assessments tab is hidden in Vendors, and invitation links stop working for vendor contacts. Questionnaires, assessments, answers and evidence are kept.":
    "L'onglet Évaluations est masqué dans Fournisseurs, et les liens d'invitation ne fonctionnent plus pour les contacts des fournisseurs. Les questionnaires, évaluations, réponses et justificatifs sont conservés.",
  "Vendors → Assessments": "Fournisseurs → Évaluations",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set, so invitation links cannot be built. Ask the person who runs this deployment to set it.":
    "Les évaluations des fournisseurs ne peuvent pas encore être activées. L'adresse de l'application (FRONTEND_URL) n'est pas définie, les liens d'invitation ne peuvent donc pas être créés. Demandez à la personne qui gère ce déploiement de la définir.",
  "Vendor assessments cannot be enabled yet. Email is not set up, so invitations and sign-in codes cannot be sent. Ask the person who runs this deployment to set it up.":
    "Les évaluations des fournisseurs ne peuvent pas encore être activées. L'e-mail n'est pas configuré, les invitations et les codes de connexion ne peuvent donc pas être envoyés. Demandez à la personne qui gère ce déploiement de le configurer.",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set and email is not set up, so invitations cannot be sent. Ask the person who runs this deployment to set both.":
    "Les évaluations des fournisseurs ne peuvent pas encore être activées. L'adresse de l'application (FRONTEND_URL) n'est pas définie et l'e-mail n'est pas configuré, les invitations ne peuvent donc pas être envoyées. Demandez à la personne qui gère ce déploiement de configurer les deux.",
  "Choose": "Choisir",
  "Choose a project and issue type to map statuses.":
    "Choisissez un projet et un type de ticket pour mapper les statuts.",
  "Choose a use case": "Choisir un cas d'usage",
  "Choose an incident type": "Choisir un type d'incident",
  "Choose an issue type": "Choisir un type de ticket",
  "Could not load the Jira incidents settings. Reload the page to try again.":
    "Impossible de charger les paramètres des incidents Jira. Rechargez la page pour réessayer.",
  "Could not load the sync activity.": "Impossible de charger l'activité de synchronisation.",
  "Import only issues with this label. Leave empty to import every issue.":
    "Importer uniquement les tickets portant cette étiquette. Laissez vide pour importer tous les tickets.",
  "Jira to VerifyWise": "De Jira vers VerifyWise",
  "VerifyWise to Jira": "De VerifyWise vers Jira",
  "No sync activity yet": "Aucune activité de synchronisation pour l'instant",
  "Save the connection to choose a Jira project.":
    "Enregistrez la connexion pour choisir un projet Jira.",
  "Save the connection to map Jira priorities.":
    "Enregistrez la connexion pour mapper les priorités Jira.",
  "Don't change Jira": "Ne pas modifier Jira",
  "Event": "Événement",
  "Jira issue": "Ticket Jira",
  "Imported": "Importé",
  "Status from Jira": "Statut depuis Jira",
  "Status to Jira": "Statut vers Jira",
  "Jira left unchanged": "Jira laissé inchangé",
  "Enter your Jira site URL": "Saisissez l'URL de votre site Jira",
  "Enter the service account email": "Saisissez l'e-mail du compte de service",
  "Enter the API token": "Saisissez le jeton d'API",
  "Enter the API token again after changing the site URL or email":
    "Saisissez de nouveau le jeton d'API après avoir modifié l'URL du site ou l'e-mail",
  "Map every Jira status": "Mappez chaque statut Jira",
  "Enter the reporter": "Saisissez le rapporteur",
  "Could not test the connection to Jira.": "Impossible de tester la connexion à Jira.",
  "Could not load the options from Jira.": "Impossible de charger les options depuis Jira.",
  "Enabled — risks include monetary estimates based on the FAIR model: annual loss expectancy, residual risk after controls, and return on mitigation investment.":
    "Activé — les risques incluent des estimations monétaires basées sur le modèle FAIR : perte annuelle attendue, risque résiduel après contrôles et retour sur l'investissement de mitigation.",
  "Disabled — risks use qualitative scoring only, based on severity and likelihood.":
    "Désactivé — les risques utilisent uniquement une notation qualitative, basée sur la gravité et la probabilité.",
  "Add item": "Ajouter un élément",
  "Confirm logo removal": "Confirmer la suppression du logo",
  "Bulk upload": "Téléversement en masse",
  "Skipped": "Passé",
  "Owner name": "Nom du responsable",
  "No default": "Aucune valeur par défaut",
  "PII detected": "Données personnelles détectées",
  "Evaluation": "Évaluation",
  "Dataset Bulk Upload": "Téléversement en masse de jeux de données",
  "Comma-separated column names containing PII":
    "Noms de colonnes séparés par des virgules contenant des données personnelles",
  "Features": "Fonctionnalités",
  "API Keys": "Clés API",
  "LLM Keys": "Clés LLM",
  "Audit ledger": "Journal d'audit",
  "Manage your profile, security, team members, and application preferences.":
    "Gérez votre profil, la sécurité, les membres de l'équipe et les préférences de l'application.",
  "Date format": "Format de date",
  "Language": "Langue",
  "Select a language": "Sélectionner une langue",
  "Header name": "Nom de l'en-tête",
  "Confirm new password": "Confirmer le nouveau mot de passe",
  "Confirm save": "Confirmer l'enregistrement",
  "Could not copy the link. Select it and copy it manually.":
    "Impossible de copier le lien. Sélectionnez-le et copiez-le manuellement.",
  "Invitation link": "Lien d'invitation",
  "Share the invitation link": "Partager le lien d'invitation",
  "The email service is unavailable, so the invitation could not be resent. Links sent earlier no longer work. Share this link with the invitee instead.":
    "Le service de messagerie est indisponible, l'invitation n'a donc pas pu être renvoyée. Les liens envoyés précédemment ne fonctionnent plus. Partagez plutôt ce lien avec la personne invitée.",
  "The invitation was created, but the email could not be sent. Share this link with the invitee so they can create an account.":
    "L'invitation a été créée, mais l'e-mail n'a pas pu être envoyé. Partagez ce lien avec la personne invitée pour qu'elle puisse créer un compte.",
  "The invitation email could not be sent": "L'e-mail d'invitation n'a pas pu être envoyé",
  "Create New API Key": "Créer une nouvelle clé API",
  "Create new key": "Créer une nouvelle clé",
  "Delete API Key": "Supprimer la clé API",
  "Revoke API Key": "Révoquer la clé API",
  "Filter and export": "Filtrer et exporter",
  "Invite team member": "Inviter un membre",
  "Remove profile photo": "Retirer la photo de profil",
  "Resend invitation": "Renvoyer l'invitation",
  "Revoke invitation": "Révoquer l'invitation",
  "Save retention settings": "Enregistrer les paramètres de conservation",
  "Advisor": "Conseiller",
  "All entity types": "Tous les types d'entité",
  "All entry types": "Tous les types d'entrée",
  "Current password": "Mot de passe actuel",
  "Entity ID": "ID d'entité",
  "Hash": "Hachage",
  "Immutable records": "Enregistrements immuables",
  "New password": "Nouveau mot de passe",
  "Notification": "Notification",
  "Search user...": "Rechercher un utilisateur...",
  "User preferences set successfully.": "Préférences utilisateur définies avec succès.",
  "User preferences updated successfully.": "Préférences utilisateur mises à jour avec succès.",
  "Failed to update User preferences. Please try again.":
    "Échec de la mise à jour des préférences utilisateur. Veuillez réessayer.",
  "Tamper-proof audit ledger": "Registre d'audit inviolable",
  "Username": "Nom d'utilisateur",
  "What gets logged?": "Qu'est-ce qui est journalisé ?",
  "No audit ledger entries found.": "Aucune entrée trouvée dans le registre d'audit.",
  "Exporting...": "Exportation...",
  "I copied the key": "J'ai copié la clé",
  "Loading roles...": "Chargement des rôles...",
  "Use the filters above to narrow entries by action type, user, or entity. Export filtered results for audit reporting.":
    "Utilisez les filtres ci-dessus pour restreindre les entrées par type d'action, utilisateur ou entité. Exportez les résultats filtrés pour le reporting d'audit.",
  "Every create, update, and delete action across your workspace is recorded here with a timestamp, user, and entity reference.":
    "Chaque action de création, mise à jour et suppression dans votre espace de travail est enregistrée ici avec un horodatage, un utilisateur et une référence d'entité.",
  "Organization Logo": "Logo de l'organisation",
  "Organization details": "Détails de l'organisation",
  "Your organization's name and logo.": "Le nom et le logo de votre organisation.",
  "Display": "Affichage",
  "Applied to every new file upload that does not set its own retention or expiry. Uploaders can override this per file from the File Manager metadata editor at any time.":
    "S'applique à chaque nouveau fichier téléversé qui ne définit pas sa propre conservation ou expiration. Les personnes qui téléversent peuvent le modifier pour chaque fichier, à tout moment, dans l'éditeur de métadonnées du File Manager.",
  "Selected Logo Preview": "Aperçu du logo sélectionné",
  "e.g. My Organization": "ex. Mon organisation",
  "e.g. Production API Key": "ex. Clé API de production",
  "e.g., 1.0": "ex. 1.0",
  "Group by": "Grouper par",
  "Description (optional)": "Description (optionnelle)",
  "API key created": "Clé API créée",
  "Add header": "Ajouter un en-tête",
  "Analyzing files...": "Analyse des fichiers...",
  "Are you sure you want to remove your profile photo?":
    "Voulez-vous vraiment supprimer votre photo de profil ?",
  "Are you sure you want to save the changes?":
    "Voulez-vous vraiment enregistrer les modifications ?",
  "Batch defaults (apply to all files)":
    "Valeurs par défaut du lot (s'appliquent à tous les fichiers)",
  "Configure which features are enabled for your organization":
    "Configurez les fonctionnalités activées pour votre organisation",
  "Create a new API key for programmatic access to your account.":
    "Créez une nouvelle clé API pour un accès programmatique à votre compte.",
  "Custom headers": "En-têtes personnalisés",
  "Dataset metadata": "Métadonnées du jeu de données",
  "Drag & drop files here, or click to browse":
    "Glissez-déposez les fichiers ici ou cliquez pour parcourir",
  "Enter the exact model ID from your provider's documentation":
    "Saisissez l'ID exact du modèle d'après la documentation de votre fournisseur",
  "Enter the exact model ID supported by your endpoint":
    "Saisissez l'ID exact du modèle pris en charge par votre point de terminaison",
  "Expiration": "Expiration",
  "Get your API key from": "Obtenez votre clé API depuis",
  "Manage your LLM keys for access to VerifyWise Advisor.":
    "Gérez vos clés LLM pour accéder au VerifyWise Advisor.",
  "No LLM keys yet": "Pas encore de clés LLM",
  "Only admins can change this setting.":
    "Seuls les administrateurs peuvent modifier ce paramètre.",
  "OpenAI-compatible endpoint (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)":
    "Point de terminaison compatible OpenAI (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)",
  "Quantitative Risk Assessment": "Évaluation quantitative des risques",
  "Loading models…": "Chargement des modèles…",
  "Enter the API key to load the models it can use.":
    "Saisissez la clé API pour charger les modèles qu'elle peut utiliser.",
  "Enter the endpoint URL and API key to load the models they offer.":
    "Saisissez l'URL du point de terminaison et la clé API pour charger les modèles disponibles.",
  "Showing the first models only. Use Other to enter a different one.":
    "Seuls les premiers modèles sont affichés. Choisissez Autre pour en saisir un différent.",
  "Couldn't load models. Enter the model name instead.":
    "Impossible de charger les modèles. Saisissez plutôt le nom du modèle.",
  "No chat models found for this key. Enter the model name.":
    "Aucun modèle de chat trouvé pour cette clé. Saisissez le nom du modèle.",
  "Skip this file": "Ignorer ce fichier",
  "Waiting...": "En attente...",
  "Add your first LLM API key to enable access to your VerifyWise Advisor.":
    "Ajoutez votre première clé API LLM pour activer l'accès à votre VerifyWise Advisor.",
  "Are you sure you want to remove the organization logo? This action cannot be undone.":
    "Voulez-vous vraiment supprimer le logo de l'organisation ? Cette action est irréversible.",
  "Create your first API key to enable programmatic access to your account":
    "Créez votre première clé API pour activer l'accès programmatique à votre compte",
  "API keys are managed by Admins": "Les clés API sont gérées par les administrateurs",
  "Only Admins can see and create API keys.":
    "Seuls les administrateurs peuvent voir et créer des clés API.",
  "Customize your display and notification preferences":
    "Personnalisez vos préférences d'affichage et de notification",
  "Deutsch": "Allemand",
  "Enable or disable optional platform features":
    "Activer ou désactiver les fonctionnalités optionnelles de la plateforme",
  "English": "Anglais",
  "Event log": "Journal d'événements",
  "Failed to delete account. Please try again.":
    "Échec de la suppression du compte. Veuillez réessayer.",
  "Generate keys for programmatic API access": "Générer des clés pour l'accès API programmatique",
  "Ledger is empty": "Le registre est vide",
  "Manage team members and their roles": "Gérer les membres de l'équipe et leurs rôles",
  "Manage your API keys for programmatic access to VerifyWise features":
    "Gérez vos clés API pour l'accès programmatique aux fonctionnalités VerifyWise",
  "New options can't receive answers until they are saved. Remove these answers now, or save the new options first and move the answers later.":
    "Les nouvelles options ne peuvent recevoir de réponses qu'une fois enregistrées. Retirez ces réponses maintenant, ou enregistrez d'abord les nouvelles options et déplacez les réponses ensuite.",
  "Custom field": "Champ personnalisé",
  "Option label": "Libellé de l'option",
  "Move option up": "Monter l'option",
  "Move option down": "Descendre l'option",
  "Used by {count}": "Utilisée par {count}",
  "Every option needs a label and a score.": "Chaque option doit avoir un libellé et un score.",
  "Option labels must be unique.": "Les libellés des options doivent être uniques.",
  "Choose what happens to answers": "Choisir ce que deviennent les réponses",
  "Records use the options you removed. Move their answers to another option, or remove them.":
    "Des enregistrements utilisent les options supprimées. Déplacez leurs réponses vers une autre option ou retirez-les.",
  "Remove from records": "Retirer des enregistrements",
  "These answers will be deleted and can't be restored.":
    "Ces réponses seront supprimées et ne pourront pas être restaurées.",
  "This field is required, so these records will need a new answer.":
    "Ce champ est obligatoire : ces enregistrements devront recevoir une nouvelle réponse.",
  "Choose an option for each removed option.":
    "Choisissez une option pour chaque option supprimée.",
  "{option} is used by {count} {records}. Choose what happens to these answers:":
    "{option} est utilisé par {count} {records}. Choisissez ce que deviennent ces réponses :",
  "This field has a value on {count} {records}.": "Ce champ a une valeur dans {count} {records}.",
  "Organization name and general settings": "Nom de l'organisation et paramètres généraux",
  "Password updated successfully.": "Mot de passe mis à jour avec succès.",
  "Tamper-proof log of all platform changes":
    "Journal infalsifiable de toutes les modifications de la plateforme",
  "Tamper-proof, hash-chained log of all platform changes for compliance auditing":
    "Journal infalsifiable et chaîné par hachage de toutes les modifications de la plateforme pour l'audit de conformité",
  "User session not found. Please log in again.":
    "Session utilisateur introuvable. Veuillez vous reconnecter.",
  "Version control": "Contrôle de version",
  "AI Approval Rules": "AI Approval Rules",
  "AI approval rules": "Règles d'approbation IA",
  "Add Rule": "Add Rule",
  "Auto-Approve": "Auto-Approve",
  "Auto-Reject": "Auto-Reject",
  "Conditions (JSON)": "Conditions (JSON)",
  "Configure auto-approve, require-approval, and auto-reject rules for AI operations":
    "Configure auto-approve, require-approval, and auto-reject rules for AI operations",
  "Create a custom rule": "Create a custom rule",
  "Decision": "Decision",
  "No approval rules configured.": "No approval rules configured.",
  "Require Approval": "Require Approval",
  "Choose a project": "Choisir un projet",
  "Define organization-specific fields on entities like Vendors, Policies, etc.":
    "Définissez des champs propres à votre organisation sur des entités telles que les fournisseurs, les politiques, etc.",
  "Only Admins can manage custom fields.":
    "Seuls les administrateurs peuvent gérer les champs personnalisés.",
  "Edit field": "Modifier le champ",
  "Delete custom field": "Supprimer le champ personnalisé",
  "Field key": "Clé du champ",
  "Field type": "Type de champ",
  "Options (one per line)": "Options (une par ligne)",
  "Configure single sign-on with Microsoft Entra ID or OpenID Connect":
    "Configurer l'authentification unique avec Microsoft Entra ID ou OpenID Connect",
  "Entra ID SSO configuration": "Configuration SSO Entra ID",
  "Enable Entra ID SSO": "Activer la connexion unique Entra ID",
  "Issuer URL is required": "L'URL de l'émetteur est obligatoire",
  "Client ID is required": "L'ID client est obligatoire",
  "Client secret is required": "Le secret client est obligatoire",
  "Every mapping needs a group name": "Chaque correspondance nécessite un nom de groupe",
  "Button label must be {max} characters or fewer":
    "Le libellé du bouton ne doit pas dépasser {max} caractères",
  "Could not save the configuration": "Impossible d'enregistrer la configuration",
  "Could not update the sign-in status": "Impossible de mettre à jour l'état de la connexion",
  "Some changes are not saved yet. Save again to keep them.":
    "Certaines modifications ne sont pas encore enregistrées. Enregistrez à nouveau pour les conserver.",
  "Could not load the OpenID Connect settings. Reload the page to try again.":
    "Impossible de charger les paramètres OpenID Connect. Rechargez la page pour réessayer.",
  "Saved. Leave blank to keep it.": "Enregistré. Laissez vide pour le conserver.",
  "Remove mapping": "Supprimer la correspondance",
  "Copy redirect URI": "Copier l'URI de redirection",
  "Role for mapping {number}": "Rôle pour la correspondance {number}",
  "Client ID": "ID client",
  "Works with any OpenID Connect provider, such as Okta. Register this redirect URI in your provider, then enter the issuer URL and the client credentials it gives you.":
    "Fonctionne avec tout fournisseur OpenID Connect, par exemple Okta. Enregistrez cet URI de redirection chez votre fournisseur, puis saisissez l'URL de l'émetteur et les identifiants client qu'il vous donne.",
  "Group names must match your provider exactly, including case. If a person is in several groups, the highest role wins.":
    "Les noms de groupe doivent correspondre exactement à ceux de votre fournisseur, majuscules et minuscules comprises. Si une personne appartient à plusieurs groupes, le rôle le plus élevé s'applique.",
  "Lets people in this organization sign in with your OpenID Connect provider. Configuration must be saved before enabling.":
    "Permet aux membres de cette organisation de se connecter avec votre fournisseur OpenID Connect. La configuration doit être enregistrée avant l'activation.",
  "Add mapping": "Ajouter une correspondance",
  "Button label": "Libellé du bouton",
  "Default role": "Rôle par défaut",
  "Enable OpenID Connect sign-in": "Activer la connexion OpenID Connect",
  "Enter it again if you change the issuer URL or client ID.":
    "Saisissez-le à nouveau si vous modifiez l'URL de l'émetteur ou l'ID client.",
  "Enter the client ID": "Saisissez l'ID client",
  "Enter the client secret": "Saisissez le secret client",
  "Extra scopes": "Scopes supplémentaires",
  "Group name": "Nom du groupe",
  "Group name from your provider": "Nom du groupe chez votre fournisseur",
  "Groups claim": "Claim de groupes",
  "Issuer URL": "URL de l'émetteur",
  "OpenID Connect SSO configuration": "Configuration SSO OpenID Connect",
  "Redirect URI": "URI de redirection",
  "Role mapping": "Correspondance des rôles",
  "Separated by spaces. openid, email and profile are always requested.":
    "Séparés par des espaces. openid, email et profile sont toujours demandés.",
  'Shown on the login page as "Sign in with ...".':
    "Affiché sur la page de connexion sous la forme « Se connecter avec ... ».",
  "The address that serves your provider's discovery document.":
    "L'adresse qui sert le document de découverte de votre fournisseur.",
  "Used when none of the mappings below match.":
    "Utilisé lorsqu'aucune des correspondances ci-dessous ne s'applique.",
  "Cloud environment": "Environnement cloud",
  "Azure Public Cloud": "Azure Public Cloud",
  "Azure Government": "Azure Government",
  "Tenant id": "ID de tenant",
  "Enter your Azure AD Tenant ID": "Saisissez l'ID de tenant Azure AD",
  "Found in Azure Portal > Microsoft Entra ID > Overview > Tenant ID":
    "Disponible dans le portail Azure > Microsoft Entra ID > Vue d'ensemble > ID de tenant",
  "Client id": "ID client",
  "Enter your Application (client) ID": "Saisissez l'ID de votre application (client)",
  "Client secret": "Secret client",
  "Enter your client secret": "Saisissez votre secret client",
  "Parallel agents": "Agents parallèles",
  "Interface style": "Style de l'interface",
  "Select a style": "Choisir un style",
  "New style": "Nouveau style",
  "Classic": "Classique",
  "Your browser is blocking site storage, so the interface style can't be saved. Allow site data for VerifyWise and try again.":
    "Votre navigateur bloque le stockage du site, le style de l'interface ne peut donc pas être enregistré. Autorisez les données de site pour VerifyWise et réessayez.",
  "The classic look stays available until January 2027. Changing this reloads the page.":
    "L'apparence classique reste disponible jusqu'en janvier 2027. Ce changement recharge la page.",
  "Accordion": "Accordéon",
  "Accordion view": "Vue accordéon",
  "Add approver": "Ajouter un approbateur",
  "Add checklist item...": "Ajouter un élément de liste de contrôle...",
  "Add new phase": "Ajouter une nouvelle phase",
  "Add to Slack": "Ajouter à Slack",
  "Artifact location:": "Emplacement de l'artefact :",
  "Assign frameworks in the Frameworks/regulations tab.":
    "Attribuez des référentiels dans l'onglet Référentiels/réglementations.",
  "Automatically sync data from Jira on a schedule":
    "Synchroniser automatiquement les données depuis Jira selon un calendrier",
  "Azure created": "Créé dans Azure",
  "Azure modified": "Modifié dans Azure",
  "Back to model inventory": "Retour à l'inventaire des modèles",
  "Back to extensions": "Retour aux extensions",
  "Basic information": "Informations de base",
  "Bulk import risks from an Excel file using the provided template":
    "Importer en masse des risques depuis un fichier Excel à l'aide du modèle fourni",
  "Capacity": "Capacité",
  "Channel": "Canal",
  "Click to upload documents": "Cliquez pour téléverser des documents",
  "Could not remove the file. Try again.": "Impossible de supprimer le fichier. Réessayez.",
  "Could not upload the file. Try again.": "Impossible de téléverser le fichier. Réessayez.",
  "Not saved. Try again.": "Non enregistré. Réessayez.",
  "Where it shows up": "Où cela apparaît",
  "Could not change this extension. Try again.":
    "Impossible de modifier cette extension. Réessayez.",
  "AI risks → Add new risk → Import from Excel":
    "Risques IA → Ajouter un nouveau risque → Importer depuis Excel",
  "Datasets → Bulk upload": "Jeux de données → Téléversement en masse",
  "Frameworks → Manage frameworks → Import framework from Excel":
    "Référentiels → Gérer les référentiels → Importer un référentiel depuis Excel",
  "Import framework from Excel": "Importer un référentiel depuis Excel",
  "Configuration saved.": "Configuration enregistrée.",
  "Configure model lifecycle": "Configurer le cycle de vie du modèle",
  "Configure phases": "Configurer les phases",
  "Connect to your Jira Service Management Assets to import AI systems as use cases.":
    "Connectez-vous à vos Jira Service Management Assets pour importer des systèmes IA en tant que cas d'utilisation.",
  "Create phase": "Créer une phase",
  "Created in Jira": "Créé dans Jira",
  "Created:": "Créé :",
  "Delete item": "Supprimer l'élément",
  "Delete phase": "Supprimer la phase",
  "Delete this item? This cannot be undone.":
    "Supprimer cet élément ? Cette action est irréversible.",
  "Delete this phase and all its items? This cannot be undone.":
    "Supprimer cette phase et tous ses éléments ? Cette action est irréversible.",
  "Deployment type": "Type de déploiement",
  "Disable": "Désactiver",
  "Download the Excel template with dropdown menus for enum fields and sample data.":
    "Téléchargez le modèle Excel avec des menus déroulants pour les champs d'énumération et des données d'exemple.",
  "Download the template, fill it with your risk data, and upload to create risks in bulk":
    "Téléchargez le modèle, remplissez-le avec vos données de risque et importez-le pour créer des risques en masse",
  "Edit phase name": "Modifier le nom de la phase",
  "Embeddings": "Plongements",
  "Enable and configure integrations for your organization.":
    "Activez et configurez des intégrations pour votre organisation.",
  "Automatic sync refreshes use cases you have imported. It does not import new objects or remove any.":
    "La synchronisation automatique met à jour les cas d'usage importés. Elle n'importe pas de nouveaux objets et n'en supprime aucun.",
  "Could not load the saved Jira connection. Reload the page to change the sync settings.":
    "Impossible de charger la connexion Jira enregistrée. Rechargez la page pour modifier les paramètres de synchronisation.",
  "Could not save the schema and object type. Try again.":
    "Impossible d'enregistrer le schéma et le type d'objet. Réessayez.",
  "More objects exist in Jira than are shown here.":
    "Jira contient plus d'objets que ceux affichés ici.",
  "Missing in Jira": "Absent de Jira",
  "Missing since": "Absent depuis le",
  "These use cases and all their data in VerifyWise will be permanently deleted. This cannot be undone.":
    "Ces cas d'usage et toutes leurs données dans VerifyWise seront définitivement supprimés. Cette action est irréversible.",
  "Remove selected use cases": "Supprimer les cas d'usage sélectionnés",
  "Use cases to remove:": "Cas d'usage à supprimer :",
  "Select all missing use cases": "Sélectionner tous les cas d'usage absents",
  "The removal was interrupted; nothing was removed. Try again.":
    "La suppression a été interrompue ; rien n'a été supprimé. Réessayez.",
  "Importing objects": "Importation des objets",
  "Removing use cases": "Suppression des cas d'usage",
  "Error details": "Détails de l'erreur",
  "Experiment ID:": "ID de l'expérience :",
  "Experiment information": "Informations sur l'expérience",
  "Experiment name:": "Nom de l'expérience :",
  "Extension not found.": "Extension introuvable.",
  "Framework completion status": "Statut d'achèvement du référentiel",
  "GPT models": "Modèles GPT",
  "Import & sync": "Importation et synchronisation",
  "This file has more than 5000 rows. Split it into smaller files and import each one.":
    "Ce fichier contient plus de 5000 lignes. Divisez-le en fichiers plus petits et importez-les un par un.",
  "Import from Excel": "Importer depuis Excel",
  "Import risks from Excel": "Importer les risques depuis Excel",
  "Imported use cases": "Cas d'utilisation importés",
  "Imported from JIRA Assets": "Importé depuis JIRA Assets",
  "Imported from Jira Assets": "Importé depuis Jira Assets",
  "Item name": "Nom de l'élément",
  "Jira Assets object": "Objet Jira Assets",
  "Jira base URL": "URL de base Jira",
  "Select Cloud for *.atlassian.net, or Data Center for self-hosted Jira":
    "Choisissez Cloud pour *.atlassian.net, ou Data Center pour un Jira auto-hébergé",
  "Insight object schema ID": "ID du schéma d'objets Insight",
  "Password / token": "Mot de passe / jeton",
  "Use your Jira password or personal access token":
    "Utilisez votre mot de passe Jira ou votre jeton d'accès personnel",
  "Connection successful. Click 'Save configuration' to proceed to step 2.":
    "Connexion réussie. Cliquez sur « Enregistrer la configuration » pour passer à l'étape 2.",
  "Failed to load Jira objects": "Impossible de charger les objets Jira",
  "Error loading Jira data:": "Erreur lors du chargement des données Jira :",
  "Post-market monitoring is managed through your Jira workflow. This use case was imported from Jira Assets and monitoring data should be tracked in your Jira instance.":
    "La surveillance post-commercialisation est gérée dans votre workflow Jira. Ce cas d'usage a été importé depuis Jira Assets et les données de surveillance doivent être suivies dans votre instance Jira.",
  "To configure post-market monitoring for this AI system, update the monitoring attributes in Jira Assets. Changes will sync automatically.":
    "Pour configurer la surveillance post-commercialisation de ce système d'IA, mettez à jour les attributs de surveillance dans Jira Assets. Les modifications seront synchronisées automatiquement.",
  "No MLflow models have been synced yet. Configure the integration and click Sync to pull the latest models.":
    "Aucun modèle MLflow n'a encore été synchronisé. Configurez l'intégration et cliquez sur Synchroniser pour récupérer les derniers modèles.",
  "Details synced from MLflow for this model version.":
    "Détails synchronisés depuis MLflow pour cette version du modèle.",
  "Jira Cloud (Atlassian-hosted)": "Jira Cloud (hébergé par Atlassian)",
  "Jira Data Center / Server (self-hosted)": "Jira Data Center / Server (auto-hébergé)",
  "Jira key": "Clé Jira",
  "Jira object key": "Clé d'objet Jira",
  "Key attributes": "Attributs clés",
  "Last updated in Jira": "Dernière mise à jour dans Jira",
  "Last synced": "Dernière synchronisation",
  "Lifecycle progress": "Progression du cycle de vie",
  "Lifecycle stage": "Étape du cycle de vie",
  "Loading MLflow data...": "Chargement des données MLflow...",
  "Model not found": "Modèle introuvable",
  "Move item down": "Déplacer l'élément vers le bas",
  "Move item up": "Déplacer l'élément vers le haut",
  "Move phase down": "Déplacer la phase vers le bas",
  "Move phase up": "Déplacer la phase vers le haut",
  "No attributes available": "Aucun attribut disponible",
  "Ask an Admin to set up Azure AI Foundry.":
    "Demandez à un administrateur de configurer Azure AI Foundry.",
  "Ask an Admin to set up MLflow.": "Demandez à un administrateur de configurer MLflow.",
  "Configure the Azure AI Foundry extension to start syncing model deployments.":
    "Configurez l'extension Azure AI Foundry pour synchroniser les déploiements de modèles.",
  "Configure the MLflow extension to start syncing live data.":
    "Configurez l'extension MLflow pour synchroniser les données en direct.",
  "No MLflow models have been synced yet.": "Aucun modèle MLflow n'a encore été synchronisé.",
  "No deployments synced yet.": "Aucun déploiement synchronisé pour le moment.",
  "No deployments synced yet. Click Sync to pull model deployments from Azure AI Foundry.":
    "Aucun déploiement synchronisé pour le moment. Cliquez sur Synchroniser pour importer les déploiements de modèles depuis Azure AI Foundry.",
  "No frameworks assigned to this use case yet.":
    "Aucun référentiel n'est encore attribué à ce cas d'utilisation.",
  "No items configured for this phase": "Aucun élément configuré pour cette phase",
  "No lifecycle phases configured yet. Click the button below to add phases.":
    "Aucune phase de cycle de vie configurée pour le moment. Cliquez sur le bouton ci-dessous pour ajouter des phases.",
  "No lifecycle phases configured. Contact an administrator to set up the model lifecycle.":
    "Aucune phase de cycle de vie configurée. Contactez un administrateur pour configurer le cycle de vie du modèle.",
  "No lifecycle phases yet. An Admin can add them.":
    "Aucune phase de cycle de vie pour le moment. Un Admin peut en ajouter.",
  "No use case found": "Aucun cas d'utilisation trouvé",
  "Object type": "Type d'objet",
  "Object type (AI systems)": "Type d'objet (systèmes IA)",
  "Phase name": "Nom de la phase",
  "Publisher": "Éditeur",
  "RAI policy": "Politique RAI",
  "Rate limits": "Limites de débit",
  "Remove approver": "Retirer l'approbateur",
  "Remove item": "Retirer l'élément",
  "Reset": "Réinitialiser",
  "Row": "Ligne",
  "Run ID:": "ID d'exécution :",
  "Save phase name": "Enregistrer le nom de la phase",
  "Schema": "Schéma",
  "Select a phase from the sidebar": "Sélectionnez une phase dans la barre latérale",
  "Staging": "Préproduction",
  "Step 1: Connection settings": "Étape 1 : Paramètres de connexion",
  "Step 2: Select schema & object type": "Étape 2 : Sélectionner le schéma et le type d'objet",
  "Step 3: Import risks": "Étape 3 : Importer les risques",
  "Step 3: Sync settings": "Étape 3 : Paramètres de synchronisation",
  "Stepper": "Stepper",
  "Stepper view": "Vue stepper",
  "Succeeded": "Réussi",
  "Sync": "Synchroniser",
  "Sync status": "Statut de synchronisation",
  "Test connection": "Tester la connexion",
  "Testing...": "Test en cours...",
  "Text area": "Zone de texte",
  "This use case is imported from Jira and is read-only":
    "Ce cas d'utilisation est importé depuis Jira et est en lecture seule",
  "Total deployments": "Total des déploiements",
  "UC-ID": "UC-ID",
  "Upload your Excel file with risk data.":
    "Téléversez votre fichier Excel contenant les données de risque.",
  "Version:": "Version :",
  "View lifecycle": "Voir le cycle de vie",
  "Default retention policy": "Politique de rétention par défaut",
  "File retention": "Rétention des fichiers",
  "Audit records": "Enregistrements d'audit",
  "Audit ledger, event log, change history, AI Advisor actions, file access logs, MCP calls":
    "Registre d'audit, journal des événements, historique des modifications, actions de l'AI Advisor, journaux d'accès aux fichiers, appels MCP",
  "AI Gateway guardrail logs": "Journaux des garde-fous de l'AI Gateway",
  "AI Gateway spend logs": "Journaux de dépenses de l'AI Gateway",
  "Agent Control logs": "Journaux d'Agent Control",
  "Tool-call logs and decided approvals": "Journaux d'appels d'outils et approbations traitées",
  "Model risk metrics": "Indicateurs de risque de modèle",
  "Default for new files; each file can set its own":
    "Valeur par défaut pour les nouveaux fichiers ; chaque fichier peut définir la sienne",
  "Shadow AI events": "Événements Shadow AI",
  "Shadow AI daily rollups": "Agrégats quotidiens Shadow AI",
  "Shadow AI alert history": "Historique des alertes Shadow AI",
  "Copilot usage findings": "Constats sur l'utilisation de Copilot",
  "Flagged prompts, without their text; findings keep their numbers":
    "Prompts signalés, sans leur texte ; les constats conservent leurs chiffres",
  "Flagged prompts older than {period} will be deleted permanently at the next daily cleanup. Findings keep their numbers. Deleted records cannot be restored.":
    "Les prompts signalés de plus de {period} seront définitivement supprimés lors du prochain nettoyage quotidien. Les constats conservent leurs chiffres. Les enregistrements supprimés ne peuvent pas être restaurés.",
  "For prompts from before checking began, the period starts with their check.":
    "Pour les prompts antérieurs au début des vérifications, la période commence à leur vérification.",
  "Read-only": "Lecture seule",
  "Server logs": "Journaux du serveur",
  "Self-hosted application logs": "Journaux d'application auto-hébergée",
  "How long each kind of record is kept": "Durée de conservation de chaque type d'enregistrement",
  "{count} year": "{count} an",
  "{count} years": "{count} ans",
  "{count} month": "{count} mois",
  "{count} months": "{count} mois",
  "{count} day": "{count} jour",
  "{count} days": "{count} jours",
  "Indefinitely": "Indéfiniment",
  "Archived, not deleted": "Archivé, non supprimé",
  "Rotated daily": "Rotation quotidienne",
  "{date} · {count} removed": "{date} · {count} supprimés",
  "Purge refused: internal key not configured": "Purge refusée : clé interne non configurée",
  "Purge refused: internal key rejected": "Purge refusée : clé interne rejetée",
  "{date} · {count} removed (more pending)": "{date} · {count} supprimés (d'autres en attente)",
  "Records": "Enregistrements",
  "Kept for": "Conservé pendant",
  "Automatic deletion": "Suppression automatique",
  "Last cleanup": "Dernier nettoyage",
  "Unavailable": "Indisponible",
  "Set by deployment: {setting}": "Défini par le déploiement : {setting}",
  "Edit retention: {name}": "Modifier la conservation : {name}",
  "Records before {date} removed by retention policy":
    "Enregistrements antérieurs au {date} supprimés par la politique de conservation",
  "Audit records before {date} were removed by the retention policy.":
    "Les enregistrements d'audit antérieurs au {date} ont été supprimés par la politique de conservation.",
  "Keep for (days)": "Conserver pendant (jours)",
  "Keep for (months)": "Conserver pendant (mois)",
  "At least {min} months.": "Au moins {min} mois.",
  "{period} (deployment default)": "{period} (valeur par défaut du déploiement)",
  "From {min} to {max} days.": "De {min} à {max} jours.",
  "Leave empty or enter 0 to keep indefinitely. Maximum {max}.":
    "Laissez vide ou saisissez 0 pour conserver indéfiniment. Maximum {max}.",
  "Enter 0 to keep indefinitely. Minimum {min}, maximum {max}.":
    "Saisissez 0 pour conserver indéfiniment. Minimum {min}, maximum {max}.",
  "Retention settings could not be loaded.":
    "Les paramètres de conservation n'ont pas pu être chargés.",
  "Extension": "Extension",
  "Configure and enable this extension.": "Configurez et activez cette extension.",
  // Groups and custom roles (#5253)
  "Add a whole group to the use case in one step.":
    "Ajoutez un groupe entier au cas d'usage en une seule étape.",
  "Allow": "Autoriser",
  "Could not update the use case": "Impossible de mettre à jour le cas d'usage",
  "Create teams and grant them use-case access in one step. Members of a group attached to a use case can see and work on it.":
    "Créez des équipes et donnez-leur accès aux cas d'usage en une seule étape. Les membres d'un groupe associé à un cas d'usage peuvent le voir et y travailler.",
  "Custom role": "Rôle personnalisé",
  "Delete group": "Supprimer le groupe",
  "Delete this group?": "Supprimer ce groupe ?",
  "Edit group": "Modifier le groupe",
  "Edit what each custom role is allowed to do":
    "Modifiez ce que chaque rôle personnalisé est autorisé à faire",
  "Every group member can see and work on the use case.":
    "Chaque membre du groupe peut voir le cas d'usage et y travailler.",
  "Failed to load groups.": "Impossible de charger les groupes.",
  "The group was created, but its members were not saved. Select Save to try again.":
    "Le groupe a été créé, mais ses membres n’ont pas été enregistrés. Sélectionnez Enregistrer pour réessayer.",
  "Groups": "Groupes",
  "Bundle users into teams to give them use-case access together":
    "Regrouper des utilisateurs en équipes pour leur donner ensemble accès aux cas d'usage",
  "Loading groups": "Chargement des groupes",
  "Members": "Membres",
  "You don't have access to this section.": "Vous n'avez pas accès à cette section.",
  "No groups yet.": "Aucun groupe pour le moment.",
  "No members found": "Aucun membre trouvé",
  "No groups yet. Groups are managed in Settings → Groups.":
    "Aucun groupe pour le moment. Les groupes se gèrent dans Paramètres → Groupes.",
  "Groups bundle users so you can add a whole team to a use case in one step.":
    "Les groupes rassemblent des utilisateurs pour que vous puissiez ajouter toute une équipe à un cas d'usage en une seule étape.",
  "Loading members...": "Chargement des membres...",
  "New group": "Nouveau groupe",
  "No groups yet. Create one to grant a whole team access to a use case.":
    "Aucun groupe pour l'instant. Créez-en un pour donner à toute une équipe l'accès à un cas d'usage.",
  "Only Admins can manage roles.": "Seuls les administrateurs peuvent gérer les rôles.",
  "Roles and permissions": "Rôles et autorisations",
  "Save permissions": "Enregistrer les autorisations",
  "Select groups": "Sélectionner des groupes",
  "Select members": "Sélectionner des membres",
  "What is this group responsible for?": "De quoi ce groupe est-il responsable ?",
  "Create a role, choose what it can do, then assign it to people in the Team tab.":
    "Créez un rôle, choisissez ce qu'il permet de faire, puis attribuez-le à des personnes dans l'onglet Équipe.",
  "Delete role": "Supprimer le rôle",
  "Loading permissions": "Chargement des autorisations",
  "Loading roles": "Chargement des rôles",
  "New role": "Nouveau rôle",
  "No custom roles yet": "Aucun rôle personnalisé pour le moment",
  "What this role is for": "À quoi sert ce rôle",
  "Connect a Slack channel and choose which VerifyWise notifications it receives.":
    "Connectez un canal Slack et choisissez les notifications VerifyWise qu'il reçoit.",
  "Connection removed.": "Connexion supprimée.",
  "Edit routing": "Modifier le routage",
  "No Slack connections yet": "Aucune connexion Slack pour l'instant",
  "Notification routing": "Routage des notifications",
  "Notification routing saved.": "Routage des notifications enregistré.",
  "Posts only its owner's events until you save its routing.":
    "Publie uniquement les événements de son propriétaire jusqu'à ce que vous enregistriez son routage.",
  "Remove Slack connection?": "Supprimer la connexion Slack ?",
  "Select Add to Slack to connect a channel.":
    "Sélectionnez « Add to Slack » pour connecter un canal.",
  "Slack connected.": "Slack connecté.",
  "Slack did not connect. Select Add to Slack to try again.":
    "Slack n'a pas été connecté. Sélectionnez « Add to Slack » pour réessayer.",
  "Slack sign-in needs session storage, which this browser blocks.":
    "La connexion à Slack nécessite le stockage de session, que ce navigateur bloque.",
  "Slack was not connected: the request was cancelled.":
    "Slack n'a pas été connecté : la demande a été annulée.",
  "Team name": "Nom de l'équipe",
  "The Slack client ID is not configured.": "L'ID client Slack n'est pas configuré.",
  "This Slack sign-in could not be verified. Select Add to Slack to try again.":
    "Cette connexion à Slack n'a pas pu être vérifiée. Sélectionnez « Add to Slack » pour réessayer.",
  "Unlinked connections": "Connexions non liées",
  "Connecting Slack...": "Connexion de Slack...",
  "Loading Slack connections...": "Chargement des connexions Slack...",
  "Turn off": "Désactiver",
  "Turn on": "Activer",
  "Could not load the Slack connections.": "Impossible de charger les connexions Slack.",
  "Could not connect Slack. Select Add to Slack to try again.":
    "Impossible de connecter Slack. Sélectionnez « Add to Slack » pour réessayer.",
  "Connection turned off.": "Connexion désactivée.",
  "Connection turned on.": "Connexion activée.",
  "Could not update the connection.": "Impossible de mettre à jour la connexion.",
  "Could not save the notification routing.":
    "Impossible d'enregistrer le routage des notifications.",
  "Could not remove the connection.": "Impossible de supprimer la connexion.",
  "{channel} in {team} stops receiving VerifyWise notifications.":
    "{channel} dans {team} ne recevra plus de notifications VerifyWise.",
  "This removes {channel} in {team}. It sends nothing now.":
    "Cela supprime {channel} dans {team}. Elle n'envoie rien actuellement.",
  "Edit routing for {channel}": "Modifier le routage de {channel}",
  "Turn off {channel}": "Désactiver {channel}",
  "Turn on {channel}": "Activer {channel}",
  "Remove {channel}": "Supprimer {channel}",
  "Choose which notifications {channel} in {team} receives.":
    "Choisissez les notifications que reçoit {channel} dans {team}.",
  "Saving makes this connection post events for the whole organization, not only its owner's.":
    "Après l'enregistrement, cette connexion publie les événements de toute l'organisation, pas seulement ceux de son propriétaire.",
  "These connections were created before connections belonged to an organization. They send nothing. Remove them, then add Slack again if you still need it.":
    "Ces connexions ont été créées avant que les connexions n'appartiennent à une organisation. Elles n'envoient rien. Supprimez-les, puis ajoutez à nouveau Slack si vous en avez encore besoin.",
  "Membership and roles": "Adhésion et rôles",
  "Projects and organizations": "Projets et organisations",
  "Policy reminders and status": "Rappels et statut des politiques",
  "Evidence and task alerts": "Alertes de preuves et de tâches",
  "Control or policy changes": "Modifications de contrôles ou de politiques",
  // Extension settings: secrets, status and the disable confirmation.
  "Disabled": "Désactivé",
  "Disable this extension?": "Désactiver cette extension ?",
  "This applies to everyone in this organization.":
    "Cela s'applique à tous les membres de cette organisation.",
  "Stored. Leave blank to keep it.": "Enregistré. Laissez vide pour le conserver.",
  "Will be removed when you save.": "Sera supprimé lors de l'enregistrement.",
  "Password and token fields are stored encrypted.":
    "Les champs de mot de passe et de jeton sont stockés de manière chiffrée.",
  "Slack notifications stop for this organization. Connections and routing are kept.":
    "Les notifications Slack s'arrêtent pour cette organisation. Les connexions et le routage sont conservés.",
  "The MLflow tab and sync are hidden in Model inventory. Synced models and settings are kept.":
    "L'onglet MLflow et la synchronisation sont masqués dans l'inventaire des modèles. Les modèles synchronisés et les paramètres sont conservés.",
  "The Azure AI Foundry tab and sync are hidden in Model inventory, and agent discovery stops pulling Azure agents. Synced records and settings are kept.":
    "L'onglet Azure AI Foundry et la synchronisation sont masqués dans l'inventaire des modèles, et la découverte d'agents ne récupère plus les agents Azure. Les enregistrements synchronisés et les paramètres sont conservés.",
  "Model lifecycle pages are hidden. Phases, answers and approvals are kept.":
    "Les pages du cycle de vie des modèles sont masquées. Les phases, les réponses et les approbations sont conservées.",
  "Import from Excel is hidden in Risk management. Imported risks are kept.":
    "L'import depuis Excel est masqué dans la gestion des risques. Les risques importés sont conservés.",
  "Sync with Jira Assets stops. Imported use cases and settings are kept.":
    "La synchronisation avec Jira Assets s'arrête. Les cas d'usage importés et les paramètres sont conservés.",
  "Import and status sync with Jira stop, and Jira links are hidden on incidents. Imported incidents and settings are kept.":
    "L'import et la synchronisation des statuts avec Jira s'arrêtent, et les liens Jira sont masqués sur les incidents. Les incidents importés et les paramètres sont conservés.",
  "Bulk upload is hidden in Datasets. Uploaded datasets are kept.":
    "L'import en masse est masqué dans les jeux de données. Les jeux de données importés sont conservés.",
  "Import from Excel is hidden in Frameworks, and imported frameworks can no longer be added to use cases. Imported frameworks already added to a use case can still be assessed.":
    "L'import depuis Excel est masqué dans les référentiels, et les référentiels importés ne peuvent plus être ajoutés aux cas d'usage. Les référentiels importés déjà ajoutés à un cas d'usage peuvent toujours être évalués.",
  "Its features are hidden for this organization. Settings and data are kept.":
    "Ses fonctionnalités sont masquées pour cette organisation. Les paramètres et les données sont conservés.",
  // Extension catalog text from the database (names, descriptions, categories,
  // configuration fields; see Extensions/catalogCopy.ts) and the extension
  // pages' counts and causes, which sit in their own text nodes.
  "Risk import": "Import de risques",
  "Dataset bulk upload": "Téléversement en masse de jeux de données",
  "Jira incidents": "Incidents Jira",
  "Framework import": "Import de référentiels",
  "Send notifications about membership and role changes, use cases, policy reviews and deadlines to your Slack workspace.":
    "Envoyez des notifications sur les changements d'appartenance et de rôle, les cas d'usage, les revues de politiques et les échéances vers votre espace de travail Slack.",
  "Track and manage machine learning experiments, models, and deployments with comprehensive ML lifecycle management.":
    "Suivez et gérez les expériences, modèles et déploiements de machine learning grâce à une gestion complète du cycle de vie ML.",
  "Import and manage AI model deployments from Microsoft Azure AI Foundry.":
    "Importez et gérez les déploiements de modèles d'IA depuis Microsoft Azure AI Foundry.",
  "Track AI model lifecycle phases from registration through monitoring with configurable phases, approval workflows, and compliance documentation":
    "Suivez les phases du cycle de vie des modèles d'IA, de l'enregistrement à la surveillance, avec des phases configurables, des workflows d'approbation et une documentation de conformité",
  "Import risks from Excel files for bulk risk creation and management.":
    "Importez des risques depuis des fichiers Excel pour les créer et les gérer en masse.",
  "Import AI Systems from Jira Service Management Assets as use cases.":
    "Importez des systèmes d'IA depuis Jira Service Management Assets en tant que cas d'usage.",
  "Upload multiple CSV/XLSX datasets with metadata, PII detection, and batch processing":
    "Téléversez plusieurs jeux de données CSV/XLSX avec métadonnées, détection des PII et traitement par lots",
  "Import AI incidents logged in Jira and keep their status in sync.":
    "Importez les incidents d'IA consignés dans Jira et gardez leur statut synchronisé.",
  "Import your own framework (topics and subtopics) from an Excel file, then add it to use cases and assess it.":
    "Importez votre propre référentiel (thèmes et sous-thèmes) depuis un fichier Excel, puis ajoutez-le à des cas d'usage et évaluez-le.",
  "ML Ops": "ML Ops",
  "Data management": "Gestion des données",
  "Tracking server URL": "URL du serveur de suivi",
  "Authentication method": "Méthode d'authentification",
  "Request timeout (seconds)": "Délai d'expiration des requêtes (secondes)",
  "Project endpoint": "Point de terminaison du projet",
  "Subscription ID": "ID d'abonnement",
  "Resource group": "Groupe de ressources",
  "Basic (username / password)": "Basique (nom d'utilisateur / mot de passe)",
  "Token": "Jeton",
  "Base URL of your MLflow tracking server.": "URL de base de votre serveur de suivi MLflow.",
  "Required when authentication method is Basic.":
    "Obligatoire lorsque la méthode d'authentification est Basique.",
  "Required when authentication method is Basic. Stored encrypted.":
    "Obligatoire lorsque la méthode d'authentification est Basique. Stocké chiffré.",
  "Required when authentication method is Token. Stored encrypted.":
    "Obligatoire lorsque la méthode d'authentification est Jeton. Stocké chiffré.",
  "Optional — required only when using the Azure Resource Manager API.":
    "Facultatif : requis uniquement si vous utilisez l'API Azure Resource Manager.",
  "Configure to enable": "Configurer pour activer",
  "Configuration required": "Configuration requise",
  "Enable failed": "Échec de l'activation",
  "Disable failed": "Échec de la désactivation",
  "Test failed": "Échec du test",
  "Failed to load extension": "Impossible de charger l'extension",
  "Slack enabled.": "Slack activé.",
  "MLflow enabled.": "MLflow activé.",
  "Azure AI Foundry enabled.": "Azure AI Foundry activé.",
  "Model lifecycle enabled.": "Cycle de vie du modèle activé.",
  "Risk import enabled.": "Import de risques activé.",
  "Jira Assets enabled.": "Jira Assets activé.",
  "Dataset bulk upload enabled.": "Téléversement en masse de jeux de données activé.",
  "Jira incidents enabled.": "Incidents Jira activés.",
  "Framework import enabled.": "Import de référentiels activé.",
  "Slack disabled.": "Slack désactivé.",
  "MLflow disabled.": "MLflow désactivé.",
  "Azure AI Foundry disabled.": "Azure AI Foundry désactivé.",
  "Model lifecycle disabled.": "Cycle de vie du modèle désactivé.",
  "Risk import disabled.": "Import de risques désactivé.",
  "Jira Assets disabled.": "Jira Assets désactivé.",
  "Dataset bulk upload disabled.": "Téléversement en masse de jeux de données désactivé.",
  "Jira incidents disabled.": "Incidents Jira désactivés.",
  "Framework import disabled.": "Import de référentiels désactivé.",
  "Set the phases and items each model goes through. Changes save as you make them.":
    "Définissez les phases et les éléments que chaque modèle parcourt. Les modifications sont enregistrées au fur et à mesure.",
  "Sync failed. Showing cached data.":
    "Échec de la synchronisation. Affichage des données en cache.",
  "Failed to sync with MLflow server. Showing cached data.":
    "Échec de la synchronisation avec le serveur MLflow. Affichage des données en cache.",
  "Importing...": "Importation...",
  "Uploading files...": "Téléversement des fichiers...",
  "Upload complete": "Téléversement terminé",
  "unsupported type (only CSV, XLSX, XLS)": "type non pris en charge (CSV, XLSX, XLS uniquement)",
  "exceeds 30MB limit": "dépasse la limite de 30 Mo",
  "Maximum 20 files allowed. Extra files were not added.":
    "20 fichiers au maximum. Les fichiers en trop n'ont pas été ajoutés.",
  "Import completed": "Import terminé",
  "Nothing was imported": "Rien n'a été importé",
  "Fix the rows below in your file and upload it again.":
    "Corrigez les lignes ci-dessous dans votre fichier et téléversez-le à nouveau.",
  "Failed to import risks": "Échec de l'import des risques",
  "Check the risks list before you import this file again.":
    "Vérifiez la liste des risques avant d'importer ce fichier à nouveau.",
  "Import risks": "Importer les risques",
  "Review the preview above, then select Import risks to create them.":
    "Vérifiez l'aperçu ci-dessus, puis sélectionnez Importer les risques pour les créer.",
  "Upload an Excel file first to enable import.":
    "Téléversez d'abord un fichier Excel pour activer l'import.",
  "Select files": "Sélectionner des fichiers",
  "Review metadata": "Vérifier les métadonnées",
  "Unable to reach the MLflow backend.": "Impossible de joindre le backend MLflow.",
  "MLflow server is not reachable.": "Le serveur MLflow est injoignable.",
  "Unable to reach the Azure AI Foundry backend.":
    "Impossible de joindre le backend Azure AI Foundry.",
  "Sync completed: {counts}": "Synchronisation terminée : {counts}",
  "Sync completed: no changes": "Synchronisation terminée : aucun changement",
  "{count} use case created": "{count} cas d'usage créé",
  "{count} use cases created": "{count} cas d'usage créés",
  "{count} use case updated": "{count} cas d'usage mis à jour",
  "{count} use cases updated": "{count} cas d'usage mis à jour",
  "{count} use case imported": "{count} cas d'usage importé",
  "{count} use cases imported": "{count} cas d'usage importés",
  "{count} incident imported": "{count} incident importé",
  "{count} incidents imported": "{count} incidents importés",
  "{count} status from Jira": "{count} statut depuis Jira",
  "{count} statuses from Jira": "{count} statuts depuis Jira",
  "{count} status to Jira": "{count} statut vers Jira",
  "{count} statuses to Jira": "{count} statuts vers Jira",
  "{count} conflict": "{count} conflit",
  "{count} conflicts": "{count} conflits",
  "{count} error": "{count} erreur",
  "{count} errors": "{count} erreurs",
  "{count} issue deleted in Jira": "{count} ticket supprimé dans Jira",
  "{count} issues deleted in Jira": "{count} tickets supprimés dans Jira",
  "Kept {kept}; {overwritten} was overwritten": "{kept} conservé ; {overwritten} a été remplacé",
  "{percent}% complete ({filled}/{total} items)": "{percent} % terminé ({filled}/{total} éléments)",
  "{percent}% complete": "{percent} % terminé",
  "{phase}: {filled}/{total} items": "{phase} : {filled}/{total} éléments",
  "Configured phases ({count} active)": "Phases configurées (actives : {count})",
  "{count} item": "{count} élément",
  "{count} items": "{count} éléments",
  "{framework} completion status": "État d'avancement de {framework}",
  "Synced": "Synchronisé",
  "Last sync: {date}": "Dernière synchronisation : {date}",
  "Select all ({count} available)": "Tout sélectionner (disponibles : {count})",
  "Import selected ({count})": "Importer la sélection ({count})",
  "Jira attributes ({count})": "Attributs Jira ({count})",
  "Jira attributes ({count}, {filled} with a value)":
    "Attributs Jira ({count}, {filled} avec une valeur)",
  "Maximum {max} files allowed. Extra files were not added.":
    "{max} fichiers au maximum. Les fichiers supplémentaires n'ont pas été ajoutés.",
  "{count} row": "{count} ligne",
  "{count} rows": "{count} lignes",
  "{count} column": "{count} colonne",
  "{count} columns": "{count} colonnes",
  "{count} file uploaded": "{count} fichier téléversé",
  "{count} files uploaded": "{count} fichiers téléversés",
  "{count} file failed to upload": "{count} fichier non téléversé",
  "{count} files failed to upload": "{count} fichiers non téléversés",
  "{name} enabled.": "{name} activé.",
  "{name} disabled.": "{name} désactivé.",
  "Failed to download template": "Échec du téléchargement du modèle",
  "Error parsing Excel file": "Erreur lors de la lecture du fichier Excel",
  "{count} risk imported": "{count} risque importé",
  "{count} risks imported": "{count} risques importés",
  "Showing the first 10 of {count} errors": "Affichage des 10 premières erreurs sur {count}",
  "Preview ({count} risk found)": "Aperçu ({count} risque trouvé)",
  "Preview ({count} risks found)": "Aperçu ({count} risques trouvés)",
  "Showing the first 5 of {count} risks": "Affichage des 5 premiers risques sur {count}",
  "Excel file is empty or invalid": "Le fichier Excel est vide ou non valide",
  "No data to import. Please upload a valid Excel file.":
    "Aucune donnée à importer. Téléversez un fichier Excel valide.",
  "Please upload an Excel file (.xlsx)": "Téléversez un fichier Excel (.xlsx)",
  "Search API key": "Clé d'API de recherche",
  "Vendor research searches the news with Brave when the research key is not an Anthropic key. Without a Brave key, news comes from the GDELT Project, which sometimes refuses requests.":
    "La recherche sur les fournisseurs cherche dans les actualités avec Brave lorsque la clé de recherche n'est pas une clé Anthropic. Sans clé Brave, les actualités proviennent du GDELT Project, qui refuse parfois les requêtes.",
  "Brave Search · ending in {last4}": "Brave Search · se terminant par {last4}",
  "Brave Search": "Brave Search",
  "Not set": "Non défini",
  "Replace key": "Remplacer la clé",
  "Add key": "Ajouter une clé",
  "Brave search key": "Clé de recherche Brave",
  "Vendor research searches the news with this key.":
    "La recherche sur les fournisseurs cherche dans les actualités avec cette clé.",
  "Get a key at brave.com/search/api": "Obtenez une clé sur brave.com/search/api",
  "Brave charges about $5 per 1,000 searches after $5 of free credit a month. A research run makes about 20 to 30.":
    "Brave facture environ 5 $ les 1 000 recherches après 5 $ de crédit gratuit par mois. Une recherche en effectue environ 20 à 30.",
  "Brave rejected this key. Check that you copied all of it.":
    "Brave a refusé cette clé. Vérifiez que vous l'avez copiée en entier.",
  "Could not reach Brave to check this key.":
    "Impossible de joindre Brave pour vérifier cette clé.",
  "Could not save the key. Try again.": "Impossible d'enregistrer la clé. Réessayez.",
  "Save anyway": "Enregistrer quand même",
  "Brave search key saved.": "Clé de recherche Brave enregistrée.",
  "Brave search key removed.": "Clé de recherche Brave supprimée.",
  "Remove the Brave search key?": "Supprimer la clé de recherche Brave ?",
  "Vendor research will search the news with the GDELT Project instead.":
    "La recherche sur les fournisseurs cherchera alors dans les actualités avec le GDELT Project.",
  "Could not load the search key.": "Impossible de charger la clé de recherche.",
  "Loading the search key": "Chargement de la clé de recherche",
  "Workspace ID": "ID de l'espace de travail",
  "Only for keys that are not tied to a workspace.":
    "Uniquement pour les clés qui ne sont liées à aucun espace de travail.",
  "Workspace ID cannot contain spaces.":
    "L'ID de l'espace de travail ne peut pas contenir d'espaces.",
  "Checking key…": "Vérification de la clé…",
  "Could not reach Anthropic to check this key.":
    "Impossible de joindre Anthropic pour vérifier cette clé.",
  "Could not reach OpenAI to check this key.":
    "Impossible de joindre OpenAI pour vérifier cette clé.",
  "Could not reach OpenRouter to check this key.":
    "Impossible de joindre OpenRouter pour vérifier cette clé.",
  "Could not reach the endpoint to check this key.":
    "Impossible de joindre le point de terminaison pour vérifier cette clé.",
  "Could not reach Gemini to check this key.":
    "Impossible de joindre Gemini pour vérifier cette clé.",
  "Could not reach Mistral to check this key.":
    "Impossible de joindre Mistral pour vérifier cette clé.",
  "Could not reach xAI to check this key.": "Impossible de joindre xAI pour vérifier cette clé.",
  "Could not reach Cohere to check this key.":
    "Impossible de joindre Cohere pour vérifier cette clé.",
  "Could not reach Groq to check this key.": "Impossible de joindre Groq pour vérifier cette clé.",
  "Could not reach DeepSeek to check this key.":
    "Impossible de joindre DeepSeek pour vérifier cette clé.",
  "Could not reach Together to check this key.":
    "Impossible de joindre Together pour vérifier cette clé.",
  "Could not reach Fireworks to check this key.":
    "Impossible de joindre Fireworks pour vérifier cette clé.",
  "Paste your Gemini API key": "Collez votre clé API Gemini",
  "Paste your Mistral API key": "Collez votre clé API Mistral",
  "Paste your xAI API key": "Collez votre clé API xAI",
  "Paste your Cohere API key": "Collez votre clé API Cohere",
  "Paste your Groq API key": "Collez votre clé API Groq",
  "Paste your DeepSeek API key": "Collez votre clé API DeepSeek",
  "Paste your Together API key": "Collez votre clé API Together",
  "Paste your Fireworks API key": "Collez votre clé API Fireworks",
  // LLM key form: model and provider names stay as they are.
  "Command A": "Command A",
  "Command A Reasoning": "Command A Reasoning",
  "DeepSeek Flash": "DeepSeek Flash",
  "DeepSeek V4 Pro": "DeepSeek V4 Pro",
  "DeepSeek V4.1 Flash": "DeepSeek V4.1 Flash",
  "GLM 5.3 Flash": "GLM 5.3 Flash",
  "GPT-OSS 20B": "GPT-OSS 20B",
  "Kimi K3": "Kimi K3",
  "Kimi K3.1 Pro": "Kimi K3.1 Pro",
  "Qwen3.6 Plus": "Qwen3.6 Plus",
  "Command R": "Command R",
  "Command R+": "Command R+",
  "Command R7B": "Command R7B",
  "Fireworks": "Fireworks",
  "GPT-OSS 120B": "GPT-OSS 120B",
  "Together": "Together",
  "Mistral Large (latest)": "Mistral Large (dernière version)",
  "You changed the provider or endpoint, so enter the API key again.":
    "Vous avez changé de fournisseur ou de point de terminaison : saisissez à nouveau la clé API.",
  "Suggest evidence when a framework is added": "Suggérer des preuves lors de l'ajout d'un cadre",
  "Checks the use case's analyzed files against the new framework's requirements, using your organization's LLM key. When off, nothing runs until someone clicks Analyze and match.":
    "Compare les fichiers analysés du cas d'usage aux exigences du nouveau cadre, avec la clé LLM de votre organisation. Si l'option est désactivée, rien ne s'exécute tant que personne ne clique sur Analyser et associer.",
  // Use case templates (Settings → Use case templates).
  "Potential impact can't be longer than 255 characters.":
    "L'impact potentiel ne peut pas dépasser 255 caractères.",
  "Use case templates": "Modèles de cas d'usage",
  "Starting points for new use cases, with frameworks and risks":
    "Points de départ pour de nouveaux cas d'usage, avec référentiels et risques",
  "Your organization's starting points for new use cases. Changes reach existing use cases only when you add missing items to them.":
    "Les points de départ de votre organisation pour les nouveaux cas d'usage. Les modifications n'atteignent les cas d'usage existants que lorsque vous leur ajoutez les éléments manquants.",
  "Templates prefill a new use case with your frameworks and risks.":
    "Les modèles préremplissent un nouveau cas d'usage avec vos référentiels et vos risques.",
  "The templates could not be loaded.": "Les modèles n'ont pas pu être chargés.",
  "Search templates": "Rechercher des modèles",
  "No templates match your search.": "Aucun modèle ne correspond à votre recherche.",
  "Used by": "Utilisé par",
  "{n} use case": "{n} cas d'usage",
  "{n} use cases": "{n} cas d'usage",
  "Review missing items": "Examiner les éléments manquants",
  "Review missing items: {name}": "Examiner les éléments manquants : {name}",
  "Edit template": "Modifier le modèle",
  "Edit template: {name}": "Modifier le modèle : {name}",
  "Delete template": "Supprimer le modèle",
  "Delete template: {name}": "Supprimer le modèle : {name}",
  "No use case uses this template.": "Aucun cas d'usage n'utilise ce modèle.",
  "{n} use case uses this template. It keeps its frameworks and risks and loses only the link.":
    "{n} cas d'usage utilise ce modèle. Il conserve ses référentiels et ses risques et ne perd que le lien.",
  "{n} use cases use this template. They keep their frameworks and risks and lose only the link.":
    "{n} cas d'usage utilisent ce modèle. Ils conservent leurs référentiels et leurs risques et ne perdent que le lien.",
  "A new use case made from this template starts with these values.":
    "Un nouveau cas d'usage créé à partir de ce modèle démarre avec ces valeurs.",
  "Enter a template name": "Saisissez un nom de modèle",
  "Use at most {max} characters": "Utilisez au plus {max} caractères",
  "Enter a risk name": "Saisissez un nom de risque",
  "The template could not be saved.": "Le modèle n'a pas pu être enregistré.",
  "Select frameworks": "Sélectionner des référentiels",
  "No risks yet. Each risk is added to the risk register of a new use case.":
    "Aucun risque pour l'instant. Chaque risque est ajouté au registre des risques d'un nouveau cas d'usage.",
  "risk {n}": "risque {n}",
  "Hide details of {name}": "Masquer les détails de {name}",
  "Show details of {name}": "Afficher les détails de {name}",
  "Move {name} up": "Déplacer {name} vers le haut",
  "Move {name} down": "Déplacer {name} vers le bas",
  "Remove {name}": "Retirer {name}",
  "Select categories": "Sélectionner des catégories",
  "Add risk": "Ajouter un risque",
  "A template holds at most {max} risks.": "Un modèle contient au plus {max} risques.",
  "Potential impact": "Impact potentiel",
  "Rare": "Rare",
  "Unlikely": "Peu probable",
  "Possible": "Possible",
  "Likely": "Probable",
  "Almost Certain": "Presque certain",
  "Missing items: {name}": "Éléments manquants : {name}",
  "Use cases made from this template that lack some of its frameworks or risks. Ticked items are added.":
    "Cas d'usage créés à partir de ce modèle auxquels il manque certains de ses référentiels ou risques. Les éléments cochés sont ajoutés.",
  "Framework {id}": "Référentiel {id}",
  "Risk {id}": "Risque {id}",
  "Use case {id}": "Cas d'usage {id}",
  "The items could not be added.": "Les éléments n'ont pas pu être ajoutés.",
  "The missing items could not be loaded.": "Les éléments manquants n'ont pas pu être chargés.",
  "Every use case from this template has all its items.":
    "Chaque cas d'usage issu de ce modèle possède tous ses éléments.",
  "{n} use case is missing items": "{n} cas d'usage a des éléments manquants",
  "{n} use cases are missing items": "{n} cas d'usage ont des éléments manquants",
  "Add selected": "Ajouter la sélection",
  "{n} use case updated": "{n} cas d'usage mis à jour",
  "{n} use cases updated": "{n} cas d'usage mis à jour",
  "Approval pending: frameworks not added": "Approbation en attente : référentiels non ajoutés",
  "Approval rejected": "Approbation refusée",
  "Approval withdrawn": "Approbation retirée",
  "Retired": "Retiré",
  "No longer uses this template": "N'utilise plus ce modèle",
  "Could not be updated": "N'a pas pu être mis à jour",
  "{reason}: frameworks not added": "{reason} : référentiels non ajoutés",
  "Frameworks not added: {names}": "Référentiels non ajoutés : {names}",
  "Some frameworks not added: {names}": "Certains référentiels non ajoutés : {names}",
  "Unknown user": "Utilisateur inconnu",
  "Need help finding these values? Visit Azure Portal → Microsoft Entra ID → App registrations → [Your App]. Under Authentication → Redirect URIs, register exactly this URL: {url}":
    "Besoin d'aide pour trouver ces valeurs ? Ouvrez Azure Portal → Microsoft Entra ID → App registrations → [Votre application]. Sous Authentication → Redirect URIs, enregistrez exactement cette URL : {url}",
  "Found in Azure Portal > App registrations > [Your App] > Application (client) ID":
    "Disponible dans le portail Azure > App registrations > [Votre application] > Application (client) ID",
  "Enable SSO authentication for this organization. Configuration must be saved before enabling.":
    "Activez l'authentification SSO pour cette organisation. La configuration doit être enregistrée avant l'activation.",
  "Enable SSO": "Activer le SSO",
  "Disable SSO": "Désactiver le SSO",
  // Copilot usage extension
  "Copilot usage": "Utilisation de Copilot",
  "Reads the prompts of the teams you choose on a schedule and checks them against your sensitive uses. Prompt text is never stored.":
    "Lit à intervalles réguliers les prompts des équipes que vous choisissez et les compare à vos usages sensibles. Le texte des prompts n'est jamais conservé.",
  "Copilot usage enabled.": "Utilisation de Copilot activée.",
  "Copilot usage disabled.": "Utilisation de Copilot désactivée.",
  "The Microsoft 365 connection did not finish. Try again.":
    "La connexion à Microsoft 365 n'a pas abouti. Réessayez.",
  "Microsoft sign-in was cancelled.": "La connexion Microsoft a été annulée.",
  "Microsoft sign-in did not finish. Try again.":
    "La connexion Microsoft n'a pas abouti. Réessayez.",
  "The permission was declined. Your existing connection was kept.":
    "L'autorisation a été refusée. Votre connexion existante a été conservée.",
  "The page was not opened because its address is not a Microsoft sign-in address.":
    "La page n'a pas été ouverte, car son adresse n'est pas une adresse de connexion Microsoft.",
  "Connecting to Microsoft 365...": "Connexion à Microsoft 365...",
  "Microsoft 365 is connected.": "Microsoft 365 est connecté.",
  "The permission is not active in Microsoft 365 yet. Wait a few minutes, then check again.":
    "L'autorisation n'est pas encore active dans Microsoft 365. Attendez quelques minutes, puis vérifiez à nouveau.",
  "The connection has not been checked yet.": "La connexion n'a pas encore été vérifiée.",
  "Microsoft 365 no longer allows VerifyWise to read the teams. Restore the permission there and check again, or connect again.":
    "Microsoft 365 n'autorise plus VerifyWise à lire les équipes. Rétablissez-y l'autorisation et vérifiez à nouveau, ou reconnectez-vous.",
  "The connection needs attention. Check it again, or connect again.":
    "La connexion nécessite votre attention. Vérifiez-la à nouveau ou reconnectez-vous.",
  "Microsoft 365 is not connected: the permission was declined.":
    "Microsoft 365 n'est pas connecté : l'autorisation a été refusée.",
  "Microsoft 365 is not connected.": "Microsoft 365 n'est pas connecté.",
  "The connection status is not known. Reload the page.":
    "L'état de la connexion est inconnu. Rechargez la page.",
  "Could not start the Microsoft sign-in. Try again.":
    "Impossible de démarrer la connexion Microsoft. Réessayez.",
  "Checked. Nothing has changed.": "Vérifié. Rien n'a changé.",
  "Could not check the connection. Try again.": "Impossible de vérifier la connexion. Réessayez.",
  "Could not disconnect Microsoft 365. Try again.":
    "Impossible de déconnecter Microsoft 365. Réessayez.",
  "Microsoft app registration": "Enregistrement d'application Microsoft",
  "This deployment has no Microsoft app of its own. Register an app in Microsoft Entra for your organization and add it here.":
    "Ce déploiement n'a pas d'application Microsoft propre. Enregistrez une application dans Microsoft Entra pour votre organisation et ajoutez-la ici.",
  "Application (client) ID": "ID de l'application (client)",
  "Certificate (PEM)": "Certificat (PEM)",
  "Private key (PEM)": "Clé privée (PEM)",
  "Redirect URI to add to the app:": "URI de redirection à ajouter à l'application :",
  "Certificate thumbprint": "Empreinte du certificat",
  "Certificate expires": "Le certificat expire le",
  "Save app registration": "Enregistrer l'enregistrement d'application",
  "Remove app registration": "Retirer l'enregistrement d'application",
  "Remove the app registration? Copilot usage can't connect until you add one again.":
    "Retirer l'enregistrement d'application ? L'utilisation de Copilot ne pourra pas se connecter tant que vous n'en aurez pas ajouté un nouveau.",
  "While Microsoft 365 is connected you can replace the certificate and key. Disconnect first to change the client ID or remove the app registration.":
    "Tant que Microsoft 365 est connecté, vous pouvez remplacer le certificat et la clé. Déconnectez-le d'abord pour modifier l'ID client ou supprimer l'enregistrement d'application.",
  "Disconnect Microsoft 365 before you change the app registration.":
    "Déconnectez Microsoft 365 avant de modifier l'enregistrement d'application.",
  "Add an app registration first": "Ajoutez d'abord un enregistrement d'application",
  "Could not save the app registration. Try again.":
    "Impossible d'enregistrer l'enregistrement d'application. Réessayez.",
  "Could not remove the app registration. Try again.":
    "Impossible de retirer l'enregistrement d'application. Réessayez.",
  "Copy is not available here. Select the address and copy it yourself.":
    "La copie n'est pas disponible ici. Sélectionnez l'adresse et copiez-la vous-même.",
  "Tenant ID": "ID du locataire",
  "Connected by": "Connecté par",
  "Connected on": "Connecté le",
  "Microsoft's permission covers every user in your tenant. VerifyWise will read prompts only from the teams you choose below.":
    "L'autorisation de Microsoft couvre tous les utilisateurs de votre locataire. VerifyWise ne lira que les prompts des équipes que vous choisissez ci-dessous.",
  "We have told our employees that their Copilot prompts will be checked.":
    "Nous avons informé nos employés que leurs prompts Copilot seront vérifiés.",
  "Confirmed on {date}.": "Confirmé le {date}.",
  "Check again": "Vérifier à nouveau",
  "Connect again": "Se reconnecter",
  "Connect Microsoft 365": "Connecter Microsoft 365",
  "Disconnect": "Déconnecter",
  "Disconnecting here does not remove the permission you gave in Microsoft 365.":
    "La déconnexion ici ne supprime pas l'autorisation accordée dans Microsoft 365.",
  "How to remove the permission in Microsoft 365":
    "Comment supprimer l'autorisation dans Microsoft 365",
  "Disconnect Microsoft 365?": "Déconnecter Microsoft 365 ?",
  "This removes the connection, the teams and the records of checked and flagged prompts. Settings stay. If checks already ran and you connect again, prompts from before that are not checked.":
    "Cela supprime la connexion, les équipes et les enregistrements des prompts vérifiés et signalés. Les paramètres sont conservés. Si des vérifications ont déjà eu lieu et que vous vous reconnectez, les prompts antérieurs à cette reconnexion ne sont pas vérifiés.",
  "Could not load the Copilot usage settings.":
    "Impossible de charger les paramètres de l'utilisation de Copilot.",
  "When a check opens findings, these people are told in VerifyWise and by email. The message names the sensitive use and the team, never an employee or what was typed.":
    "Lorsqu'une vérification ouvre des constats, ces personnes sont prévenues dans VerifyWise et par e-mail. Le message indique l'usage sensible et l'équipe, jamais un employé ni le texte saisi.",
  "Who is notified": "Qui est notifié",
  "All Admins": "Tous les administrateurs",
  "Only the Admins you choose": "Seulement les administrateurs que vous choisissez",
  "Nobody is chosen.": "Personne n'est sélectionné.",
  "Add an Admin": "Ajouter un administrateur",
  "Choose an Admin": "Choisir un administrateur",
  "Also notify the owner of the sensitive use": "Notifier aussi le responsable de l'usage sensible",
  "Notifications saved.": "Notifications enregistrées.",
  "Could not save the notifications. Try again.":
    "Impossible d'enregistrer les notifications. Réessayez.",
  "Save notifications": "Enregistrer les notifications",
  "AI app": "Application IA",
  "LLM key": "Clé LLM",
  "Not selected": "Non sélectionné",
  "Enter a whole number from 100 to 50,000": "Saisissez un nombre entier de 100 à 50 000",
  "Enter a whole number from 30 to 365": "Saisissez un nombre entier de 30 à 365",
  "Could not save the settings. Try again.": "Impossible d'enregistrer les paramètres. Réessayez.",
  "Could not load the AI apps. Reload the page.":
    "Impossible de charger les applications IA. Rechargez la page.",
  "Could not load the LLM keys. Reload the page.":
    "Impossible de charger les clés LLM. Rechargez la page.",
  "Prompt text will be sent to {provider}.": "Le texte des prompts sera envoyé à {provider}.",
  "Prompt text will be sent to the provider of this key.":
    "Le texte des prompts sera envoyé au fournisseur de cette clé.",
  "Daily limit (prompts)": "Limite quotidienne (prompts)",
  "Retention (days)": "Conservation (jours)",
  "Show employee names": "Afficher les noms des employés",
  "Also check earlier prompts": "Vérifier aussi les prompts antérieurs",
  "Starts 24 hours after a person's first check. Earlier prompts use at most half of the daily limit, less what new prompts used that day. If new prompts use half every day, raise the limit.":
    "Commence 24 heures après la première vérification d'une personne. Les prompts antérieurs utilisent au plus la moitié de la limite quotidienne, moins ce que les nouveaux prompts ont utilisé ce jour-là. Si les nouveaux prompts en utilisent la moitié chaque jour, augmentez la limite.",
  "Earlier prompts count toward the daily limit. Once it is reached, new prompts wait until the next day, so a busy day can need a higher limit.":
    "Les prompts antérieurs comptent dans la limite quotidienne. Une fois celle-ci atteinte, les nouveaux prompts attendent le lendemain. Une journée chargée peut donc nécessiter une limite plus élevée.",
  "People who left a team and came back can be left out. For people added after Copilot usage was turned on or connected again, prompts from before that are left out.":
    "Les personnes qui ont quitté une équipe puis sont revenues peuvent être exclues. Pour les personnes ajoutées après une réactivation ou une reconnexion de l'utilisation de Copilot, les prompts antérieurs à ce moment sont exclus.",
  "Prompts sent before checking began for a person are not checked.":
    "Les prompts envoyés avant le début des vérifications pour une personne ne sont pas vérifiés.",
  "Check earlier prompts?": "Vérifier les prompts antérieurs ?",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to {provider}. This also goes for people who join these teams later.":
    "Les prompts que les personnes de vos équipes choisies ont envoyés dans les {days} jours précédant le début des vérifications seront envoyés à {provider}. Cela vaut aussi pour les personnes qui rejoindront ces équipes plus tard.",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to the provider of your LLM key. This also goes for people who join these teams later.":
    "Les prompts que les personnes de vos équipes choisies ont envoyés dans les {days} jours précédant le début des vérifications seront envoyés au fournisseur de votre clé LLM. Cela vaut aussi pour les personnes qui rejoindront ces équipes plus tard.",
  "Continue only if you have told your employees that earlier prompts are checked too.":
    "Continuez uniquement si vous avez informé vos employés que les prompts antérieurs sont aussi vérifiés.",
  "We told them, check earlier prompts": "Ils sont informés, vérifier les prompts antérieurs",
  "Findings show who was involved. Check whether you need to agree this with a works council first.":
    "Les constats indiquent qui était impliqué. Vérifiez si vous devez d'abord obtenir l'accord d'un comité d'entreprise.",
  "Save settings": "Enregistrer les paramètres",
  "Enter the group's object id, a UUID from Microsoft Entra":
    "Saisissez l'identifiant d'objet du groupe, un UUID issu de Microsoft Entra",
  "Each group can be added only once": "Chaque groupe ne peut être ajouté qu'une seule fois",
  "Give each team a name of 1 to 120 characters":
    "Donnez à chaque équipe un nom de 1 à 120 caractères",
  "{name} added.": "{name} : ajout effectué.",
  "{name} removed.": "{name} : suppression effectuée.",
  "{name} is now team {position} of {total}.":
    "{name} est maintenant l'équipe {position} sur {total}.",
  "Could not check this team. Try again.": "Impossible de vérifier cette équipe. Réessayez.",
  "Teams saved.": "Équipes enregistrées.",
  "Period": "Période",
  "Last 24 hours": "Dernières 24 heures",
  "All time": "Depuis le début",
  "Prompts by app": "Prompts par application",
  "Prompts by team": "Prompts par équipe",
  "No prompts in this period": "Aucun prompt sur cette période",
  "Read from Microsoft on {date}.": "Lu depuis Microsoft le {date}.",
  "People left out, because a report reads up to 50 people: {count}.":
    "Personnes laissées de côté, car un rapport lit jusqu'à 50 personnes : {count}.",
  "Employee": "Employé",
  "App": "Application",
  "Search prompts or people": "Rechercher des prompts ou des personnes",
  "Search prompts": "Rechercher des prompts",
  "All apps": "Toutes les applications",
  "All teams": "Toutes les équipes",
  "No prompts match these filters": "Aucun prompt ne correspond à ces filtres",
  "Refresh": "Actualiser",
  "Open Microsoft 365 Copilot": "Ouvrir Microsoft 365 Copilot",
  "See how the teams you chose use Microsoft 365 Copilot.":
    "Voyez comment les équipes choisies utilisent Microsoft 365 Copilot.",
  "Copilot settings": "Paramètres de Copilot",
  "Microsoft 365 is not connected. Connect it in Copilot settings.":
    "Microsoft 365 n'est pas connecté. Connectez-le dans les paramètres de Copilot.",
  "No teams yet. Add one in Copilot settings.":
    "Aucune équipe pour l'instant. Ajoutez-en une dans les paramètres de Copilot.",
  "Reads the last 24 hours from Microsoft.": "Lit les dernières 24 heures depuis Microsoft.",
  "Reads the last 7 days from Microsoft.": "Lit les 7 derniers jours depuis Microsoft.",
  "Reads the last 30 days from Microsoft.": "Lit les 30 derniers jours depuis Microsoft.",
  "Reads all time, as far back as Microsoft still keeps prompts.":
    "Lit depuis le début, aussi loin que Microsoft conserve encore les prompts.",
  "Add and save a team first": "Ajoutez et enregistrez d'abord une équipe",
  "Could not read the prompts. Try again.": "Impossible de lire les prompts. Réessayez.",
  "Copilot Chat": "Chat Copilot",
  "Team not shown": "Équipe non affichée",
  "This list holds only the newest prompts of this period: {count} of {total}.":
    "Cette liste ne contient que les prompts les plus récents de cette période : {count} sur {total}.",
  "(no text)": "(aucun texte)",
  "Could not save the teams. Try again.": "Impossible d'enregistrer les équipes. Réessayez.",
  "Teams": "Équipes",
  "Connect Microsoft 365 to choose the teams.": "Connectez Microsoft 365 pour choisir les équipes.",
  "A person in several groups counts in the first one on this list.":
    "Une personne présente dans plusieurs groupes compte dans le premier de cette liste.",
  "You can change the teams once Microsoft 365 is connected again.":
    "Vous pourrez modifier les équipes une fois Microsoft 365 reconnecté.",
  "No teams yet. Nobody is covered.": "Aucune équipe pour le moment. Personne n'est couvert.",
  "{count} member": "{count} membre",
  "{count} members": "{count} membres",
  "Check members": "Vérifier les membres",
  "Check members of {name}": "Vérifier les membres de {name}",
  "Checking the members of {name}...": "Vérification des membres de {name}...",
  "You can cover up to 20 teams.": "Vous pouvez couvrir jusqu'à 20 équipes.",
  "Group object ID": "ID d'objet du groupe",
  "Add team": "Ajouter une équipe",
  "Save teams": "Enregistrer les équipes",
  "This report saves nothing in VerifyWise, and each view is recorded in the audit log. Prompts can contain personal information.":
    "Ce rapport n'enregistre rien dans VerifyWise, et chaque consultation est consignée dans le journal d'audit. Les prompts peuvent contenir des données personnelles.",
  "Automatic checks": "Vérification automatique",
  "A sync reads the new prompts of your teams, and earlier ones if the settings include them. It sends them to the provider of your LLM key to check them, up to the daily limit.":
    "Une synchronisation lit les nouveaux prompts de vos équipes, ainsi que les prompts antérieurs si les paramètres les incluent. Elle les envoie au fournisseur de votre clé LLM pour les vérifier, dans la limite quotidienne.",
  "Shorten the retention?": "Raccourcir la conservation ?",
  "You can change the period while the Copilot usage extension is on.":
    "Vous pouvez modifier la durée tant que l'extension Utilisation de Copilot est activée.",
  "Last sync:": "Dernière synchronisation :",
  "The time limit was reached. The next sync goes on from there.":
    "La limite de temps a été atteinte. La prochaine synchronisation reprendra à cet endroit.",
  "The daily limit was reached. The remaining prompts wait for the next day.":
    "La limite quotidienne a été atteinte. Les prompts restants attendent le lendemain.",
  "Copilot usage was turned off during the sync.":
    "L'extension Utilisation de Copilot a été désactivée pendant la synchronisation.",
  "Microsoft 365 no longer has the group of at least one team.":
    "Microsoft 365 n'a plus le groupe d'au moins une équipe.",
  "Microsoft 365 no longer gives VerifyWise the permissions it needs. Connect again to restore them.":
    "Microsoft 365 n'accorde plus à VerifyWise les autorisations nécessaires. Reconnectez-vous pour les rétablir.",
  "Microsoft is temporarily unavailable. The next sync tries again.":
    "Microsoft est temporairement indisponible. La prochaine synchronisation réessaiera.",
  "Microsoft did not complete the request.": "Microsoft n'a pas traité la demande.",
  "The language model did not answer. Check the LLM key in the settings.":
    "Le modèle de langage n'a pas répondu. Vérifiez la clé LLM dans les paramètres.",
  "Copilot usage is not set up completely. Check its settings.":
    "L'extension Utilisation de Copilot n'est pas entièrement configurée. Vérifiez ses paramètres.",
  "The sync stopped because of an unexpected error.":
    "La synchronisation s'est arrêtée à cause d'une erreur inattendue.",
  "Another sync was running, so this one did not start.":
    "Une autre synchronisation était en cours, celle-ci n'a donc pas démarré.",
  "The sync reported a problem.": "La synchronisation a signalé un problème.",
  "Microsoft 365 is not connected": "Microsoft 365 n'est pas connecté",
  "Confirm the employee notice first": "Confirmez d'abord l'information des employés",
  "Add a team first": "Ajoutez d'abord une équipe",
  "Choose an LLM key first": "Choisissez d'abord une clé LLM",
  "Turn on at least one sensitive use first": "Activez d'abord au moins un usage sensible",
  "Sync completed. No prompts were checked.":
    "Synchronisation terminée. Aucun prompt n'a été vérifié.",
  "{count} prompt checked": "{count} prompt vérifié",
  "{count} prompts checked": "{count} prompts vérifiés",
  "{count} prompt not checked": "{count} prompt non vérifié",
  "{count} prompts not checked": "{count} prompts non vérifiés",
  "Delete records": "Supprimer les enregistrements",
  "Prompt checks stop, and the Copilot usage page and settings are hidden. Prompts not checked yet, and those sent while it is off, are never checked, even after you turn it on again. For people already being checked, prompts from before their first check still are, if the settings include them. For people added later, nothing from before you turn it on again is checked. The Microsoft 365 connection, teams, settings, sensitive uses and findings are kept.":
    "La vérification des prompts s'arrête, et la page et les paramètres de Copilot sont masqués. Les prompts pas encore vérifiés et ceux envoyés pendant la désactivation ne sont jamais vérifiés, même après une réactivation. Pour les personnes déjà vérifiées, les prompts antérieurs à leur première vérification le sont encore, si les paramètres les incluent. Pour les personnes ajoutées plus tard, rien d'antérieur à la réactivation n'est vérifié. La connexion Microsoft 365, les équipes, les paramètres, les usages sensibles et les constats sont conservés.",
  "Domain": "Domaine",
  "Add domain": "Ajouter le domaine",
  "Email domains": "Domaines e-mail",
  "People who type an email on these domains are sent to your single sign-on. Verify each domain with a DNS record.":
    "Les personnes qui saisissent une adresse e-mail de ces domaines sont dirigées vers votre authentification unique. Vérifiez chaque domaine avec un enregistrement DNS.",
  "No domains yet. Add the domain your people sign in with.":
    "Aucun domaine pour l'instant. Ajoutez le domaine avec lequel vos collaborateurs se connectent.",
  "Verified": "Vérifié",
  "Verify": "Vérifier",
  "Verify {domain}": "Vérifier {domain}",
  "Remove {domain}": "Retirer {domain}",
  "Add this TXT record at your DNS provider, then select Verify.":
    "Ajoutez cet enregistrement TXT chez votre fournisseur DNS, puis sélectionnez Vérifier.",
  "Copy record name for {domain}": "Copier le nom de l'enregistrement pour {domain}",
  "Copy record value for {domain}": "Copier la valeur de l'enregistrement pour {domain}",
  "Last checked {time}:": "Dernière vérification {time} :",
  "record not found.": "enregistrement introuvable.",
  "DNS lookup failed. Try again in a few minutes.":
    "La recherche DNS a échoué. Réessayez dans quelques minutes.",
  "another organization has verified this domain.": "une autre organisation a vérifié ce domaine.",
  "Add and verify your email domain. The organization list on the login page is going away.":
    "Ajoutez et vérifiez votre domaine e-mail. La liste des organisations sur la page de connexion va disparaître.",
  "Another organization has verified {domain}. Single sign-on by that domain goes to that organization.":
    "Une autre organisation a vérifié {domain}. L'authentification unique par ce domaine mène à cette organisation.",
  "Remove domain": "Retirer le domaine",
  "Remove {domain} from this organization?": "Retirer {domain} de cette organisation ?",
  "People on this domain will no longer find single sign-on from their email. They can still sign in with a password.":
    "Les personnes de ce domaine ne trouveront plus l'authentification unique à partir de leur e-mail. Elles peuvent toujours se connecter avec un mot de passe.",
  "The DNS record you added, if any, is no longer needed.":
    "L'enregistrement DNS que vous avez ajouté, le cas échéant, n'est plus nécessaire.",
  "Enter a valid domain, like example.com": "Saisissez un domaine valide, comme example.com",
  "Free email domains can't be used for single sign-on":
    "Les domaines de messagerie gratuits ne peuvent pas être utilisés pour l'authentification unique",
  "You can add up to 20 domains": "Vous pouvez ajouter jusqu'à 20 domaines",
  "This domain is already added": "Ce domaine est déjà ajouté",
  "Domain not found": "Domaine introuvable",
  "Could not add the domain": "Impossible d'ajouter le domaine",
  "Could not check the domain": "Impossible de vérifier le domaine",
  "Could not remove the domain": "Impossible de retirer le domaine",
  "Too many checks. Try again in a few minutes.":
    "Trop de vérifications. Réessayez dans quelques minutes.",
  "Could not load the email domains. Reload the page to try again.":
    "Impossible de charger les domaines e-mail. Rechargez la page pour réessayer.",
  "No copy in the last 36 hours. Database cleanup waits until the copy catches up.":
    "Aucune copie au cours des 36 dernières heures. Le nettoyage de la base de données attend que la copie ait rattrapé son retard.",
  "The last copy failed: {error}. Database cleanup waits until the copy catches up.":
    "La dernière copie a échoué : {error}. Le nettoyage de la base de données attend que la copie ait rattrapé son retard.",
  "Copied to your locked bucket through {time}.":
    "Copié dans votre bucket verrouillé jusqu'au {time}.",
  "Removed AI Gateway logs and audit records stay in your locked bucket. Cleanup waits for the copy.":
    "Les journaux AI Gateway et les enregistrements d'audit supprimés restent dans votre bucket verrouillé. Le nettoyage attend la copie.",
  "Learn more": "En savoir plus",
  "Nothing copied yet.": "Rien n'a encore été copié.",
  "Copied to your locked bucket. Retention has since removed the newest copied entry.":
    "Copié dans votre bucket verrouillé. La conservation a depuis supprimé l'entrée copiée la plus récente.",
  "Could not read the copy status.": "Impossible de lire l'état de la copie.",
};

export const es: Record<string, string> = {
  "Suggest risks with AI": "Sugerir riesgos con IA",
  "When on, the answers of each submitted questionnaire are sent to the language model of your organization's LLM key, which suggests risks for a person to accept or dismiss. Each submission is one model call, billed to that key. The vendor is told that an AI system may process the answers. The contact's name and email are never sent.":
    "Cuando está activado, las respuestas de cada cuestionario enviado se mandan al modelo de lenguaje de la clave LLM de su organización, que sugiere riesgos para que una persona los acepte o los descarte. Cada envío es una llamada al modelo, facturada a esa clave. Se informa al proveedor de que un sistema de IA puede procesar las respuestas. El nombre y el correo electrónico del contacto nunca se envían.",
  "Keep closed assessments for": "Conservar las evaluaciones cerradas durante",
  "Approved, rejected and cancelled assessments are deleted this long after they were closed, with their answers and evidence files. Open assessments are never deleted.":
    "Las evaluaciones aprobadas, rechazadas y canceladas se eliminan pasado este tiempo desde su cierre, con sus respuestas y archivos de evidencia. Las evaluaciones abiertas nunca se eliminan.",
  "1 year": "1 año",
  "2 years": "2 años",
  "3 years": "3 años",
  "5 years": "5 años",
  "7 years": "7 años",
  "10 years": "10 años",
  "Vendor assessments": "Evaluaciones de proveedores",
  "Send a due diligence questionnaire to a vendor contact, who answers it and uploads evidence in a separate portal.":
    "Envíe un cuestionario de diligencia debida a un contacto del proveedor, que lo responde y sube evidencias en un portal independiente.",
  "Vendor assessments enabled.": "Evaluaciones de proveedores activadas.",
  "Vendor assessments disabled.": "Evaluaciones de proveedores deshabilitadas.",
  "The Assessments tab is hidden in Vendors, and invitation links stop working for vendor contacts. Questionnaires, assessments, answers and evidence are kept.":
    "La pestaña Evaluaciones se oculta en Proveedores y los enlaces de invitación dejan de funcionar para los contactos de los proveedores. Los cuestionarios, las evaluaciones, las respuestas y las evidencias se conservan.",
  "Vendors → Assessments": "Proveedores → Evaluaciones",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set, so invitation links cannot be built. Ask the person who runs this deployment to set it.":
    "Las evaluaciones de proveedores aún no se pueden activar. La dirección de la aplicación (FRONTEND_URL) no está definida, por lo que no se pueden crear enlaces de invitación. Pida a la persona que gestiona esta instalación que la defina.",
  "Vendor assessments cannot be enabled yet. Email is not set up, so invitations and sign-in codes cannot be sent. Ask the person who runs this deployment to set it up.":
    "Las evaluaciones de proveedores aún no se pueden activar. El correo electrónico no está configurado, por lo que no se pueden enviar invitaciones ni códigos de acceso. Pida a la persona que gestiona esta instalación que lo configure.",
  "Vendor assessments cannot be enabled yet. The app address (FRONTEND_URL) is not set and email is not set up, so invitations cannot be sent. Ask the person who runs this deployment to set both.":
    "Las evaluaciones de proveedores aún no se pueden activar. La dirección de la aplicación (FRONTEND_URL) no está definida y el correo electrónico no está configurado, por lo que no se pueden enviar invitaciones. Pida a la persona que gestiona esta instalación que configure ambos.",
  "Choose": "Elegir",
  "Choose a project and issue type to map statuses.":
    "Elija un proyecto y un tipo de incidencia para asignar los estados.",
  "Choose a use case": "Elegir un caso de uso",
  "Choose an incident type": "Elegir un tipo de incidente",
  "Choose an issue type": "Elegir un tipo de incidencia",
  "Could not load the Jira incidents settings. Reload the page to try again.":
    "No se pudo cargar la configuración de incidentes de Jira. Recargue la página para intentarlo de nuevo.",
  "Could not load the sync activity.": "No se pudo cargar la actividad de sincronización.",
  "Import only issues with this label. Leave empty to import every issue.":
    "Importar solo las incidencias con esta etiqueta. Déjelo vacío para importar todas.",
  "Jira to VerifyWise": "De Jira a VerifyWise",
  "VerifyWise to Jira": "De VerifyWise a Jira",
  "No sync activity yet": "Aún no hay actividad de sincronización",
  "Save the connection to choose a Jira project.":
    "Guarde la conexión para elegir un proyecto de Jira.",
  "Save the connection to map Jira priorities.":
    "Guarde la conexión para asignar las prioridades de Jira.",
  "Don't change Jira": "No cambiar Jira",
  "Event": "Evento",
  "Jira issue": "Incidencia de Jira",
  "Imported": "Importado",
  "Status from Jira": "Estado desde Jira",
  "Status to Jira": "Estado hacia Jira",
  "Jira left unchanged": "Jira sin cambios",
  "Enter your Jira site URL": "Introduzca la URL de su sitio de Jira",
  "Enter the service account email": "Introduzca el correo de la cuenta de servicio",
  "Enter the API token": "Introduzca el token de API",
  "Enter the API token again after changing the site URL or email":
    "Vuelva a introducir el token de API después de cambiar la URL del sitio o el correo",
  "Map every Jira status": "Asigne cada estado de Jira",
  "Enter the reporter": "Introduzca el notificador",
  "Could not test the connection to Jira.": "No se pudo probar la conexión con Jira.",
  "Could not load the options from Jira.": "No se pudieron cargar las opciones de Jira.",
  "Enabled — risks include monetary estimates based on the FAIR model: annual loss expectancy, residual risk after controls, and return on mitigation investment.":
    "Activado — los riesgos incluyen estimaciones monetarias basadas en el modelo FAIR: pérdida anual esperada, riesgo residual tras los controles y retorno de la inversión en mitigación.",
  "Disabled — risks use qualitative scoring only, based on severity and likelihood.":
    "Desactivado — los riesgos usan solo una puntuación cualitativa, basada en la gravedad y la probabilidad.",
  "Add item": "Añadir elemento",
  "Confirm logo removal": "Confirmar eliminación del logotipo",
  "Bulk upload": "Subida masiva",
  "Skipped": "Omitido",
  "Owner name": "Nombre del responsable",
  "No default": "Sin valor predeterminado",
  "PII detected": "PII detectada",
  "Evaluation": "Evaluación",
  "Dataset Bulk Upload": "Carga masiva de conjuntos de datos",
  "Comma-separated column names containing PII":
    "Nombres de columnas separados por comas que contienen PII",
  "Features": "Funciones",
  "API Keys": "Claves de API",
  "LLM Keys": "Claves de LLM",
  "Audit ledger": "Registro de auditoría",
  "Manage your profile, security, team members, and application preferences.":
    "Gestione su perfil, la seguridad, los miembros del equipo y las preferencias de la aplicación.",
  "Date format": "Formato de fecha",
  "Language": "Idioma",
  "Select a language": "Seleccione un idioma",
  "Header name": "Nombre del encabezado",
  "Confirm new password": "Confirmar nueva contraseña",
  "Confirm save": "Confirmar guardado",
  "Could not copy the link. Select it and copy it manually.":
    "No se pudo copiar el enlace. Selecciónelo y cópielo manualmente.",
  "Invitation link": "Enlace de invitación",
  "Share the invitation link": "Compartir el enlace de invitación",
  "The email service is unavailable, so the invitation could not be resent. Links sent earlier no longer work. Share this link with the invitee instead.":
    "El servicio de correo electrónico no está disponible, por lo que no se pudo reenviar la invitación. Los enlaces enviados anteriormente ya no funcionan. Comparta este enlace con la persona invitada.",
  "The invitation was created, but the email could not be sent. Share this link with the invitee so they can create an account.":
    "La invitación se creó, pero no se pudo enviar el correo electrónico. Comparta este enlace con la persona invitada para que pueda crear una cuenta.",
  "The invitation email could not be sent": "No se pudo enviar el correo electrónico de invitación",
  "Create New API Key": "Crear nueva clave de API",
  "Create new key": "Crear nueva clave",
  "Delete API Key": "Eliminar clave de API",
  "Revoke API Key": "Revocar clave de API",
  "Filter and export": "Filtrar y exportar",
  "Invite team member": "Invitar a un miembro del equipo",
  "Remove profile photo": "Eliminar foto de perfil",
  "Resend invitation": "Reenviar invitación",
  "Revoke invitation": "Revocar invitación",
  "Save retention settings": "Guardar configuración de retención",
  "Advisor": "Asesor",
  "All entity types": "Todos los tipos de entidad",
  "All entry types": "Todos los tipos de entrada",
  "Current password": "Contraseña actual",
  "Entity ID": "ID de entidad",
  "Hash": "Hash",
  "Immutable records": "Registros inmutables",
  "New password": "Nueva contraseña",
  "Notification": "Notificación",
  "Search user...": "Buscar usuario...",
  "User preferences set successfully.": "Preferencias de usuario establecidas correctamente.",
  "User preferences updated successfully.": "Preferencias de usuario actualizadas correctamente.",
  "Failed to update User preferences. Please try again.":
    "No se han podido actualizar las preferencias de usuario. Inténtelo de nuevo.",
  "Tamper-proof audit ledger": "Registro de auditoría a prueba de manipulaciones",
  "Username": "Nombre de usuario",
  "What gets logged?": "¿Qué se registra?",
  "No audit ledger entries found.": "No se han encontrado entradas en el registro de auditoría.",
  "Exporting...": "Exportando...",
  "I copied the key": "He copiado la clave",
  "Loading roles...": "Cargando roles...",
  "Use the filters above to narrow entries by action type, user, or entity. Export filtered results for audit reporting.":
    "Utilice los filtros de arriba para acotar las entradas por tipo de acción, usuario o entidad. Exporte los resultados filtrados para la elaboración de informes de auditoría.",
  "Every create, update, and delete action across your workspace is recorded here with a timestamp, user, and entity reference.":
    "Cada acción de creación, actualización y eliminación en su espacio de trabajo se registra aquí con una marca de tiempo, el usuario y una referencia a la entidad.",
  "Organization Logo": "Logotipo de la organización",
  "Organization details": "Detalles de la organización",
  "Your organization's name and logo.": "El nombre y el logotipo de su organización.",
  "Display": "Visualización",
  "Applied to every new file upload that does not set its own retention or expiry. Uploaders can override this per file from the File Manager metadata editor at any time.":
    "Se aplica a cada archivo nuevo que no defina su propia retención o caducidad. Quien sube el archivo puede cambiarlo en cualquier momento desde el editor de metadatos del File Manager.",
  "Selected Logo Preview": "Vista previa del logotipo seleccionado",
  "e.g. My Organization": "p. ej. Mi organización",
  "e.g. Production API Key": "p. ej. API key de producción",
  "e.g., 1.0": "p. ej., 1.0",
  "Group by": "Agrupar por",
  "Description (optional)": "Descripción (opcional)",
  "API key created": "Clave de API creada",
  "Add header": "Añadir encabezado",
  "Analyzing files...": "Analizando archivos...",
  "Are you sure you want to remove your profile photo?":
    "¿Seguro que quiere eliminar su foto de perfil?",
  "Are you sure you want to save the changes?": "¿Seguro que quieres guardar los cambios?",
  "Batch defaults (apply to all files)":
    "Valores por defecto del lote (se aplican a todos los archivos)",
  "Configure which features are enabled for your organization":
    "Configure qué funciones están habilitadas para su organización",
  "Create a new API key for programmatic access to your account.":
    "Cree una nueva clave de API para el acceso programático a su cuenta.",
  "Custom headers": "Encabezados personalizados",
  "Dataset metadata": "Metadatos del conjunto de datos",
  "Drag & drop files here, or click to browse":
    "Arrastre y suelte archivos aquí, o haga clic para examinar",
  "Enter the exact model ID from your provider's documentation":
    "Introduzca el ID exacto del modelo según la documentación de su proveedor",
  "Enter the exact model ID supported by your endpoint":
    "Introduzca el ID exacto del modelo admitido por su endpoint",
  "Expiration": "Caducidad",
  "Get your API key from": "Obtén tu clave de API en",
  "Manage your LLM keys for access to VerifyWise Advisor.":
    "Gestione sus claves de LLM para acceder a VerifyWise Advisor.",
  "No LLM keys yet": "Aún no hay claves de LLM",
  "Only admins can change this setting.":
    "Solo los administradores pueden cambiar esta configuración.",
  "OpenAI-compatible endpoint (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)":
    "Endpoint compatible con OpenAI (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)",
  "Quantitative Risk Assessment": "Evaluación cuantitativa de riesgos",
  "Loading models…": "Cargando modelos…",
  "Enter the API key to load the models it can use.":
    "Introduzca la clave de API para cargar los modelos que puede usar.",
  "Enter the endpoint URL and API key to load the models they offer.":
    "Introduzca la URL del endpoint y la clave de API para cargar los modelos disponibles.",
  "Showing the first models only. Use Other to enter a different one.":
    "Solo se muestran los primeros modelos. Elija Otro para introducir uno distinto.",
  "Couldn't load models. Enter the model name instead.":
    "No se pudieron cargar los modelos. Introduzca el nombre del modelo.",
  "No chat models found for this key. Enter the model name.":
    "No se encontraron modelos de chat para esta clave. Introduzca el nombre del modelo.",
  "Skip this file": "Omitir este archivo",
  "Waiting...": "Esperando...",
  "Add your first LLM API key to enable access to your VerifyWise Advisor.":
    "Añada su primera clave de API de LLM para habilitar el acceso a su VerifyWise Advisor.",
  "Are you sure you want to remove the organization logo? This action cannot be undone.":
    "¿Está seguro de que desea eliminar el logotipo de la organización? Esta acción no se puede deshacer.",
  "Create your first API key to enable programmatic access to your account":
    "Cree su primera clave de API para habilitar el acceso programático a su cuenta",
  "API keys are managed by Admins": "Las claves de API las gestionan los administradores",
  "Only Admins can see and create API keys.":
    "Solo los administradores pueden ver y crear claves de API.",
  "Customize your display and notification preferences":
    "Personalice sus preferencias de visualización y notificación",
  "Deutsch": "Deutsch",
  "Enable or disable optional platform features":
    "Active o desactive las funciones opcionales de la plataforma",
  "English": "English",
  "Event log": "Registro de eventos",
  "Failed to delete account. Please try again.":
    "No se pudo eliminar la cuenta. Inténtelo de nuevo.",
  "Generate keys for programmatic API access": "Genere claves para el acceso programático a la API",
  "Ledger is empty": "El registro está vacío",
  "Manage team members and their roles": "Gestiona los miembros del equipo y sus roles",
  "Manage your API keys for programmatic access to VerifyWise features":
    "Gestione sus claves de API para el acceso programático a las funciones de VerifyWise",
  "New options can't receive answers until they are saved. Remove these answers now, or save the new options first and move the answers later.":
    "Las opciones nuevas no pueden recibir respuestas hasta que se guarden. Quita estas respuestas ahora, o guarda primero las opciones nuevas y mueve las respuestas después.",
  "Custom field": "Campo personalizado",
  "Option label": "Etiqueta de la opción",
  "Move option up": "Subir opción",
  "Move option down": "Bajar opción",
  "Used by {count}": "Usada por {count}",
  "Every option needs a label and a score.": "Cada opción necesita una etiqueta y una puntuación.",
  "Option labels must be unique.": "Las etiquetas de las opciones deben ser únicas.",
  "Choose what happens to answers": "Elegir qué pasa con las respuestas",
  "Records use the options you removed. Move their answers to another option, or remove them.":
    "Hay registros que usan las opciones quitadas. Mueve sus respuestas a otra opción o quítalas.",
  "Remove from records": "Quitar de los registros",
  "These answers will be deleted and can't be restored.":
    "Estas respuestas se eliminarán y no se podrán restaurar.",
  "This field is required, so these records will need a new answer.":
    "Este campo es obligatorio, así que estos registros necesitarán una nueva respuesta.",
  "Choose an option for each removed option.": "Elige una opción para cada opción quitada.",
  "{option} is used by {count} {records}. Choose what happens to these answers:":
    "{option} se usa en {count} {records}. Elige qué pasa con estas respuestas:",
  "This field has a value on {count} {records}.": "Este campo tiene un valor en {count} {records}.",
  "Organization name and general settings": "Nombre de la organización y configuración general",
  "Password updated successfully.": "Contraseña actualizada correctamente.",
  "Tamper-proof log of all platform changes":
    "Registro a prueba de manipulaciones de todos los cambios de la plataforma",
  "Tamper-proof, hash-chained log of all platform changes for compliance auditing":
    "Registro a prueba de manipulaciones y encadenado por hash de todos los cambios de la plataforma para auditorías de cumplimiento",
  "User session not found. Please log in again.":
    "No se encontró la sesión del usuario. Inicia sesión de nuevo.",
  "Version control": "Control de versiones",
  "AI Approval Rules": "Reglas de aprobación de IA",
  "AI approval rules": "Reglas de aprobación de IA",
  "Add Rule": "Añadir regla",
  "Auto-Approve": "Aprobar automáticamente",
  "Auto-Reject": "Rechazar automáticamente",
  "Conditions (JSON)": "Condiciones (JSON)",
  "Configure auto-approve, require-approval, and auto-reject rules for AI operations":
    "Configura reglas de aprobación automática, requerir aprobación y rechazo automático para las operaciones de IA",
  "Create a custom rule": "Crear una regla personalizada",
  "Decision": "Decisión",
  "No approval rules configured.": "No hay reglas de aprobación configuradas.",
  "Require Approval": "Requerir aprobación",
  "Choose a project": "Elija un proyecto",
  "Define organization-specific fields on entities like Vendors, Policies, etc.":
    "Define campos específicos de la organización en entidades como Proveedores, Políticas, etc.",
  "Only Admins can manage custom fields.":
    "Solo los administradores pueden gestionar los campos personalizados.",
  "Edit field": "Editar campo",
  "Delete custom field": "Eliminar campo personalizado",
  "Field key": "Clave del campo",
  "Field type": "Tipo de campo",
  "Options (one per line)": "Opciones (una por línea)",
  "Configure single sign-on with Microsoft Entra ID or OpenID Connect":
    "Configura el inicio de sesión único con Microsoft Entra ID o OpenID Connect",
  "Entra ID SSO configuration": "Configuración de SSO de Entra ID",
  "Enable Entra ID SSO": "Habilitar SSO de Entra ID",
  "Issuer URL is required": "La URL del emisor es obligatoria",
  "Client ID is required": "El ID de cliente es obligatorio",
  "Client secret is required": "El secreto de cliente es obligatorio",
  "Every mapping needs a group name": "Cada asignación necesita un nombre de grupo",
  "Button label must be {max} characters or fewer":
    "La etiqueta del botón no puede superar los {max} caracteres",
  "Could not save the configuration": "No se pudo guardar la configuración",
  "Could not update the sign-in status": "No se pudo actualizar el estado del inicio de sesión",
  "Some changes are not saved yet. Save again to keep them.":
    "Algunos cambios aún no se han guardado. Guarde de nuevo para conservarlos.",
  "Could not load the OpenID Connect settings. Reload the page to try again.":
    "No se pudo cargar la configuración de OpenID Connect. Recargue la página para volver a intentarlo.",
  "Saved. Leave blank to keep it.": "Guardado. Déjelo en blanco para conservarlo.",
  "Remove mapping": "Quitar asignación",
  "Copy redirect URI": "Copiar URI de redirección",
  "Role for mapping {number}": "Rol para la asignación {number}",
  "Client ID": "ID de cliente",
  "Works with any OpenID Connect provider, such as Okta. Register this redirect URI in your provider, then enter the issuer URL and the client credentials it gives you.":
    "Funciona con cualquier proveedor de OpenID Connect, por ejemplo Okta. Registre esta URI de redirección en su proveedor y luego introduzca la URL del emisor y las credenciales de cliente que le proporcione.",
  "Group names must match your provider exactly, including case. If a person is in several groups, the highest role wins.":
    "Los nombres de grupo deben coincidir exactamente con los de su proveedor, incluidas las mayúsculas y minúsculas. Si una persona está en varios grupos, prevalece el rol más alto.",
  "Lets people in this organization sign in with your OpenID Connect provider. Configuration must be saved before enabling.":
    "Permite que las personas de esta organización inicien sesión con su proveedor de OpenID Connect. La configuración debe guardarse antes de habilitarlo.",
  "Add mapping": "Añadir asignación",
  "Button label": "Etiqueta del botón",
  "Default role": "Rol predeterminado",
  "Enable OpenID Connect sign-in": "Habilitar el inicio de sesión con OpenID Connect",
  "Enter it again if you change the issuer URL or client ID.":
    "Introdúzcalo de nuevo si cambia la URL del emisor o el ID de cliente.",
  "Enter the client ID": "Introduzca el ID de cliente",
  "Enter the client secret": "Introduzca el secreto de cliente",
  "Extra scopes": "Ámbitos adicionales",
  "Group name": "Nombre del grupo",
  "Group name from your provider": "Nombre del grupo en su proveedor",
  "Groups claim": "Claim de grupos",
  "Issuer URL": "URL del emisor",
  "OpenID Connect SSO configuration": "Configuración de SSO de OpenID Connect",
  "Redirect URI": "URI de redirección",
  "Role mapping": "Asignación de roles",
  "Separated by spaces. openid, email and profile are always requested.":
    "Separados por espacios. openid, email y profile siempre se solicitan.",
  'Shown on the login page as "Sign in with ...".':
    "Se muestra en la página de inicio de sesión como «Iniciar sesión con ...».",
  "The address that serves your provider's discovery document.":
    "La dirección que sirve el documento de detección de su proveedor.",
  "Used when none of the mappings below match.":
    "Se usa cuando ninguna de las asignaciones siguientes coincide.",
  "Cloud environment": "Entorno de nube",
  "Azure Public Cloud": "Azure Public Cloud",
  "Azure Government": "Azure Government",
  "Tenant id": "ID de inquilino",
  "Enter your Azure AD Tenant ID": "Introduzca su ID de inquilino de Azure AD",
  "Found in Azure Portal > Microsoft Entra ID > Overview > Tenant ID":
    "Disponible en Azure Portal > Microsoft Entra ID > Overview > Tenant ID",
  "Client id": "ID de cliente",
  "Enter your Application (client) ID": "Introduzca su ID de aplicación (cliente)",
  "Client secret": "Secreto de cliente",
  "Enter your client secret": "Introduzca su secreto de cliente",
  "Parallel agents": "Agentes paralelos",
  "Interface style": "Estilo de la interfaz",
  "Select a style": "Selecciona un estilo",
  "New style": "Estilo nuevo",
  "Classic": "Clásico",
  "Your browser is blocking site storage, so the interface style can't be saved. Allow site data for VerifyWise and try again.":
    "Tu navegador está bloqueando el almacenamiento del sitio, así que no se puede guardar el estilo de la interfaz. Permite los datos del sitio para VerifyWise e inténtalo de nuevo.",
  "The classic look stays available until January 2027. Changing this reloads the page.":
    "El aspecto clásico seguirá disponible hasta enero de 2027. Al cambiarlo se recarga la página.",
  "Accordion": "Acordeón",
  "Accordion view": "Vista acordeón",
  "Add approver": "Añadir aprobador",
  "Add checklist item...": "Añadir elemento de lista de verificación...",
  "Add new phase": "Añadir nueva fase",
  "Add to Slack": "Añadir a Slack",
  "Artifact location:": "Ubicación del artefacto:",
  "Assign frameworks in the Frameworks/regulations tab.":
    "Asigne marcos en la pestaña Marcos/regulaciones.",
  "Automatically sync data from Jira on a schedule":
    "Sincronizar automáticamente los datos de Jira según una programación",
  "Azure created": "Creado en Azure",
  "Azure modified": "Modificado en Azure",
  "Back to model inventory": "Volver al inventario de modelos",
  "Back to extensions": "Volver a las extensiones",
  "Basic information": "Información básica",
  "Bulk import risks from an Excel file using the provided template":
    "Importar riesgos en masa desde un archivo Excel utilizando la plantilla proporcionada",
  "Capacity": "Capacidad",
  "Channel": "Canal",
  "Click to upload documents": "Haga clic para cargar documentos",
  "Could not remove the file. Try again.": "No se pudo quitar el archivo. Inténtelo de nuevo.",
  "Could not upload the file. Try again.": "No se pudo cargar el archivo. Inténtelo de nuevo.",
  "Not saved. Try again.": "No se guardó. Inténtelo de nuevo.",
  "Where it shows up": "Dónde aparece",
  "Could not change this extension. Try again.":
    "No se pudo cambiar esta extensión. Inténtelo de nuevo.",
  "AI risks → Add new risk → Import from Excel":
    "Riesgos de IA → Añadir nuevo riesgo → Importar desde Excel",
  "Datasets → Bulk upload": "Conjuntos de datos → Subida masiva",
  "Frameworks → Manage frameworks → Import framework from Excel":
    "Marcos → Gestionar marcos → Importar marco desde Excel",
  "Import framework from Excel": "Importar marco desde Excel",
  "Configuration saved.": "Configuración guardada.",
  "Configure model lifecycle": "Configurar el ciclo de vida del modelo",
  "Configure phases": "Configurar fases",
  "Connect to your Jira Service Management Assets to import AI systems as use cases.":
    "Conéctese a sus Jira Service Management Assets para importar sistemas de IA como casos de uso.",
  "Create phase": "Crear fase",
  "Created in Jira": "Creado en Jira",
  "Created:": "Creado:",
  "Delete item": "Eliminar elemento",
  "Delete phase": "Eliminar fase",
  "Delete this item? This cannot be undone.":
    "¿Eliminar este elemento? Esta acción no se puede deshacer.",
  "Delete this phase and all its items? This cannot be undone.":
    "¿Eliminar esta fase y todos sus elementos? Esta acción no se puede deshacer.",
  "Deployment type": "Tipo de despliegue",
  "Disable": "Deshabilitar",
  "Download the Excel template with dropdown menus for enum fields and sample data.":
    "Descargue la plantilla de Excel con menús desplegables para campos de enumeración y datos de ejemplo.",
  "Download the template, fill it with your risk data, and upload to create risks in bulk":
    "Descargue la plantilla, complétela con sus datos de riesgo y súbala para crear riesgos en masa",
  "Edit phase name": "Editar nombre de la fase",
  "Embeddings": "Incrustaciones",
  "Enable and configure integrations for your organization.":
    "Active y configure integraciones para su organización.",
  "Automatic sync refreshes use cases you have imported. It does not import new objects or remove any.":
    "La sincronización automática actualiza los casos de uso importados. No importa objetos nuevos ni elimina ninguno.",
  "Could not load the saved Jira connection. Reload the page to change the sync settings.":
    "No se pudo cargar la conexión de Jira guardada. Recargue la página para cambiar la configuración de sincronización.",
  "Could not save the schema and object type. Try again.":
    "No se pudieron guardar el esquema y el tipo de objeto. Inténtelo de nuevo.",
  "More objects exist in Jira than are shown here.":
    "Hay más objetos en Jira de los que se muestran aquí.",
  "Missing in Jira": "Falta en Jira",
  "Missing since": "Falta desde",
  "These use cases and all their data in VerifyWise will be permanently deleted. This cannot be undone.":
    "Estos casos de uso y todos sus datos en VerifyWise se eliminarán de forma permanente. Esta acción no se puede deshacer.",
  "Remove selected use cases": "Eliminar los casos de uso seleccionados",
  "Use cases to remove:": "Casos de uso que se eliminarán:",
  "Select all missing use cases": "Seleccionar todos los casos de uso que faltan",
  "The removal was interrupted; nothing was removed. Try again.":
    "La eliminación se interrumpió; no se eliminó nada. Inténtelo de nuevo.",
  "Importing objects": "Importando objetos",
  "Removing use cases": "Eliminando casos de uso",
  "Error details": "Detalles del error",
  "Experiment ID:": "ID del experimento:",
  "Experiment information": "Información del experimento",
  "Experiment name:": "Nombre del experimento:",
  "Extension not found.": "Extensión no encontrada.",
  "Framework completion status": "Estado de finalización del marco",
  "GPT models": "Modelos GPT",
  "Import & sync": "Importar y sincronizar",
  "This file has more than 5000 rows. Split it into smaller files and import each one.":
    "Este archivo tiene más de 5000 filas. Divídalo en archivos más pequeños e importe cada uno.",
  "Import from Excel": "Importar desde Excel",
  "Import risks from Excel": "Importar riesgos desde Excel",
  "Imported use cases": "Casos de uso importados",
  "Imported from JIRA Assets": "Importado desde JIRA Assets",
  "Imported from Jira Assets": "Importado desde Jira Assets",
  "Item name": "Nombre del elemento",
  "Jira Assets object": "Objeto de Jira Assets",
  "Jira base URL": "URL base de Jira",
  "Select Cloud for *.atlassian.net, or Data Center for self-hosted Jira":
    "Seleccione Cloud para *.atlassian.net o Data Center para Jira autoalojado",
  "Insight object schema ID": "ID del esquema de objetos de Insight",
  "Password / token": "Contraseña / token",
  "Use your Jira password or personal access token":
    "Use su contraseña de Jira o su token de acceso personal",
  "Connection successful. Click 'Save configuration' to proceed to step 2.":
    "Conexión correcta. Haga clic en «Guardar configuración» para continuar con el paso 2.",
  "Failed to load Jira objects": "No se pudieron cargar los objetos de Jira",
  "Error loading Jira data:": "Error al cargar los datos de Jira:",
  "Post-market monitoring is managed through your Jira workflow. This use case was imported from Jira Assets and monitoring data should be tracked in your Jira instance.":
    "La monitorización poscomercialización se gestiona en su flujo de trabajo de Jira. Este caso de uso se importó desde Jira Assets y los datos de monitorización deben registrarse en su instancia de Jira.",
  "To configure post-market monitoring for this AI system, update the monitoring attributes in Jira Assets. Changes will sync automatically.":
    "Para configurar la monitorización poscomercialización de este sistema de IA, actualice los atributos de monitorización en Jira Assets. Los cambios se sincronizarán automáticamente.",
  "No MLflow models have been synced yet. Configure the integration and click Sync to pull the latest models.":
    "Aún no se han sincronizado modelos de MLflow. Configure la integración y haga clic en Sincronizar para obtener los modelos más recientes.",
  "Details synced from MLflow for this model version.":
    "Detalles sincronizados desde MLflow para esta versión del modelo.",
  "Jira Cloud (Atlassian-hosted)": "Jira Cloud (alojado por Atlassian)",
  "Jira Data Center / Server (self-hosted)": "Jira Data Center / Server (autoalojado)",
  "Jira key": "Clave Jira",
  "Jira object key": "Clave de objeto Jira",
  "Key attributes": "Atributos clave",
  "Last updated in Jira": "Última actualización en Jira",
  "Last synced": "Última sincronización",
  "Lifecycle progress": "Progreso del ciclo de vida",
  "Lifecycle stage": "Etapa del ciclo de vida",
  "Loading MLflow data...": "Cargando datos de MLflow...",
  "Model not found": "Modelo no encontrado",
  "Move item down": "Mover elemento hacia abajo",
  "Move item up": "Mover elemento hacia arriba",
  "Move phase down": "Mover fase hacia abajo",
  "Move phase up": "Mover fase hacia arriba",
  "No attributes available": "No hay atributos disponibles",
  "Ask an Admin to set up Azure AI Foundry.":
    "Pida a un administrador que configure Azure AI Foundry.",
  "Ask an Admin to set up MLflow.": "Pida a un administrador que configure MLflow.",
  "Configure the Azure AI Foundry extension to start syncing model deployments.":
    "Configure la extensión Azure AI Foundry para sincronizar despliegues de modelos.",
  "Configure the MLflow extension to start syncing live data.":
    "Configure la extensión MLflow para sincronizar datos en vivo.",
  "No MLflow models have been synced yet.": "Aún no se han sincronizado modelos de MLflow.",
  "No deployments synced yet.": "Aún no se han sincronizado despliegues.",
  "No deployments synced yet. Click Sync to pull model deployments from Azure AI Foundry.":
    "Aún no se han sincronizado despliegues. Haga clic en Sincronizar para importar despliegues de modelos desde Azure AI Foundry.",
  "No frameworks assigned to this use case yet.":
    "Aún no se han asignado marcos a este caso de uso.",
  "No items configured for this phase": "No hay elementos configurados para esta fase",
  "No lifecycle phases configured yet. Click the button below to add phases.":
    "Aún no se han configurado fases del ciclo de vida. Haga clic en el botón de abajo para añadir fases.",
  "No lifecycle phases configured. Contact an administrator to set up the model lifecycle.":
    "No hay fases del ciclo de vida configuradas. Póngase en contacto con un administrador para configurar el ciclo de vida del modelo.",
  "No lifecycle phases yet. An Admin can add them.":
    "Aún no hay fases del ciclo de vida. Un Admin puede añadirlas.",
  "No use case found": "No se encontró ningún caso de uso",
  "Object type": "Tipo de objeto",
  "Object type (AI systems)": "Tipo de objeto (sistemas de IA)",
  "Phase name": "Nombre de la fase",
  "Publisher": "Editor",
  "RAI policy": "Política RAI",
  "Rate limits": "Límites de tasa",
  "Remove approver": "Eliminar aprobador",
  "Remove item": "Eliminar elemento",
  "Reset": "Restablecer",
  "Row": "Fila",
  "Run ID:": "ID de ejecución:",
  "Save phase name": "Guardar nombre de la fase",
  "Schema": "Esquema",
  "Select a phase from the sidebar": "Seleccione una fase de la barra lateral",
  "Staging": "Preproducción",
  "Step 1: Connection settings": "Paso 1: Configuración de conexión",
  "Step 2: Select schema & object type": "Paso 2: Seleccionar esquema y tipo de objeto",
  "Step 3: Import risks": "Paso 3: Importar riesgos",
  "Step 3: Sync settings": "Paso 3: Configuración de sincronización",
  "Stepper": "Stepper",
  "Stepper view": "Vista de stepper",
  "Succeeded": "Correcto",
  "Sync": "Sincronizar",
  "Sync status": "Estado de sincronización",
  "Test connection": "Probar conexión",
  "Testing...": "Probando...",
  "Text area": "Área de texto",
  "This use case is imported from Jira and is read-only":
    "Este caso de uso está importado desde Jira y es de solo lectura",
  "Total deployments": "Despliegues totales",
  "UC-ID": "UC-ID",
  "Upload your Excel file with risk data.": "Suba su archivo Excel con los datos de riesgo.",
  "Version:": "Versión:",
  "View lifecycle": "Ver ciclo de vida",
  "Default retention policy": "Política de retención predeterminada",
  "File retention": "Retención de archivos",
  "Audit records": "Registros de auditoría",
  "Audit ledger, event log, change history, AI Advisor actions, file access logs, MCP calls":
    "Libro de auditoría, registro de eventos, historial de cambios, acciones del AI Advisor, registros de acceso a archivos, llamadas MCP",
  "AI Gateway guardrail logs": "Registros de guardrails del AI Gateway",
  "AI Gateway spend logs": "Registros de gasto del AI Gateway",
  "Agent Control logs": "Registros de Agent Control",
  "Tool-call logs and decided approvals":
    "Registros de llamadas a herramientas y aprobaciones resueltas",
  "Model risk metrics": "Métricas de riesgo de modelo",
  "Default for new files; each file can set its own":
    "Valor predeterminado para archivos nuevos; cada archivo puede definir el suyo",
  "Shadow AI events": "Eventos de Shadow AI",
  "Shadow AI daily rollups": "Resúmenes diarios de Shadow AI",
  "Shadow AI alert history": "Historial de alertas de Shadow AI",
  "Copilot usage findings": "Hallazgos sobre el uso de Copilot",
  "Flagged prompts, without their text; findings keep their numbers":
    "Prompts marcados, sin su texto; los hallazgos conservan sus cifras",
  "Flagged prompts older than {period} will be deleted permanently at the next daily cleanup. Findings keep their numbers. Deleted records cannot be restored.":
    "Los prompts marcados de más de {period} se eliminarán de forma permanente en la próxima limpieza diaria. Los hallazgos conservan sus cifras. Los registros eliminados no se pueden restaurar.",
  "For prompts from before checking began, the period starts with their check.":
    "Para los prompts anteriores al inicio de las comprobaciones, el plazo empieza con su comprobación.",
  "Read-only": "Solo lectura",
  "Server logs": "Registros del servidor",
  "Self-hosted application logs": "Registros de la aplicación autoalojada",
  "How long each kind of record is kept": "Cuánto tiempo se conserva cada tipo de registro",
  "{count} year": "{count} año",
  "{count} years": "{count} años",
  "{count} month": "{count} mes",
  "{count} months": "{count} meses",
  "{count} day": "{count} día",
  "{count} days": "{count} días",
  "Indefinitely": "Indefinidamente",
  "Archived, not deleted": "Archivado, no eliminado",
  "Rotated daily": "Rotación diaria",
  "{date} · {count} removed": "{date} · {count} eliminados",
  "Purge refused: internal key not configured": "Purga rechazada: clave interna no configurada",
  "Purge refused: internal key rejected": "Purga rechazada: clave interna rechazada",
  "{date} · {count} removed (more pending)": "{date} · {count} eliminados (quedan más pendientes)",
  "Records": "Registros",
  "Kept for": "Se conserva durante",
  "Automatic deletion": "Eliminación automática",
  "Last cleanup": "Última limpieza",
  "Unavailable": "No disponible",
  "Set by deployment: {setting}": "Definido por el despliegue: {setting}",
  "Edit retention: {name}": "Editar retención: {name}",
  "Records before {date} removed by retention policy":
    "Registros anteriores al {date} eliminados por la política de retención",
  "Audit records before {date} were removed by the retention policy.":
    "Los registros de auditoría anteriores al {date} se eliminaron por la política de retención.",
  "Keep for (days)": "Conservar durante (días)",
  "Keep for (months)": "Conservar durante (meses)",
  "At least {min} months.": "Al menos {min} meses.",
  "{period} (deployment default)": "{period} (valor predeterminado de la implementación)",
  "From {min} to {max} days.": "De {min} a {max} días.",
  "Leave empty or enter 0 to keep indefinitely. Maximum {max}.":
    "Déjalo vacío o escribe 0 para conservar indefinidamente. Máximo {max}.",
  "Enter 0 to keep indefinitely. Minimum {min}, maximum {max}.":
    "Escribe 0 para conservar indefinidamente. Mínimo {min}, máximo {max}.",
  "Retention settings could not be loaded.": "No se pudo cargar la configuración de retención.",
  "Extension": "Extensión",
  "Configure and enable this extension.": "Configure y active esta extensión.",
  // Groups and custom roles (#5253)
  "Add a whole group to the use case in one step.":
    "Agregue un grupo completo al caso de uso en un solo paso.",
  "Allow": "Permitir",
  "Could not update the use case": "No se pudo actualizar el caso de uso",
  "Create teams and grant them use-case access in one step. Members of a group attached to a use case can see and work on it.":
    "Cree equipos y deles acceso a casos de uso en un solo paso. Los miembros de un grupo asociado a un caso de uso pueden verlo y trabajar en él.",
  "Custom role": "Rol personalizado",
  "Delete group": "Eliminar grupo",
  "Delete this group?": "¿Eliminar este grupo?",
  "Edit group": "Editar grupo",
  "Edit what each custom role is allowed to do": "Edite lo que cada rol personalizado puede hacer",
  "Every group member can see and work on the use case.":
    "Cada miembro del grupo puede ver el caso de uso y trabajar en él.",
  "Failed to load groups.": "No se pudieron cargar los grupos.",
  "The group was created, but its members were not saved. Select Save to try again.":
    "El grupo se creó, pero sus miembros no se guardaron. Seleccione Guardar para intentarlo de nuevo.",
  "Groups": "Grupos",
  "Bundle users into teams to give them use-case access together":
    "Agrupar usuarios en equipos para darles acceso conjunto a los casos de uso",
  "Loading groups": "Cargando grupos",
  "Members": "Miembros",
  "You don't have access to this section.": "No tienes acceso a esta sección.",
  "No groups yet.": "Aún no hay grupos.",
  "No members found": "No se encontraron miembros",
  "No groups yet. Groups are managed in Settings → Groups.":
    "Aún no hay grupos. Los grupos se gestionan en Configuración → Grupos.",
  "Groups bundle users so you can add a whole team to a use case in one step.":
    "Los grupos reúnen usuarios para que pueda agregar un equipo completo a un caso de uso en un solo paso.",
  "Loading members...": "Cargando miembros...",
  "New group": "Nuevo grupo",
  "No groups yet. Create one to grant a whole team access to a use case.":
    "Aún no hay grupos. Cree uno para dar acceso a un caso de uso a todo un equipo.",
  "Only Admins can manage roles.": "Solo los administradores pueden gestionar roles.",
  "Roles and permissions": "Roles y permisos",
  "Save permissions": "Guardar permisos",
  "Select groups": "Seleccionar grupos",
  "Select members": "Seleccionar miembros",
  "What is this group responsible for?": "¿De qué es responsable este grupo?",
  "Create a role, choose what it can do, then assign it to people in the Team tab.":
    "Cree un rol, elija lo que puede hacer y asígnelo a personas en la pestaña Equipo.",
  "Delete role": "Eliminar rol",
  "Loading permissions": "Cargando permisos",
  "Loading roles": "Cargando roles",
  "New role": "Nuevo rol",
  "No custom roles yet": "Aún no hay roles personalizados",
  "What this role is for": "Para qué sirve este rol",
  "Connect a Slack channel and choose which VerifyWise notifications it receives.":
    "Conecte un canal de Slack y elija qué notificaciones de VerifyWise recibe.",
  "Connection removed.": "Conexión eliminada.",
  "Edit routing": "Editar enrutamiento",
  "No Slack connections yet": "Aún no hay conexiones de Slack",
  "Notification routing": "Enrutamiento de notificaciones",
  "Notification routing saved.": "Enrutamiento de notificaciones guardado.",
  "Posts only its owner's events until you save its routing.":
    "Solo publica los eventos de su propietario hasta que guarde su enrutamiento.",
  "Remove Slack connection?": "¿Eliminar la conexión de Slack?",
  "Select Add to Slack to connect a channel.": 'Seleccione "Add to Slack" para conectar un canal.',
  "Slack connected.": "Slack conectado.",
  "Slack did not connect. Select Add to Slack to try again.":
    'Slack no se conectó. Seleccione "Add to Slack" para volver a intentarlo.',
  "Slack sign-in needs session storage, which this browser blocks.":
    "El inicio de sesión de Slack necesita el almacenamiento de sesión, que este navegador bloquea.",
  "Slack was not connected: the request was cancelled.":
    "Slack no se conectó: la solicitud se canceló.",
  "Team name": "Nombre del equipo",
  "The Slack client ID is not configured.": "El ID de cliente de Slack no está configurado.",
  "This Slack sign-in could not be verified. Select Add to Slack to try again.":
    'No se pudo verificar este inicio de sesión de Slack. Seleccione "Add to Slack" para volver a intentarlo.',
  "Unlinked connections": "Conexiones no vinculadas",
  "Connecting Slack...": "Conectando Slack...",
  "Loading Slack connections...": "Cargando conexiones de Slack...",
  "Turn off": "Desactivar",
  "Turn on": "Activar",
  "Could not load the Slack connections.": "No se pudieron cargar las conexiones de Slack.",
  "Could not connect Slack. Select Add to Slack to try again.":
    'No se pudo conectar Slack. Seleccione "Add to Slack" para volver a intentarlo.',
  "Connection turned off.": "Conexión desactivada.",
  "Connection turned on.": "Conexión activada.",
  "Could not update the connection.": "No se pudo actualizar la conexión.",
  "Could not save the notification routing.":
    "No se pudo guardar el enrutamiento de notificaciones.",
  "Could not remove the connection.": "No se pudo eliminar la conexión.",
  "{channel} in {team} stops receiving VerifyWise notifications.":
    "{channel} en {team} dejará de recibir notificaciones de VerifyWise.",
  "This removes {channel} in {team}. It sends nothing now.":
    "Esto elimina {channel} en {team}. Ahora no envía nada.",
  "Edit routing for {channel}": "Editar el enrutamiento de {channel}",
  "Turn off {channel}": "Desactivar {channel}",
  "Turn on {channel}": "Activar {channel}",
  "Remove {channel}": "Eliminar {channel}",
  "Choose which notifications {channel} in {team} receives.":
    "Elija qué notificaciones recibe {channel} en {team}.",
  "Saving makes this connection post events for the whole organization, not only its owner's.":
    "Al guardar, esta conexión publica los eventos de toda la organización, no solo los de su propietario.",
  "These connections were created before connections belonged to an organization. They send nothing. Remove them, then add Slack again if you still need it.":
    "Estas conexiones se crearon antes de que las conexiones pertenecieran a una organización. No envían nada. Elimínelas y vuelva a añadir Slack si aún lo necesita.",
  "Membership and roles": "Membresía y roles",
  "Projects and organizations": "Proyectos y organizaciones",
  "Policy reminders and status": "Recordatorios y estado de políticas",
  "Evidence and task alerts": "Alertas de evidencias y tareas",
  "Control or policy changes": "Cambios en controles o políticas",
  // Extension settings: secrets, status and the disable confirmation.
  "Disabled": "Deshabilitado",
  "Disable this extension?": "¿Deshabilitar esta extensión?",
  "This applies to everyone in this organization.": "Esto se aplica a todos en esta organización.",
  "Stored. Leave blank to keep it.": "Guardado. Déjelo en blanco para conservarlo.",
  "Will be removed when you save.": "Se eliminará al guardar.",
  "Password and token fields are stored encrypted.":
    "Los campos de contraseña y token se almacenan cifrados.",
  "Slack notifications stop for this organization. Connections and routing are kept.":
    "Las notificaciones de Slack se detienen para esta organización. Las conexiones y el enrutamiento se conservan.",
  "The MLflow tab and sync are hidden in Model inventory. Synced models and settings are kept.":
    "La pestaña de MLflow y la sincronización se ocultan en el inventario de modelos. Los modelos sincronizados y la configuración se conservan.",
  "The Azure AI Foundry tab and sync are hidden in Model inventory, and agent discovery stops pulling Azure agents. Synced records and settings are kept.":
    "La pestaña de Azure AI Foundry y la sincronización se ocultan en el inventario de modelos, y el descubrimiento de agentes deja de obtener agentes de Azure. Los registros sincronizados y la configuración se conservan.",
  "Model lifecycle pages are hidden. Phases, answers and approvals are kept.":
    "Las páginas del ciclo de vida del modelo se ocultan. Las fases, respuestas y aprobaciones se conservan.",
  "Import from Excel is hidden in Risk management. Imported risks are kept.":
    "La importación desde Excel se oculta en la gestión de riesgos. Los riesgos importados se conservan.",
  "Sync with Jira Assets stops. Imported use cases and settings are kept.":
    "La sincronización con Jira Assets se detiene. Los casos de uso importados y la configuración se conservan.",
  "Import and status sync with Jira stop, and Jira links are hidden on incidents. Imported incidents and settings are kept.":
    "La importación y la sincronización de estados con Jira se detienen, y los enlaces de Jira se ocultan en los incidentes. Los incidentes importados y la configuración se conservan.",
  "Bulk upload is hidden in Datasets. Uploaded datasets are kept.":
    "La carga masiva se oculta en los conjuntos de datos. Los conjuntos de datos cargados se conservan.",
  "Import from Excel is hidden in Frameworks, and imported frameworks can no longer be added to use cases. Imported frameworks already added to a use case can still be assessed.":
    "La importación desde Excel se oculta en los marcos, y los marcos importados ya no se pueden añadir a los casos de uso. Los marcos importados que ya se añadieron a un caso de uso se pueden seguir evaluando.",
  "Its features are hidden for this organization. Settings and data are kept.":
    "Sus funciones se ocultan para esta organización. La configuración y los datos se conservan.",
  // Extension catalog text from the database (names, descriptions, categories,
  // configuration fields; see Extensions/catalogCopy.ts) and the extension
  // pages' counts and causes, which sit in their own text nodes.
  "Risk import": "Importación de riesgos",
  "Dataset bulk upload": "Subida masiva de conjuntos de datos",
  "Jira incidents": "Incidentes de Jira",
  "Framework import": "Importación de marcos",
  "Send notifications about membership and role changes, use cases, policy reviews and deadlines to your Slack workspace.":
    "Envíe notificaciones sobre cambios de membresía y de rol, casos de uso, revisiones de políticas y plazos a su espacio de trabajo de Slack.",
  "Track and manage machine learning experiments, models, and deployments with comprehensive ML lifecycle management.":
    "Haga un seguimiento de experimentos, modelos y despliegues de machine learning y gestiónelos con una gestión completa del ciclo de vida de ML.",
  "Import and manage AI model deployments from Microsoft Azure AI Foundry.":
    "Importe y gestione despliegues de modelos de IA desde Microsoft Azure AI Foundry.",
  "Track AI model lifecycle phases from registration through monitoring with configurable phases, approval workflows, and compliance documentation":
    "Haga un seguimiento de las fases del ciclo de vida de los modelos de IA, desde el registro hasta la monitorización, con fases configurables, flujos de aprobación y documentación de cumplimiento",
  "Import risks from Excel files for bulk risk creation and management.":
    "Importe riesgos desde archivos de Excel para crearlos y gestionarlos de forma masiva.",
  "Import AI Systems from Jira Service Management Assets as use cases.":
    "Importe sistemas de IA desde Jira Service Management Assets como casos de uso.",
  "Upload multiple CSV/XLSX datasets with metadata, PII detection, and batch processing":
    "Suba varios conjuntos de datos CSV/XLSX con metadatos, detección de PII y procesamiento por lotes",
  "Import AI incidents logged in Jira and keep their status in sync.":
    "Importe los incidentes de IA registrados en Jira y mantenga su estado sincronizado.",
  "Import your own framework (topics and subtopics) from an Excel file, then add it to use cases and assess it.":
    "Importe su propio marco (temas y subtemas) desde un archivo de Excel y, después, añádalo a casos de uso y evalúelo.",
  "ML Ops": "ML Ops",
  "Data management": "Gestión de datos",
  "Tracking server URL": "URL del servidor de seguimiento",
  "Authentication method": "Método de autenticación",
  "Request timeout (seconds)": "Tiempo de espera de las solicitudes (segundos)",
  "Project endpoint": "Punto de conexión del proyecto",
  "Subscription ID": "ID de suscripción",
  "Resource group": "Grupo de recursos",
  "Basic (username / password)": "Básica (nombre de usuario / contraseña)",
  "Token": "Token",
  "Base URL of your MLflow tracking server.": "URL base de su servidor de seguimiento de MLflow.",
  "Required when authentication method is Basic.":
    "Obligatorio cuando el método de autenticación es Básica.",
  "Required when authentication method is Basic. Stored encrypted.":
    "Obligatorio cuando el método de autenticación es Básica. Se guarda cifrado.",
  "Required when authentication method is Token. Stored encrypted.":
    "Obligatorio cuando el método de autenticación es Token. Se guarda cifrado.",
  "Optional — required only when using the Azure Resource Manager API.":
    "Opcional: solo es necesario si usa la API de Azure Resource Manager.",
  "Configure to enable": "Configurar para activar",
  "Configuration required": "Configuración necesaria",
  "Enable failed": "Error al activar",
  "Disable failed": "Error al desactivar",
  "Test failed": "Error en la prueba",
  "Failed to load extension": "No se pudo cargar la extensión",
  "Slack enabled.": "Slack activado.",
  "MLflow enabled.": "MLflow activado.",
  "Azure AI Foundry enabled.": "Azure AI Foundry activado.",
  "Model lifecycle enabled.": "Ciclo de vida del modelo activado.",
  "Risk import enabled.": "Importación de riesgos activada.",
  "Jira Assets enabled.": "Jira Assets activado.",
  "Dataset bulk upload enabled.": "Subida masiva de conjuntos de datos activada.",
  "Jira incidents enabled.": "Incidentes de Jira activados.",
  "Framework import enabled.": "Importación de marcos activada.",
  "Slack disabled.": "Slack deshabilitado.",
  "MLflow disabled.": "MLflow deshabilitado.",
  "Azure AI Foundry disabled.": "Azure AI Foundry deshabilitado.",
  "Model lifecycle disabled.": "Ciclo de vida del modelo deshabilitado.",
  "Risk import disabled.": "Importación de riesgos deshabilitada.",
  "Jira Assets disabled.": "Jira Assets deshabilitado.",
  "Dataset bulk upload disabled.": "Subida masiva de conjuntos de datos deshabilitada.",
  "Jira incidents disabled.": "Incidentes de Jira deshabilitados.",
  "Framework import disabled.": "Importación de marcos deshabilitada.",
  "Set the phases and items each model goes through. Changes save as you make them.":
    "Defina las fases y los elementos por los que pasa cada modelo. Los cambios se guardan al hacerlos.",
  "Sync failed. Showing cached data.": "Error de sincronización. Se muestran los datos en caché.",
  "Failed to sync with MLflow server. Showing cached data.":
    "No se pudo sincronizar con el servidor de MLflow. Se muestran los datos en caché.",
  "Importing...": "Importando...",
  "Uploading files...": "Subiendo archivos...",
  "Upload complete": "Subida completada",
  "unsupported type (only CSV, XLSX, XLS)": "tipo no admitido (solo CSV, XLSX, XLS)",
  "exceeds 30MB limit": "supera el límite de 30 MB",
  "Maximum 20 files allowed. Extra files were not added.":
    "Se permiten como máximo 20 archivos. Los archivos adicionales no se añadieron.",
  "Import completed": "Importación completada",
  "Nothing was imported": "No se importó nada",
  "Fix the rows below in your file and upload it again.":
    "Corrija las filas siguientes en su archivo y vuelva a subirlo.",
  "Failed to import risks": "No se pudieron importar los riesgos",
  "Check the risks list before you import this file again.":
    "Revise la lista de riesgos antes de volver a importar este archivo.",
  "Import risks": "Importar riesgos",
  "Review the preview above, then select Import risks to create them.":
    "Revise la vista previa anterior y, a continuación, seleccione Importar riesgos para crearlos.",
  "Upload an Excel file first to enable import.":
    "Suba primero un archivo de Excel para habilitar la importación.",
  "Select files": "Seleccionar archivos",
  "Review metadata": "Revisar metadatos",
  "Unable to reach the MLflow backend.": "No se puede conectar con el backend de MLflow.",
  "MLflow server is not reachable.": "No se puede acceder al servidor de MLflow.",
  "Unable to reach the Azure AI Foundry backend.":
    "No se puede conectar con el backend de Azure AI Foundry.",
  "Sync completed: {counts}": "Sincronización completada: {counts}",
  "Sync completed: no changes": "Sincronización completada: sin cambios",
  "{count} use case created": "{count} caso de uso creado",
  "{count} use cases created": "{count} casos de uso creados",
  "{count} use case updated": "{count} caso de uso actualizado",
  "{count} use cases updated": "{count} casos de uso actualizados",
  "{count} use case imported": "{count} caso de uso importado",
  "{count} use cases imported": "{count} casos de uso importados",
  "{count} incident imported": "{count} incidente importado",
  "{count} incidents imported": "{count} incidentes importados",
  "{count} status from Jira": "{count} estado desde Jira",
  "{count} statuses from Jira": "{count} estados desde Jira",
  "{count} status to Jira": "{count} estado hacia Jira",
  "{count} statuses to Jira": "{count} estados hacia Jira",
  "{count} conflict": "{count} conflicto",
  "{count} conflicts": "{count} conflictos",
  "{count} error": "{count} error",
  "{count} errors": "{count} errores",
  "{count} issue deleted in Jira": "{count} incidencia eliminada en Jira",
  "{count} issues deleted in Jira": "{count} incidencias eliminadas en Jira",
  "Kept {kept}; {overwritten} was overwritten": "Se mantuvo {kept}; se sobrescribió {overwritten}",
  "{percent}% complete ({filled}/{total} items)":
    "{percent} % completado ({filled}/{total} elementos)",
  "{percent}% complete": "{percent} % completado",
  "{phase}: {filled}/{total} items": "{phase}: {filled}/{total} elementos",
  "Configured phases ({count} active)": "Fases configuradas (activas: {count})",
  "{count} item": "{count} elemento",
  "{count} items": "{count} elementos",
  "{framework} completion status": "Estado de finalización de {framework}",
  "Synced": "Sincronizado",
  "Last sync: {date}": "Última sincronización: {date}",
  "Select all ({count} available)": "Seleccionar todo (disponibles: {count})",
  "Import selected ({count})": "Importar seleccionados ({count})",
  "Jira attributes ({count})": "Atributos de Jira ({count})",
  "Jira attributes ({count}, {filled} with a value)":
    "Atributos de Jira ({count}, {filled} con valor)",
  "Maximum {max} files allowed. Extra files were not added.":
    "Se permiten como máximo {max} archivos. No se añadieron los archivos adicionales.",
  "{count} row": "{count} fila",
  "{count} rows": "{count} filas",
  "{count} column": "{count} columna",
  "{count} columns": "{count} columnas",
  "{count} file uploaded": "{count} archivo subido",
  "{count} files uploaded": "{count} archivos subidos",
  "{count} file failed to upload": "{count} archivo no se pudo subir",
  "{count} files failed to upload": "{count} archivos no se pudieron subir",
  "{name} enabled.": "{name} activado.",
  "{name} disabled.": "{name} deshabilitado.",
  "Failed to download template": "No se pudo descargar la plantilla",
  "Error parsing Excel file": "Error al leer el archivo Excel",
  "{count} risk imported": "{count} riesgo importado",
  "{count} risks imported": "{count} riesgos importados",
  "Showing the first 10 of {count} errors": "Se muestran los primeros 10 de {count} errores",
  "Preview ({count} risk found)": "Vista previa ({count} riesgo encontrado)",
  "Preview ({count} risks found)": "Vista previa ({count} riesgos encontrados)",
  "Showing the first 5 of {count} risks": "Se muestran los primeros 5 de {count} riesgos",
  "Excel file is empty or invalid": "El archivo Excel está vacío o no es válido",
  "No data to import. Please upload a valid Excel file.":
    "No hay datos para importar. Suba un archivo Excel válido.",
  "Please upload an Excel file (.xlsx)": "Suba un archivo Excel (.xlsx)",
  "Search API key": "Clave de API de búsqueda",
  "Vendor research searches the news with Brave when the research key is not an Anthropic key. Without a Brave key, news comes from the GDELT Project, which sometimes refuses requests.":
    "La investigación de proveedores busca en las noticias con Brave cuando la clave de investigación no es una clave de Anthropic. Sin una clave de Brave, las noticias provienen del GDELT Project, que a veces rechaza las solicitudes.",
  "Brave Search · ending in {last4}": "Brave Search · terminada en {last4}",
  "Brave Search": "Brave Search",
  "Not set": "Sin definir",
  "Replace key": "Reemplazar clave",
  "Add key": "Añadir clave",
  "Brave search key": "Clave de búsqueda de Brave",
  "Vendor research searches the news with this key.":
    "La investigación de proveedores busca en las noticias con esta clave.",
  "Get a key at brave.com/search/api": "Obtenga una clave en brave.com/search/api",
  "Brave charges about $5 per 1,000 searches after $5 of free credit a month. A research run makes about 20 to 30.":
    "Brave cobra unos 5 $ por cada 1000 búsquedas tras 5 $ de crédito gratuito al mes. Una investigación hace unas 20 a 30.",
  "Brave rejected this key. Check that you copied all of it.":
    "Brave rechazó esta clave. Compruebe que la copió completa.",
  "Could not reach Brave to check this key.":
    "No se pudo contactar con Brave para comprobar esta clave.",
  "Could not save the key. Try again.": "No se pudo guardar la clave. Inténtelo de nuevo.",
  "Save anyway": "Guardar de todos modos",
  "Brave search key saved.": "Clave de búsqueda de Brave guardada.",
  "Brave search key removed.": "Clave de búsqueda de Brave eliminada.",
  "Remove the Brave search key?": "¿Eliminar la clave de búsqueda de Brave?",
  "Vendor research will search the news with the GDELT Project instead.":
    "La investigación de proveedores buscará entonces en las noticias con el GDELT Project.",
  "Could not load the search key.": "No se pudo cargar la clave de búsqueda.",
  "Loading the search key": "Cargando la clave de búsqueda",
  "Workspace ID": "ID del espacio de trabajo",
  "Only for keys that are not tied to a workspace.":
    "Solo para claves que no están vinculadas a un espacio de trabajo.",
  "Workspace ID cannot contain spaces.": "El ID del espacio de trabajo no puede contener espacios.",
  "Checking key…": "Comprobando la clave…",
  "Could not reach Anthropic to check this key.":
    "No se pudo contactar con Anthropic para comprobar esta clave.",
  "Could not reach OpenAI to check this key.":
    "No se pudo contactar con OpenAI para comprobar esta clave.",
  "Could not reach OpenRouter to check this key.":
    "No se pudo contactar con OpenRouter para comprobar esta clave.",
  "Could not reach the endpoint to check this key.":
    "No se pudo contactar con el endpoint para comprobar esta clave.",
  "Could not reach Gemini to check this key.":
    "No se pudo contactar con Gemini para comprobar esta clave.",
  "Could not reach Mistral to check this key.":
    "No se pudo contactar con Mistral para comprobar esta clave.",
  "Could not reach xAI to check this key.":
    "No se pudo contactar con xAI para comprobar esta clave.",
  "Could not reach Cohere to check this key.":
    "No se pudo contactar con Cohere para comprobar esta clave.",
  "Could not reach Groq to check this key.":
    "No se pudo contactar con Groq para comprobar esta clave.",
  "Could not reach DeepSeek to check this key.":
    "No se pudo contactar con DeepSeek para comprobar esta clave.",
  "Could not reach Together to check this key.":
    "No se pudo contactar con Together para comprobar esta clave.",
  "Could not reach Fireworks to check this key.":
    "No se pudo contactar con Fireworks para comprobar esta clave.",
  "Paste your Gemini API key": "Pega tu clave de API de Gemini",
  "Paste your Mistral API key": "Pega tu clave de API de Mistral",
  "Paste your xAI API key": "Pega tu clave de API de xAI",
  "Paste your Cohere API key": "Pega tu clave de API de Cohere",
  "Paste your Groq API key": "Pega tu clave de API de Groq",
  "Paste your DeepSeek API key": "Pega tu clave de API de DeepSeek",
  "Paste your Together API key": "Pega tu clave de API de Together",
  "Paste your Fireworks API key": "Pega tu clave de API de Fireworks",
  // LLM key form: model and provider names stay as they are.
  "Command A": "Command A",
  "Command A Reasoning": "Command A Reasoning",
  "DeepSeek Flash": "DeepSeek Flash",
  "DeepSeek V4 Pro": "DeepSeek V4 Pro",
  "DeepSeek V4.1 Flash": "DeepSeek V4.1 Flash",
  "GLM 5.3 Flash": "GLM 5.3 Flash",
  "GPT-OSS 20B": "GPT-OSS 20B",
  "Kimi K3": "Kimi K3",
  "Kimi K3.1 Pro": "Kimi K3.1 Pro",
  "Qwen3.6 Plus": "Qwen3.6 Plus",
  "Command R": "Command R",
  "Command R+": "Command R+",
  "Command R7B": "Command R7B",
  "Fireworks": "Fireworks",
  "GPT-OSS 120B": "GPT-OSS 120B",
  "Together": "Together",
  "Mistral Large (latest)": "Mistral Large (más reciente)",
  "You changed the provider or endpoint, so enter the API key again.":
    "Cambiaste el proveedor o el endpoint, así que vuelve a introducir la clave de API.",
  "Suggest evidence when a framework is added": "Sugerir evidencias al añadir un marco",
  "Checks the use case's analyzed files against the new framework's requirements, using your organization's LLM key. When off, nothing runs until someone clicks Analyze and match.":
    "Compara los archivos analizados del caso de uso con los requisitos del nuevo marco, usando la clave LLM de su organización. Si está desactivado, no se ejecuta nada hasta que alguien haga clic en Analizar y asociar.",
  // Use case templates (Settings → Use case templates).
  "Potential impact can't be longer than 255 characters.":
    "El impacto potencial no puede superar los 255 caracteres.",
  "Use case templates": "Plantillas de casos de uso",
  "Starting points for new use cases, with frameworks and risks":
    "Puntos de partida para nuevos casos de uso, con marcos y riesgos",
  "Your organization's starting points for new use cases. Changes reach existing use cases only when you add missing items to them.":
    "Los puntos de partida de su organización para nuevos casos de uso. Los cambios llegan a los casos de uso existentes solo cuando les añade los elementos que faltan.",
  "Templates prefill a new use case with your frameworks and risks.":
    "Las plantillas rellenan un nuevo caso de uso con sus marcos y riesgos.",
  "The templates could not be loaded.": "No se pudieron cargar las plantillas.",
  "Search templates": "Buscar plantillas",
  "No templates match your search.": "Ninguna plantilla coincide con su búsqueda.",
  "Used by": "Usada por",
  "{n} use case": "{n} caso de uso",
  "{n} use cases": "{n} casos de uso",
  "Review missing items": "Revisar elementos que faltan",
  "Review missing items: {name}": "Revisar elementos que faltan: {name}",
  "Edit template": "Editar plantilla",
  "Edit template: {name}": "Editar plantilla: {name}",
  "Delete template": "Eliminar plantilla",
  "Delete template: {name}": "Eliminar plantilla: {name}",
  "No use case uses this template.": "Ningún caso de uso usa esta plantilla.",
  "{n} use case uses this template. It keeps its frameworks and risks and loses only the link.":
    "{n} caso de uso usa esta plantilla. Conserva sus marcos y riesgos y solo pierde el vínculo.",
  "{n} use cases use this template. They keep their frameworks and risks and lose only the link.":
    "{n} casos de uso usan esta plantilla. Conservan sus marcos y riesgos y solo pierden el vínculo.",
  "A new use case made from this template starts with these values.":
    "Un nuevo caso de uso creado a partir de esta plantilla empieza con estos valores.",
  "Enter a template name": "Introduzca un nombre de plantilla",
  "Use at most {max} characters": "Use como máximo {max} caracteres",
  "Enter a risk name": "Introduzca un nombre de riesgo",
  "The template could not be saved.": "No se pudo guardar la plantilla.",
  "Select frameworks": "Seleccionar marcos",
  "No risks yet. Each risk is added to the risk register of a new use case.":
    "Aún no hay riesgos. Cada riesgo se añade al registro de riesgos de un nuevo caso de uso.",
  "risk {n}": "riesgo {n}",
  "Hide details of {name}": "Ocultar los detalles de {name}",
  "Show details of {name}": "Mostrar los detalles de {name}",
  "Move {name} up": "Mover {name} hacia arriba",
  "Move {name} down": "Mover {name} hacia abajo",
  "Remove {name}": "Eliminar {name}",
  "Select categories": "Seleccionar categorías",
  "Add risk": "Añadir riesgo",
  "A template holds at most {max} risks.": "Una plantilla contiene como máximo {max} riesgos.",
  "Potential impact": "Impacto potencial",
  "Rare": "Raro",
  "Unlikely": "Improbable",
  "Possible": "Posible",
  "Likely": "Probable",
  "Almost Certain": "Casi seguro",
  "Missing items: {name}": "Elementos que faltan: {name}",
  "Use cases made from this template that lack some of its frameworks or risks. Ticked items are added.":
    "Casos de uso creados a partir de esta plantilla a los que les faltan algunos de sus marcos o riesgos. Se añaden los elementos marcados.",
  "Framework {id}": "Marco {id}",
  "Risk {id}": "Riesgo {id}",
  "Use case {id}": "Caso de uso {id}",
  "The items could not be added.": "No se pudieron añadir los elementos.",
  "The missing items could not be loaded.": "No se pudieron cargar los elementos que faltan.",
  "Every use case from this template has all its items.":
    "Todos los casos de uso de esta plantilla tienen todos sus elementos.",
  "{n} use case is missing items": "A {n} caso de uso le faltan elementos",
  "{n} use cases are missing items": "A {n} casos de uso les faltan elementos",
  "Add selected": "Añadir seleccionados",
  "{n} use case updated": "{n} caso de uso actualizado",
  "{n} use cases updated": "{n} casos de uso actualizados",
  "Approval pending: frameworks not added": "Aprobación pendiente: marcos no añadidos",
  "Approval rejected": "Aprobación rechazada",
  "Approval withdrawn": "Aprobación retirada",
  "Retired": "Retirado",
  "No longer uses this template": "Ya no usa esta plantilla",
  "Could not be updated": "No se pudo actualizar",
  "{reason}: frameworks not added": "{reason}: marcos no añadidos",
  "Frameworks not added: {names}": "Marcos no añadidos: {names}",
  "Some frameworks not added: {names}": "Algunos marcos no añadidos: {names}",
  "Unknown user": "Usuario desconocido",
  "Need help finding these values? Visit Azure Portal → Microsoft Entra ID → App registrations → [Your App]. Under Authentication → Redirect URIs, register exactly this URL: {url}":
    "¿Necesita ayuda para encontrar estos valores? Vaya a Azure Portal → Microsoft Entra ID → App registrations → [Su aplicación]. En Authentication → Redirect URIs, registre exactamente esta URL: {url}",
  "Found in Azure Portal > App registrations > [Your App] > Application (client) ID":
    "Disponible en Azure Portal > App registrations > [Su aplicación] > Application (client) ID",
  "Enable SSO authentication for this organization. Configuration must be saved before enabling.":
    "Habilite la autenticación SSO para esta organización. La configuración debe guardarse antes de habilitarla.",
  "Enable SSO": "Habilitar SSO",
  "Disable SSO": "Deshabilitar SSO",
  // Copilot usage extension
  "Copilot usage": "Uso de Copilot",
  "Reads the prompts of the teams you choose on a schedule and checks them against your sensitive uses. Prompt text is never stored.":
    "Lee periódicamente los prompts de los equipos que elijas y los comprueba con tus usos sensibles. El texto de los prompts nunca se guarda.",
  "Copilot usage enabled.": "Uso de Copilot activado.",
  "Copilot usage disabled.": "Uso de Copilot desactivado.",
  "The Microsoft 365 connection did not finish. Try again.":
    "La conexión con Microsoft 365 no se completó. Inténtalo de nuevo.",
  "Microsoft sign-in was cancelled.": "Se canceló el inicio de sesión de Microsoft.",
  "Microsoft sign-in did not finish. Try again.":
    "El inicio de sesión de Microsoft no se completó. Inténtalo de nuevo.",
  "The permission was declined. Your existing connection was kept.":
    "Se rechazó el permiso. Se mantuvo la conexión existente.",
  "The page was not opened because its address is not a Microsoft sign-in address.":
    "La página no se abrió porque su dirección no es una dirección de inicio de sesión de Microsoft.",
  "Connecting to Microsoft 365...": "Conectando con Microsoft 365...",
  "Microsoft 365 is connected.": "Microsoft 365 está conectado.",
  "The permission is not active in Microsoft 365 yet. Wait a few minutes, then check again.":
    "El permiso aún no está activo en Microsoft 365. Espera unos minutos y vuelve a comprobarlo.",
  "The connection has not been checked yet.": "La conexión aún no se ha comprobado.",
  "Microsoft 365 no longer allows VerifyWise to read the teams. Restore the permission there and check again, or connect again.":
    "Microsoft 365 ya no permite que VerifyWise lea los equipos. Restablece allí el permiso y vuelve a comprobarlo, o conéctate de nuevo.",
  "The connection needs attention. Check it again, or connect again.":
    "La conexión requiere atención. Compruébala de nuevo o vuelve a conectarte.",
  "Microsoft 365 is not connected: the permission was declined.":
    "Microsoft 365 no está conectado: se rechazó el permiso.",
  "Microsoft 365 is not connected.": "Microsoft 365 no está conectado.",
  "The connection status is not known. Reload the page.":
    "No se conoce el estado de la conexión. Recarga la página.",
  "Could not start the Microsoft sign-in. Try again.":
    "No se pudo iniciar el inicio de sesión de Microsoft. Inténtalo de nuevo.",
  "Checked. Nothing has changed.": "Comprobado. No hay cambios.",
  "Could not check the connection. Try again.":
    "No se pudo comprobar la conexión. Inténtalo de nuevo.",
  "Could not disconnect Microsoft 365. Try again.":
    "No se pudo desconectar Microsoft 365. Inténtalo de nuevo.",
  "Microsoft app registration": "Registro de aplicación de Microsoft",
  "This deployment has no Microsoft app of its own. Register an app in Microsoft Entra for your organization and add it here.":
    "Esta implementación no tiene una aplicación de Microsoft propia. Registra una aplicación en Microsoft Entra para tu organización y añádela aquí.",
  "Application (client) ID": "ID de aplicación (cliente)",
  "Certificate (PEM)": "Certificado (PEM)",
  "Private key (PEM)": "Clave privada (PEM)",
  "Redirect URI to add to the app:": "URI de redirección que se debe añadir a la aplicación:",
  "Certificate thumbprint": "Huella del certificado",
  "Certificate expires": "El certificado caduca",
  "Save app registration": "Guardar registro de aplicación",
  "Remove app registration": "Quitar registro de aplicación",
  "Remove the app registration? Copilot usage can't connect until you add one again.":
    "¿Quitar el registro de aplicación? El uso de Copilot no podrá conectarse hasta que añadas uno de nuevo.",
  "While Microsoft 365 is connected you can replace the certificate and key. Disconnect first to change the client ID or remove the app registration.":
    "Mientras Microsoft 365 está conectado puedes reemplazar el certificado y la clave. Desconéctalo primero para cambiar el ID de cliente o quitar el registro de aplicación.",
  "Disconnect Microsoft 365 before you change the app registration.":
    "Desconecta Microsoft 365 antes de cambiar el registro de aplicación.",
  "Add an app registration first": "Añade primero un registro de aplicación",
  "Could not save the app registration. Try again.":
    "No se pudo guardar el registro de aplicación. Inténtalo de nuevo.",
  "Could not remove the app registration. Try again.":
    "No se pudo quitar el registro de aplicación. Inténtalo de nuevo.",
  "Copy is not available here. Select the address and copy it yourself.":
    "Copiar no está disponible aquí. Selecciona la dirección y cópiala tú mismo.",
  "Tenant ID": "ID del inquilino",
  "Connected by": "Conectado por",
  "Connected on": "Conectado el",
  "Microsoft's permission covers every user in your tenant. VerifyWise will read prompts only from the teams you choose below.":
    "El permiso de Microsoft abarca a todos los usuarios de tu inquilino. VerifyWise solo leerá los prompts de los equipos que elijas abajo.",
  "We have told our employees that their Copilot prompts will be checked.":
    "Hemos informado a nuestros empleados de que se revisarán sus prompts de Copilot.",
  "Confirmed on {date}.": "Confirmado el {date}.",
  "Check again": "Revisar de nuevo",
  "Connect again": "Conectar de nuevo",
  "Connect Microsoft 365": "Conectar Microsoft 365",
  "Disconnect": "Desconectar",
  "Disconnecting here does not remove the permission you gave in Microsoft 365.":
    "Desconectar aquí no elimina el permiso que concediste en Microsoft 365.",
  "How to remove the permission in Microsoft 365": "Cómo eliminar el permiso en Microsoft 365",
  "Disconnect Microsoft 365?": "¿Desconectar Microsoft 365?",
  "This removes the connection, the teams and the records of checked and flagged prompts. Settings stay. If checks already ran and you connect again, prompts from before that are not checked.":
    "Esto elimina la conexión, los equipos y los registros de los prompts comprobados y marcados. La configuración se conserva. Si ya hubo comprobaciones y vuelves a conectar, los prompts anteriores a ese momento no se comprueban.",
  "Could not load the Copilot usage settings.":
    "No se pudo cargar la configuración del uso de Copilot.",
  "When a check opens findings, these people are told in VerifyWise and by email. The message names the sensitive use and the team, never an employee or what was typed.":
    "Cuando una comprobación abre hallazgos, se avisa a estas personas en VerifyWise y por correo electrónico. El mensaje indica el uso sensible y el equipo, nunca un empleado ni el texto escrito.",
  "Who is notified": "A quién se avisa",
  "All Admins": "Todos los administradores",
  "Only the Admins you choose": "Solo los administradores que elijas",
  "Nobody is chosen.": "No se ha elegido a nadie.",
  "Add an Admin": "Añadir un administrador",
  "Choose an Admin": "Elige un administrador",
  "Also notify the owner of the sensitive use": "Avisar también al responsable del uso sensible",
  "Notifications saved.": "Notificaciones guardadas.",
  "Could not save the notifications. Try again.":
    "No se pudieron guardar las notificaciones. Inténtalo de nuevo.",
  "Save notifications": "Guardar notificaciones",
  "AI app": "Aplicación de IA",
  "LLM key": "Clave de LLM",
  "Not selected": "Sin seleccionar",
  "Enter a whole number from 100 to 50,000": "Introduce un número entero de 100 a 50.000",
  "Enter a whole number from 30 to 365": "Introduce un número entero de 30 a 365",
  "Could not save the settings. Try again.":
    "No se pudo guardar la configuración. Inténtalo de nuevo.",
  "Could not load the AI apps. Reload the page.":
    "No se pudieron cargar las aplicaciones de IA. Recarga la página.",
  "Could not load the LLM keys. Reload the page.":
    "No se pudieron cargar las claves de LLM. Recarga la página.",
  "Prompt text will be sent to {provider}.": "El texto de los prompts se enviará a {provider}.",
  "Prompt text will be sent to the provider of this key.":
    "El texto de los prompts se enviará al proveedor de esta clave.",
  "Daily limit (prompts)": "Límite diario (prompts)",
  "Retention (days)": "Conservación (días)",
  "Show employee names": "Mostrar los nombres de los empleados",
  "Also check earlier prompts": "Comprobar también los prompts anteriores",
  "Starts 24 hours after a person's first check. Earlier prompts use at most half of the daily limit, less what new prompts used that day. If new prompts use half every day, raise the limit.":
    "Empieza 24 horas después de la primera comprobación de una persona. Los prompts anteriores usan como máximo la mitad del límite diario, menos lo que hayan usado los prompts nuevos ese día. Si los prompts nuevos usan la mitad cada día, aumenta el límite.",
  "Earlier prompts count toward the daily limit. Once it is reached, new prompts wait until the next day, so a busy day can need a higher limit.":
    "Los prompts anteriores cuentan para el límite diario. Cuando se alcanza, los prompts nuevos esperan hasta el día siguiente, así que un día con mucha actividad puede necesitar un límite más alto.",
  "People who left a team and came back can be left out. For people added after Copilot usage was turned on or connected again, prompts from before that are left out.":
    "Las personas que dejaron un equipo y volvieron pueden quedar excluidas. Para las personas añadidas después de volver a activar o conectar el uso de Copilot, se excluyen los prompts anteriores a ese momento.",
  "Prompts sent before checking began for a person are not checked.":
    "Los prompts enviados antes del inicio de las comprobaciones de una persona no se comprueban.",
  "Check earlier prompts?": "¿Comprobar los prompts anteriores?",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to {provider}. This also goes for people who join these teams later.":
    "Los prompts que las personas de los equipos elegidos enviaron en los {days} días anteriores al inicio de las comprobaciones se enviarán a {provider}. Esto también se aplica a quienes se unan a esos equipos más adelante.",
  "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to the provider of your LLM key. This also goes for people who join these teams later.":
    "Los prompts que las personas de los equipos elegidos enviaron en los {days} días anteriores al inicio de las comprobaciones se enviarán al proveedor de tu clave LLM. Esto también se aplica a quienes se unan a esos equipos más adelante.",
  "Continue only if you have told your employees that earlier prompts are checked too.":
    "Continúa solo si has informado a tus empleados de que también se comprueban los prompts anteriores.",
  "We told them, check earlier prompts": "Les hemos informado, comprobar los anteriores",
  "Findings show who was involved. Check whether you need to agree this with a works council first.":
    "Los hallazgos muestran quién estuvo implicado. Comprueba si antes debes acordarlo con un comité de empresa.",
  "Save settings": "Guardar configuración",
  "Enter the group's object id, a UUID from Microsoft Entra":
    "Introduce el ID de objeto del grupo, un UUID de Microsoft Entra",
  "Each group can be added only once": "Cada grupo solo se puede añadir una vez",
  "Give each team a name of 1 to 120 characters":
    "Asigna a cada equipo un nombre de 1 a 120 caracteres",
  "{name} added.": "{name}: añadido.",
  "{name} removed.": "{name}: eliminado.",
  "{name} is now team {position} of {total}.": "{name} es ahora el equipo {position} de {total}.",
  "Could not check this team. Try again.": "No se pudo comprobar este equipo. Inténtalo de nuevo.",
  "Teams saved.": "Equipos guardados.",
  "Period": "Periodo",
  "Last 24 hours": "Últimas 24 horas",
  "All time": "Todo el tiempo",
  "Prompts by app": "Prompts por aplicación",
  "Prompts by team": "Prompts por equipo",
  "No prompts in this period": "No hay prompts en este periodo",
  "Read from Microsoft on {date}.": "Leído de Microsoft el {date}.",
  "People left out, because a report reads up to 50 people: {count}.":
    "Personas omitidas, porque un informe lee hasta 50 personas: {count}.",
  "Employee": "Empleado",
  "App": "Aplicación",
  "Search prompts or people": "Buscar prompts o personas",
  "Search prompts": "Buscar prompts",
  "All apps": "Todas las aplicaciones",
  "All teams": "Todos los equipos",
  "No prompts match these filters": "Ningún prompt coincide con estos filtros",
  "Refresh": "Actualizar",
  "Open Microsoft 365 Copilot": "Abrir Microsoft 365 Copilot",
  "See how the teams you chose use Microsoft 365 Copilot.":
    "Vea cómo usan Microsoft 365 Copilot los equipos elegidos.",
  "Copilot settings": "Configuración de Copilot",
  "Microsoft 365 is not connected. Connect it in Copilot settings.":
    "Microsoft 365 no está conectado. Conéctelo en la configuración de Copilot.",
  "No teams yet. Add one in Copilot settings.":
    "Aún no hay equipos. Añada uno en la configuración de Copilot.",
  "Reads the last 24 hours from Microsoft.": "Lee las últimas 24 horas desde Microsoft.",
  "Reads the last 7 days from Microsoft.": "Lee los últimos 7 días desde Microsoft.",
  "Reads the last 30 days from Microsoft.": "Lee los últimos 30 días desde Microsoft.",
  "Reads all time, as far back as Microsoft still keeps prompts.":
    "Lee todo el tiempo disponible, es decir, los prompts que Microsoft aún conserva.",
  "Add and save a team first": "Primero añada y guarde un equipo",
  "Could not read the prompts. Try again.": "No se pudieron leer los prompts. Inténtelo de nuevo.",
  "Copilot Chat": "Chat de Copilot",
  "Team not shown": "Equipo no mostrado",
  "This list holds only the newest prompts of this period: {count} of {total}.":
    "Esta lista contiene solo los prompts más recientes de este periodo: {count} de {total}.",
  "(no text)": "(sin texto)",
  "Could not save the teams. Try again.": "No se pudieron guardar los equipos. Inténtalo de nuevo.",
  "Teams": "Equipos",
  "Connect Microsoft 365 to choose the teams.": "Conecta Microsoft 365 para elegir los equipos.",
  "A person in several groups counts in the first one on this list.":
    "Una persona en varios grupos cuenta en el primero de esta lista.",
  "You can change the teams once Microsoft 365 is connected again.":
    "Podrás cambiar los equipos cuando Microsoft 365 vuelva a estar conectado.",
  "No teams yet. Nobody is covered.": "Aún no hay equipos. Nadie está incluido.",
  "{count} member": "{count} miembro",
  "{count} members": "{count} miembros",
  "Check members": "Comprobar miembros",
  "Check members of {name}": "Comprobar miembros de {name}",
  "Checking the members of {name}...": "Comprobando los miembros de {name}...",
  "You can cover up to 20 teams.": "Puedes incluir hasta 20 equipos.",
  "Group object ID": "ID de objeto del grupo",
  "Add team": "Añadir equipo",
  "Save teams": "Guardar equipos",
  "This report saves nothing in VerifyWise, and each view is recorded in the audit log. Prompts can contain personal information.":
    "Este informe no guarda nada en VerifyWise, y cada consulta queda registrada en el registro de auditoría. Los prompts pueden contener datos personales.",
  "Automatic checks": "Comprobación automática",
  "A sync reads the new prompts of your teams, and earlier ones if the settings include them. It sends them to the provider of your LLM key to check them, up to the daily limit.":
    "Una sincronización lee los prompts nuevos de tus equipos y también los anteriores si la configuración los incluye. Los envía al proveedor de tu clave LLM para comprobarlos, hasta el límite diario.",
  "Shorten the retention?": "¿Acortar la conservación?",
  "You can change the period while the Copilot usage extension is on.":
    "Puedes cambiar el período mientras la extensión Uso de Copilot esté activada.",
  "Last sync:": "Última sincronización:",
  "The time limit was reached. The next sync goes on from there.":
    "Se alcanzó el límite de tiempo. La próxima sincronización continuará desde ahí.",
  "The daily limit was reached. The remaining prompts wait for the next day.":
    "Se alcanzó el límite diario. Los prompts restantes esperan al día siguiente.",
  "Copilot usage was turned off during the sync.":
    "La extensión Uso de Copilot se desactivó durante la sincronización.",
  "Microsoft 365 no longer has the group of at least one team.":
    "Microsoft 365 ya no tiene el grupo de al menos un equipo.",
  "Microsoft 365 no longer gives VerifyWise the permissions it needs. Connect again to restore them.":
    "Microsoft 365 ya no concede a VerifyWise los permisos necesarios. Vuelve a conectarlo para restablecerlos.",
  "Microsoft is temporarily unavailable. The next sync tries again.":
    "Microsoft no está disponible temporalmente. La próxima sincronización lo intentará de nuevo.",
  "Microsoft did not complete the request.": "Microsoft no completó la solicitud.",
  "The language model did not answer. Check the LLM key in the settings.":
    "El modelo de lenguaje no respondió. Comprueba la clave LLM en la configuración.",
  "Copilot usage is not set up completely. Check its settings.":
    "La extensión Uso de Copilot no está configurada por completo. Comprueba su configuración.",
  "The sync stopped because of an unexpected error.":
    "La sincronización se detuvo por un error inesperado.",
  "Another sync was running, so this one did not start.":
    "Había otra sincronización en curso, así que esta no se inició.",
  "The sync reported a problem.": "La sincronización notificó un problema.",
  "Microsoft 365 is not connected": "Microsoft 365 no está conectado",
  "Confirm the employee notice first": "Confirma primero el aviso a los empleados",
  "Add a team first": "Añade primero un equipo",
  "Choose an LLM key first": "Elige primero una clave LLM",
  "Turn on at least one sensitive use first": "Activa primero al menos un uso sensible",
  "Sync completed. No prompts were checked.":
    "Sincronización completada. No se comprobó ningún prompt.",
  "{count} prompt checked": "{count} prompt comprobado",
  "{count} prompts checked": "{count} prompts comprobados",
  "{count} prompt not checked": "{count} prompt sin comprobar",
  "{count} prompts not checked": "{count} prompts sin comprobar",
  "Delete records": "Eliminar registros",
  "Prompt checks stop, and the Copilot usage page and settings are hidden. Prompts not checked yet, and those sent while it is off, are never checked, even after you turn it on again. For people already being checked, prompts from before their first check still are, if the settings include them. For people added later, nothing from before you turn it on again is checked. The Microsoft 365 connection, teams, settings, sensitive uses and findings are kept.":
    "La comprobación de los prompts se detiene, y la página y la configuración de Copilot se ocultan. Los prompts aún sin comprobar y los enviados mientras está desactivada nunca se comprueban, ni siquiera al volver a activarla. Para las personas que ya se comprueban, los prompts anteriores a su primera comprobación se siguen comprobando, si la configuración los incluye. Para las personas añadidas más tarde, no se comprueba nada anterior a la reactivación. La conexión de Microsoft 365, los equipos, la configuración, los usos sensibles y los hallazgos se conservan.",
  "Domain": "Dominio",
  "Add domain": "Añadir dominio",
  "Email domains": "Dominios de correo",
  "People who type an email on these domains are sent to your single sign-on. Verify each domain with a DNS record.":
    "Las personas que escriben un correo de estos dominios son dirigidas a su inicio de sesión único. Verifique cada dominio con un registro DNS.",
  "No domains yet. Add the domain your people sign in with.":
    "Aún no hay dominios. Añada el dominio con el que inician sesión sus usuarios.",
  "Verified": "Verificado",
  "Verify": "Verificar",
  "Verify {domain}": "Verificar {domain}",
  "Remove {domain}": "Quitar {domain}",
  "Add this TXT record at your DNS provider, then select Verify.":
    "Añada este registro TXT en su proveedor de DNS y luego seleccione Verificar.",
  "Copy record name for {domain}": "Copiar el nombre del registro de {domain}",
  "Copy record value for {domain}": "Copiar el valor del registro de {domain}",
  "Last checked {time}:": "Última comprobación {time}:",
  "record not found.": "registro no encontrado.",
  "DNS lookup failed. Try again in a few minutes.":
    "La consulta DNS falló. Inténtelo de nuevo en unos minutos.",
  "another organization has verified this domain.": "otra organización ha verificado este dominio.",
  "Add and verify your email domain. The organization list on the login page is going away.":
    "Añada y verifique su dominio de correo. La lista de organizaciones de la página de inicio de sesión va a desaparecer.",
  "Another organization has verified {domain}. Single sign-on by that domain goes to that organization.":
    "Otra organización ha verificado {domain}. El inicio de sesión único por ese dominio lleva a esa organización.",
  "Remove domain": "Quitar dominio",
  "Remove {domain} from this organization?": "¿Quitar {domain} de esta organización?",
  "People on this domain will no longer find single sign-on from their email. They can still sign in with a password.":
    "Las personas de este dominio ya no encontrarán el inicio de sesión único desde su correo. Aún pueden iniciar sesión con una contraseña.",
  "The DNS record you added, if any, is no longer needed.":
    "El registro DNS que añadió, si lo hay, ya no es necesario.",
  "Enter a valid domain, like example.com": "Introduzca un dominio válido, como example.com",
  "Free email domains can't be used for single sign-on":
    "Los dominios de correo electrónico gratuitos no se pueden usar para el inicio de sesión único",
  "You can add up to 20 domains": "Puede añadir hasta 20 dominios",
  "This domain is already added": "Este dominio ya está añadido",
  "Domain not found": "Dominio no encontrado",
  "Could not add the domain": "No se pudo añadir el dominio",
  "Could not check the domain": "No se pudo comprobar el dominio",
  "Could not remove the domain": "No se pudo quitar el dominio",
  "Too many checks. Try again in a few minutes.":
    "Demasiadas comprobaciones. Inténtelo de nuevo en unos minutos.",
  "Could not load the email domains. Reload the page to try again.":
    "No se pudieron cargar los dominios de correo. Recargue la página para volver a intentarlo.",
  "No copy in the last 36 hours. Database cleanup waits until the copy catches up.":
    "Ninguna copia en las últimas 36 horas. La limpieza de la base de datos espera hasta que la copia se ponga al día.",
  "The last copy failed: {error}. Database cleanup waits until the copy catches up.":
    "La última copia falló: {error}. La limpieza de la base de datos espera hasta que la copia se ponga al día.",
  "Copied to your locked bucket through {time}.": "Copiado en su bucket bloqueado hasta {time}.",
  "Removed AI Gateway logs and audit records stay in your locked bucket. Cleanup waits for the copy.":
    "Los registros de AI Gateway y los registros de auditoría eliminados permanecen en su bucket bloqueado. La limpieza espera a la copia.",
  "Learn more": "Más información",
  "Nothing copied yet.": "Aún no se ha copiado nada.",
  "Copied to your locked bucket. Retention has since removed the newest copied entry.":
    "Copiado a su bucket bloqueado. La retención ha eliminado desde entonces la entrada copiada más reciente.",
  "Could not read the copy status.": "No se pudo leer el estado de la copia.",
};
