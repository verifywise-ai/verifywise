// shadowAi strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "Possible match": "Mögliche Übereinstimmung",
  "Checked": "Geprüft",
  "Not checked": "Nicht geprüft",
  "“Checked” means that the check raised nothing, for example because the prompt matches no sensitive use or the team has an approval.":
    "„Geprüft“ bedeutet, dass die Prüfung nichts ergeben hat, zum Beispiel weil der Prompt zu keiner sensiblen Nutzung passt oder das Team eine Genehmigung hat.",
  "Sensitive uses": "Sensible Nutzungen",
  "Could not load the sensitive uses.": "Die sensiblen Nutzungen konnten nicht geladen werden.",
  "Choose which uses of Copilot need approval or are not allowed. When a prompt clearly matches one and its team has no approval, VerifyWise opens a finding.":
    "Wählen Sie, welche Nutzungen von Copilot eine Genehmigung brauchen oder verboten sind. Passt ein Prompt zu einer davon und hat das Team keine Genehmigung, öffnet VerifyWise eine Feststellung.",
  "Add common examples": "Häufige Beispiele hinzufügen",
  "All common examples have been added already.":
    "Alle häufigen Beispiele wurden bereits hinzugefügt.",
  "Could not add the common examples. Try again.":
    "Die häufigen Beispiele konnten nicht hinzugefügt werden. Versuchen Sie es erneut.",
  "No sensitive uses yet. Add the uses of Copilot that are not allowed or need approval.":
    "Noch keine sensiblen Nutzungen. Fügen Sie die Nutzungen von Copilot hinzu, die verboten sind oder eine Genehmigung brauchen.",
  "Add sensitive use": "Sensible Nutzung hinzufügen",
  "Edit sensitive use": "Sensible Nutzung bearbeiten",
  "Delete sensitive use?": "Sensible Nutzung löschen?",
  "Describe one use of Copilot and choose its rule.":
    "Beschreiben Sie eine Nutzung von Copilot und wählen Sie die Regel dafür.",
  "Say what counts and what does not.": "Beschreiben Sie, was dazugehört und was nicht.",
  "Example prompts (up to 5, one per line)": "Beispiel-Prompts (bis zu 5, einer pro Zeile)",
  "{name} is no longer an Admin. Choose another owner.":
    "{name} ist kein Admin mehr. Wählen Sie eine andere verantwortliche Person.",
  "Could not load the policies.": "Die Richtlinien konnten nicht geladen werden.",
  "Check prompts": "Prompts prüfen",
  "Needs a description and an owner.": "Braucht eine Beschreibung und eine verantwortliche Person.",
  "Could not save the sensitive use. Try again.":
    "Die sensible Nutzung konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Choose an owner to switch this on":
    "Wählen Sie eine verantwortliche Person, um dies einzuschalten",
  "Active approvals": "Aktive Genehmigungen",
  "Approvals for {name}": "Genehmigungen für {name}",
  "Edit {name}": "{name} bearbeiten",
  "Delete {name}": "{name} löschen",
  "{name} and all its approvals will be deleted.":
    "{name} und alle zugehörigen Genehmigungen werden gelöscht.",
  "Not allowed": "Verboten",
  "Needs approval": "Genehmigung nötig",
  "Prompts from an approved team do not open a finding. Each approval needs a use case: the place to record why the work is allowed, who owns it and its risks. If that use case is rejected or waiting for approval, the approval does not count.":
    "Prompts eines genehmigten Teams öffnen keine Feststellung. Jede Genehmigung braucht einen Anwendungsfall: Dort halten Sie fest, warum die Arbeit erlaubt ist, wer dafür verantwortlich ist und welche Risiken sie hat. Ist dieser Anwendungsfall abgelehnt oder wartet er auf Genehmigung, zählt die Genehmigung nicht.",
  "No approvals yet.": "Noch keine Genehmigungen.",
  "Add approval": "Genehmigung hinzufügen",
  "Edit approval": "Genehmigung bearbeiten",
  "Delete approval": "Genehmigung löschen",
  "Delete approval?": "Genehmigung löschen?",
  "Edit the approval of {name}": "Genehmigung von {name} bearbeiten",
  "Delete the approval of {name}": "Genehmigung von {name} löschen",
  "If the use case is linked to the Copilot app, it stays linked.":
    "Ist der Anwendungsfall mit der Copilot-App verknüpft, bleibt er verknüpft.",
  "Could not delete it. Try again.": "Löschen nicht möglich. Versuchen Sie es erneut.",
  "Could not save the approval. Try again.":
    "Die Genehmigung konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "A use case that approves: {name}":
    "Ein Anwendungsfall, der diese sensible Nutzung genehmigt: {name}",
  "Saving links the use case to the Copilot app {name}, unless it is linked already.":
    "Beim Speichern wird der Anwendungsfall mit der Copilot-App {name} verknüpft, sofern er es noch nicht ist.",
  "The Copilot app must be chosen in Copilot settings before you save.":
    "Die Copilot-App muss in den Copilot-Einstellungen gewählt sein, bevor Sie speichern.",
  "Could not load the use cases.": "Die Anwendungsfälle konnten nicht geladen werden.",
  "The start date is not a valid date": "Das Startdatum ist kein gültiges Datum",
  "The end date is not a valid date": "Das Enddatum ist kein gültiges Datum",
  "Loading use cases...": "Anwendungsfälle werden geladen...",
  "No use cases can be linked yet": "Es können noch keine Anwendungsfälle verknüpft werden",
  "Team no longer covered": "Team nicht mehr erfasst",
  "End date": "Enddatum",
  "No end date": "Kein Enddatum",
  "Start and end dates use UTC time.": "Start- und Enddatum gelten in UTC-Zeit.",
  "The end date is before the start date": "Das Enddatum liegt vor dem Startdatum",
  "This sensitive use is not allowed, so no use case can approve it.":
    "Diese sensible Nutzung ist verboten, daher kann kein Anwendungsfall sie genehmigen.",
  "Choose the Copilot app in Copilot settings before you add an approval.":
    "Wählen Sie die Copilot-App in den Copilot-Einstellungen, bevor Sie eine Genehmigung hinzufügen.",
  "An Admin must choose the Copilot app in Copilot settings before you add an approval.":
    "Ein Admin muss die Copilot-App in den Copilot-Einstellungen wählen, bevor Sie eine Genehmigung hinzufügen.",
  "Open Copilot settings": "Copilot-Einstellungen öffnen",
  "Not started yet": "Noch nicht begonnen",
  "Ended": "Beendet",
  "Not linked to the Copilot app": "Nicht mit der Copilot-App verknüpft",
  "Use case waiting for approval": "Anwendungsfall wartet auf Genehmigung",
  "Use case rejected": "Anwendungsfall abgelehnt",
  "No effect": "Ohne Wirkung",
  "Use case you cannot open": "Anwendungsfall, den Sie nicht öffnen können",
  "Connect Microsoft 365 and choose the teams to cover. This is set up under Extensions.":
    "Verbinden Sie Microsoft 365 und wählen Sie die Teams aus. Die Einrichtung finden Sie unter Erweiterungen.",
  "Copilot settings": "Copilot-Einstellungen",
  "Promote to AI app": "Zu KI-App hochstufen",
  "departments": "Abteilungen",
  "Departments (comma-separated)": "Abteilungen (kommagetrennt)",
  "Version (optional)": "Version (optional)",
  "Connect data sources": "Datenquellen verbinden",
  "Create alert rule": "Benachrichtigungsregel erstellen",
  "Create rule": "Regel erstellen",
  "Start governance": "Governance starten",
  "Accessed tools with highest risk": "Genutzte Tools mit höchstem Risiko",
  "AI tool details": "KI-Tool-Details",
  "AI users": "KI-Nutzer",
  "AI users by department": "KI-Nutzer nach Abteilung",
  "Brief risk description": "Kurze Risikobeschreibung",
  "Categorize and govern": "Kategorisieren und steuern",
  "Common rules to start with": "Gängige Regeln für den Einstieg",
  "Cooldown period": "Abklingzeit",
  "Department-level insights": "Erkenntnisse auf Abteilungsebene",
  "Event count threshold": "Schwellenwert für Ereignisanzahl",
  "First detected": "Zuerst erkannt",
  "Governed": "Gesteuert",
  "Highest risk tool": "Tool mit höchstem Risiko",
  "Last seen": "Zuletzt gesehen",
  "Minimum risk score": "Minimale Risikobewertung",
  "Most accessed tools by events": "Am häufigsten genutzte Tools nach Ereignissen",
  "Most accessed tools by users": "Am häufigsten genutzte Tools nach Benutzern",
  "Most active department": "Aktivste Abteilung",
  "Risk score calculation": "Berechnung der Risikobewertung",
  "Find high-risk usage": "Risikoreiche Nutzung finden",
  "Syslog sources": "Syslog-Quellen",
  "Total events": "Ereignisse insgesamt",
  "Total prompts": "Prompts insgesamt",
  "Total users": "Benutzer insgesamt",
  "Trigger type": "Auslösertyp",
  "Trigger-based alerts": "Auslöserbasierte Benachrichtigungen",
  "Unique apps": "Eindeutige Apps",
  "What gets tracked?": "Was wird verfolgt?",
  "No AI tools detected yet. Connect a data source to monitor AI tool usage.":
    "Noch keine KI-Tools erkannt. Verbinden Sie eine Datenquelle, um die Nutzung von KI-Tools zu überwachen.",
  "No alerts have been triggered yet.": "Noch keine Benachrichtigungen ausgelöst.",
  "No rules configured yet. Create rules to automate alerts and enforce AI usage policies.":
    "Noch keine Regeln konfiguriert. Erstellen Sie Regeln, um Benachrichtigungen zu automatisieren und KI-Nutzungsrichtlinien durchzusetzen.",
  "No AI tool activity in the last 30 days. Activity appears here once a log source sends traffic that matches an AI tool.":
    "Keine KI-Tool-Aktivität in den letzten 30 Tagen. Aktivität erscheint hier, sobald eine Protokollquelle Datenverkehr sendet, der einem KI-Tool zugeordnet wird.",
  "Send proxy or firewall logs through the REST API or syslog (Settings). Traffic to known AI tools appears here.":
    "Senden Sie Proxy- oder Firewall-Protokolle über die REST-API oder Syslog (Einstellungen). Datenverkehr zu bekannten KI-Tools erscheint hier.",
  "Each tool gets a risk score from 0 to 100, recalculated nightly. Review the highest scores first.":
    "Jedes Tool erhält eine Risikobewertung von 0 bis 100, die jede Nacht neu berechnet wird. Prüfen Sie die höchsten Werte zuerst.",
  "Identify unauthorized tools": "Unautorisierte Tools identifizieren",
  "Risk scores show which users and departments use the riskiest AI tools.":
    "Risikobewertungen zeigen, welche Benutzer und Abteilungen die riskantesten KI-Tools nutzen.",
  "Get notified": "Benachrichtigt werden",
  'Turn on "Notify me" to get an in-app notification and an email when the rule fires. Every alert is also kept in the alert history.':
    "Aktivieren Sie „Mich benachrichtigen“, um eine In-App-Benachrichtigung und eine E-Mail zu erhalten, wenn die Regel auslöst. Jede Benachrichtigung wird außerdem im Benachrichtigungsverlauf gespeichert.",
  "See which departments have the highest AI tool usage. Identify teams that may need governance training or tool approvals.":
    "Erkennen, welche Abteilungen die höchste Nutzung von KI-Tools haben. Teams identifizieren, die möglicherweise Governance-Schulungen oder Tool-Genehmigungen benötigen.",
  "Select sensitivity level": "Sensitivitätsstufe auswählen",
  "Prompts and events per user and AI tool, grouped by the department your log source sends.":
    "Prompts und Ereignisse pro Benutzer und KI-Tool, gruppiert nach der Abteilung, die Ihre Protokollquelle sendet.",
  "Alert on any new AI tool, on use by Finance, Legal or HR, and on tools with a risk score of 70 or more.":
    "Benachrichtigen Sie bei jedem neuen KI-Tool, bei Nutzung durch Finanzen, Recht oder Personal und bei Tools mit einer Risikobewertung von 70 oder mehr.",
  "Give each tool a status, such as approved, under review or blocked, or start governance to add it to the model inventory.":
    "Geben Sie jedem Tool einen Status, etwa genehmigt, in Prüfung oder blockiert, oder starten Sie die Governance, um es in das Modellinventar aufzunehmen.",
  "Data formats": "Datenformate",
  "Data sources": "Datenquellen",
  "Limits and retention": "Limits und Aufbewahrung",
  "Manage API keys for the REST API and syslog sources for proxy and firewall logs, and set the rate limit and data retention for Shadow AI.":
    "API-Schlüssel für die REST-API und Syslog-Quellen für Proxy- und Firewall-Protokolle verwalten sowie Ratenbegrenzung und Datenaufbewahrung für Schatten-KI festlegen.",
  "Overview of Shadow AI activity across your organization. See summary metrics, top tools by usage, risk rankings, and department breakdown at a glance.":
    "Übersicht der Schatten-KI-Aktivität in Ihrer Organisation. Zusammenfassende Kennzahlen, meistgenutzte Tools, Risiko-Rankings und Abteilungsaufschlüsselung auf einen Blick sehen.",
  "Fire an alert on a new tool, a usage threshold, a sensitive department, a blocked attempt, a high risk score or a new user.":
    "Lösen Sie eine Benachrichtigung aus bei einem neuen Tool, einem Nutzungsschwellenwert, einer sensiblen Abteilung, einem blockierten Zugriffsversuch, einer hohen Risikobewertung oder einem neuen Benutzer.",
  "e.g., 100": "z. B. 100",
  "e.g., 4.0": "z. B. 4.0",
  "e.g., 70": "z. B. 70",
  "e.g., Alert on new AI tools": "z. B. Benachrichtigung bei neuen KI-Tools",
  "e.g., ChatGPT": "z. B. ChatGPT",
  "e.g., Finance, Legal, HR": "z. B. Finanzen, Rechtsabteilung, HR",
  "e.g., OpenAI": "z. B. OpenAI",
  "Trigger": "Auslöser",
  "Monitor individual user and department-level AI tool usage across your organization. Track prompts, identify high-risk users, and review activity by department.":
    "Überwachen Sie die Nutzung von KI-Tools auf Benutzer- und Abteilungsebene in Ihrer gesamten Organisation. Verfolgen Sie Prompts, identifizieren Sie Hochrisiko-Benutzer und prüfen Sie die Aktivität nach Abteilung.",
  "View and manage all AI tools detected in your organization's network traffic. Review risk scores, update tool statuses, and start formal governance for any discovered tool.":
    "Sehen und verwalten Sie alle in Ihrem Netzwerkverkehr erkannten KI-Tools. Prüfen Sie Risikobewertungen, aktualisieren Sie Tool-Status und starten Sie die formelle Governance für jedes entdeckte Tool.",
  "Configure alert rules to get notified about Shadow AI activity. Set triggers for new tool detection, usage thresholds, sensitive department usage, and more.":
    "Konfigurieren Sie Alarmregeln, um über Schatten-KI-Aktivität benachrichtigt zu werden. Legen Sie Auslöser für neu erkannte Tools, Nutzungsschwellen, Nutzung in sensiblen Abteilungen und mehr fest.",
  "API key created successfully": "API-Schlüssel erfolgreich erstellt",
  "Automatically create a lifecycle entry for this model":
    "Automatisch einen Lebenszykluseintrag für dieses Modell erstellen",
  "Copy this key now. You won't be able to see it again.":
    "Kopieren Sie diesen Schlüssel jetzt. Sie können ihn nicht mehr einsehen.",
  "Field mapping": "Feldzuordnung",
  "Go to AI tools": "Zu KI-Tools",
  "Governance owner": "Governance-Verantwortlicher",
  "How each parser maps source fields to the normalized event schema:":
    "Wie jeder Parser Quellfelder auf das normalisierte Ereignisschema abbildet:",
  "No API keys created yet": "Noch keine API-Schlüssel erstellt",
  "No data available for this period": "Keine Daten für diesen Zeitraum verfügbar",
  "No rate limit applied": "Keine Ratenbegrenzung angewendet",
  "No syslog sources configured": "Keine Syslog-Quellen konfiguriert",
  "No tool usage recorded": "Keine Tool-Nutzung aufgezeichnet",
  "POST /api/v1/shadow-ai/events": "POST /api/v1/shadow-ai/events",
  "REST API event schema": "REST-API-Ereignisschema",
  "Risk assessment (optional)": "Risikobewertung (optional)",
  "Start lifecycle review": "Lebenszyklus-Überprüfung starten",
  "Syslog format examples": "Syslog-Formatbeispiele",
  "This will stop processing events from this source.":
    "Dies stoppt die Verarbeitung von Ereignissen aus dieser Quelle.",
  "User not found": "Benutzer nicht gefunden",
  "View full integration guide": "Vollständigen Integrationsleitfaden anzeigen",
  "View integration guide": "Integrationsleitfaden anzeigen",
  "View setup instructions": "Einrichtungsanweisungen anzeigen",
  "X-API-Key": "X-API-Key",
  "AI usage aggregated by department": "KI-Nutzung aggregiert nach Abteilung",
  "Configure alerts for Shadow AI activity": "Warnungen für Shadow-AI-Aktivität konfigurieren",
  "Detected": "Erkannt",
  "Failed to start governance.": "Starten der Governance fehlgeschlagen.",
  "Failed to update rule": "Aktualisieren der Regel fehlgeschlagen",
  "Fired at": "Ausgelöst um",
  "Individual user AI tool usage and risk scores":
    "Einzelne KI-Tool-Nutzung und Risikobewertungen pro Nutzer",
  "Past alerts triggered by your rules":
    "Vergangene Warnungen, die durch Ihre Regeln ausgelöst wurden",
  "Recent tools": "Aktuelle Tools",
  "Rule": "Regel",
  "Rule created successfully": "Regel erfolgreich erstellt",
  "Rule deleted successfully": "Regel erfolgreich gelöscht",
  "Rules & alerts": "Regeln & Warnungen",
  "This action cannot be undone. All alert history for this rule will be preserved.":
    "Diese Aktion kann nicht rückgängig gemacht werden. Der gesamte Warnungsverlauf für diese Regel wird beibehalten.",
  "This action cannot be undone. Any integrations using this key will stop working.":
    "Diese Aktion kann nicht rückgängig gemacht werden. Alle Integrationen, die diesen Schlüssel verwenden, funktionieren nicht mehr.",
  "This will permanently remove this API key record. This action cannot be undone.":
    "Dies entfernt diesen API-Schlüssel-Datensatz dauerhaft. Diese Aktion kann nicht rückgängig gemacht werden.",
  "Top tool": "Top-Tool",
  "e.g., 203.0.113.7": "z. B. 203.0.113.7",
  "In IP-only mode, log lines without a key are matched by this IP.":
    "Im Nur-IP-Modus werden Logzeilen ohne Schlüssel über diese IP zugeordnet.",
  "Could not copy. Select the key and copy it by hand.":
    "Kopieren nicht möglich. Markieren Sie den Schlüssel und kopieren Sie ihn manuell.",
  'Remove "{name}"?': "„{name}“ entfernen?",
  // Shadow AI syslog sources
  "Allowed sender IP (optional)": "Zulässige Absender-IP (optional)",
  "Allowed sender IP": "Zulässige Absender-IP",
  "Last received": "Zuletzt empfangen",
  "Dropped": "Verworfen",
  "Last drop reason": "Letzter Verwerfungsgrund",
  "Parser": "Parser",
  "No key yet": "Noch kein Schlüssel",
  "Generate key": "Schlüssel erzeugen",
  "Regenerate key": "Schlüssel neu erzeugen",
  "Not an IP address. Clear it or enter the sender's IP.":
    "Keine IP-Adresse. Leeren Sie das Feld oder geben Sie die IP des Absenders ein.",
  "No user email in the log line": "Keine Benutzer-E-Mail in der Logzeile",
  "No destination host in the log line": "Kein Zielhost in der Logzeile",
  "Line does not match the parser type": "Die Zeile passt nicht zum Parser-Typ",
  "Sent from an IP that isn't allowed or is shared with another source":
    "Von einer IP gesendet, die nicht zulässig ist oder mit einer anderen Quelle geteilt wird",
  "Over the hourly event limit": "Stündliches Ereignislimit überschritten",
  "Unknown reason": "Unbekannter Grund",
  "Syslog listener failed to start. Check the server log.":
    "Der Syslog-Listener konnte nicht starten. Prüfen Sie das Server-Log.",
  "Syslog listener is off. Set SHADOW_AI_SYSLOG_ENABLED=true on the server to turn it on.":
    "Der Syslog-Listener ist aus. Setzen Sie SHADOW_AI_SYSLOG_ENABLED=true auf dem Server, um ihn einzuschalten.",
  "Syslog listener is on. Send to {host}:{port} over TLS.":
    "Der Syslog-Listener ist an. Senden Sie per TLS an {host}:{port}.",
  "Syslog listener is on. Send to {host}:{port} over plain TCP.":
    "Der Syslog-Listener ist an. Senden Sie per einfachem TCP an {host}:{port}.",
  "Enter an IPv4 or IPv6 address.": "Geben Sie eine IPv4- oder IPv6-Adresse ein.",
  "Could not add the source. Try again.":
    "Die Quelle konnte nicht hinzugefügt werden. Versuchen Sie es erneut.",
  "Could not save the source. Try again.":
    "Die Quelle konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Could not remove the source. Try again.":
    "Die Quelle konnte nicht entfernt werden. Versuchen Sie es erneut.",
  "Could not generate a key. Try again.":
    "Der Schlüssel konnte nicht erzeugt werden. Versuchen Sie es erneut.",
  "Your source key": "Ihr Quellenschlüssel",
  "Add this to the start or end of each line in the sender's log format":
    "Fügen Sie dies am Anfang oder Ende jeder Zeile im Logformat des Absenders hinzu",
  "Copy log format line": "Logformat-Zeile kopieren",
  "Regenerate key for {name}?": "Schlüssel für {name} neu erzeugen?",
  "The current key stops working within a minute. Update every sender that uses it.":
    "Der aktuelle Schlüssel funktioniert innerhalb einer Minute nicht mehr. Aktualisieren Sie jeden Absender, der ihn verwendet.",
  "Edit source": "Quelle bearbeiten",
  "Remove source": "Quelle entfernen",
  "Highest risk score (0–100) among the AI tools this user accessed. Tool scores are recalculated nightly.":
    "Höchste Risikobewertung (0–100) unter den KI-Tools, auf die dieser Benutzer zugegriffen hat. Tool-Bewertungen werden jede Nacht neu berechnet.",
  "Highest risk score (0–100) among the AI tools this department accessed. Tool scores are recalculated nightly.":
    "Höchste Risikobewertung (0–100) unter den KI-Tools, auf die diese Abteilung zugegriffen hat. Tool-Bewertungen werden jede Nacht neu berechnet.",
  "API keys authenticate events sent to the REST API from a SIEM, script or browser extension. Syslog sources use their own keys.":
    "API-Schlüssel authentifizieren Ereignisse, die von einem SIEM, einem Skript oder einer Browsererweiterung an die REST-API gesendet werden. Syslog-Quellen verwenden eigene Schlüssel.",
  '"blocked" if the proxy refused the request. Any other value is stored as "allowed"':
    '"blocked", wenn der Proxy die Anfrage abgelehnt hat. Jeder andere Wert wird als "allowed" gespeichert',
  'Every line must start or end with vw_source=<key>, using its syslog source\'s key. A Netskope JSON object can carry it as a top-level "vw_source" member instead. An RFC 3164 or RFC 5424 header is removed before parsing. One example line per parser:':
    'Jede Zeile muss mit vw_source=<key> beginnen oder enden, mit dem Schlüssel ihrer Syslog-Quelle. Ein Netskope-JSON-Objekt kann ihn stattdessen als Mitglied "vw_source" auf oberster Ebene enthalten. Ein RFC-3164- oder RFC-5424-Header wird vor dem Parsen entfernt. Eine Beispielzeile pro Parser:',
  "Could not load this page.": "Diese Seite konnte nicht geladen werden.",
  "You can change the Copilot settings. Only an Admin can see the results here.":
    "Sie können die Copilot-Einstellungen ändern. Nur Admins können hier die Ergebnisse sehen.",
  "Could not load the overview.": "Die Übersicht konnte nicht geladen werden.",
  "No check has finished since Microsoft 365 was connected, so there are no numbers yet. Checks are started in Copilot settings, by hand or on a schedule.":
    "Seit der Verbindung mit Microsoft 365 wurde noch keine Prüfung abgeschlossen, daher gibt es noch keine Zahlen. Prüfungen werden in den Copilot-Einstellungen gestartet, von Hand oder nach Zeitplan.",
  "Microsoft 365 no longer has the groups of these teams: {names}.":
    "In Microsoft 365 gibt es die Gruppen dieser Teams nicht mehr: {names}.",
  "More prompts may be waiting.": "Es können noch weitere Prompts warten.",
  "Last {days} days: {checked} prompt checked, {notChecked} not checked.":
    "Letzte {days} Tage: {checked} Prompt geprüft, {notChecked} nicht geprüft.",
  "Last {days} days: {checked} prompts checked, {notChecked} not checked.":
    "Letzte {days} Tage: {checked} Prompts geprüft, {notChecked} nicht geprüft.",
  "Prompts checked": "Geprüfte Prompts",
  "Prompts not checked": "Nicht geprüfte Prompts",
  "Possible reasons: a prompt waited more than 7 days, for example because of the daily limit, the language model gave no usable answer, or a sensitive use was changed during the check.":
    "Mögliche Gründe: Ein Prompt hat mehr als 7 Tage gewartet, zum Beispiel wegen des Tageslimits, das Sprachmodell gab keine brauchbare Antwort, oder eine sensible Nutzung wurde während der Prüfung geändert.",
  "Prompts read per day": "Gelesene Prompts pro Tag",
  "Other teams": "Andere Teams",
  "Each prompt counts on the day a check read it (UTC), which can be later than the day it was sent.":
    "Jeder Prompt zählt an dem Tag, an dem eine Prüfung ihn gelesen hat (UTC). Das kann später sein als der Tag, an dem er gesendet wurde.",
  "“Other teams” are teams that are no longer covered and, with employee names off, teams of fewer than 5 people.":
    "„Andere Teams“ sind Teams, die nicht mehr erfasst werden, und bei ausgeblendeten Namen der Mitarbeitenden auch Teams mit weniger als 5 Personen.",
  "People whose prompts Microsoft did not give: {count}.":
    "Personen, deren Prompts Microsoft nicht geliefert hat: {count}.",
  "Open findings: {count}": "Offene Feststellungen: {count}",
  "Open findings: {count}. See the Prompts tab for the prompts behind them.":
    "Offene Feststellungen: {count}. Die zugehörigen Prompts finden Sie im Tab „Prompts“.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are never checked.":
    "Die Prüfung beginnt mit dem ersten Prüflauf, der eine Person in einem ausgewählten Team findet. Früher gesendete Prompts werden nie geprüft.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent in the {days} days before that are checked too. People who left a team and came back can be left out.":
    "Die Prüfung beginnt mit dem ersten Prüflauf, der eine Person in einem ausgewählten Team findet. Prompts aus den {days} Tagen davor werden ebenfalls geprüft. Personen, die ein Team verlassen haben und zurückgekehrt sind, können ausgenommen sein.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are checked only while the settings include them.":
    "Die Prüfung beginnt mit dem ersten Prüflauf, der eine Person in einem ausgewählten Team findet. Früher gesendete Prompts werden nur geprüft, solange die Einstellungen sie einschließen.",
  "Not all of these were checked yet: this starts 24 hours after a person's first check, and new prompts go first.":
    "Noch nicht alle davon wurden geprüft: Dies beginnt 24 Stunden nach der ersten Prüfung einer Person, und neue Prompts gehen vor.",
  "For some people the time before is shorter: it does not go back beyond the moment Copilot usage was turned on or connected again.":
    "Bei einigen Personen ist die Zeit davor kürzer: Sie reicht nicht weiter zurück als bis zu dem Moment, in dem Copilot-Nutzung erneut eingeschaltet oder verbunden wurde.",
  "This does not mean that there was no sensitive use: some use is never checked.":
    "Das bedeutet nicht, dass es keine sensible Nutzung gab: Ein Teil der Nutzung wird nie geprüft.",
  "People, by their latest check": "Personen, nach ihrer letzten Prüfung",
  "Not shown for small groups": "Für kleine Gruppen nicht angezeigt",
  "No numbers yet": "Noch keine Zahlen",
  "about {count}": "etwa {count}",
  "In the chosen teams": "In den ausgewählten Teams",
  "New prompts read": "Neue Prompts gelesen",
  "No new prompts": "Keine neuen Prompts",
  "Not readable": "Nicht lesbar",
  "Microsoft did not give their prompts.": "Microsoft hat ihre Prompts nicht bereitgestellt.",
  "Check not finished": "Prüfung nicht abgeschlossen",
  "They are tried again at the next check.": "Bei der nächsten Prüfung wird es erneut versucht.",
  "They wait for the next check.": "Sie warten auf die nächste Prüfung.",
  "Last finished check: {date}": "Letzte abgeschlossene Prüfung: {date}",
  "Never covered: people outside the chosen teams, Copilot Studio agents, personal Copilot accounts, and Copilot experiences that do not save history. People without a Microsoft 365 Copilot licence may be missing.":
    "Nie erfasst: Personen außerhalb der ausgewählten Teams, Copilot-Studio-Agenten, private Copilot-Konten und Copilot-Funktionen, die keinen Verlauf speichern. Personen ohne Microsoft-365-Copilot-Lizenz können fehlen.",
  "Prompts are not being checked. This needs a Microsoft 365 connection, the confirmed employee notice, at least one team, an LLM key and at least one sensitive use that is switched on.":
    "Prompts werden derzeit nicht geprüft. Dafür braucht es eine Microsoft-365-Verbindung, die bestätigte Information der Mitarbeitenden, mindestens ein Team, einen LLM-Schlüssel und mindestens eine eingeschaltete sensible Nutzung.",
  "Choose Prompts to read recent prompts from Microsoft 365. Each view is recorded in the audit log.":
    "Wählen Sie Prompts, um aktuelle Prompts aus Microsoft 365 zu lesen. Jede Ansicht wird im Audit-Protokoll festgehalten.",
  "The last finished check was not complete.":
    "Die letzte abgeschlossene Prüfung war nicht vollständig.",
  "The last finished check ended early.": "Die letzte abgeschlossene Prüfung endete vorzeitig.",
  "Prompts not checked by then, and those sent while it was off, are never checked.":
    "Bis dahin nicht geprüfte Prompts und solche, die während der Abschaltung gesendet wurden, werden nie geprüft.",
  "Prompts from before checking began still are, because the settings include them.":
    "Prompts aus der Zeit vor Beginn der Prüfung werden weiterhin geprüft, weil die Einstellungen sie einschließen.",
  "The latest check failed, so the newest prompts may not be checked yet.":
    "Die neueste Prüfung ist fehlgeschlagen, daher sind die neuesten Prompts möglicherweise noch nicht geprüft.",
  "Automatic checks are off: checks run only when somebody starts them.":
    "Die automatische Prüfung ist ausgeschaltet: Geprüft wird nur, wenn jemand eine Prüfung startet.",
  "The last finished check was more than 7 days ago. New prompts that wait longer than 7 days are skipped, so some may never be checked.":
    "Die letzte abgeschlossene Prüfung liegt mehr als 7 Tage zurück. Neue Prompts, die länger als 7 Tage warten, werden übersprungen, daher werden manche möglicherweise nie geprüft.",
  "“Not checked” counts only prompts that were read. Prompts not read yet, and those of people who are not readable, are in neither number.":
    "„Nicht geprüft“ zählt nur Prompts, die gelesen wurden. Noch nicht gelesene Prompts und die von nicht lesbaren Personen sind in keiner der beiden Zahlen enthalten.",
  "Findings": "Feststellungen",
  "View findings": "Feststellungen ansehen",
  "Could not load the findings.": "Die Feststellungen konnten nicht geladen werden.",
  "No findings yet": "Noch keine Feststellungen",
  "No open findings": "Keine offenen Feststellungen",
  "No findings match these filters": "Keine Feststellung passt zu diesen Filtern",
  "A finding means that prompts of a team matched a sensitive use without an approval. A language model makes the match and can be wrong, so talk to the team first.":
    "Eine Feststellung bedeutet, dass Prompts eines Teams zu einer sensiblen Nutzung ohne Genehmigung passen. Ein Sprachmodell trifft diese Zuordnung und kann sich irren. Sprechen Sie deshalb zuerst mit dem Team.",
  "Search sensitive uses or teams": "Sensible Nutzungen oder Teams suchen",
  "This list holds only the first {count} of {total} findings.":
    "Diese Liste enthält nur die ersten {count} von {total} Feststellungen.",
  "Sensitive use": "Sensible Nutzung",
  "Details of {name}, {team}": "Details zu {name}, {team}",
  "Fewer than 5": "Weniger als 5",
  "First seen": "Zuerst gesehen",
  "The sensitive use was deleted": "Die sensible Nutzung wurde gelöscht",
  "Dismiss finding": "Feststellung verwerfen",
  "Select a reason": "Grund auswählen",
  "The prompts do not match this sensitive use":
    "Die Prompts passen nicht zu dieser sensiblen Nutzung",
  "Fictional or test data": "Fiktive Daten oder Testdaten",
  "Acceptable use": "Zulässige Nutzung",
  "This closes the finding. VerifyWise keeps checking this sensitive use, so later prompts can open a new one.":
    "Damit wird die Feststellung geschlossen. VerifyWise prüft diese sensible Nutzung weiter, sodass spätere Prompts eine neue Feststellung auslösen können.",
  "Could not dismiss the finding. Try again.":
    "Die Feststellung konnte nicht verworfen werden. Versuchen Sie es erneut.",
  "The finding was dismissed.": "Die Feststellung wurde verworfen.",
  "Dismissed: the prompts do not match this sensitive use":
    "Verworfen: Die Prompts passen nicht zu dieser sensiblen Nutzung",
  "Dismissed: fictional or test data": "Verworfen: fiktive Daten oder Testdaten",
  "Dismissed: acceptable use": "Verworfen: zulässige Nutzung",
  "Dismissed: other reason": "Verworfen: anderer Grund",
  "Apps": "Apps",
  "Could not load the details.": "Die Details konnten nicht geladen werden.",
  "The flagged prompts behind this finding are no longer stored, so apps and employees are not shown.":
    "Die markierten Prompts zu dieser Feststellung sind nicht mehr gespeichert. Apps und Mitarbeitende werden deshalb nicht angezeigt.",
  "Apps are not shown because fewer than 5 people were involved.":
    "Apps werden nicht angezeigt, weil weniger als 5 Personen beteiligt waren.",
  "Employee names are turned off in Copilot settings.":
    "Die Namen der Mitarbeitenden sind in den Copilot-Einstellungen ausgeschaltet.",
  "Apps and employees count only the prompts that are still stored: {count} of {total}.":
    "Bei Apps und Mitarbeitenden zählen nur die Prompts, die noch gespeichert sind: {count} von {total}.",
  "Employees": "Mitarbeitende",
  "Name not known": "Name nicht bekannt",
  "Their prompts matched this sensitive use. That does not mean that they broke a rule.":
    "Ihre Prompts passen zu dieser sensiblen Nutzung. Das bedeutet nicht, dass sie gegen eine Regel verstoßen haben.",
};

export const fr: Record<string, string> = {
  "Possible match": "Correspondance possible",
  "Checked": "Vérifié",
  "Not checked": "Non vérifié",
  "“Checked” means that the check raised nothing, for example because the prompt matches no sensitive use or the team has an approval.":
    "« Vérifié » signifie que le contrôle n'a rien relevé, par exemple parce que le prompt ne correspond à aucun usage sensible ou que l'équipe a une approbation.",
  "Sensitive uses": "Usages sensibles",
  "Could not load the sensitive uses.": "Impossible de charger les usages sensibles.",
  "Choose which uses of Copilot need approval or are not allowed. When a prompt clearly matches one and its team has no approval, VerifyWise opens a finding.":
    "Choisissez les usages de Copilot qui exigent une approbation ou qui sont interdits. Quand un prompt correspond à l'un d'eux et que l'équipe n'a pas d'approbation, VerifyWise ouvre un constat.",
  "Add common examples": "Ajouter des exemples courants",
  "All common examples have been added already.":
    "Tous les exemples courants ont déjà été ajoutés.",
  "Could not add the common examples. Try again.":
    "Impossible d'ajouter les exemples courants. Réessayez.",
  "No sensitive uses yet. Add the uses of Copilot that are not allowed or need approval.":
    "Aucun usage sensible pour l'instant. Ajoutez les usages de Copilot qui sont interdits ou qui exigent une approbation.",
  "Add sensitive use": "Ajouter un usage sensible",
  "Edit sensitive use": "Modifier l'usage sensible",
  "Delete sensitive use?": "Supprimer l'usage sensible ?",
  "Describe one use of Copilot and choose its rule.":
    "Décrivez un usage de Copilot et choisissez sa règle.",
  "Say what counts and what does not.":
    "Précisez ce qui en fait partie et ce qui n'en fait pas partie.",
  "Example prompts (up to 5, one per line)": "Exemples de prompts (jusqu'à 5, un par ligne)",
  "{name} is no longer an Admin. Choose another owner.":
    "{name} n'est plus administrateur. Choisissez un autre responsable.",
  "Could not load the policies.": "Impossible de charger les politiques.",
  "Check prompts": "Vérifier les prompts",
  "Needs a description and an owner.": "Nécessite une description et un responsable.",
  "Could not save the sensitive use. Try again.":
    "Impossible d'enregistrer l'usage sensible. Réessayez.",
  "Choose an owner to switch this on": "Choisissez un responsable pour activer cet usage",
  "Active approvals": "Approbations actives",
  "Approvals for {name}": "Approbations pour {name}",
  "Edit {name}": "Modifier {name}",
  "Delete {name}": "Supprimer {name}",
  "{name} and all its approvals will be deleted.":
    "{name} et toutes ses approbations seront supprimés.",
  "Not allowed": "Interdit",
  "Needs approval": "Approbation requise",
  "Prompts from an approved team do not open a finding. Each approval needs a use case: the place to record why the work is allowed, who owns it and its risks. If that use case is rejected or waiting for approval, the approval does not count.":
    "Les prompts d'une équipe approuvée n'ouvrent pas de constat. Chaque approbation exige un cas d'usage : c'est là que vous indiquez pourquoi le travail est autorisé, qui en est responsable et quels sont ses risques. Si ce cas d'usage est refusé ou en attente d'approbation, l'approbation ne compte pas.",
  "No approvals yet.": "Aucune approbation pour l'instant.",
  "Add approval": "Ajouter une approbation",
  "Edit approval": "Modifier l'approbation",
  "Delete approval": "Supprimer l'approbation",
  "Delete approval?": "Supprimer l'approbation ?",
  "Edit the approval of {name}": "Modifier l'approbation de {name}",
  "Delete the approval of {name}": "Supprimer l'approbation de {name}",
  "If the use case is linked to the Copilot app, it stays linked.":
    "Si le cas d'usage est lié à l'application Copilot, il le reste.",
  "Could not delete it. Try again.": "Suppression impossible. Réessayez.",
  "Could not save the approval. Try again.": "Impossible d'enregistrer l'approbation. Réessayez.",
  "A use case that approves: {name}": "Un cas d'usage qui approuve : {name}",
  "Saving links the use case to the Copilot app {name}, unless it is linked already.":
    "L'enregistrement lie le cas d'usage à l'application Copilot {name}, s'il ne l'est pas déjà.",
  "The Copilot app must be chosen in Copilot settings before you save.":
    "L'application Copilot doit être choisie dans les paramètres de Copilot avant l'enregistrement.",
  "Could not load the use cases.": "Impossible de charger les cas d'usage.",
  "The start date is not a valid date": "La date de début n'est pas une date valide",
  "The end date is not a valid date": "La date de fin n'est pas une date valide",
  "Loading use cases...": "Chargement des cas d'usage...",
  "No use cases can be linked yet": "Aucun cas d'usage ne peut encore être lié",
  "Team no longer covered": "Équipe qui n'est plus couverte",
  "End date": "Date de fin",
  "No end date": "Aucune date de fin",
  "Start and end dates use UTC time.": "Les dates de début et de fin sont en heure UTC.",
  "The end date is before the start date": "La date de fin précède la date de début",
  "This sensitive use is not allowed, so no use case can approve it.":
    "Cet usage sensible est interdit, aucun cas d'usage ne peut donc l'approuver.",
  "Choose the Copilot app in Copilot settings before you add an approval.":
    "Choisissez l'application Copilot dans les paramètres de Copilot avant d'ajouter une approbation.",
  "An Admin must choose the Copilot app in Copilot settings before you add an approval.":
    "Un administrateur doit choisir l'application Copilot dans les paramètres de Copilot avant que vous ajoutiez une approbation.",
  "Open Copilot settings": "Ouvrir les paramètres de Copilot",
  "Not started yet": "Pas encore commencée",
  "Ended": "Terminée",
  "Not linked to the Copilot app": "Non lié à l'application Copilot",
  "Use case waiting for approval": "Cas d'usage en attente d'approbation",
  "Use case rejected": "Cas d'usage rejeté",
  "No effect": "Sans effet",
  "Use case you cannot open": "Cas d'usage que vous ne pouvez pas ouvrir",
  "Connect Microsoft 365 and choose the teams to cover. This is set up under Extensions.":
    "Connectez Microsoft 365 et choisissez les équipes à couvrir. La configuration se trouve dans Extensions.",
  "Copilot settings": "Paramètres de Copilot",
  "Promote to AI app": "Promouvoir en application IA",
  "departments": "départements",
  "Departments (comma-separated)": "Départements (séparés par des virgules)",
  "Version (optional)": "Version (optionnelle)",
  "Connect data sources": "Connecter les sources de données",
  "Create alert rule": "Créer une règle d'alerte",
  "Create rule": "Créer une règle",
  "Start governance": "Démarrer la gouvernance",
  "Accessed tools with highest risk": "Outils consultés au risque le plus élevé",
  "AI tool details": "Détails de l'outil IA",
  "AI users": "Utilisateurs IA",
  "AI users by department": "Utilisateurs IA par département",
  "Brief risk description": "Brève description du risque",
  "Categorize and govern": "Catégoriser et gouverner",
  "Common rules to start with": "Règles courantes pour commencer",
  "Cooldown period": "Période de pause",
  "Department-level insights": "Informations au niveau du département",
  "Event count threshold": "Seuil de nombre d'événements",
  "First detected": "Première détection",
  "Governed": "Gouverné",
  "Highest risk tool": "Outil au risque le plus élevé",
  "Last seen": "Vu pour la dernière fois",
  "Minimum risk score": "Score de risque minimum",
  "Most accessed tools by events": "Outils les plus consultés par événements",
  "Most accessed tools by users": "Outils les plus consultés par utilisateurs",
  "Most active department": "Département le plus actif",
  "Risk score calculation": "Calcul du score de risque",
  "Find high-risk usage": "Repérer les usages à risque",
  "Syslog sources": "Sources syslog",
  "Total events": "Événements au total",
  "Total prompts": "Prompts au total",
  "Total users": "Utilisateurs au total",
  "Trigger type": "Type de déclencheur",
  "Trigger-based alerts": "Alertes basées sur des déclencheurs",
  "Unique apps": "Applications uniques",
  "What gets tracked?": "Qu'est-ce qui est suivi ?",
  "No AI tools detected yet. Connect a data source to monitor AI tool usage.":
    "Aucun outil IA détecté pour le moment. Connectez une source de données pour surveiller l'utilisation des outils IA.",
  "No alerts have been triggered yet.": "Aucune alerte n'a encore été déclenchée.",
  "No rules configured yet. Create rules to automate alerts and enforce AI usage policies.":
    "Aucune règle configurée pour le moment. Créez des règles pour automatiser les alertes et faire appliquer les politiques d'usage IA.",
  "No AI tool activity in the last 30 days. Activity appears here once a log source sends traffic that matches an AI tool.":
    "Aucune activité d'outil IA au cours des 30 derniers jours. L'activité apparaît ici dès qu'une source de journaux envoie du trafic correspondant à un outil IA.",
  "Send proxy or firewall logs through the REST API or syslog (Settings). Traffic to known AI tools appears here.":
    "Envoyez les journaux de proxy ou de pare-feu via l'API REST ou syslog (Paramètres). Le trafic vers les outils IA connus apparaît ici.",
  "Each tool gets a risk score from 0 to 100, recalculated nightly. Review the highest scores first.":
    "Chaque outil reçoit un score de risque de 0 à 100, recalculé chaque nuit. Examinez d'abord les scores les plus élevés.",
  "Identify unauthorized tools": "Identifier les outils non autorisés",
  "Risk scores show which users and departments use the riskiest AI tools.":
    "Les scores de risque montrent quels utilisateurs et départements utilisent les outils IA les plus risqués.",
  "Get notified": "Recevoir des notifications",
  'Turn on "Notify me" to get an in-app notification and an email when the rule fires. Every alert is also kept in the alert history.':
    "Activez « M'avertir » pour recevoir une notification dans l'application et un e-mail lorsque la règle se déclenche. Chaque alerte est aussi conservée dans l'historique des alertes.",
  "See which departments have the highest AI tool usage. Identify teams that may need governance training or tool approvals.":
    "Voyez quels départements ont le plus recours aux outils IA. Identifiez les équipes qui pourraient avoir besoin d'une formation à la gouvernance ou de validations d'outils.",
  "Select sensitivity level": "Sélectionner le niveau de sensibilité",
  "Prompts and events per user and AI tool, grouped by the department your log source sends.":
    "Prompts et événements par utilisateur et par outil IA, regroupés selon le département envoyé par votre source de journaux.",
  "Alert on any new AI tool, on use by Finance, Legal or HR, and on tools with a risk score of 70 or more.":
    "Soyez alerté pour tout nouvel outil IA, pour une utilisation par la finance, le juridique ou les RH, et pour les outils dont le score de risque atteint 70 ou plus.",
  "Give each tool a status, such as approved, under review or blocked, or start governance to add it to the model inventory.":
    "Attribuez un statut à chaque outil, par exemple approuvé, en cours d'examen ou bloqué, ou lancez la gouvernance pour l'ajouter à l'inventaire des modèles.",
  "Data formats": "Formats de données",
  "Data sources": "Sources de données",
  "Limits and retention": "Limites et rétention",
  "Manage API keys for the REST API and syslog sources for proxy and firewall logs, and set the rate limit and data retention for Shadow AI.":
    "Gérez les clés API pour l'API REST et les sources syslog pour les journaux de proxy et de pare-feu, et définissez la limite de débit et la conservation des données pour l'IA fantôme.",
  "Overview of Shadow AI activity across your organization. See summary metrics, top tools by usage, risk rankings, and department breakdown at a glance.":
    "Vue d'ensemble de l'activité d'IA fantôme dans votre organisation. Consultez en un coup d'œil les métriques synthétiques, les outils les plus utilisés, les classements de risques et la répartition par département.",
  "Fire an alert on a new tool, a usage threshold, a sensitive department, a blocked attempt, a high risk score or a new user.":
    "Déclenchez une alerte pour un nouvel outil, un seuil d'utilisation, un département sensible, une tentative bloquée, un score de risque élevé ou un nouvel utilisateur.",
  "e.g., 100": "ex. 100",
  "e.g., 4.0": "ex. 4.0",
  "e.g., 70": "ex. 70",
  "e.g., Alert on new AI tools": "ex. Alerte pour nouveaux outils IA",
  "e.g., ChatGPT": "ex. ChatGPT",
  "e.g., Finance, Legal, HR": "ex. Finance, Juridique, RH",
  "e.g., OpenAI": "ex. OpenAI",
  "Trigger": "Déclencheur",
  "Monitor individual user and department-level AI tool usage across your organization. Track prompts, identify high-risk users, and review activity by department.":
    "Surveillez l'utilisation des outils IA au niveau des utilisateurs individuels et des départements. Suivez les prompts, identifiez les utilisateurs à haut risque et examinez l'activité par département.",
  "View and manage all AI tools detected in your organization's network traffic. Review risk scores, update tool statuses, and start formal governance for any discovered tool.":
    "Consultez et gérez tous les outils IA détectés dans le trafic réseau de votre organisation. Examinez les scores de risque, mettez à jour les statuts des outils et démarrez la gouvernance formelle pour tout outil découvert.",
  "Configure alert rules to get notified about Shadow AI activity. Set triggers for new tool detection, usage thresholds, sensitive department usage, and more.":
    "Configurez des règles d'alerte pour être notifié de l'activité IA fantôme. Définissez des déclencheurs pour la détection de nouveaux outils, les seuils d'utilisation, l'utilisation dans des départements sensibles, etc.",
  "API key created successfully": "Clé API créée avec succès",
  "Automatically create a lifecycle entry for this model":
    "Créer automatiquement une entrée de cycle de vie pour ce modèle",
  "Copy this key now. You won't be able to see it again.":
    "Copiez cette clé maintenant. Vous ne pourrez plus la voir.",
  "Field mapping": "Mappage des champs",
  "Go to AI tools": "Aller aux outils IA",
  "Governance owner": "Responsable de gouvernance",
  "How each parser maps source fields to the normalized event schema:":
    "Comment chaque analyseur mappe les champs source au schéma d'événement normalisé :",
  "No API keys created yet": "Aucune clé API encore créée",
  "No data available for this period": "Aucune donnée disponible pour cette période",
  "No rate limit applied": "Aucune limite de taux appliquée",
  "No syslog sources configured": "Aucune source syslog configurée",
  "No tool usage recorded": "Aucune utilisation d'outil enregistrée",
  "POST /api/v1/shadow-ai/events": "POST /api/v1/shadow-ai/events",
  "REST API event schema": "Schéma d'événement de l'API REST",
  "Risk assessment (optional)": "Évaluation des risques (optionnelle)",
  "Start lifecycle review": "Démarrer l'examen du cycle de vie",
  "Syslog format examples": "Exemples de format syslog",
  "This will stop processing events from this source.":
    "Cela arrêtera le traitement des événements provenant de cette source.",
  "User not found": "Utilisateur introuvable",
  "View full integration guide": "Voir le guide d'intégration complet",
  "View integration guide": "Voir le guide d'intégration",
  "View setup instructions": "Voir les instructions de configuration",
  "X-API-Key": "X-API-Key",
  "AI usage aggregated by department": "Utilisation IA agrégée par département",
  "Configure alerts for Shadow AI activity": "Configurer les alertes pour l'activité Shadow AI",
  "Detected": "Détecté",
  "Failed to start governance.": "Échec du démarrage de la gouvernance.",
  "Failed to update rule": "Échec de la mise à jour de la règle",
  "Fired at": "Déclenché à",
  "Individual user AI tool usage and risk scores":
    "Utilisation d'outils IA et scores de risque par utilisateur",
  "Past alerts triggered by your rules": "Alertes passées déclenchées par vos règles",
  "Recent tools": "Outils récents",
  "Rule": "Règle",
  "Rule created successfully": "Règle créée avec succès",
  "Rule deleted successfully": "Règle supprimée avec succès",
  "Rules & alerts": "Règles et alertes",
  "This action cannot be undone. All alert history for this rule will be preserved.":
    "Cette action est irréversible. Tout l'historique des alertes pour cette règle sera conservé.",
  "This action cannot be undone. Any integrations using this key will stop working.":
    "Cette action est irréversible. Toute intégration utilisant cette clé cessera de fonctionner.",
  "This will permanently remove this API key record. This action cannot be undone.":
    "Cela supprimera définitivement cet enregistrement de clé API. Cette action est irréversible.",
  "Top tool": "Outil principal",
  "e.g., 203.0.113.7": "p. ex. 203.0.113.7",
  "In IP-only mode, log lines without a key are matched by this IP.":
    "En mode IP seule, les lignes de journal sans clé sont associées via cette IP.",
  "Could not copy. Select the key and copy it by hand.":
    "Copie impossible. Sélectionnez la clé et copiez-la manuellement.",
  'Remove "{name}"?': "Supprimer « {name} » ?",
  // Shadow AI syslog sources
  "Allowed sender IP (optional)": "IP d'expéditeur autorisée (facultatif)",
  "Allowed sender IP": "IP d'expéditeur autorisée",
  "Last received": "Dernière réception",
  "Dropped": "Rejetés",
  "Last drop reason": "Dernier motif de rejet",
  "Parser": "Analyseur",
  "No key yet": "Pas encore de clé",
  "Generate key": "Générer une clé",
  "Regenerate key": "Régénérer la clé",
  "Not an IP address. Clear it or enter the sender's IP.":
    "Ce n'est pas une adresse IP. Videz le champ ou saisissez l'IP de l'expéditeur.",
  "No user email in the log line": "Aucun e-mail d'utilisateur dans la ligne de journal",
  "No destination host in the log line": "Aucun hôte de destination dans la ligne de journal",
  "Line does not match the parser type": "La ligne ne correspond pas au type d'analyseur",
  "Sent from an IP that isn't allowed or is shared with another source":
    "Envoyé depuis une IP non autorisée ou partagée avec une autre source",
  "Over the hourly event limit": "Limite horaire d'événements dépassée",
  "Unknown reason": "Motif inconnu",
  "Syslog listener failed to start. Check the server log.":
    "Le listener syslog n'a pas pu démarrer. Consultez le journal du serveur.",
  "Syslog listener is off. Set SHADOW_AI_SYSLOG_ENABLED=true on the server to turn it on.":
    "L'écouteur Syslog est désactivé. Définissez SHADOW_AI_SYSLOG_ENABLED=true sur le serveur pour l'activer.",
  "Syslog listener is on. Send to {host}:{port} over TLS.":
    "L'écouteur Syslog est activé. Envoyez vers {host}:{port} via TLS.",
  "Syslog listener is on. Send to {host}:{port} over plain TCP.":
    "L'écouteur Syslog est activé. Envoyez vers {host}:{port} via TCP simple.",
  "Enter an IPv4 or IPv6 address.": "Saisissez une adresse IPv4 ou IPv6.",
  "Could not add the source. Try again.": "Impossible d'ajouter la source. Réessayez.",
  "Could not save the source. Try again.": "Impossible d'enregistrer la source. Réessayez.",
  "Could not remove the source. Try again.": "Impossible de supprimer la source. Réessayez.",
  "Could not generate a key. Try again.": "Impossible de générer la clé. Réessayez.",
  "Your source key": "Votre clé de source",
  "Add this to the start or end of each line in the sender's log format":
    "Ajoutez ceci au début ou à la fin de chaque ligne du format de journal de l'expéditeur",
  "Copy log format line": "Copier la ligne de format de journal",
  "Regenerate key for {name}?": "Régénérer la clé de {name} ?",
  "The current key stops working within a minute. Update every sender that uses it.":
    "La clé actuelle cesse de fonctionner en moins d'une minute. Mettez à jour chaque expéditeur qui l'utilise.",
  "Edit source": "Modifier la source",
  "Remove source": "Supprimer la source",
  "Highest risk score (0–100) among the AI tools this user accessed. Tool scores are recalculated nightly.":
    "Score de risque le plus élevé (0–100) parmi les outils IA utilisés par cet utilisateur. Les scores des outils sont recalculés chaque nuit.",
  "Highest risk score (0–100) among the AI tools this department accessed. Tool scores are recalculated nightly.":
    "Score de risque le plus élevé (0–100) parmi les outils IA utilisés par ce département. Les scores des outils sont recalculés chaque nuit.",
  "API keys authenticate events sent to the REST API from a SIEM, script or browser extension. Syslog sources use their own keys.":
    "Les clés API authentifient les événements envoyés à l'API REST par un SIEM, un script ou une extension de navigateur. Les sources syslog utilisent leurs propres clés.",
  '"blocked" if the proxy refused the request. Any other value is stored as "allowed"':
    '"blocked" si le proxy a refusé la requête. Toute autre valeur est enregistrée comme "allowed"',
  'Every line must start or end with vw_source=<key>, using its syslog source\'s key. A Netskope JSON object can carry it as a top-level "vw_source" member instead. An RFC 3164 or RFC 5424 header is removed before parsing. One example line per parser:':
    "Chaque ligne doit commencer ou se terminer par vw_source=<key>, avec la clé de sa source syslog. Un objet JSON Netskope peut à la place la porter comme membre \"vw_source\" de premier niveau. Un en-tête RFC 3164 ou RFC 5424 est supprimé avant l'analyse. Une ligne d'exemple par parseur :",
  "Could not load this page.": "Impossible de charger cette page.",
  "You can change the Copilot settings. Only an Admin can see the results here.":
    "Vous pouvez modifier les paramètres de Copilot. Seul un administrateur peut voir les résultats ici.",
  "Could not load the overview.": "Impossible de charger la vue d'ensemble.",
  "No check has finished since Microsoft 365 was connected, so there are no numbers yet. Checks are started in Copilot settings, by hand or on a schedule.":
    "Aucune vérification ne s'est terminée depuis la connexion de Microsoft 365, il n'y a donc pas encore de chiffres. Les vérifications se lancent dans les paramètres de Copilot, à la main ou selon un calendrier.",
  "Microsoft 365 no longer has the groups of these teams: {names}.":
    "Microsoft 365 n'a plus les groupes de ces équipes : {names}.",
  "More prompts may be waiting.": "D'autres prompts sont peut-être en attente.",
  "Last {days} days: {checked} prompt checked, {notChecked} not checked.":
    "{days} derniers jours : {checked} prompt vérifié, {notChecked} non vérifié(s).",
  "Last {days} days: {checked} prompts checked, {notChecked} not checked.":
    "{days} derniers jours : {checked} prompts vérifiés, {notChecked} non vérifié(s).",
  "Prompts checked": "Prompts vérifiés",
  "Prompts not checked": "Prompts non vérifiés",
  "Possible reasons: a prompt waited more than 7 days, for example because of the daily limit, the language model gave no usable answer, or a sensitive use was changed during the check.":
    "Raisons possibles : un prompt a attendu plus de 7 jours, par exemple à cause de la limite quotidienne, le modèle de langage n'a pas donné de réponse exploitable, ou un usage sensible a été modifié pendant la vérification.",
  "Prompts read per day": "Prompts lus par jour",
  "Other teams": "Autres équipes",
  "Each prompt counts on the day a check read it (UTC), which can be later than the day it was sent.":
    "Chaque prompt compte le jour où une vérification l'a lu (UTC), qui peut être postérieur au jour de son envoi.",
  "“Other teams” are teams that are no longer covered and, with employee names off, teams of fewer than 5 people.":
    "« Autres équipes » désigne les équipes qui ne sont plus couvertes et, si les noms des employés sont masqués, les équipes de moins de 5 personnes.",
  "People whose prompts Microsoft did not give: {count}.":
    "Personnes dont Microsoft n'a pas fourni les prompts : {count}.",
  "Open findings: {count}": "Constats ouverts : {count}",
  "Open findings: {count}. See the Prompts tab for the prompts behind them.":
    "Constats ouverts : {count}. Consultez l'onglet « Prompts » pour voir les prompts concernés.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are never checked.":
    "La vérification commence avec le premier contrôle qui trouve une personne dans une équipe choisie. Les prompts envoyés avant ne sont jamais vérifiés.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent in the {days} days before that are checked too. People who left a team and came back can be left out.":
    "La vérification commence avec le premier contrôle qui trouve une personne dans une équipe choisie. Les prompts envoyés dans les {days} jours précédents sont aussi vérifiés. Les personnes qui ont quitté une équipe puis sont revenues peuvent être exclues.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are checked only while the settings include them.":
    "La vérification commence avec le premier contrôle qui trouve une personne dans une équipe choisie. Les prompts envoyés avant ne sont vérifiés que tant que les paramètres les incluent.",
  "Not all of these were checked yet: this starts 24 hours after a person's first check, and new prompts go first.":
    "Ils n'ont pas encore tous été vérifiés : cela commence 24 heures après la première vérification d'une personne, et les nouveaux prompts passent en premier.",
  "For some people the time before is shorter: it does not go back beyond the moment Copilot usage was turned on or connected again.":
    "Pour certaines personnes, la période précédente est plus courte : elle ne remonte pas au-delà du moment où l'utilisation de Copilot a été réactivée ou reconnectée.",
  "This does not mean that there was no sensitive use: some use is never checked.":
    "Cela ne signifie pas qu'il n'y a eu aucun usage sensible : une partie de l'utilisation n'est jamais vérifiée.",
  "People, by their latest check": "Personnes, selon leur dernière vérification",
  "Not shown for small groups": "Non affiché pour les petits groupes",
  "No numbers yet": "Pas encore de chiffres",
  "about {count}": "environ {count}",
  "In the chosen teams": "Dans les équipes choisies",
  "New prompts read": "Nouveaux prompts lus",
  "No new prompts": "Aucun nouveau prompt",
  "Not readable": "Non lisibles",
  "Microsoft did not give their prompts.": "Microsoft n'a pas fourni leurs prompts.",
  "Check not finished": "Vérification non terminée",
  "They are tried again at the next check.":
    "Un nouvel essai aura lieu à la prochaine vérification.",
  "They wait for the next check.": "Elles attendent la prochaine vérification.",
  "Last finished check: {date}": "Dernière vérification terminée : {date}",
  "Never covered: people outside the chosen teams, Copilot Studio agents, personal Copilot accounts, and Copilot experiences that do not save history. People without a Microsoft 365 Copilot licence may be missing.":
    "Jamais couverts : les personnes hors des équipes choisies, les agents Copilot Studio, les comptes Copilot personnels et les expériences Copilot qui n'enregistrent pas d'historique. Les personnes sans licence Microsoft 365 Copilot peuvent manquer.",
  "Prompts are not being checked. This needs a Microsoft 365 connection, the confirmed employee notice, at least one team, an LLM key and at least one sensitive use that is switched on.":
    "Les prompts ne sont pas vérifiés. Il faut une connexion Microsoft 365, l'information des employés confirmée, au moins une équipe, une clé LLM et au moins un usage sensible activé.",
  "Choose Prompts to read recent prompts from Microsoft 365. Each view is recorded in the audit log.":
    "Choisissez Prompts pour lire les prompts récents depuis Microsoft 365. Chaque consultation est consignée dans le journal d'audit.",
  "The last finished check was not complete.":
    "La dernière vérification terminée était incomplète.",
  "The last finished check ended early.":
    "La dernière vérification terminée s'est arrêtée prématurément.",
  "Prompts not checked by then, and those sent while it was off, are never checked.":
    "Les prompts non vérifiés à ce moment-là et ceux envoyés pendant la désactivation ne sont jamais vérifiés.",
  "Prompts from before checking began still are, because the settings include them.":
    "Les prompts antérieurs au début des vérifications le sont encore, car les paramètres les incluent.",
  "The latest check failed, so the newest prompts may not be checked yet.":
    "La vérification la plus récente a échoué, les prompts les plus récents ne sont donc peut-être pas encore vérifiés.",
  "Automatic checks are off: checks run only when somebody starts them.":
    "La vérification automatique est désactivée : les vérifications n'ont lieu que si quelqu'un les lance.",
  "The last finished check was more than 7 days ago. New prompts that wait longer than 7 days are skipped, so some may never be checked.":
    "La dernière vérification terminée date de plus de 7 jours. Les nouveaux prompts qui attendent plus de 7 jours sont ignorés, certains ne seront donc peut-être jamais vérifiés.",
  "“Not checked” counts only prompts that were read. Prompts not read yet, and those of people who are not readable, are in neither number.":
    "« Non vérifiés » ne compte que les prompts qui ont été lus. Les prompts pas encore lus et ceux des personnes non lisibles ne figurent dans aucun des deux chiffres.",
  "Findings": "Constats",
  "View findings": "Voir les constats",
  "Could not load the findings.": "Impossible de charger les constats.",
  "No findings yet": "Aucun constat pour l'instant",
  "No open findings": "Aucun constat ouvert",
  "No findings match these filters": "Aucun constat ne correspond à ces filtres",
  "A finding means that prompts of a team matched a sensitive use without an approval. A language model makes the match and can be wrong, so talk to the team first.":
    "Un constat signifie que des prompts d'une équipe correspondent à un usage sensible sans approbation. C'est un modèle de langage qui fait ce rapprochement et il peut se tromper : parlez d'abord avec l'équipe.",
  "Search sensitive uses or teams": "Rechercher un usage sensible ou une équipe",
  "This list holds only the first {count} of {total} findings.":
    "Cette liste ne contient que les {count} premiers constats sur {total}.",
  "Sensitive use": "Usage sensible",
  "Details of {name}, {team}": "Détails de {name}, {team}",
  "Fewer than 5": "Moins de 5",
  "First seen": "Vu pour la première fois",
  "The sensitive use was deleted": "L'usage sensible a été supprimé",
  "Dismiss finding": "Écarter le constat",
  "Select a reason": "Sélectionnez un motif",
  "The prompts do not match this sensitive use":
    "Les prompts ne correspondent pas à cet usage sensible",
  "Fictional or test data": "Données fictives ou de test",
  "Acceptable use": "Usage acceptable",
  "This closes the finding. VerifyWise keeps checking this sensitive use, so later prompts can open a new one.":
    "Le constat sera clos. VerifyWise continue de vérifier cet usage sensible : d'autres prompts peuvent donc ouvrir un nouveau constat.",
  "Could not dismiss the finding. Try again.": "Impossible d'écarter le constat. Réessayez.",
  "The finding was dismissed.": "Le constat a été écarté.",
  "Dismissed: the prompts do not match this sensitive use":
    "Écarté : les prompts ne correspondent pas à cet usage sensible",
  "Dismissed: fictional or test data": "Écarté : données fictives ou de test",
  "Dismissed: acceptable use": "Écarté : usage acceptable",
  "Dismissed: other reason": "Écarté : autre motif",
  "Apps": "Applications",
  "Could not load the details.": "Impossible de charger les détails.",
  "The flagged prompts behind this finding are no longer stored, so apps and employees are not shown.":
    "Les prompts signalés à l'origine de ce constat ne sont plus enregistrés : les applications et les employés ne sont donc pas affichés.",
  "Apps are not shown because fewer than 5 people were involved.":
    "Les applications ne sont pas affichées, car moins de 5 personnes étaient concernées.",
  "Employee names are turned off in Copilot settings.":
    "Les noms des employés sont désactivés dans les paramètres de Copilot.",
  "Apps and employees count only the prompts that are still stored: {count} of {total}.":
    "Les applications et les employés ne comptent que les prompts encore enregistrés : {count} sur {total}.",
  "Employees": "Employés",
  "Name not known": "Nom inconnu",
  "Their prompts matched this sensitive use. That does not mean that they broke a rule.":
    "Leurs prompts correspondent à cet usage sensible. Cela ne veut pas dire qu'ils ont enfreint une règle.",
};

export const es: Record<string, string> = {
  "Possible match": "Posible coincidencia",
  "Checked": "Comprobado",
  "Not checked": "No comprobado",
  "“Checked” means that the check raised nothing, for example because the prompt matches no sensitive use or the team has an approval.":
    "«Comprobado» significa que la comprobación no detectó nada, por ejemplo porque el prompt no coincide con ningún uso sensible o el equipo tiene una aprobación.",
  "Sensitive uses": "Usos sensibles",
  "Could not load the sensitive uses.": "No se pudieron cargar los usos sensibles.",
  "Choose which uses of Copilot need approval or are not allowed. When a prompt clearly matches one and its team has no approval, VerifyWise opens a finding.":
    "Elija qué usos de Copilot requieren aprobación o están prohibidos. Cuando un prompt coincide con uno y el equipo no tiene aprobación, VerifyWise abre un hallazgo.",
  "Add common examples": "Añadir ejemplos habituales",
  "All common examples have been added already.":
    "Ya se han añadido todos los ejemplos habituales.",
  "Could not add the common examples. Try again.":
    "No se pudieron añadir los ejemplos habituales. Inténtelo de nuevo.",
  "No sensitive uses yet. Add the uses of Copilot that are not allowed or need approval.":
    "Aún no hay usos sensibles. Añada los usos de Copilot que están prohibidos o requieren aprobación.",
  "Add sensitive use": "Añadir uso sensible",
  "Edit sensitive use": "Editar uso sensible",
  "Delete sensitive use?": "¿Eliminar el uso sensible?",
  "Describe one use of Copilot and choose its rule.":
    "Describa un uso de Copilot y elija su regla.",
  "Say what counts and what does not.": "Indique qué cuenta y qué no.",
  "Example prompts (up to 5, one per line)": "Ejemplos de prompts (hasta 5, uno por línea)",
  "{name} is no longer an Admin. Choose another owner.":
    "{name} ya no es administrador. Elija otro responsable.",
  "Could not load the policies.": "No se pudieron cargar las políticas.",
  "Check prompts": "Comprobar prompts",
  "Needs a description and an owner.": "Necesita una descripción y un responsable.",
  "Could not save the sensitive use. Try again.":
    "No se pudo guardar el uso sensible. Inténtelo de nuevo.",
  "Choose an owner to switch this on": "Elija un responsable para activar este uso",
  "Active approvals": "Aprobaciones activas",
  "Approvals for {name}": "Aprobaciones de {name}",
  "Edit {name}": "Editar {name}",
  "Delete {name}": "Eliminar {name}",
  "{name} and all its approvals will be deleted.": "Se eliminarán {name} y todas sus aprobaciones.",
  "Not allowed": "Prohibido",
  "Needs approval": "Requiere aprobación",
  "Prompts from an approved team do not open a finding. Each approval needs a use case: the place to record why the work is allowed, who owns it and its risks. If that use case is rejected or waiting for approval, the approval does not count.":
    "Los prompts de un equipo aprobado no abren un hallazgo. Cada aprobación necesita un caso de uso: ahí se registra por qué se permite el trabajo, quién es responsable y qué riesgos tiene. Si ese caso de uso está rechazado o pendiente de aprobación, la aprobación no cuenta.",
  "No approvals yet.": "Aún no hay aprobaciones.",
  "Add approval": "Añadir aprobación",
  "Edit approval": "Editar aprobación",
  "Delete approval": "Eliminar aprobación",
  "Delete approval?": "¿Eliminar la aprobación?",
  "Edit the approval of {name}": "Editar la aprobación de {name}",
  "Delete the approval of {name}": "Eliminar la aprobación de {name}",
  "If the use case is linked to the Copilot app, it stays linked.":
    "Si el caso de uso está vinculado a la aplicación Copilot, seguirá vinculado.",
  "Could not delete it. Try again.": "No se pudo eliminar. Inténtelo de nuevo.",
  "Could not save the approval. Try again.":
    "No se pudo guardar la aprobación. Inténtelo de nuevo.",
  "A use case that approves: {name}": "Un caso de uso que aprueba: {name}",
  "Saving links the use case to the Copilot app {name}, unless it is linked already.":
    "Al guardar, el caso de uso se vincula a la aplicación Copilot {name}, si aún no lo está.",
  "The Copilot app must be chosen in Copilot settings before you save.":
    "La aplicación Copilot debe elegirse en la configuración de Copilot antes de guardar.",
  "Could not load the use cases.": "No se pudieron cargar los casos de uso.",
  "The start date is not a valid date": "La fecha de inicio no es una fecha válida",
  "The end date is not a valid date": "La fecha de fin no es una fecha válida",
  "Loading use cases...": "Cargando casos de uso...",
  "No use cases can be linked yet": "Todavía no se puede vincular ningún caso de uso",
  "Team no longer covered": "Equipo que ya no está incluido",
  "End date": "Fecha de fin",
  "No end date": "Sin fecha de fin",
  "Start and end dates use UTC time.": "Las fechas de inicio y fin usan la hora UTC.",
  "The end date is before the start date": "La fecha de fin es anterior a la de inicio",
  "This sensitive use is not allowed, so no use case can approve it.":
    "Este uso sensible está prohibido, así que ningún caso de uso puede aprobarlo.",
  "Choose the Copilot app in Copilot settings before you add an approval.":
    "Elija la aplicación Copilot en la configuración de Copilot antes de añadir una aprobación.",
  "An Admin must choose the Copilot app in Copilot settings before you add an approval.":
    "Un administrador debe elegir la aplicación Copilot en la configuración de Copilot antes de que añada una aprobación.",
  "Open Copilot settings": "Abrir la configuración de Copilot",
  "Not started yet": "Aún no ha empezado",
  "Ended": "Finalizada",
  "Not linked to the Copilot app": "Sin vincular a la aplicación Copilot",
  "Use case waiting for approval": "Caso de uso pendiente de aprobación",
  "Use case rejected": "Caso de uso rechazado",
  "No effect": "Sin efecto",
  "Use case you cannot open": "Caso de uso que no puede abrir",
  "Connect Microsoft 365 and choose the teams to cover. This is set up under Extensions.":
    "Conecte Microsoft 365 y elija los equipos que se cubrirán. Se configura en Extensiones.",
  "Copilot settings": "Configuración de Copilot",
  "Promote to AI app": "Promover a aplicación de IA",
  "departments": "departamentos",
  "Departments (comma-separated)": "Departamentos (separados por comas)",
  "Version (optional)": "Versión (opcional)",
  "Connect data sources": "Conectar fuentes de datos",
  "Create alert rule": "Crear regla de alerta",
  "Create rule": "Crear regla",
  "Start governance": "Iniciar gobernanza",
  "Accessed tools with highest risk": "Herramientas con mayor riesgo a las que se ha accedido",
  "AI tool details": "Detalles de la herramienta de IA",
  "AI users": "Usuarios de IA",
  "AI users by department": "Usuarios de IA por departamento",
  "Brief risk description": "Breve descripción del riesgo",
  "Categorize and govern": "Categorizar y gobernar",
  "Common rules to start with": "Reglas comunes para empezar",
  "Cooldown period": "Periodo de enfriamiento",
  "Department-level insights": "Información a nivel de departamento",
  "Event count threshold": "Umbral de recuento de eventos",
  "First detected": "Detectado por primera vez",
  "Governed": "Gobernado",
  "Highest risk tool": "Herramienta de mayor riesgo",
  "Last seen": "Visto por última vez",
  "Minimum risk score": "Puntuación de riesgo mínima",
  "Most accessed tools by events": "Herramientas más accedidas por eventos",
  "Most accessed tools by users": "Herramientas más accedidas por usuarios",
  "Most active department": "Departamento más activo",
  "Risk score calculation": "Cálculo de la puntuación de riesgo",
  "Find high-risk usage": "Detectar el uso de alto riesgo",
  "Syslog sources": "Fuentes de syslog",
  "Total events": "Total de eventos",
  "Total prompts": "Total de prompts",
  "Total users": "Total de usuarios",
  "Trigger type": "Tipo de disparador",
  "Trigger-based alerts": "Alertas basadas en disparadores",
  "Unique apps": "Aplicaciones únicas",
  "What gets tracked?": "¿Qué se sigue?",
  "No AI tools detected yet. Connect a data source to monitor AI tool usage.":
    "Aún no se han detectado herramientas de IA. Conecte una fuente de datos para supervisar el uso de herramientas de IA.",
  "No alerts have been triggered yet.": "Aún no se ha activado ninguna alerta.",
  "No rules configured yet. Create rules to automate alerts and enforce AI usage policies.":
    "Aún no hay reglas configuradas. Cree reglas para automatizar las alertas y aplicar las políticas de uso de IA.",
  "No AI tool activity in the last 30 days. Activity appears here once a log source sends traffic that matches an AI tool.":
    "No hay actividad de herramientas de IA en los últimos 30 días. La actividad aparece aquí cuando una fuente de registros envía tráfico que coincide con una herramienta de IA.",
  "Send proxy or firewall logs through the REST API or syslog (Settings). Traffic to known AI tools appears here.":
    "Envíe registros de proxy o firewall mediante la API REST o syslog (Configuración). El tráfico hacia herramientas de IA conocidas aparece aquí.",
  "Each tool gets a risk score from 0 to 100, recalculated nightly. Review the highest scores first.":
    "Cada herramienta recibe una puntuación de riesgo de 0 a 100, que se recalcula cada noche. Revise primero las puntuaciones más altas.",
  "Identify unauthorized tools": "Identificar herramientas no autorizadas",
  "Risk scores show which users and departments use the riskiest AI tools.":
    "Las puntuaciones de riesgo muestran qué usuarios y departamentos usan las herramientas de IA más riesgosas.",
  "Get notified": "Recibir notificaciones",
  'Turn on "Notify me" to get an in-app notification and an email when the rule fires. Every alert is also kept in the alert history.':
    "Active «Notificarme» para recibir una notificación en la aplicación y un correo electrónico cuando se active la regla. Cada alerta también se guarda en el historial de alertas.",
  "See which departments have the highest AI tool usage. Identify teams that may need governance training or tool approvals.":
    "Vea qué departamentos tienen el mayor uso de herramientas de IA. Identifique los equipos que puedan necesitar formación en gobernanza o aprobaciones de herramientas.",
  "Select sensitivity level": "Selecciona el nivel de sensibilidad",
  "Prompts and events per user and AI tool, grouped by the department your log source sends.":
    "Prompts y eventos por usuario y herramienta de IA, agrupados por el departamento que envía su fuente de registros.",
  "Alert on any new AI tool, on use by Finance, Legal or HR, and on tools with a risk score of 70 or more.":
    "Reciba alertas ante cualquier herramienta de IA nueva, ante el uso por Finanzas, Legal o RR. HH., y ante herramientas con una puntuación de riesgo de 70 o más.",
  "Give each tool a status, such as approved, under review or blocked, or start governance to add it to the model inventory.":
    "Asigne un estado a cada herramienta, como aprobada, en revisión o bloqueada, o inicie la gobernanza para añadirla al inventario de modelos.",
  "Data formats": "Formatos de datos",
  "Data sources": "Fuentes de datos",
  "Limits and retention": "Límites y retención",
  "Manage API keys for the REST API and syslog sources for proxy and firewall logs, and set the rate limit and data retention for Shadow AI.":
    "Gestione las claves de API para la API REST y las fuentes de syslog para los registros de proxy y firewall, y defina el límite de tasa y la retención de datos de Shadow AI.",
  "Overview of Shadow AI activity across your organization. See summary metrics, top tools by usage, risk rankings, and department breakdown at a glance.":
    "Resumen de la actividad de Shadow AI en su organización. Vea de un vistazo las métricas resumidas, las principales herramientas por uso, las clasificaciones de riesgo y el desglose por departamento.",
  "Fire an alert on a new tool, a usage threshold, a sensitive department, a blocked attempt, a high risk score or a new user.":
    "Active una alerta ante una herramienta nueva, un umbral de uso, un departamento sensible, un intento bloqueado, una puntuación de riesgo alta o un usuario nuevo.",
  "e.g., 100": "p. ej., 100",
  "e.g., 4.0": "p. ej., 4.0",
  "e.g., 70": "p. ej., 70",
  "e.g., Alert on new AI tools": "p. ej., Alertar sobre nuevas herramientas de IA",
  "e.g., ChatGPT": "p. ej., ChatGPT",
  "e.g., Finance, Legal, HR": "p. ej., Finanzas, Legal, RR. HH.",
  "e.g., OpenAI": "p. ej., OpenAI",
  "Trigger": "Disparador",
  "Monitor individual user and department-level AI tool usage across your organization. Track prompts, identify high-risk users, and review activity by department.":
    "Monitorice el uso de herramientas de IA a nivel de usuario individual y de departamento en toda su organización. Haga un seguimiento de los prompts, identifique a los usuarios de alto riesgo y revise la actividad por departamento.",
  "View and manage all AI tools detected in your organization's network traffic. Review risk scores, update tool statuses, and start formal governance for any discovered tool.":
    "Visualice y gestione todas las herramientas de IA detectadas en el tráfico de red de su organización. Revise las puntuaciones de riesgo, actualice los estados de las herramientas e inicie una gobernanza formal para cualquier herramienta descubierta.",
  "Configure alert rules to get notified about Shadow AI activity. Set triggers for new tool detection, usage thresholds, sensitive department usage, and more.":
    "Configure reglas de alerta para recibir notificaciones sobre la actividad de IA en la sombra. Establezca desencadenantes para la detección de nuevas herramientas, los umbrales de uso, el uso en departamentos sensibles y más.",
  "API key created successfully": "Clave de API creada correctamente",
  "Automatically create a lifecycle entry for this model":
    "Crear automáticamente una entrada de ciclo de vida para este modelo",
  "Copy this key now. You won't be able to see it again.":
    "Copie esta clave ahora. No podrá volver a verla.",
  "Field mapping": "Asignación de campos",
  "Go to AI tools": "Ir a herramientas de IA",
  "Governance owner": "Responsable de gobernanza",
  "How each parser maps source fields to the normalized event schema:":
    "Cómo asigna cada analizador los campos de origen al esquema de eventos normalizado:",
  "No API keys created yet": "Aún no se han creado claves de API",
  "No data available for this period": "No hay datos disponibles para este periodo",
  "No rate limit applied": "No se ha aplicado ningún límite de frecuencia",
  "No syslog sources configured": "No hay fuentes de syslog configuradas",
  "No tool usage recorded": "No se ha registrado uso de herramientas",
  "POST /api/v1/shadow-ai/events": "POST /api/v1/shadow-ai/events",
  "REST API event schema": "Esquema de eventos de la API REST",
  "Risk assessment (optional)": "Evaluación de riesgos (opcional)",
  "Start lifecycle review": "Iniciar revisión del ciclo de vida",
  "Syslog format examples": "Ejemplos de formato de syslog",
  "This will stop processing events from this source.":
    "Esto detendrá el procesamiento de eventos de esta fuente.",
  "User not found": "Usuario no encontrado",
  "View full integration guide": "Ver la guía de integración completa",
  "View integration guide": "Ver la guía de integración",
  "View setup instructions": "Ver instrucciones de configuración",
  "X-API-Key": "X-API-Key",
  "AI usage aggregated by department": "Uso de IA agregado por departamento",
  "Configure alerts for Shadow AI activity": "Configurar alertas para actividad de Shadow AI",
  "Detected": "Detectado",
  "Failed to start governance.": "Error al iniciar la gobernanza.",
  "Failed to update rule": "Error al actualizar la regla",
  "Fired at": "Activado a las",
  "Individual user AI tool usage and risk scores":
    "Uso de herramientas de IA por usuario individual y puntuaciones de riesgo",
  "Past alerts triggered by your rules": "Alertas anteriores activadas por sus reglas",
  "Recent tools": "Herramientas recientes",
  "Rule": "Regla",
  "Rule created successfully": "Regla creada correctamente",
  "Rule deleted successfully": "Regla eliminada correctamente",
  "Rules & alerts": "Reglas y alertas",
  "This action cannot be undone. All alert history for this rule will be preserved.":
    "Esta acción no se puede deshacer. Se conservará todo el historial de alertas de esta regla.",
  "This action cannot be undone. Any integrations using this key will stop working.":
    "Esta acción no se puede deshacer. Cualquier integración que utilice esta clave dejará de funcionar.",
  "This will permanently remove this API key record. This action cannot be undone.":
    "Esto eliminará permanentemente este registro de clave API. Esta acción no se puede deshacer.",
  "Top tool": "Herramienta principal",
  "e.g., 203.0.113.7": "p. ej., 203.0.113.7",
  "In IP-only mode, log lines without a key are matched by this IP.":
    "En modo solo IP, las líneas de registro sin clave se asocian mediante esta IP.",
  "Could not copy. Select the key and copy it by hand.":
    "No se pudo copiar. Seleccione la clave y cópiela a mano.",
  'Remove "{name}"?': "¿Eliminar «{name}»?",
  // Shadow AI syslog sources
  "Allowed sender IP (optional)": "IP de origen permitida (opcional)",
  "Allowed sender IP": "IP de origen permitida",
  "Last received": "Última recepción",
  "Dropped": "Descartados",
  "Last drop reason": "Último motivo de descarte",
  "Parser": "Analizador",
  "No key yet": "Aún no hay clave",
  "Generate key": "Generar clave",
  "Regenerate key": "Regenerar clave",
  "Not an IP address. Clear it or enter the sender's IP.":
    "No es una dirección IP. Bórrelo o introduzca la IP del remitente.",
  "No user email in the log line": "No hay correo de usuario en la línea de registro",
  "No destination host in the log line": "No hay host de destino en la línea de registro",
  "Line does not match the parser type": "La línea no coincide con el tipo de analizador",
  "Sent from an IP that isn't allowed or is shared with another source":
    "Enviado desde una IP no permitida o compartida con otra fuente",
  "Over the hourly event limit": "Límite de eventos por hora superado",
  "Unknown reason": "Motivo desconocido",
  "Syslog listener failed to start. Check the server log.":
    "El listener de syslog no pudo iniciarse. Revise el registro del servidor.",
  "Syslog listener is off. Set SHADOW_AI_SYSLOG_ENABLED=true on the server to turn it on.":
    "El receptor de Syslog está desactivado. Defina SHADOW_AI_SYSLOG_ENABLED=true en el servidor para activarlo.",
  "Syslog listener is on. Send to {host}:{port} over TLS.":
    "El receptor de Syslog está activado. Envíe a {host}:{port} mediante TLS.",
  "Syslog listener is on. Send to {host}:{port} over plain TCP.":
    "El receptor de Syslog está activado. Envíe a {host}:{port} mediante TCP sin cifrar.",
  "Enter an IPv4 or IPv6 address.": "Introduzca una dirección IPv4 o IPv6.",
  "Could not add the source. Try again.": "No se pudo añadir la fuente. Inténtelo de nuevo.",
  "Could not save the source. Try again.": "No se pudo guardar la fuente. Inténtelo de nuevo.",
  "Could not remove the source. Try again.": "No se pudo eliminar la fuente. Inténtelo de nuevo.",
  "Could not generate a key. Try again.": "No se pudo generar la clave. Inténtelo de nuevo.",
  "Your source key": "Su clave de fuente",
  "Add this to the start or end of each line in the sender's log format":
    "Añada esto al principio o al final de cada línea del formato de registro del remitente",
  "Copy log format line": "Copiar línea de formato de registro",
  "Regenerate key for {name}?": "¿Regenerar la clave de {name}?",
  "The current key stops working within a minute. Update every sender that uses it.":
    "La clave actual deja de funcionar en menos de un minuto. Actualice cada remitente que la utilice.",
  "Edit source": "Editar fuente",
  "Remove source": "Eliminar fuente",
  "Highest risk score (0–100) among the AI tools this user accessed. Tool scores are recalculated nightly.":
    "Puntuación de riesgo más alta (0–100) entre las herramientas de IA a las que accedió este usuario. Las puntuaciones se recalculan cada noche.",
  "Highest risk score (0–100) among the AI tools this department accessed. Tool scores are recalculated nightly.":
    "Puntuación de riesgo más alta (0–100) entre las herramientas de IA a las que accedió este departamento. Las puntuaciones se recalculan cada noche.",
  "API keys authenticate events sent to the REST API from a SIEM, script or browser extension. Syslog sources use their own keys.":
    "Las claves de API autentican los eventos enviados a la API REST desde un SIEM, un script o una extensión del navegador. Las fuentes de syslog usan sus propias claves.",
  '"blocked" if the proxy refused the request. Any other value is stored as "allowed"':
    '"blocked" si el proxy rechazó la solicitud. Cualquier otro valor se guarda como "allowed"',
  'Every line must start or end with vw_source=<key>, using its syslog source\'s key. A Netskope JSON object can carry it as a top-level "vw_source" member instead. An RFC 3164 or RFC 5424 header is removed before parsing. One example line per parser:':
    'Cada línea debe empezar o terminar con vw_source=<key>, con la clave de su fuente de syslog. Un objeto JSON de Netskope puede llevarla en su lugar como miembro "vw_source" de nivel superior. Un encabezado RFC 3164 o RFC 5424 se elimina antes del análisis. Una línea de ejemplo por parser:',
  "Could not load this page.": "No se pudo cargar esta página.",
  "You can change the Copilot settings. Only an Admin can see the results here.":
    "Puede cambiar la configuración de Copilot. Solo un administrador puede ver los resultados aquí.",
  "Could not load the overview.": "No se pudo cargar el resumen.",
  "No check has finished since Microsoft 365 was connected, so there are no numbers yet. Checks are started in Copilot settings, by hand or on a schedule.":
    "No ha terminado ninguna comprobación desde que se conectó Microsoft 365, así que aún no hay cifras. Las comprobaciones se inician en la configuración de Copilot, a mano o de forma programada.",
  "Microsoft 365 no longer has the groups of these teams: {names}.":
    "Microsoft 365 ya no tiene los grupos de estos equipos: {names}.",
  "More prompts may be waiting.": "Puede haber más prompts en espera.",
  "Last {days} days: {checked} prompt checked, {notChecked} not checked.":
    "Últimos {days} días: {checked} prompt comprobado, {notChecked} sin comprobar.",
  "Last {days} days: {checked} prompts checked, {notChecked} not checked.":
    "Últimos {days} días: {checked} prompts comprobados, {notChecked} sin comprobar.",
  "Prompts checked": "Prompts comprobados",
  "Prompts not checked": "Prompts sin comprobar",
  "Possible reasons: a prompt waited more than 7 days, for example because of the daily limit, the language model gave no usable answer, or a sensitive use was changed during the check.":
    "Posibles motivos: un prompt esperó más de 7 días, por ejemplo por el límite diario, el modelo de lenguaje no dio una respuesta útil o se modificó un uso sensible durante la comprobación.",
  "Prompts read per day": "Prompts leídos por día",
  "Other teams": "Otros equipos",
  "Each prompt counts on the day a check read it (UTC), which can be later than the day it was sent.":
    "Cada prompt cuenta el día en que una comprobación lo leyó (UTC), que puede ser posterior al día en que se envió.",
  "“Other teams” are teams that are no longer covered and, with employee names off, teams of fewer than 5 people.":
    "«Otros equipos» son los equipos que ya no se cubren y, si los nombres de los empleados están ocultos, los equipos de menos de 5 personas.",
  "People whose prompts Microsoft did not give: {count}.":
    "Personas cuyos prompts Microsoft no entregó: {count}.",
  "Open findings: {count}": "Hallazgos abiertos: {count}",
  "Open findings: {count}. See the Prompts tab for the prompts behind them.":
    "Hallazgos abiertos: {count}. Consulte la pestaña «Prompts» para ver los prompts correspondientes.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are never checked.":
    "La comprobación empieza con la primera revisión que encuentra a una persona en un equipo elegido. Los prompts enviados antes nunca se comprueban.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent in the {days} days before that are checked too. People who left a team and came back can be left out.":
    "La comprobación empieza con la primera revisión que encuentra a una persona en un equipo elegido. Los prompts enviados en los {days} días anteriores también se comprueban. Las personas que dejaron un equipo y volvieron pueden quedar excluidas.",
  "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are checked only while the settings include them.":
    "La comprobación empieza con la primera revisión que encuentra a una persona en un equipo elegido. Los prompts enviados antes solo se comprueban mientras la configuración los incluya.",
  "Not all of these were checked yet: this starts 24 hours after a person's first check, and new prompts go first.":
    "Todavía no se han comprobado todos: esto empieza 24 horas después de la primera comprobación de una persona, y los prompts nuevos van primero.",
  "For some people the time before is shorter: it does not go back beyond the moment Copilot usage was turned on or connected again.":
    "Para algunas personas el período anterior es más corto: no va más allá del momento en que el uso de Copilot se volvió a activar o conectar.",
  "This does not mean that there was no sensitive use: some use is never checked.":
    "Esto no significa que no haya habido ningún uso sensible: una parte del uso nunca se comprueba.",
  "People, by their latest check": "Personas, según su última comprobación",
  "Not shown for small groups": "No se muestra para grupos pequeños",
  "No numbers yet": "Aún no hay cifras",
  "about {count}": "unas {count}",
  "In the chosen teams": "En los equipos elegidos",
  "New prompts read": "Prompts nuevos leídos",
  "No new prompts": "Sin prompts nuevos",
  "Not readable": "No legibles",
  "Microsoft did not give their prompts.": "Microsoft no facilitó sus prompts.",
  "Check not finished": "Comprobación sin terminar",
  "They are tried again at the next check.": "Se volverá a intentar en la próxima comprobación.",
  "They wait for the next check.": "Esperan a la próxima comprobación.",
  "Last finished check: {date}": "Última comprobación terminada: {date}",
  "Never covered: people outside the chosen teams, Copilot Studio agents, personal Copilot accounts, and Copilot experiences that do not save history. People without a Microsoft 365 Copilot licence may be missing.":
    "Nunca se cubren: las personas fuera de los equipos elegidos, los agentes de Copilot Studio, las cuentas personales de Copilot y las experiencias de Copilot que no guardan historial. Pueden faltar personas sin licencia de Microsoft 365 Copilot.",
  "Prompts are not being checked. This needs a Microsoft 365 connection, the confirmed employee notice, at least one team, an LLM key and at least one sensitive use that is switched on.":
    "Los prompts no se están comprobando. Se necesita una conexión de Microsoft 365, el aviso a los empleados confirmado, al menos un equipo, una clave LLM y al menos un uso sensible activado.",
  "Choose Prompts to read recent prompts from Microsoft 365. Each view is recorded in the audit log.":
    "Elija Prompts para leer los prompts recientes de Microsoft 365. Cada consulta queda registrada en el registro de auditoría.",
  "The last finished check was not complete.": "La última comprobación terminada no fue completa.",
  "The last finished check ended early.": "La última comprobación terminada acabó antes de tiempo.",
  "Prompts not checked by then, and those sent while it was off, are never checked.":
    "Los prompts que no se habían comprobado hasta entonces y los enviados mientras estuvo desactivada nunca se comprueban.",
  "Prompts from before checking began still are, because the settings include them.":
    "Los prompts anteriores al inicio de las comprobaciones sí se comprueban, porque la configuración los incluye.",
  "The latest check failed, so the newest prompts may not be checked yet.":
    "La comprobación más reciente falló, así que es posible que los prompts más recientes aún no se hayan comprobado.",
  "Automatic checks are off: checks run only when somebody starts them.":
    "La comprobación automática está desactivada: solo se comprueba cuando alguien lo inicia.",
  "The last finished check was more than 7 days ago. New prompts that wait longer than 7 days are skipped, so some may never be checked.":
    "La última comprobación terminada fue hace más de 7 días. Los prompts nuevos que esperan más de 7 días se omiten, así que es posible que algunos nunca se comprueben.",
  "“Not checked” counts only prompts that were read. Prompts not read yet, and those of people who are not readable, are in neither number.":
    "«Sin comprobar» solo cuenta los prompts que se leyeron. Los prompts aún no leídos y los de las personas no legibles no están en ninguna de las dos cifras.",
  "Findings": "Hallazgos",
  "View findings": "Ver los hallazgos",
  "Could not load the findings.": "No se pudieron cargar los hallazgos.",
  "No findings yet": "Todavía no hay hallazgos",
  "No open findings": "No hay hallazgos abiertos",
  "No findings match these filters": "Ningún hallazgo coincide con estos filtros",
  "A finding means that prompts of a team matched a sensitive use without an approval. A language model makes the match and can be wrong, so talk to the team first.":
    "Un hallazgo significa que hay prompts de un equipo que coinciden con un uso sensible sin aprobación. La coincidencia la determina un modelo de lenguaje y puede equivocarse, así que hable primero con el equipo.",
  "Search sensitive uses or teams": "Buscar usos sensibles o equipos",
  "This list holds only the first {count} of {total} findings.":
    "Esta lista solo contiene los primeros {count} de {total} hallazgos.",
  "Sensitive use": "Uso sensible",
  "Details of {name}, {team}": "Detalles de {name}, {team}",
  "Fewer than 5": "Menos de 5",
  "First seen": "Visto por primera vez",
  "The sensitive use was deleted": "El uso sensible se eliminó",
  "Dismiss finding": "Descartar hallazgo",
  "Select a reason": "Seleccione un motivo",
  "The prompts do not match this sensitive use": "Los prompts no coinciden con este uso sensible",
  "Fictional or test data": "Datos ficticios o de prueba",
  "Acceptable use": "Uso aceptable",
  "This closes the finding. VerifyWise keeps checking this sensitive use, so later prompts can open a new one.":
    "Esto cierra el hallazgo. VerifyWise sigue comprobando este uso sensible, por lo que otros prompts pueden abrir un hallazgo nuevo.",
  "Could not dismiss the finding. Try again.":
    "No se pudo descartar el hallazgo. Inténtelo de nuevo.",
  "The finding was dismissed.": "El hallazgo se descartó.",
  "Dismissed: the prompts do not match this sensitive use":
    "Descartado: los prompts no coinciden con este uso sensible",
  "Dismissed: fictional or test data": "Descartado: datos ficticios o de prueba",
  "Dismissed: acceptable use": "Descartado: uso aceptable",
  "Dismissed: other reason": "Descartado: otro motivo",
  "Apps": "Aplicaciones",
  "Could not load the details.": "No se pudieron cargar los detalles.",
  "The flagged prompts behind this finding are no longer stored, so apps and employees are not shown.":
    "Los prompts marcados de este hallazgo ya no están guardados, por lo que no se muestran las aplicaciones ni los empleados.",
  "Apps are not shown because fewer than 5 people were involved.":
    "No se muestran las aplicaciones porque participaron menos de 5 personas.",
  "Employee names are turned off in Copilot settings.":
    "Los nombres de los empleados están desactivados en la configuración de Copilot.",
  "Apps and employees count only the prompts that are still stored: {count} of {total}.":
    "Las aplicaciones y los empleados solo cuentan los prompts que siguen guardados: {count} de {total}.",
  "Employees": "Empleados",
  "Name not known": "Nombre desconocido",
  "Their prompts matched this sensitive use. That does not mean that they broke a rule.":
    "Sus prompts coinciden con este uso sensible. Eso no significa que hayan incumplido una regla.",
};
