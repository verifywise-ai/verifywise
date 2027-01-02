// Strings of the webhooks tab of the settings for de, fr and es. English is the key.
// The /settings route loads this module (routeModules.ts).
//
// Each language ends with the texts that the server can answer the webhook routes with: it has no
// Spanish, its general limits are only in English, and the form shows some of them before it
// sends anything.

export const de: Record<string, string> = {
  "Webhooks": "Webhooks",
  "Tell another system when a record changes":
    "Ein anderes System benachrichtigen, wenn sich ein Datensatz ändert",
  "Tell another system when a record changes.":
    "Benachrichtigen Sie ein anderes System, wenn sich ein Datensatz ändert.",
  "Add webhook": "Webhook hinzufügen",
  "Edit webhook": "Webhook bearbeiten",
  "No webhooks yet": "Noch keine Webhooks",
  "The webhooks could not be loaded.": "Die Webhooks konnten nicht geladen werden.",
  "Back to webhooks": "Zurück zu den Webhooks",
  "Loading the webhook": "Webhook wird geladen",
  "The webhook could not be loaded.": "Der Webhook konnte nicht geladen werden.",
  "Address": "Adresse",
  "Last result": "Letztes Ergebnis",
  "No result yet": "Noch kein Ergebnis",
  "Delivered {time}": "Zugestellt {time}",
  "Failed {time}: {reason}": "Fehlgeschlagen {time}: {reason}",
  "Turned off": "Deaktiviert",
  "Turned off: {reason}": "Deaktiviert: {reason}",
  "Paused": "Pausiert",
  "On": "Ein",
  "Delivered": "Zugestellt",
  "Cancelled": "Abgebrochen",
  "failing for at least 5 days": "seit mindestens 5 Tagen fehlgeschlagen",
  "the receiver answered 410 Gone": "der Empfänger hat mit 410 Gone geantwortet",
  "no answer within 15 seconds": "keine Antwort innerhalb von 15 Sekunden",
  "the connection failed": "die Verbindung ist fehlgeschlagen",
  "the host name could not be found": "der Hostname wurde nicht gefunden",
  "the certificate or the encrypted connection was not accepted":
    "das Zertifikat oder die verschlüsselte Verbindung wurde nicht akzeptiert",
  "the receiver redirected the request, and redirects are not followed":
    "der Empfänger hat die Anfrage weitergeleitet, und Weiterleitungen werden nicht befolgt",
  "the address is not allowed": "die Adresse ist nicht erlaubt",
  "the receiver answered with an error": "der Empfänger hat mit einem Fehler geantwortet",
  "the receiver answered with status {code}": "der Empfänger hat mit dem Status {code} geantwortet",
  "the signing secret or the header value could not be read":
    "das Signaturgeheimnis oder der Header-Wert konnte nicht gelesen werden",
  "VerifyWise sends a request to the address when a chosen event happens.":
    "VerifyWise sendet eine Anfrage an die Adresse, wenn ein ausgewähltes Ereignis eintritt.",
  "All events": "Alle Ereignisse",
  "Events that VerifyWise adds later are not included.":
    "Ereignisse, die VerifyWise später hinzufügt, sind nicht enthalten.",
  "The events could not be loaded.": "Die Ereignisse konnten nicht geladen werden.",
  "Loading the events": "Ereignisse werden geladen",
  "Advanced": "Erweitert",
  "Add a header to every request, such as a token that the receiver asks for.":
    "Fügen Sie jeder Anfrage einen Header hinzu, zum Beispiel ein Token, das der Empfänger verlangt.",
  "Header name": "Header-Name",
  "Header value": "Header-Wert",
  "A value is stored. Leave empty to keep it.":
    "Ein Wert ist gespeichert. Lassen Sie das Feld leer, um ihn beizubehalten.",
  "Enter a header name.": "Geben Sie einen Header-Namen ein.",
  "Enter a header value.": "Geben Sie einen Header-Wert ein.",
  "Remove the user name and password from the address.":
    "Entfernen Sie Benutzernamen und Passwort aus der Adresse.",
  "Enter the address of another system, not localhost or a protected internal address.":
    "Geben Sie die Adresse eines anderen Systems ein, nicht localhost oder eine geschützte interne Adresse.",
  "Enter a header value that is not only spaces.":
    "Geben Sie einen Header-Wert ein, der nicht nur aus Leerzeichen besteht.",
  "To remove the header, leave its name empty.":
    "Um den Header zu entfernen, lassen Sie seinen Namen leer.",
  "Enter a full address of up to 2048 characters, such as https://example.com/webhooks.":
    "Geben Sie eine vollständige Adresse mit bis zu 2048 Zeichen ein, zum Beispiel https://example.com/webhooks.",
  "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.":
    "Verwenden Sie bis zu 100 Buchstaben, Ziffern oder Bindestriche und keinen reservierten Namen wie Host, Content-Type oder Webhook-Id.",
  "Copy the signing secret": "Signaturgeheimnis kopieren",
  "It is shown only once. If you lose it, you can replace it on the webhook's page.":
    "Es wird nur einmal angezeigt. Wenn Sie es verlieren, können Sie es auf der Seite des Webhooks ersetzen.",
  "Enter it in the system that receives the requests, so that it can check that they come from VerifyWise.":
    "Geben Sie es in dem System ein, das die Anfragen empfängt, damit es prüfen kann, dass sie von VerifyWise stammen.",
  "Signing secret": "Signaturgeheimnis",
  "Copy secret": "Geheimnis kopieren",
  "Could not copy the secret. Select it and copy it yourself.":
    "Das Geheimnis konnte nicht kopiert werden. Markieren und kopieren Sie es selbst.",
  "Use case created": "Anwendungsfall erstellt",
  "Use case updated": "Anwendungsfall aktualisiert",
  "Use case deleted": "Anwendungsfall gelöscht",
  "Risk created": "Risiko erstellt",
  "Risk updated": "Risiko aktualisiert",
  "Risk deleted": "Risiko gelöscht",
  "Vendor created": "Anbieter erstellt",
  "Vendor updated": "Anbieter aktualisiert",
  "Vendor deleted": "Anbieter gelöscht",
  "Vendor risk created": "Anbieterrisiko erstellt",
  "Vendor risk updated": "Anbieterrisiko aktualisiert",
  "Vendor risk deleted": "Anbieterrisiko gelöscht",
  "Model created": "Modell erstellt",
  "Model updated": "Modell aktualisiert",
  "Model deleted": "Modell gelöscht",
  "Model risk created": "Modellrisiko erstellt",
  "Model risk updated": "Modellrisiko aktualisiert",
  "Model risk deleted": "Modellrisiko gelöscht",
  "Policy created": "Richtlinie erstellt",
  "Policy updated": "Richtlinie aktualisiert",
  "Policy deleted": "Richtlinie gelöscht",
  "Incident created": "Vorfall erstellt",
  "Incident updated": "Vorfall aktualisiert",
  "Incident deleted": "Vorfall gelöscht",
  "Task created": "Aufgabe erstellt",
  "Task updated": "Aufgabe aktualisiert",
  "Task deleted": "Aufgabe gelöscht",
  "Training created": "Schulung erstellt",
  "Training updated": "Schulung aktualisiert",
  "Training deleted": "Schulung gelöscht",
  "Dataset created": "Datensatz erstellt",
  "Dataset updated": "Datensatz aktualisiert",
  "Dataset deleted": "Datensatz gelöscht",
  "Approval requested": "Genehmigung angefordert",
  "Approval approved": "Genehmigung erteilt",
  "Requested": "Angefordert",
  "Withdrawn": "Zurückgezogen",
  "Test message": "Testnachricht",
  "Answer": "Antwort",
  "Attempts": "Versuche",
  "Could not copy the body. Select it and copy it yourself.":
    "Der Inhalt konnte nicht kopiert werden. Markieren und kopieren Sie ihn selbst.",
  "Delete this webhook?": "Diesen Webhook löschen?",
  "Delete webhook": "Webhook löschen",
  "This webhook sends nothing more, and all its deliveries are deleted. This can't be undone.":
    "Dieser Webhook sendet nichts mehr, und alle seine Zustellungen werden gelöscht. Das kann nicht rückgängig gemacht werden.",
  "Deliveries": "Zustellungen",
  "Delivery": "Zustellung",
  "Deliveries that still wait are sent, which can be many requests. Events from the time it was paused are not sent.":
    "Zustellungen, die noch warten, werden gesendet. Das können viele Anfragen sein. Ereignisse aus der Zeit der Pause werden nicht gesendet.",
  "Only new events are sent. Deliveries that waited when it was turned off were cancelled, and events since then are not sent. You can send failed and cancelled deliveries again afterwards.":
    "Nur neue Ereignisse werden gesendet. Zustellungen, die beim Deaktivieren warteten, wurden abgebrochen, und Ereignisse seitdem werden nicht gesendet. Fehlgeschlagene und abgebrochene Zustellungen können Sie danach erneut senden.",
  "Every failed or cancelled delivery from the chosen time is sent again, except test messages. This can be many requests.":
    "Jede fehlgeschlagene oder abgebrochene Zustellung aus dem gewählten Zeitraum wird erneut gesendet, außer Testnachrichten. Das können viele Anfragen sein.",
  "Last answer": "Letzte Antwort",
  "Loading the delivery": "Zustellung wird geladen",
  "No answer on record": "Keine Antwort verzeichnet",
  "No answer yet": "Noch keine Antwort",
  "No deliveries in the last 30 days": "Keine Zustellungen in den letzten 30 Tagen",
  "No deliveries match the filters": "Keine Zustellungen entsprechen den Filtern",
  "Not sent": "Nicht gesendet",
  "Pause": "Pausieren",
  "Webhooks are off for your organization.": "Webhooks sind für Ihre Organisation ausgeschaltet.",
  "Turn them on in the list of webhooks": "In der Liste der Webhooks einschalten",
  "Turn on webhooks for your organization first.":
    "Schalten Sie zuerst Webhooks für Ihre Organisation ein.",
  "Turn on webhooks": "Webhooks einschalten",
  "Turn off webhooks": "Webhooks ausschalten",
  "Turn off webhooks?": "Webhooks ausschalten?",
  "Nothing new is sent, and events that happen while webhooks are off are not sent later either. Deliveries that wait are cancelled. You can send those again once webhooks are back on. Your webhooks are kept.":
    "Es wird nichts Neues gesendet, und Ereignisse, die währenddessen eintreten, werden auch später nicht gesendet. Wartende Zustellungen werden abgebrochen. Sie können sie erneut senden, sobald Webhooks wieder eingeschaltet sind. Ihre Webhooks bleiben erhalten.",
  "Webhooks could not be turned on.": "Webhooks konnten nicht eingeschaltet werden.",
  "Webhooks could not be turned off.": "Webhooks konnten nicht ausgeschaltet werden.",
  "Turn on this webhook?": "Diesen Webhook einschalten?",
  "Replace secret": "Geheimnis ersetzen",
  "Replace the signing secret?": "Signaturgeheimnis ersetzen?",
  "You get a new secret to enter in the receiver. The current one still works for 24 hours.":
    "Sie erhalten ein neues Geheimnis, das Sie beim Empfänger eingeben. Das aktuelle gilt noch 24 Stunden.",
  "The old secret from the last replacement stops working at once.":
    "Das alte Geheimnis der letzten Ersetzung gilt sofort nicht mehr.",
  "The old secret still works until {time}.": "Das alte Geheimnis gilt noch bis {time}.",
  "Stop the old secret now": "Altes Geheimnis jetzt ungültig machen",
  "Request body": "Inhalt der Anfrage",
  "Send again": "Erneut senden",
  "Send failed again": "Fehlgeschlagene erneut senden",
  "Send failed deliveries again": "Fehlgeschlagene Zustellungen erneut senden",
  "Send test": "Test senden",
  "Sent again by a person": "Von einer Person erneut gesendet",
  "Status {code}": "Status {code}",
  "The test failed. There is no answer on record.":
    "Der Test ist fehlgeschlagen. Es ist keine Antwort verzeichnet.",
  "The test failed. {answer}.": "Der Test ist fehlgeschlagen. {answer}.",
  "The test has no result yet. It will be in the deliveries below.":
    "Der Test hat noch kein Ergebnis. Sie finden es später unten in den Zustellungen.",
  "The test was delivered. {answer} after {duration}.":
    "Der Test wurde zugestellt. {answer} nach {duration}.",
  "Waiting for the answer to the test.": "Warten auf die Antwort auf den Test.",
  "There was nothing to send again.": "Es gab nichts erneut zu senden.",
  "{count} delivery was queued to be sent again.":
    "{count} Zustellung wurde zum erneuten Senden eingereiht.",
  "{count} deliveries were queued to be sent again.":
    "{count} Zustellungen wurden zum erneuten Senden eingereiht.",
  "The deliveries could not be loaded.": "Die Zustellungen konnten nicht geladen werden.",
  "The deliveries could not be sent again.":
    "Die Zustellungen konnten nicht erneut gesendet werden.",
  "The delivery could not be loaded.": "Die Zustellung konnte nicht geladen werden.",
  "The delivery could not be sent again.": "Die Zustellung konnte nicht erneut gesendet werden.",
  "The old secret could not be stopped.":
    "Das alte Geheimnis konnte nicht ungültig gemacht werden.",
  "The secret could not be replaced.": "Das Geheimnis konnte nicht ersetzt werden.",
  "The test could not be sent.": "Der Test konnte nicht gesendet werden.",
  "The webhook could not be deleted.": "Der Webhook konnte nicht gelöscht werden.",
  "The webhook could not be paused.": "Der Webhook konnte nicht pausiert werden.",
  "The webhook could not be turned on.": "Der Webhook konnte nicht eingeschaltet werden.",
  "The test was delivered. {answer}.": "Der Test wurde zugestellt. {answer}.",
  "Waits until the webhook is turned on": "Wartet, bis der Webhook eingeschaltet wird",
  "Next attempt: {time}": "Nächster Versuch: {time}",
  "No event has been delivered since {time}. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.":
    "Seit {time} wurde kein Ereignis zugestellt. Ist das nach 5 Tagen immer noch so, wird der Webhook deaktiviert, sobald bei einer Zustellung auch der letzte Versuch fehlschlägt. Tests zählen nicht.",
  "Stop the old secret now?": "Altes Geheimnis jetzt ungültig machen?",
  "Stop the old secret": "Altes Geheimnis ungültig machen",
  "A receiver that still uses the old secret refuses every request from then on. This can't be undone.":
    "Ein Empfänger, der noch das alte Geheimnis verwendet, lehnt ab dann jede Anfrage ab. Das kann nicht rückgängig gemacht werden.",
  "The period counts from when the event happened.":
    "Für den Zeitraum zählt, wann das Ereignis eingetreten ist.",

  // The server's texts.
  "The request is not valid.": "Die Anfrage ist ungültig.",
  "Enter a name of up to 255 characters.": "Geben Sie einen Namen mit bis zu 255 Zeichen ein.",
  "Enter an address that starts with https://":
    "Geben Sie eine Adresse ein, die mit https:// beginnt",
  "This address can't be used.": "Diese Adresse kann nicht verwendet werden.",
  "Choose at least one event.": "Wählen Sie mindestens ein Ereignis aus.",
  "This header name can't be used.": "Dieser Header-Name kann nicht verwendet werden.",
  "This header value can't be used.": "Dieser Header-Wert kann nicht verwendet werden.",
  "Enter the header value again, because the address changed.":
    "Geben Sie den Header-Wert erneut ein, da sich die Adresse geändert hat.",
  "You can add up to 10 webhooks.": "Sie können bis zu 10 Webhooks hinzufügen.",
  "Webhook not found.": "Webhook nicht gefunden.",
  "Choose a number of days from 1 to 30.": "Wählen Sie eine Anzahl von Tagen von 1 bis 30.",
  "Delivery not found.": "Zustellung nicht gefunden.",
  "This delivery is still waiting to be sent.": "Diese Zustellung wartet noch auf den Versand.",
  "Turn the webhook on first.": "Schalten Sie zuerst den Webhook ein.",
  "Send a new test instead.": "Senden Sie stattdessen einen neuen Test.",
  "This delivery can't be sent again.": "Diese Zustellung kann nicht erneut gesendet werden.",
  "This delivery is older than 30 days and can't be sent again.":
    "Diese Zustellung ist älter als 30 Tage und kann nicht erneut gesendet werden.",
  "Too many tests. Try again in a minute.":
    "Zu viele Tests. Versuchen Sie es in einer Minute erneut.",
  "Too many resends. Try again in a minute.":
    "Zu viele erneute Sendungen. Versuchen Sie es in einer Minute erneut.",
  "Access denied": "Zugriff verweigert",
  "Authentication required": "Authentifizierung erforderlich",
  "Token not found": "Token nicht gefunden",
  "Unauthorized **": "Nicht autorisiert **",
  "Token expired": "Token abgelaufen",
  "Invalid token": "Ungültiges Token",
  "API token is invalid or has been revoked": "Das API-Token ist ungültig oder wurde widerrufen",
  "Not allowed to access": "Zugriff nicht erlaubt",
  "User does not belong to this organization": "Benutzer gehört nicht zu dieser Organisation",
  "CSRF token missing or invalid": "CSRF-Token fehlt oder ist ungültig",
  "Too many requests from this IP, please slow down and retry":
    "Zu viele Anfragen von dieser IP-Adresse. Bitte warten Sie kurz und versuchen Sie es erneut.",
  "Rate limiting is temporarily unavailable, please retry shortly":
    "Die Begrenzung der Anfragen ist vorübergehend nicht verfügbar. Bitte versuchen Sie es in Kürze erneut.",
};

export const fr: Record<string, string> = {
  "Webhooks": "Webhooks",
  "Tell another system when a record changes":
    "Prévenir un autre système quand un enregistrement change",
  "Tell another system when a record changes.":
    "Prévenez un autre système quand un enregistrement change.",
  "Add webhook": "Ajouter un webhook",
  "Edit webhook": "Modifier le webhook",
  "No webhooks yet": "Aucun webhook pour le moment",
  "The webhooks could not be loaded.": "Les webhooks n'ont pas pu être chargés.",
  "Back to webhooks": "Retour aux webhooks",
  "Loading the webhook": "Chargement du webhook",
  "The webhook could not be loaded.": "Le webhook n'a pas pu être chargé.",
  "Address": "Adresse",
  "Last result": "Dernier résultat",
  "No result yet": "Pas encore de résultat",
  "Delivered {time}": "Livré {time}",
  "Failed {time}: {reason}": "Échec {time} : {reason}",
  "Turned off": "Désactivé",
  "Turned off: {reason}": "Désactivé : {reason}",
  "Paused": "En pause",
  "On": "Activé",
  "Delivered": "Livré",
  "Cancelled": "Annulé",
  "failing for at least 5 days": "en échec depuis au moins 5 jours",
  "the receiver answered 410 Gone": "le destinataire a répondu 410 Gone",
  "no answer within 15 seconds": "pas de réponse en 15 secondes",
  "the connection failed": "la connexion a échoué",
  "the host name could not be found": "le nom d'hôte est introuvable",
  "the certificate or the encrypted connection was not accepted":
    "le certificat ou la connexion chiffrée n'a pas été accepté",
  "the receiver redirected the request, and redirects are not followed":
    "le destinataire a redirigé la requête, et les redirections ne sont pas suivies",
  "the address is not allowed": "l'adresse n'est pas autorisée",
  "the receiver answered with an error": "le destinataire a répondu par une erreur",
  "the receiver answered with status {code}": "le destinataire a répondu avec le statut {code}",
  "the signing secret or the header value could not be read":
    "le secret de signature ou la valeur de l'en-tête n'a pas pu être lu",
  "VerifyWise sends a request to the address when a chosen event happens.":
    "VerifyWise envoie une requête à l'adresse quand un événement choisi se produit.",
  "All events": "Tous les événements",
  "Events that VerifyWise adds later are not included.":
    "Les événements que VerifyWise ajoutera plus tard ne sont pas inclus.",
  "The events could not be loaded.": "Les événements n'ont pas pu être chargés.",
  "Loading the events": "Chargement des événements",
  "Advanced": "Avancé",
  "Add a header to every request, such as a token that the receiver asks for.":
    "Ajoutez un en-tête à chaque requête, par exemple un jeton demandé par le destinataire.",
  "Header name": "Nom de l'en-tête",
  "Header value": "Valeur de l'en-tête",
  "A value is stored. Leave empty to keep it.":
    "Une valeur est enregistrée. Laissez vide pour la conserver.",
  "Enter a header name.": "Saisissez un nom d'en-tête.",
  "Enter a header value.": "Saisissez une valeur d'en-tête.",
  "Remove the user name and password from the address.":
    "Retirez le nom d'utilisateur et le mot de passe de l'adresse.",
  "Enter the address of another system, not localhost or a protected internal address.":
    "Saisissez l'adresse d'un autre système, pas localhost ni une adresse interne protégée.",
  "Enter a header value that is not only spaces.":
    "Saisissez une valeur d'en-tête qui ne contient pas que des espaces.",
  "To remove the header, leave its name empty.": "Pour supprimer l'en-tête, laissez son nom vide.",
  "Enter a full address of up to 2048 characters, such as https://example.com/webhooks.":
    "Saisissez une adresse complète de 2048 caractères au maximum, par exemple https://example.com/webhooks.",
  "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.":
    "Utilisez au maximum 100 lettres, chiffres ou traits d'union, et pas un nom réservé comme Host, Content-Type ou Webhook-Id.",
  "Copy the signing secret": "Copiez le secret de signature",
  "It is shown only once. If you lose it, you can replace it on the webhook's page.":
    "Il n'est affiché qu'une seule fois. Si vous le perdez, vous pouvez le remplacer sur la page du webhook.",
  "Enter it in the system that receives the requests, so that it can check that they come from VerifyWise.":
    "Saisissez-le dans le système qui reçoit les requêtes, pour qu'il puisse vérifier qu'elles viennent de VerifyWise.",
  "Signing secret": "Secret de signature",
  "Copy secret": "Copier le secret",
  "Could not copy the secret. Select it and copy it yourself.":
    "Impossible de copier le secret. Sélectionnez-le et copiez-le vous-même.",
  "Use case created": "Cas d'usage créé",
  "Use case updated": "Cas d'usage mis à jour",
  "Use case deleted": "Cas d'usage supprimé",
  "Risk created": "Risque créé",
  "Risk updated": "Risque mis à jour",
  "Risk deleted": "Risque supprimé",
  "Vendor created": "Fournisseur créé",
  "Vendor updated": "Fournisseur mis à jour",
  "Vendor deleted": "Fournisseur supprimé",
  "Vendor risk created": "Risque fournisseur créé",
  "Vendor risk updated": "Risque fournisseur mis à jour",
  "Vendor risk deleted": "Risque fournisseur supprimé",
  "Model created": "Modèle créé",
  "Model updated": "Modèle mis à jour",
  "Model deleted": "Modèle supprimé",
  "Model risk created": "Risque du modèle créé",
  "Model risk updated": "Risque du modèle mis à jour",
  "Model risk deleted": "Risque du modèle supprimé",
  "Policy created": "Politique créée",
  "Policy updated": "Politique mise à jour",
  "Policy deleted": "Politique supprimée",
  "Incident created": "Incident créé",
  "Incident updated": "Incident mis à jour",
  "Incident deleted": "Incident supprimé",
  "Task created": "Tâche créée",
  "Task updated": "Tâche mise à jour",
  "Task deleted": "Tâche supprimée",
  "Training created": "Formation créée",
  "Training updated": "Formation mise à jour",
  "Training deleted": "Formation supprimée",
  "Dataset created": "Jeu de données créé",
  "Dataset updated": "Jeu de données mis à jour",
  "Dataset deleted": "Jeu de données supprimé",
  "Approval requested": "Approbation demandée",
  "Approval approved": "Approbation accordée",
  "Requested": "Demandé",
  "Withdrawn": "Retiré",
  "Test message": "Message de test",
  "Answer": "Réponse",
  "Attempts": "Tentatives",
  "Could not copy the body. Select it and copy it yourself.":
    "Impossible de copier le corps. Sélectionnez-le et copiez-le vous-même.",
  "Delete this webhook?": "Supprimer ce webhook ?",
  "Delete webhook": "Supprimer le webhook",
  "This webhook sends nothing more, and all its deliveries are deleted. This can't be undone.":
    "Ce webhook n'envoie plus rien, et tous ses envois sont supprimés. Cette action est irréversible.",
  "Deliveries": "Envois",
  "Delivery": "Envoi",
  "Deliveries that still wait are sent, which can be many requests. Events from the time it was paused are not sent.":
    "Les envois encore en attente sont effectués, ce qui peut représenter de nombreuses requêtes. Les événements survenus pendant la pause ne sont pas envoyés.",
  "Only new events are sent. Deliveries that waited when it was turned off were cancelled, and events since then are not sent. You can send failed and cancelled deliveries again afterwards.":
    "Seuls les nouveaux événements sont envoyés. Les envois en attente lors de la désactivation ont été annulés, et les événements survenus depuis ne sont pas envoyés. Vous pourrez ensuite renvoyer les envois échoués et annulés.",
  "Every failed or cancelled delivery from the chosen time is sent again, except test messages. This can be many requests.":
    "Chaque envoi échoué ou annulé de la période choisie est renvoyé, sauf les messages de test. Cela peut représenter de nombreuses requêtes.",
  "Last answer": "Dernière réponse",
  "Loading the delivery": "Chargement de l'envoi",
  "No answer on record": "Aucune réponse enregistrée",
  "No answer yet": "Pas encore de réponse",
  "No deliveries in the last 30 days": "Aucun envoi au cours des 30 derniers jours",
  "No deliveries match the filters": "Aucun envoi ne correspond aux filtres",
  "Not sent": "Non envoyé",
  "Pause": "Mettre en pause",
  "Webhooks are off for your organization.":
    "Les webhooks sont désactivés pour votre organisation.",
  "Turn them on in the list of webhooks": "Les activer dans la liste des webhooks",
  "Turn on webhooks for your organization first.":
    "Activez d'abord les webhooks pour votre organisation.",
  "Turn on webhooks": "Activer les webhooks",
  "Turn off webhooks": "Désactiver les webhooks",
  "Turn off webhooks?": "Désactiver les webhooks ?",
  "Nothing new is sent, and events that happen while webhooks are off are not sent later either. Deliveries that wait are cancelled. You can send those again once webhooks are back on. Your webhooks are kept.":
    "Rien de nouveau n'est envoyé, et les événements qui surviennent pendant la désactivation ne seront pas envoyés plus tard non plus. Les envois en attente sont annulés. Vous pourrez les renvoyer une fois les webhooks réactivés. Vos webhooks sont conservés.",
  "Webhooks could not be turned on.": "Les webhooks n'ont pas pu être activés.",
  "Webhooks could not be turned off.": "Les webhooks n'ont pas pu être désactivés.",
  "Turn on this webhook?": "Activer ce webhook ?",
  "Replace secret": "Remplacer le secret",
  "Replace the signing secret?": "Remplacer le secret de signature ?",
  "You get a new secret to enter in the receiver. The current one still works for 24 hours.":
    "Vous obtenez un nouveau secret à saisir chez le destinataire. Le secret actuel reste valable 24 heures.",
  "The old secret from the last replacement stops working at once.":
    "L'ancien secret du dernier remplacement cesse de fonctionner immédiatement.",
  "The old secret still works until {time}.": "L'ancien secret reste valable jusqu'au {time}.",
  "Stop the old secret now": "Désactiver l'ancien secret maintenant",
  "Request body": "Corps de la requête",
  "Send again": "Renvoyer",
  "Send failed again": "Renvoyer les échecs",
  "Send failed deliveries again": "Renvoyer les envois échoués",
  "Send test": "Envoyer un test",
  "Sent again by a person": "Renvoyé par une personne",
  "Status {code}": "Statut {code}",
  "The test failed. There is no answer on record.":
    "Le test a échoué. Aucune réponse n'est enregistrée.",
  "The test failed. {answer}.": "Le test a échoué. {answer}.",
  "The test has no result yet. It will be in the deliveries below.":
    "Le test n'a pas encore de résultat. Il apparaîtra dans les envois ci-dessous.",
  "The test was delivered. {answer} after {duration}.":
    "Le test a été livré. {answer} après {duration}.",
  "Waiting for the answer to the test.": "En attente de la réponse au test.",
  "There was nothing to send again.": "Il n'y avait rien à renvoyer.",
  "{count} delivery was queued to be sent again.":
    "{count} envoi a été mis en file d'attente pour être renvoyé.",
  "{count} deliveries were queued to be sent again.":
    "{count} envois ont été mis en file d'attente pour être renvoyés.",
  "The deliveries could not be loaded.": "Les envois n'ont pas pu être chargés.",
  "The deliveries could not be sent again.": "Les envois n'ont pas pu être renvoyés.",
  "The delivery could not be loaded.": "L'envoi n'a pas pu être chargé.",
  "The delivery could not be sent again.": "L'envoi n'a pas pu être renvoyé.",
  "The old secret could not be stopped.": "L'ancien secret n'a pas pu être désactivé.",
  "The secret could not be replaced.": "Le secret n'a pas pu être remplacé.",
  "The test could not be sent.": "Le test n'a pas pu être envoyé.",
  "The webhook could not be deleted.": "Le webhook n'a pas pu être supprimé.",
  "The webhook could not be paused.": "Le webhook n'a pas pu être mis en pause.",
  "The webhook could not be turned on.": "Le webhook n'a pas pu être activé.",
  "The test was delivered. {answer}.": "Le test a été livré. {answer}.",
  "Waits until the webhook is turned on": "Attend que le webhook soit activé",
  "Next attempt: {time}": "Prochaine tentative : {time}",
  "No event has been delivered since {time}. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.":
    "Aucun événement n'a été livré depuis le {time}. Si c'est toujours le cas après 5 jours, le webhook est désactivé dès que la dernière tentative d'un envoi échoue. Les tests ne comptent pas.",
  "Stop the old secret now?": "Désactiver l'ancien secret maintenant ?",
  "Stop the old secret": "Désactiver l'ancien secret",
  "A receiver that still uses the old secret refuses every request from then on. This can't be undone.":
    "Un destinataire qui utilise encore l'ancien secret refuse dès lors toutes les requêtes. Cette action est irréversible.",
  "The period counts from when the event happened.":
    "La période se compte à partir du moment où l'événement s'est produit.",

  // The server's texts.
  "The request is not valid.": "La requête n'est pas valide.",
  "Enter a name of up to 255 characters.": "Saisissez un nom de 255 caractères maximum.",
  "Enter an address that starts with https://": "Saisissez une adresse qui commence par https://",
  "This address can't be used.": "Cette adresse ne peut pas être utilisée.",
  "Choose at least one event.": "Choisissez au moins un événement.",
  "This header name can't be used.": "Ce nom d'en-tête ne peut pas être utilisé.",
  "This header value can't be used.": "Cette valeur d'en-tête ne peut pas être utilisée.",
  "Enter the header value again, because the address changed.":
    "Saisissez à nouveau la valeur de l'en-tête, car l'adresse a changé.",
  "You can add up to 10 webhooks.": "Vous pouvez ajouter jusqu'à 10 webhooks.",
  "Webhook not found.": "Webhook introuvable.",
  "Choose a number of days from 1 to 30.": "Choisissez un nombre de jours de 1 à 30.",
  "Delivery not found.": "Envoi introuvable.",
  "This delivery is still waiting to be sent.": "Cet envoi est encore en attente.",
  "Turn the webhook on first.": "Activez d'abord le webhook.",
  "Send a new test instead.": "Envoyez plutôt un nouveau test.",
  "This delivery can't be sent again.": "Cet envoi ne peut pas être renvoyé.",
  "This delivery is older than 30 days and can't be sent again.":
    "Cet envoi date de plus de 30 jours et ne peut pas être renvoyé.",
  "Too many tests. Try again in a minute.": "Trop de tests. Réessayez dans une minute.",
  "Too many resends. Try again in a minute.": "Trop de renvois. Réessayez dans une minute.",
  "Access denied": "Accès refusé",
  "Authentication required": "Authentification requise",
  "Token not found": "Jeton introuvable",
  "Unauthorized **": "Non autorisé **",
  "Token expired": "Jeton expiré",
  "Invalid token": "Jeton invalide",
  "API token is invalid or has been revoked": "Le jeton API est invalide ou a été révoqué",
  "Not allowed to access": "Accès non autorisé",
  "User does not belong to this organization":
    "L'utilisateur n'appartient pas à cette organisation",
  "CSRF token missing or invalid": "Jeton CSRF manquant ou invalide",
  "Too many requests from this IP, please slow down and retry":
    "Trop de requêtes depuis cette adresse IP. Patientez un instant, puis réessayez.",
  "Rate limiting is temporarily unavailable, please retry shortly":
    "La limitation des requêtes est temporairement indisponible. Réessayez dans quelques instants.",
};

export const es: Record<string, string> = {
  "Webhooks": "Webhooks",
  "Tell another system when a record changes": "Avisar a otro sistema cuando cambia un registro",
  "Tell another system when a record changes.": "Avise a otro sistema cuando cambie un registro.",
  "Add webhook": "Añadir webhook",
  "Edit webhook": "Editar webhook",
  "No webhooks yet": "Aún no hay webhooks",
  "The webhooks could not be loaded.": "No se pudieron cargar los webhooks.",
  "Back to webhooks": "Volver a los webhooks",
  "Loading the webhook": "Cargando el webhook",
  "The webhook could not be loaded.": "No se pudo cargar el webhook.",
  "Address": "Dirección",
  "Last result": "Último resultado",
  "No result yet": "Aún sin resultado",
  "Delivered {time}": "Entregado {time}",
  "Failed {time}: {reason}": "Error {time}: {reason}",
  "Turned off": "Desactivado",
  "Turned off: {reason}": "Desactivado: {reason}",
  "Paused": "En pausa",
  "On": "Activado",
  "Delivered": "Entregado",
  "Cancelled": "Cancelado",
  "failing for at least 5 days": "con errores desde hace al menos 5 días",
  "the receiver answered 410 Gone": "el receptor respondió 410 Gone",
  "no answer within 15 seconds": "sin respuesta en 15 segundos",
  "the connection failed": "la conexión falló",
  "the host name could not be found": "no se encontró el nombre de host",
  "the certificate or the encrypted connection was not accepted":
    "no se aceptó el certificado o la conexión cifrada",
  "the receiver redirected the request, and redirects are not followed":
    "el receptor redirigió la solicitud, y las redirecciones no se siguen",
  "the address is not allowed": "la dirección no está permitida",
  "the receiver answered with an error": "el receptor respondió con un error",
  "the receiver answered with status {code}": "el receptor respondió con el estado {code}",
  "the signing secret or the header value could not be read":
    "no se pudo leer el secreto de firma o el valor del encabezado",
  "VerifyWise sends a request to the address when a chosen event happens.":
    "VerifyWise envía una solicitud a la dirección cuando ocurre un evento elegido.",
  "All events": "Todos los eventos",
  "Events that VerifyWise adds later are not included.":
    "Los eventos que VerifyWise añada más adelante no están incluidos.",
  "The events could not be loaded.": "No se pudieron cargar los eventos.",
  "Loading the events": "Cargando los eventos",
  "Advanced": "Avanzado",
  "Add a header to every request, such as a token that the receiver asks for.":
    "Añada un encabezado a cada solicitud, por ejemplo un token que pida el receptor.",
  "Header name": "Nombre del encabezado",
  "Header value": "Valor del encabezado",
  "A value is stored. Leave empty to keep it.":
    "Hay un valor guardado. Deje el campo vacío para conservarlo.",
  "Enter a header name.": "Introduzca un nombre de encabezado.",
  "Enter a header value.": "Introduzca un valor de encabezado.",
  "Remove the user name and password from the address.":
    "Quite el nombre de usuario y la contraseña de la dirección.",
  "Enter the address of another system, not localhost or a protected internal address.":
    "Introduzca la dirección de otro sistema, no localhost ni una dirección interna protegida.",
  "Enter a header value that is not only spaces.":
    "Introduzca un valor de encabezado que no contenga solo espacios.",
  "To remove the header, leave its name empty.": "Para quitar el encabezado, deje su nombre vacío.",
  "Enter a full address of up to 2048 characters, such as https://example.com/webhooks.":
    "Introduzca una dirección completa de hasta 2048 caracteres, por ejemplo https://example.com/webhooks.",
  "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.":
    "Use hasta 100 letras, números o guiones, y no un nombre reservado como Host, Content-Type o Webhook-Id.",
  "Copy the signing secret": "Copie el secreto de firma",
  "It is shown only once. If you lose it, you can replace it on the webhook's page.":
    "Solo se muestra una vez. Si lo pierde, puede reemplazarlo en la página del webhook.",
  "Enter it in the system that receives the requests, so that it can check that they come from VerifyWise.":
    "Introdúzcalo en el sistema que recibe las solicitudes, para que pueda comprobar que provienen de VerifyWise.",
  "Signing secret": "Secreto de firma",
  "Copy secret": "Copiar el secreto",
  "Could not copy the secret. Select it and copy it yourself.":
    "No se pudo copiar el secreto. Selecciónelo y cópielo usted mismo.",
  "Use case created": "Caso de uso creado",
  "Use case updated": "Caso de uso actualizado",
  "Use case deleted": "Caso de uso eliminado",
  "Risk created": "Riesgo creado",
  "Risk updated": "Riesgo actualizado",
  "Risk deleted": "Riesgo eliminado",
  "Vendor created": "Proveedor creado",
  "Vendor updated": "Proveedor actualizado",
  "Vendor deleted": "Proveedor eliminado",
  "Vendor risk created": "Riesgo del proveedor creado",
  "Vendor risk updated": "Riesgo del proveedor actualizado",
  "Vendor risk deleted": "Riesgo del proveedor eliminado",
  "Model created": "Modelo creado",
  "Model updated": "Modelo actualizado",
  "Model deleted": "Modelo eliminado",
  "Model risk created": "Riesgo del modelo creado",
  "Model risk updated": "Riesgo del modelo actualizado",
  "Model risk deleted": "Riesgo del modelo eliminado",
  "Policy created": "Política creada",
  "Policy updated": "Política actualizada",
  "Policy deleted": "Política eliminada",
  "Incident created": "Incidente creado",
  "Incident updated": "Incidente actualizado",
  "Incident deleted": "Incidente eliminado",
  "Task created": "Tarea creada",
  "Task updated": "Tarea actualizada",
  "Task deleted": "Tarea eliminada",
  "Training created": "Formación creada",
  "Training updated": "Formación actualizada",
  "Training deleted": "Formación eliminada",
  "Dataset created": "Conjunto de datos creado",
  "Dataset updated": "Conjunto de datos actualizado",
  "Dataset deleted": "Conjunto de datos eliminado",
  "Approval requested": "Aprobación solicitada",
  "Approval approved": "Aprobación concedida",
  "Requested": "Solicitado",
  "Withdrawn": "Retirado",
  "Test message": "Mensaje de prueba",
  "Answer": "Respuesta",
  "Attempts": "Intentos",
  "Could not copy the body. Select it and copy it yourself.":
    "No se pudo copiar el cuerpo. Selecciónelo y cópielo usted mismo.",
  "Delete this webhook?": "¿Eliminar este webhook?",
  "Delete webhook": "Eliminar webhook",
  "This webhook sends nothing more, and all its deliveries are deleted. This can't be undone.":
    "Este webhook deja de enviar y se eliminan todas sus entregas. Esta acción no se puede deshacer.",
  "Deliveries": "Entregas",
  "Delivery": "Entrega",
  "Deliveries that still wait are sent, which can be many requests. Events from the time it was paused are not sent.":
    "Se envían las entregas que siguen en espera, lo que puede suponer muchas solicitudes. Los eventos ocurridos durante la pausa no se envían.",
  "Only new events are sent. Deliveries that waited when it was turned off were cancelled, and events since then are not sent. You can send failed and cancelled deliveries again afterwards.":
    "Solo se envían los eventos nuevos. Las entregas que esperaban cuando se desactivó se cancelaron, y los eventos ocurridos desde entonces no se envían. Después puede volver a enviar las entregas fallidas y canceladas.",
  "Every failed or cancelled delivery from the chosen time is sent again, except test messages. This can be many requests.":
    "Cada entrega fallida o cancelada del periodo elegido se vuelve a enviar, excepto los mensajes de prueba. Pueden ser muchas solicitudes.",
  "Last answer": "Última respuesta",
  "Loading the delivery": "Cargando la entrega",
  "No answer on record": "No hay ninguna respuesta registrada",
  "No answer yet": "Aún sin respuesta",
  "No deliveries in the last 30 days": "No hay entregas en los últimos 30 días",
  "No deliveries match the filters": "Ninguna entrega coincide con los filtros",
  "Not sent": "No enviado",
  "Pause": "Pausar",
  "Webhooks are off for your organization.":
    "Los webhooks están desactivados para su organización.",
  "Turn them on in the list of webhooks": "Activarlos en la lista de webhooks",
  "Turn on webhooks for your organization first.":
    "Active primero los webhooks para su organización.",
  "Turn on webhooks": "Activar los webhooks",
  "Turn off webhooks": "Desactivar los webhooks",
  "Turn off webhooks?": "¿Desactivar los webhooks?",
  "Nothing new is sent, and events that happen while webhooks are off are not sent later either. Deliveries that wait are cancelled. You can send those again once webhooks are back on. Your webhooks are kept.":
    "No se envía nada nuevo y los eventos que ocurran mientras estén desactivados tampoco se enviarán después. Las entregas en espera se cancelan. Podrá volver a enviarlas cuando los webhooks estén activados de nuevo. Sus webhooks se conservan.",
  "Webhooks could not be turned on.": "No se pudieron activar los webhooks.",
  "Webhooks could not be turned off.": "No se pudieron desactivar los webhooks.",
  "Turn on this webhook?": "¿Activar este webhook?",
  "Replace secret": "Reemplazar el secreto",
  "Replace the signing secret?": "¿Reemplazar el secreto de firma?",
  "You get a new secret to enter in the receiver. The current one still works for 24 hours.":
    "Recibirá un secreto nuevo para introducirlo en el receptor. El actual sigue funcionando durante 24 horas.",
  "The old secret from the last replacement stops working at once.":
    "El secreto antiguo del último reemplazo deja de funcionar de inmediato.",
  "The old secret still works until {time}.":
    "El secreto antiguo sigue funcionando hasta el {time}.",
  "Stop the old secret now": "Desactivar el secreto antiguo ahora",
  "Request body": "Cuerpo de la solicitud",
  "Send again": "Volver a enviar",
  "Send failed again": "Reenviar las fallidas",
  "Send failed deliveries again": "Volver a enviar las entregas fallidas",
  "Send test": "Enviar prueba",
  "Sent again by a person": "Reenviado por una persona",
  "Status {code}": "Estado {code}",
  "The test failed. There is no answer on record.":
    "La prueba falló. No hay ninguna respuesta registrada.",
  "The test failed. {answer}.": "La prueba falló. {answer}.",
  "The test has no result yet. It will be in the deliveries below.":
    "La prueba aún no tiene resultado. Aparecerá en las entregas de abajo.",
  "The test was delivered. {answer} after {duration}.":
    "La prueba se entregó. {answer} después de {duration}.",
  "Waiting for the answer to the test.": "Esperando la respuesta a la prueba.",
  "There was nothing to send again.": "No había nada que volver a enviar.",
  "{count} delivery was queued to be sent again.":
    "Se ha puesto en cola {count} entrega para volver a enviarla.",
  "{count} deliveries were queued to be sent again.":
    "Se han puesto en cola {count} entregas para volver a enviarlas.",
  "The deliveries could not be loaded.": "No se pudieron cargar las entregas.",
  "The deliveries could not be sent again.": "No se pudieron volver a enviar las entregas.",
  "The delivery could not be loaded.": "No se pudo cargar la entrega.",
  "The delivery could not be sent again.": "No se pudo volver a enviar la entrega.",
  "The old secret could not be stopped.": "No se pudo desactivar el secreto antiguo.",
  "The secret could not be replaced.": "No se pudo reemplazar el secreto.",
  "The test could not be sent.": "No se pudo enviar la prueba.",
  "The webhook could not be deleted.": "No se pudo eliminar el webhook.",
  "The webhook could not be paused.": "No se pudo pausar el webhook.",
  "The webhook could not be turned on.": "No se pudo activar el webhook.",
  "The test was delivered. {answer}.": "La prueba se entregó. {answer}.",
  "Waits until the webhook is turned on": "Espera a que se active el webhook",
  "Next attempt: {time}": "Próximo intento: {time}",
  "No event has been delivered since {time}. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.":
    "No se ha entregado ningún evento desde el {time}. Si sigue así después de 5 días, el webhook se desactiva en cuanto falla el último intento de una entrega. Las pruebas no cuentan.",
  "Stop the old secret now?": "¿Desactivar el secreto antiguo ahora?",
  "Stop the old secret": "Desactivar el secreto antiguo",
  "A receiver that still uses the old secret refuses every request from then on. This can't be undone.":
    "Un receptor que aún use el secreto antiguo rechaza todas las solicitudes a partir de ese momento. Esta acción no se puede deshacer.",
  "The period counts from when the event happened.":
    "El periodo se cuenta desde el momento en que ocurrió el evento.",

  // The server's texts.
  "The request is not valid.": "La solicitud no es válida.",
  "Enter a name of up to 255 characters.": "Introduzca un nombre de hasta 255 caracteres.",
  "Enter an address that starts with https://": "Introduzca una dirección que empiece por https://",
  "This address can't be used.": "Esta dirección no se puede usar.",
  "Choose at least one event.": "Elija al menos un evento.",
  "This header name can't be used.": "Este nombre de encabezado no se puede usar.",
  "This header value can't be used.": "Este valor de encabezado no se puede usar.",
  "Enter the header value again, because the address changed.":
    "Introduzca de nuevo el valor del encabezado, porque la dirección ha cambiado.",
  "You can add up to 10 webhooks.": "Puede añadir hasta 10 webhooks.",
  "Webhook not found.": "No se encontró el webhook.",
  "Choose a number of days from 1 to 30.": "Elija un número de días del 1 al 30.",
  "Delivery not found.": "No se encontró la entrega.",
  "This delivery is still waiting to be sent.": "Esta entrega aún está pendiente de envío.",
  "Turn the webhook on first.": "Active primero el webhook.",
  "Send a new test instead.": "Envíe una prueba nueva en su lugar.",
  "This delivery can't be sent again.": "Esta entrega no se puede volver a enviar.",
  "This delivery is older than 30 days and can't be sent again.":
    "Esta entrega tiene más de 30 días y no se puede volver a enviar.",
  "Too many tests. Try again in a minute.": "Demasiadas pruebas. Inténtelo de nuevo en un minuto.",
  "Too many resends. Try again in a minute.":
    "Demasiados reenvíos. Inténtelo de nuevo en un minuto.",
  "Access denied": "Acceso denegado",
  "Authentication required": "Autenticación requerida",
  "Token not found": "Token no encontrado",
  "Unauthorized **": "No autorizado **",
  "Token expired": "El token ha caducado",
  "Invalid token": "Token no válido",
  "API token is invalid or has been revoked": "El token de API no es válido o ha sido revocado",
  "Not allowed to access": "Acceso no permitido",
  "User does not belong to this organization": "El usuario no pertenece a esta organización",
  "CSRF token missing or invalid": "Falta el token CSRF o no es válido",
  "Too many requests from this IP, please slow down and retry":
    "Demasiadas solicitudes desde esta dirección IP. Espere un momento e inténtelo de nuevo.",
  "Rate limiting is temporarily unavailable, please retry shortly":
    "La limitación de solicitudes no está disponible temporalmente. Inténtelo de nuevo en breve.",
};
