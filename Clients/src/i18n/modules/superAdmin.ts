// superAdmin strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "Deployment name": "Bereitstellungsname",
  "Save the deployment name first, then generate the token.":
    "Speichern Sie zuerst den Bereitstellungsnamen, dann generieren Sie das Token.",
  "Enable centralized monitoring": "Zentrales Monitoring aktivieren",
  "Failed to load monitoring configuration.":
    "Monitoring-Konfiguration konnte nicht geladen werden.",
  "Failed to save monitoring configuration.":
    "Monitoring-Konfiguration konnte nicht gespeichert werden.",
  "Monitoring configuration saved. Restart the server for the new Observability URL to take effect.":
    "Monitoring-Konfiguration gespeichert. Starten Sie den Server neu, damit die neue Observability-URL wirksam wird.",
  "Observability URL": "Observability-URL",
  "Push token": "Push-Token",
  "Push token generated. Restart services to apply changes.":
    "Push-Token generiert. Starten Sie die Dienste neu, um die Änderungen zu übernehmen.",
  "Send logs and metrics to a central observability stack":
    "Logs und Metriken an einen zentralen Observability-Stack senden",
  "Joined": "Beigetreten",
  "Send invite": "Einladung senden",
  "Create Organization": "Organisation erstellen",
  "Delete Organization": "Organisation löschen",
  "Edit user": "Benutzer bearbeiten",
  "Invite user": "Benutzer einladen",
  "Send an invitation to a new user": "Einladung an einen neuen Benutzer senden",
  "All Organizations": "Alle Organisationen",
  "Last Login": "Letzte Anmeldung",
  "Organization Name": "Organisationsname",
  "Search organizations...": "Organisationen suchen...",
  "Search users...": "Benutzer suchen...",
  "Enter a name for the new organization": "Namen für die neue Organisation eingeben",
  "Enter organization name": "Organisationsname eingeben",
  "Manage all organizations on the platform. Create, view, and manage organization access.":
    "Alle Organisationen auf der Plattform verwalten. Organisationszugriff erstellen, anzeigen und verwalten.",
  "Manage your super admin profile and security.":
    "Ihr Super-Admin-Profil und die Sicherheit verwalten.",
  "Select organization": "Organisation auswählen",
  "View and manage all users across all organizations.":
    "Alle Benutzer über alle Organisationen hinweg anzeigen und verwalten.",
  "Last login": "Letzte Anmeldung",
  "Loading organizations...": "Organisationen werden geladen...",
  "View users": "Benutzer anzeigen",
  "All Roles": "Alle Rollen",
  "Elect": "Wählen",
  "Elect Super Admin": "Super Admin wählen",
  "Elect a Super Admin": "Einen Super Admin wählen",
  "Elect other users as Super Admins": "Andere Benutzer als Super Admins wählen",
  "No Super Admins yet.": "Noch keine Super Admins.",
  "Revoke Super Admin": "Super Admin widerrufen",
  "Search by name or email": "Nach Name oder E-Mail suchen",
  "Sent": "Gesendet",
  "Super Admins": "Super Admins",
  "Add first user": "Ersten Benutzer hinzufügen",
  "Add user": "Benutzer hinzufügen",
  "Create API tokens for the super admin API":
    "API-Tokens für die Super-Administrator-API erstellen",
  "Connect Claude Code to this deployment": "Claude Code mit dieser Bereitstellung verbinden",
  "Connect Claude Code to this organization": "Claude Code mit dieser Organisation verbinden",
  "Add VerifyWise to Claude Code": "VerifyWise zu Claude Code hinzufügen",
  "Token expires in": "Token läuft ab in",
  "Connect with a token instead": "Stattdessen mit einem Token verbinden",
  "After you answer, your browser goes to": "Nach Ihrer Antwort wechselt Ihr Browser zu",
  "Connected clients": "Verbundene Clients",
  "Could not send your answer.": "Ihre Antwort konnte nicht gesendet werden.",
  "Disconnect": "Trennen",
  "No clients signed in yet.": "Noch keine Clients angemeldet.",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Nur Admins und Super Admins können einen MCP-Client verbinden. Melden Sie sich mit einem solchen Konto an oder brechen Sie ab.",
  "Check it worked": "Prüfen, ob es funktioniert hat",
  "Your command appears here once it is created.":
    "Ihr Befehl erscheint hier, sobald er erstellt wurde.",
  "Tools it adds": "Hinzugefügte Tools",
  "Couldn't load the tool list. Reload the page to try again.":
    "Die Tool-Liste konnte nicht geladen werden. Laden Sie die Seite neu, um es erneut zu versuchen.",
  "Preparing...": "Wird vorbereitet...",
  "Failed to create the token.": "Das Token konnte nicht erstellt werden.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Beim Erstellen eines Befehls wird das Token widerrufen, das Ihnen hier zuletzt ausgestellt wurde. Alles, was mit dem vorherigen Befehl eingerichtet wurde, auf diesem oder einem anderen Rechner, funktioniert sofort nicht mehr.",
  "Remove user": "Benutzer entfernen",
  "They lose access to this organization. If it is their only organization, their account is deleted too.":
    "Der Benutzer verliert den Zugriff auf diese Organisation. Ist es seine einzige Organisation, wird auch sein Konto gelöscht.",
  "A Super Admin with no organization cannot be revoked":
    "Einem Super Admin ohne Organisation kann die Rolle nicht entzogen werden",
  "Name and email apply in every organization the user belongs to.":
    "Name und E-Mail gelten in jeder Organisation, der der Benutzer angehört.",
  "This email already has an account. The invitation lets them join with it.":
    "Für diese E-Mail-Adresse gibt es bereits ein Konto. Mit der Einladung tritt der Benutzer mit diesem Konto bei.",
  "This email already has an account. It joins with its own name and password.":
    "Für diese E-Mail-Adresse gibt es bereits ein Konto. Es tritt mit seinem eigenen Namen und Passwort bei.",
  "Grant an existing user cross-organization Super Admin capabilities. Their organization roles are unchanged.":
    "Einem bestehenden Benutzer organisationsübergreifende Super Admin-Berechtigungen erteilen. Seine Rollen in den Organisationen bleiben unverändert.",
  "They will keep their organization roles but lose cross-organization access.":
    "Er behält seine Organisationsrollen, verliert jedoch den organisationsübergreifenden Zugriff.",
  "Manage users for organization #{orgId}": "Benutzer der Organisation #{orgId} verwalten",
  // Super admin setup guide
  "Add an admin": "Einen Administrator hinzufügen",
  "Add the organization": "Die Organisation hinzufügen",
  "Admins manage users and settings": "Administratoren verwalten Benutzer und Einstellungen",
  "Create organization": "Organisation erstellen",
  "Hide setup guide": "Einrichtungsanleitung ausblenden",
  "How this deployment is organized": "So ist diese Bereitstellung aufgebaut",
  "Invite the person who will run the organization, or create their account. They manage its users and settings from then on; you stay outside it.":
    "Laden Sie die Person ein, die die Organisation leiten wird, oder erstellen Sie ihr Konto. Sie verwaltet von da an deren Benutzer und Einstellungen; Sie selbst bleiben außerhalb.",
  "Members work on use cases and risks": "Mitglieder arbeiten an Anwendungsfällen und Risiken",
  "Organization A": "Organisation A",
  "Organization B": "Organisation B",
  "Organizations hold everything your teams work on. Most companies need one; add more to keep groups fully separate.":
    "Organisationen enthalten alles, woran Ihre Teams arbeiten. Die meisten Unternehmen brauchen eine; fügen Sie weitere hinzu, um Gruppen vollständig zu trennen.",
  "Organizations, monitoring, MCP": "Organisationen, Monitoring, MCP",
  "Set up this deployment": "Diese Bereitstellung einrichten",
  "Super admin (you)": "Super-Admin (Sie)",
  "The super admin manages the deployment. Each organization has its own admins and members.":
    "Der Super-Admin verwaltet die Bereitstellung. Jede Organisation hat ihre eigenen Administratoren und Mitglieder.",
  "Admins": "Administratoren",
  "Delete organization": "Organisation löschen",
  "Invitation resent": "Einladung erneut gesendet",
  "No admin yet": "Noch kein Administrator",
  "Remove from organization": "Aus der Organisation entfernen",
  "Rename organization": "Organisation umbenennen",
  "Resend invite": "Einladung erneut senden",
  "Their invitation link stops working. You can invite them again later.":
    "Der Einladungslink funktioniert dann nicht mehr. Sie können die Person später erneut einladen.",
  "Actions super admins took across the deployment, from the console, over MCP or with an API token. Newest first.":
    "Aktionen, die Super Admins in der gesamten Bereitstellung ausgeführt haben, über die Konsole, über MCP oder mit einem API-Token. Neueste zuerst.",
  "Activity could not be loaded.": "Die Aktivität konnte nicht geladen werden.",
  "All actions": "Alle Aktionen",
  "All super admins": "Alle Super Admins",
  "Loading activity...": "Aktivität wird geladen...",
  "No activity matches these filters.": "Keine Aktivität entspricht diesen Filtern.",
  "No super admin activity yet. Changes to organizations, users and settings appear here.":
    "Noch keine Super-Admin-Aktivität. Änderungen an Organisationen, Benutzern und Einstellungen werden hier angezeigt.",
  "Filter by action": "Nach Aktion filtern",
  "Filter by super admin": "Nach Super Admin filtern",
  "Actor": "Ausgeführt von",
  "Unknown user": "Unbekannter Benutzer",
  "Console": "Konsole",
  "Organization created": "Organisation erstellt",
  "Organization created with first user": "Organisation mit erstem Benutzer erstellt",
  "Organization changed": "Organisation geändert",
  "Organization deleted": "Organisation gelöscht",
  "User invited": "Benutzer eingeladen",
  "User created": "Benutzer erstellt",
  "User changed": "Benutzer geändert",
  "User removed from organization": "Benutzer aus Organisation entfernt",
  "User deleted": "Benutzer gelöscht",
  "Monitoring settings changed": "Monitoring-Einstellungen geändert",
  "Monitoring token generated": "Monitoring-Token generiert",
  "Super admin granted": "Super Admin erteilt",
  "Super admin revoked": "Super Admin entzogen",
  "a user": "ein Benutzer",
  "organization {id}": "Organisation {id}",
  "an organization": "eine Organisation",
  "{list} and {last}": "{list} und {last}",
  "empty": "leer",
  "first name from {from} to {to}": "Vorname von {from} zu {to}",
  "last name from {from} to {to}": "Nachname von {from} zu {to}",
  "email from {from} to {to}": "E-Mail von {from} zu {to}",
  "role in {org} from {from} to {to}": "Rolle in {org} von {from} zu {to}",
  "Changed {user}'s {changes}": "Bei {user} geändert: {changes}",
  "Changed the details of {user}": "Details von {user} geändert",
  "on or off": "Aktivierung",
  "observability URL": "Observability-URL",
  "deployment name": "Bereitstellungsname",
  "Turned monitoring on": "Monitoring aktiviert",
  "Turned monitoring off": "Monitoring deaktiviert",
  "Changed the monitoring {fields}": "Monitoring geändert: {fields}",
  "Changed the monitoring settings": "Monitoring-Einstellungen geändert",
  "Created organization {org}": "Organisation {org} erstellt",
  "Created organization {org} and invited {user}":
    "Organisation {org} erstellt und {user} eingeladen",
  "Created organization {org} and invited {user} as {role}":
    "Organisation {org} erstellt und {user} als {role} eingeladen",
  "Created organization {org} and added {user}":
    "Organisation {org} erstellt und {user} hinzugefügt",
  "Created organization {org} and added {user} as {role}":
    "Organisation {org} erstellt und {user} als {role} hinzugefügt",
  "Created organization {org} with {user}": "Organisation {org} mit {user} erstellt",
  "Created organization {org} with {user} as {role}":
    "Organisation {org} mit {user} als {role} erstellt",
  "Changed the logo of {org}": "Logo von {org} geändert",
  "Renamed organization {from} to {to} and changed its logo":
    "Organisation {from} in {to} umbenannt und ihr Logo geändert",
  "Renamed organization {from} to {to}": "Organisation {from} in {to} umbenannt",
  "Deleted organization {org}": "Organisation {org} gelöscht",
  "Deleted organization {org} and removed 1 user":
    "Organisation {org} gelöscht und 1 Benutzer entfernt",
  "Deleted organization {org} and removed {count} users":
    "Organisation {org} gelöscht und {count} Benutzer entfernt",
  "Invited {user} to {org}": "{user} zu {org} eingeladen",
  "Invited {user} to {org} as {role}": "{user} als {role} zu {org} eingeladen",
  "(email not sent)": "(E-Mail nicht gesendet)",
  "Invitation revoked": "Einladung widerrufen",
  "Resent {user}'s invitation to {org}": "Einladung von {user} zu {org} erneut gesendet",
  "Revoked {user}'s invitation to {org}": "Einladung von {user} zu {org} widerrufen",
  "Created a password reset link for {user}":
    "Link zum Zurücksetzen des Passworts für {user} erstellt",
  "Added {user} to {org}": "{user} zu {org} hinzugefügt",
  "Added {user} to {org} as {role}": "{user} als {role} zu {org} hinzugefügt",
  "Created user {user} in {org}": "Benutzer {user} in {org} erstellt",
  "Created user {user} in {org} as {role}": "Benutzer {user} in {org} als {role} erstellt",
  "Removed {user} from {org} and deleted their account":
    "{user} aus {org} entfernt und das Konto gelöscht",
  "Removed {user} from {org}": "{user} aus {org} entfernt",
  "Deleted the account of {user}": "Konto von {user} gelöscht",
  "Generated a monitoring token for {deployment}": "Monitoring-Token für {deployment} generiert",
  "Generated a monitoring token": "Monitoring-Token generiert",
  "Made {user} a super admin": "{user} zum Super Admin gemacht",
  "Removed super admin access from {user}": "{user} den Super-Admin-Zugriff entzogen",
  "Generate link": "Link erstellen",
  "Link copied": "Link kopiert",
  "Reset link": "Link zum Zurücksetzen",
  "Reset link created": "Link zum Zurücksetzen erstellt",
  "Email isn't set up on this deployment, so send this link yourself.":
    "E-Mail ist in dieser Bereitstellung nicht eingerichtet. Senden Sie diesen Link daher selbst.",
  "Create a password reset link for {name}.":
    "Link zum Zurücksetzen des Passworts für {name} erstellen.",
  "this user": "diesen Benutzer",
  "The link works once and expires after 7 days. A new link replaces any earlier one. Anyone with the link can set a new password for {email}, so share it only with them.":
    "Der Link funktioniert einmal und läuft nach 7 Tagen ab. Ein neuer Link ersetzt alle früheren. Jeder mit dem Link kann ein neues Passwort für {email} festlegen, teilen Sie ihn daher nur mit dieser Person.",
  "this account": "dieses Konto",
  "Works once. Expires {date}.": "Funktioniert einmal. Läuft ab am {date}.",
  "Also emailed to {email}.": "Auch per E-Mail an {email} gesendet.",
  "Couldn't copy the link. Select it and copy it yourself.":
    "Der Link konnte nicht kopiert werden. Markieren Sie ihn und kopieren Sie ihn selbst.",
  "Failed to create the reset link": "Link zum Zurücksetzen konnte nicht erstellt werden",
  "Connect from Claude or ChatGPT": "Aus Claude oder ChatGPT verbinden",
  "All outcomes": "Alle Ergebnisse",
  "Call log": "Aufrufprotokoll",
  "Calls could not be loaded.": "Die Aufrufe konnten nicht geladen werden.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Aufrufe ohne Organisation: Ihre als Super-Admin und die Aufrufe aller Super-Admins an die Werkzeuge der Installation. Argumente werden ohne Geheimnisse gespeichert, Ergebnisse gar nicht.",
  "Console session": "Konsolensitzung",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Jeder Aufruf, den MCP-Clients in dieser Organisation gemacht haben, neueste zuerst. Argumente werden ohne Geheimnisse gespeichert, Ergebnisse gar nicht.",
  "Filter by outcome": "Nach Ergebnis filtern",
  "HTTP status": "HTTP-Status",
  "Loading calls...": "Aufrufe werden geladen...",
  "MCP client": "MCP-Client",
  "Method": "Methode",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Noch keine MCP-Aufrufe. Jeder Aufruf eines verbundenen Clients erscheint hier.",
  "No calls match these filters.": "Keine Aufrufe entsprechen diesen Filtern.",
  "Protocol error": "Protokollfehler",
  "Tool error": "Werkzeugfehler",
  "User agent": "User-Agent",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Fügen Sie VerifyWise mit dieser Server-URL als Connector hinzu. Sie melden sich wie oben im Browser bei VerifyWise an; es muss kein Token eingefügt werden.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude und ChatGPT verbinden sich von ihren eigenen Servern aus und brauchen daher eine öffentliche https-Adresse. {origin} ist keine: Öffnen Sie diese Seite unter der öffentlichen Adresse der Installation, um eine URL zu erhalten, die sie erreichen.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "Öffnen Sie in claude.ai oder der Desktop-App Settings → Connectors, wählen Sie Add custom connector, nennen Sie ihn VerifyWise, fügen Sie die URL ein und fügen Sie ihn hinzu, dann wählen Sie Connect. In Team- und Enterprise-Plänen muss ihn eventuell zuerst ein Owner für die Organisation hinzufügen.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Öffnen Sie Settings → Apps & Connectors, aktivieren Sie unter Advanced settings den Developer mode und wählen Sie dann Create. Nennen Sie ihn VerifyWise, fügen Sie die URL ein, wählen Sie OAuth als Authentifizierung und legen Sie ihn an.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "In beiden Fällen öffnet Ihr Browser VerifyWise: Prüfen Sie die Organisation und erlauben Sie die Verbindung. Sie erscheint unter Verbundene Clients, wo Sie sie trennen können.",
  "Show call details": "Aufrufdetails anzeigen",
  "Hide call details": "Aufrufdetails ausblenden",
};

export const fr: Record<string, string> = {
  "Deployment name": "Nom du déploiement",
  "Save the deployment name first, then generate the token.":
    "Enregistrez d'abord le nom du déploiement, puis générez le jeton.",
  "Enable centralized monitoring": "Activer la surveillance centralisée",
  "Failed to load monitoring configuration.":
    "Échec du chargement de la configuration de surveillance.",
  "Failed to save monitoring configuration.":
    "Échec de l'enregistrement de la configuration de surveillance.",
  "Monitoring configuration saved. Restart the server for the new Observability URL to take effect.":
    "Configuration de surveillance enregistrée. Redémarrez le serveur pour que la nouvelle URL d'observabilité prenne effet.",
  "Observability URL": "URL d'observabilité",
  "Push token": "Jeton d'envoi",
  "Push token generated. Restart services to apply changes.":
    "Jeton d'envoi généré. Redémarrez les services pour appliquer les modifications.",
  "Send logs and metrics to a central observability stack":
    "Envoyer les journaux et les métriques vers une pile d'observabilité centralisée",
  "Joined": "Rejoint le",
  "Send invite": "Envoyer l'invitation",
  "Create Organization": "Créer une organisation",
  "Delete Organization": "Supprimer l'organisation",
  "Edit user": "Modifier l'utilisateur",
  "Invite user": "Inviter un utilisateur",
  "Send an invitation to a new user": "Envoyer une invitation à un nouvel utilisateur",
  "All Organizations": "Toutes les organisations",
  "Last Login": "Dernière connexion",
  "Organization Name": "Nom de l'organisation",
  "Search organizations...": "Rechercher des organisations...",
  "Search users...": "Rechercher des utilisateurs...",
  "Enter a name for the new organization": "Saisissez un nom pour la nouvelle organisation",
  "Enter organization name": "Saisir le nom de l'organisation",
  "Manage all organizations on the platform. Create, view, and manage organization access.":
    "Gérez toutes les organisations de la plateforme. Créez, consultez et gérez les accès des organisations.",
  "Manage your super admin profile and security.":
    "Gérez votre profil super-administrateur et la sécurité.",
  "Select organization": "Sélectionner une organisation",
  "View and manage all users across all organizations.":
    "Consulter et gérer tous les utilisateurs dans toutes les organisations.",
  "Last login": "Dernière connexion",
  "Loading organizations...": "Chargement des organisations...",
  "View users": "Voir les utilisateurs",
  "All Roles": "Tous les rôles",
  "Elect": "Élire",
  "Elect Super Admin": "Élire un Super Admin",
  "Elect a Super Admin": "Élire un Super Admin",
  "Elect other users as Super Admins": "Élire d'autres utilisateurs comme Super Admins",
  "No Super Admins yet.": "Aucun Super Admin pour le moment.",
  "Revoke Super Admin": "Révoquer Super Admin",
  "Search by name or email": "Rechercher par nom ou e-mail",
  "Sent": "Envoyé",
  "Super Admins": "Super Admins",
  "Add first user": "Ajouter le premier utilisateur",
  "Add user": "Ajouter un utilisateur",
  "Create API tokens for the super admin API":
    "Créer des tokens d'API pour l'API super administrateur",
  "Connect Claude Code to this deployment": "Connecter Claude Code à ce déploiement",
  "Connect Claude Code to this organization": "Connecter Claude Code à cette organisation",
  "Add VerifyWise to Claude Code": "Ajouter VerifyWise à Claude Code",
  "Token expires in": "Le jeton expire dans",
  "Connect with a token instead": "Se connecter plutôt avec un jeton",
  "After you answer, your browser goes to": "Après votre réponse, votre navigateur ouvre",
  "Connected clients": "Clients connectés",
  "Could not send your answer.": "Impossible d'envoyer votre réponse.",
  "Disconnect": "Déconnecter",
  "No clients signed in yet.": "Aucun client connecté pour l'instant.",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Seuls les Admins et les super admins peuvent connecter un client MCP. Connectez-vous avec un tel compte, ou annulez.",
  "Check it worked": "Vérifier que cela fonctionne",
  "Your command appears here once it is created.": "Votre commande apparaît ici une fois créée.",
  "Tools it adds": "Outils ajoutés",
  "Couldn't load the tool list. Reload the page to try again.":
    "Impossible de charger la liste des outils. Rechargez la page pour réessayer.",
  "Preparing...": "Préparation...",
  "Failed to create the token.": "Impossible de créer le jeton.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Créer une commande révoque le jeton qui vous a été délivré ici la dernière fois. Tout ce qui a été configuré avec la commande précédente, sur cette machine ou une autre, cesse immédiatement de fonctionner.",
  "Remove user": "Retirer l'utilisateur",
  "They lose access to this organization. If it is their only organization, their account is deleted too.":
    "Il perd l'accès à cette organisation. Si c'est sa seule organisation, son compte est également supprimé.",
  "A Super Admin with no organization cannot be revoked":
    "Un Super Admin sans organisation ne peut pas être révoqué",
  "Name and email apply in every organization the user belongs to.":
    "Le nom et l'e-mail s'appliquent dans toutes les organisations de l'utilisateur.",
  "This email already has an account. The invitation lets them join with it.":
    "Cette adresse e-mail a déjà un compte. L'invitation lui permet de rejoindre l'organisation avec ce compte.",
  "This email already has an account. It joins with its own name and password.":
    "Cette adresse e-mail a déjà un compte. Il rejoint l'organisation avec son propre nom et mot de passe.",
  "Grant an existing user cross-organization Super Admin capabilities. Their organization roles are unchanged.":
    "Accordez à un utilisateur existant des capacités de Super Admin inter-organisations. Ses rôles dans les organisations restent inchangés.",
  "They will keep their organization roles but lose cross-organization access.":
    "Il conservera ses rôles dans les organisations mais perdra l'accès inter-organisations.",
  "Manage users for organization #{orgId}": "Gérer les utilisateurs de l'organisation n° {orgId}",
  // Super admin setup guide
  "Add an admin": "Ajouter un administrateur",
  "Add the organization": "Ajouter l'organisation",
  "Admins manage users and settings":
    "Les administrateurs gèrent les utilisateurs et les paramètres",
  "Create organization": "Créer une organisation",
  "Hide setup guide": "Masquer le guide de configuration",
  "How this deployment is organized": "Comment ce déploiement est organisé",
  "Invite the person who will run the organization, or create their account. They manage its users and settings from then on; you stay outside it.":
    "Invitez la personne qui dirigera l'organisation ou créez son compte. Elle en gère ensuite les utilisateurs et les paramètres ; vous restez en dehors.",
  "Members work on use cases and risks":
    "Les membres travaillent sur les cas d'usage et les risques",
  "Organization A": "Organisation A",
  "Organization B": "Organisation B",
  "Organizations hold everything your teams work on. Most companies need one; add more to keep groups fully separate.":
    "Les organisations contiennent tout ce sur quoi vos équipes travaillent. La plupart des entreprises en ont besoin d'une seule ; ajoutez-en d'autres pour séparer complètement des groupes.",
  "Organizations, monitoring, MCP": "Organisations, supervision, MCP",
  "Set up this deployment": "Configurer ce déploiement",
  "Super admin (you)": "Super administrateur (vous)",
  "The super admin manages the deployment. Each organization has its own admins and members.":
    "Le super administrateur gère le déploiement. Chaque organisation a ses propres administrateurs et membres.",
  "Admins": "Administrateurs",
  "Delete organization": "Supprimer l'organisation",
  "Invitation resent": "Invitation renvoyée",
  "No admin yet": "Pas encore d'administrateur",
  "Remove from organization": "Retirer de l'organisation",
  "Rename organization": "Renommer l'organisation",
  "Resend invite": "Renvoyer l'invitation",
  "Their invitation link stops working. You can invite them again later.":
    "Son lien d'invitation cessera de fonctionner. Vous pourrez l'inviter à nouveau plus tard.",
  "Actions super admins took across the deployment, from the console, over MCP or with an API token. Newest first.":
    "Actions effectuées par les Super Admins sur l'ensemble du déploiement, depuis la console, via MCP ou avec un jeton d'API. Les plus récentes en premier.",
  "Activity could not be loaded.": "Impossible de charger l'activité.",
  "All actions": "Toutes les actions",
  "All super admins": "Tous les Super Admins",
  "Loading activity...": "Chargement de l'activité...",
  "No activity matches these filters.": "Aucune activité ne correspond à ces filtres.",
  "No super admin activity yet. Changes to organizations, users and settings appear here.":
    "Aucune activité de Super Admin pour l'instant. Les modifications des organisations, des utilisateurs et des paramètres apparaissent ici.",
  "Filter by action": "Filtrer par action",
  "Filter by super admin": "Filtrer par Super Admin",
  "Actor": "Auteur",
  "Unknown user": "Utilisateur inconnu",
  "Console": "Console",
  "Organization created": "Organisation créée",
  "Organization created with first user": "Organisation créée avec un premier utilisateur",
  "Organization changed": "Organisation modifiée",
  "Organization deleted": "Organisation supprimée",
  "User invited": "Utilisateur invité",
  "User created": "Utilisateur créé",
  "User changed": "Utilisateur modifié",
  "User removed from organization": "Utilisateur retiré de l'organisation",
  "User deleted": "Utilisateur supprimé",
  "Monitoring settings changed": "Paramètres de surveillance modifiés",
  "Monitoring token generated": "Jeton de surveillance généré",
  "Super admin granted": "Super Admin accordé",
  "Super admin revoked": "Super Admin révoqué",
  "a user": "un utilisateur",
  "organization {id}": "organisation {id}",
  "an organization": "une organisation",
  "{list} and {last}": "{list} et {last}",
  "empty": "vide",
  "first name from {from} to {to}": "prénom de {from} à {to}",
  "last name from {from} to {to}": "nom de {from} à {to}",
  "email from {from} to {to}": "e-mail de {from} à {to}",
  "role in {org} from {from} to {to}": "rôle dans {org} de {from} à {to}",
  "Changed {user}'s {changes}": "Modification pour {user} : {changes}",
  "Changed the details of {user}": "Détails de {user} modifiés",
  "on or off": "activation",
  "observability URL": "URL d'observabilité",
  "deployment name": "nom du déploiement",
  "Turned monitoring on": "Surveillance activée",
  "Turned monitoring off": "Surveillance désactivée",
  "Changed the monitoring {fields}": "Surveillance modifiée : {fields}",
  "Changed the monitoring settings": "Paramètres de surveillance modifiés",
  "Created organization {org}": "Organisation {org} créée",
  "Created organization {org} and invited {user}": "Organisation {org} créée et {user} invité",
  "Created organization {org} and invited {user} as {role}":
    "Organisation {org} créée et {user} invité en tant que {role}",
  "Created organization {org} and added {user}": "Organisation {org} créée et {user} ajouté",
  "Created organization {org} and added {user} as {role}":
    "Organisation {org} créée et {user} ajouté en tant que {role}",
  "Created organization {org} with {user}": "Organisation {org} créée avec {user}",
  "Created organization {org} with {user} as {role}":
    "Organisation {org} créée avec {user} en tant que {role}",
  "Changed the logo of {org}": "Logo de {org} modifié",
  "Renamed organization {from} to {to} and changed its logo":
    "Organisation {from} renommée en {to} et son logo modifié",
  "Renamed organization {from} to {to}": "Organisation {from} renommée en {to}",
  "Deleted organization {org}": "Organisation {org} supprimée",
  "Deleted organization {org} and removed 1 user":
    "Organisation {org} supprimée et 1 utilisateur retiré",
  "Deleted organization {org} and removed {count} users":
    "Organisation {org} supprimée et {count} utilisateurs retirés",
  "Invited {user} to {org}": "{user} invité dans {org}",
  "Invited {user} to {org} as {role}": "{user} invité dans {org} en tant que {role}",
  "(email not sent)": "(e-mail non envoyé)",
  "Invitation revoked": "Invitation révoquée",
  "Resent {user}'s invitation to {org}": "Invitation de {user} à {org} renvoyée",
  "Revoked {user}'s invitation to {org}": "Invitation de {user} à {org} révoquée",
  "Created a password reset link for {user}":
    "Lien de réinitialisation du mot de passe créé pour {user}",
  "Added {user} to {org}": "{user} ajouté à {org}",
  "Added {user} to {org} as {role}": "{user} ajouté à {org} en tant que {role}",
  "Created user {user} in {org}": "Utilisateur {user} créé dans {org}",
  "Created user {user} in {org} as {role}": "Utilisateur {user} créé dans {org} en tant que {role}",
  "Removed {user} from {org} and deleted their account":
    "{user} retiré de {org} et son compte supprimé",
  "Removed {user} from {org}": "{user} retiré de {org}",
  "Deleted the account of {user}": "Compte de {user} supprimé",
  "Generated a monitoring token for {deployment}": "Jeton de surveillance généré pour {deployment}",
  "Generated a monitoring token": "Jeton de surveillance généré",
  "Made {user} a super admin": "{user} est devenu Super Admin",
  "Removed super admin access from {user}": "Accès Super Admin retiré à {user}",
  "Generate link": "Générer le lien",
  "Link copied": "Lien copié",
  "Reset link": "Lien de réinitialisation",
  "Reset link created": "Lien de réinitialisation créé",
  "Email isn't set up on this deployment, so send this link yourself.":
    "L'e-mail n'est pas configuré sur ce déploiement : envoyez ce lien vous-même.",
  "Create a password reset link for {name}.":
    "Créer un lien de réinitialisation du mot de passe pour {name}.",
  "this user": "cet utilisateur",
  "The link works once and expires after 7 days. A new link replaces any earlier one. Anyone with the link can set a new password for {email}, so share it only with them.":
    "Le lien ne fonctionne qu'une fois et expire au bout de 7 jours. Un nouveau lien remplace les précédents. Toute personne disposant du lien peut définir un nouveau mot de passe pour {email} : ne le partagez qu'avec cette personne.",
  "this account": "ce compte",
  "Works once. Expires {date}.": "Fonctionne une seule fois. Expire le {date}.",
  "Also emailed to {email}.": "Également envoyé par e-mail à {email}.",
  "Couldn't copy the link. Select it and copy it yourself.":
    "Impossible de copier le lien. Sélectionnez-le et copiez-le vous-même.",
  "Failed to create the reset link": "Impossible de créer le lien de réinitialisation",
  "Connect from Claude or ChatGPT": "Se connecter depuis Claude ou ChatGPT",
  "All outcomes": "Tous les résultats",
  "Call log": "Journal des appels",
  "Calls could not be loaded.": "Les appels n'ont pas pu être chargés.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Appels effectués sans organisation : les vôtres en tant que super administrateur, et les appels de chaque super administrateur aux outils du déploiement. Les arguments sont enregistrés sans les secrets ; les résultats ne sont pas enregistrés.",
  "Console session": "Session de la console",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Chaque appel effectué par des clients MCP dans cette organisation, du plus récent au plus ancien. Les arguments sont enregistrés sans les secrets ; les résultats ne sont pas enregistrés.",
  "Filter by outcome": "Filtrer par résultat",
  "HTTP status": "Statut HTTP",
  "Loading calls...": "Chargement des appels...",
  "MCP client": "Client MCP",
  "Method": "Méthode",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Aucun appel MCP pour l'instant. Chaque appel d'un client connecté apparaît ici.",
  "No calls match these filters.": "Aucun appel ne correspond à ces filtres.",
  "Protocol error": "Erreur de protocole",
  "Tool error": "Erreur de l'outil",
  "User agent": "Agent utilisateur",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Ajoutez VerifyWise comme connecteur avec cette URL de serveur. Vous vous connectez à VerifyWise dans le navigateur, comme ci-dessus ; aucun jeton à coller.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude et ChatGPT se connectent depuis leurs propres serveurs et ont donc besoin d'une adresse https publique. {origin} n'en est pas une : ouvrez cette page à l'adresse publique du déploiement pour obtenir une URL qu'ils peuvent joindre.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "Dans claude.ai ou l'application de bureau, ouvrez Settings → Connectors, choisissez Add custom connector, nommez-le VerifyWise, collez l'URL et ajoutez-le, puis choisissez Connect. Avec les offres Team et Enterprise, un propriétaire devra peut-être d'abord l'ajouter pour l'organisation.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Ouvrez Settings → Apps & Connectors, activez Developer mode sous Advanced settings, puis choisissez Create. Nommez-le VerifyWise, collez l'URL, choisissez OAuth pour l'authentification et créez-le.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "Dans les deux cas, votre navigateur ouvre VerifyWise : vérifiez l'organisation et autorisez la connexion. Elle apparaît sous Clients connectés, où vous pouvez la déconnecter.",
  "Show call details": "Afficher les détails de l'appel",
  "Hide call details": "Masquer les détails de l'appel",
};

export const es: Record<string, string> = {
  "Deployment name": "Nombre del despliegue",
  "Save the deployment name first, then generate the token.":
    "Primero guarde el nombre del despliegue y luego genere el token.",
  "Enable centralized monitoring": "Habilitar la supervisión centralizada",
  "Failed to load monitoring configuration.": "No se pudo cargar la configuración de supervisión.",
  "Failed to save monitoring configuration.": "No se pudo guardar la configuración de supervisión.",
  "Monitoring configuration saved. Restart the server for the new Observability URL to take effect.":
    "Configuración de supervisión guardada. Reinicie el servidor para que la nueva URL de observabilidad surta efecto.",
  "Observability URL": "URL de observabilidad",
  "Push token": "Token de envío",
  "Push token generated. Restart services to apply changes.":
    "Token de envío generado. Reinicie los servicios para aplicar los cambios.",
  "Send logs and metrics to a central observability stack":
    "Enviar registros y métricas a una pila de observabilidad centralizada",
  "Joined": "Se unió",
  "Send invite": "Enviar invitación",
  "Create Organization": "Crear organización",
  "Delete Organization": "Eliminar organización",
  "Edit user": "Editar usuario",
  "Invite user": "Invitar usuario",
  "Send an invitation to a new user": "Enviar una invitación a un nuevo usuario",
  "All Organizations": "Todas las organizaciones",
  "Last Login": "Último inicio de sesión",
  "Organization Name": "Nombre de la organización",
  "Search organizations...": "Buscar organizaciones...",
  "Search users...": "Buscar usuarios...",
  "Enter a name for the new organization": "Introduce un nombre para la nueva organización",
  "Enter organization name": "Introduce el nombre de la organización",
  "Manage all organizations on the platform. Create, view, and manage organization access.":
    "Gestione todas las organizaciones de la plataforma. Cree, vea y gestione el acceso de las organizaciones.",
  "Manage your super admin profile and security.":
    "Gestione su perfil de superadministrador y la seguridad.",
  "Select organization": "Selecciona una organización",
  "View and manage all users across all organizations.":
    "Vea y gestione todos los usuarios de todas las organizaciones.",
  "Last login": "Último inicio de sesión",
  "Loading organizations...": "Cargando organizaciones...",
  "View users": "Ver usuarios",
  "All Roles": "Todos los roles",
  "Elect": "Elegir",
  "Elect Super Admin": "Elegir Super Admin",
  "Elect a Super Admin": "Elegir un Super Admin",
  "Elect other users as Super Admins": "Elegir a otros usuarios como Super Admins",
  "No Super Admins yet.": "Aún no hay Super Admins.",
  "Revoke Super Admin": "Revocar Super Admin",
  "Search by name or email": "Buscar por nombre o correo electrónico",
  "Sent": "Enviado",
  "Super Admins": "Super Admins",
  "Add first user": "Añadir primer usuario",
  "Add user": "Añadir usuario",
  "Create API tokens for the super admin API":
    "Crear tokens de API para la API de superadministrador",
  "Connect Claude Code to this deployment": "Conectar Claude Code a esta implementación",
  "Connect Claude Code to this organization": "Conectar Claude Code a esta organización",
  "Add VerifyWise to Claude Code": "Añade VerifyWise a Claude Code",
  "Token expires in": "El token caduca en",
  "Connect with a token instead": "Conéctate con un token",
  "After you answer, your browser goes to": "Cuando respondas, tu navegador irá a",
  "Connected clients": "Clientes conectados",
  "Could not send your answer.": "No se pudo enviar tu respuesta.",
  "Disconnect": "Desconectar",
  "No clients signed in yet.": "Aún no hay clientes conectados.",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Solo los Admins y los super admins pueden conectar un cliente MCP. Inicia sesión con una cuenta así o cancela.",
  "Check it worked": "Comprobar que funcionó",
  "Your command appears here once it is created.": "Tu comando aparecerá aquí una vez creado.",
  "Tools it adds": "Herramientas que añade",
  "Couldn't load the tool list. Reload the page to try again.":
    "No se pudo cargar la lista de herramientas. Recarga la página para volver a intentarlo.",
  "Preparing...": "Preparando...",
  "Failed to create the token.": "No se pudo crear el token.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Al crear un comando se revoca el token que se te emitió aquí la última vez. Todo lo configurado con el comando anterior, en este equipo o en otro, deja de funcionar de inmediato.",
  "Remove user": "Quitar usuario",
  "They lose access to this organization. If it is their only organization, their account is deleted too.":
    "Pierde el acceso a esta organización. Si es su única organización, también se elimina su cuenta.",
  "A Super Admin with no organization cannot be revoked":
    "Un Super Admin sin organización no se puede revocar",
  "Name and email apply in every organization the user belongs to.":
    "El nombre y el correo se aplican en todas las organizaciones del usuario.",
  "This email already has an account. The invitation lets them join with it.":
    "Este correo ya tiene una cuenta. La invitación le permite unirse con ella.",
  "This email already has an account. It joins with its own name and password.":
    "Este correo ya tiene una cuenta. Se une con su propio nombre y contraseña.",
  "Grant an existing user cross-organization Super Admin capabilities. Their organization roles are unchanged.":
    "Conceda a un usuario existente capacidades de Super Admin entre organizaciones. Sus roles en las organizaciones no cambian.",
  "They will keep their organization roles but lose cross-organization access.":
    "Mantendrá sus roles en las organizaciones pero perderá el acceso entre organizaciones.",
  "Manage users for organization #{orgId}": "Gestionar los usuarios de la organización n.º {orgId}",
  // Super admin setup guide
  "Add an admin": "Añadir un administrador",
  "Add the organization": "Añadir la organización",
  "Admins manage users and settings": "Los administradores gestionan usuarios y ajustes",
  "Create organization": "Crear organización",
  "Hide setup guide": "Ocultar la guía de configuración",
  "How this deployment is organized": "Cómo está organizado este despliegue",
  "Invite the person who will run the organization, or create their account. They manage its users and settings from then on; you stay outside it.":
    "Invita a la persona que dirigirá la organización o crea su cuenta. A partir de entonces gestiona sus usuarios y ajustes; tú te quedas fuera.",
  "Members work on use cases and risks": "Los miembros trabajan en casos de uso y riesgos",
  "Organization A": "Organización A",
  "Organization B": "Organización B",
  "Organizations hold everything your teams work on. Most companies need one; add more to keep groups fully separate.":
    "Las organizaciones contienen todo aquello en lo que trabajan tus equipos. La mayoría de las empresas necesita una; añade más para mantener grupos totalmente separados.",
  "Organizations, monitoring, MCP": "Organizaciones, monitorización, MCP",
  "Set up this deployment": "Configurar este despliegue",
  "Super admin (you)": "Superadministrador (tú)",
  "The super admin manages the deployment. Each organization has its own admins and members.":
    "El superadministrador gestiona el despliegue. Cada organización tiene sus propios administradores y miembros.",
  "Admins": "Administradores",
  "Delete organization": "Eliminar organización",
  "Invitation resent": "Invitación reenviada",
  "No admin yet": "Aún no hay administrador",
  "Remove from organization": "Quitar de la organización",
  "Rename organization": "Cambiar el nombre de la organización",
  "Resend invite": "Reenviar invitación",
  "Their invitation link stops working. You can invite them again later.":
    "Su enlace de invitación dejará de funcionar. Puede volver a invitarle más adelante.",
  "Actions super admins took across the deployment, from the console, over MCP or with an API token. Newest first.":
    "Acciones que los Super Admins realizaron en todo el despliegue, desde la consola, a través de MCP o con un token de API. Las más recientes primero.",
  "Activity could not be loaded.": "No se pudo cargar la actividad.",
  "All actions": "Todas las acciones",
  "All super admins": "Todos los Super Admins",
  "Loading activity...": "Cargando actividad...",
  "No activity matches these filters.": "Ninguna actividad coincide con estos filtros.",
  "No super admin activity yet. Changes to organizations, users and settings appear here.":
    "Todavía no hay actividad de Super Admin. Los cambios en organizaciones, usuarios y ajustes aparecen aquí.",
  "Filter by action": "Filtrar por acción",
  "Filter by super admin": "Filtrar por Super Admin",
  "Actor": "Autor",
  "Unknown user": "Usuario desconocido",
  "Console": "Consola",
  "Organization created": "Organización creada",
  "Organization created with first user": "Organización creada con el primer usuario",
  "Organization changed": "Organización modificada",
  "Organization deleted": "Organización eliminada",
  "User invited": "Usuario invitado",
  "User created": "Usuario creado",
  "User changed": "Usuario modificado",
  "User removed from organization": "Usuario quitado de la organización",
  "User deleted": "Usuario eliminado",
  "Monitoring settings changed": "Ajustes de monitorización modificados",
  "Monitoring token generated": "Token de monitorización generado",
  "Super admin granted": "Super Admin concedido",
  "Super admin revoked": "Super Admin revocado",
  "a user": "un usuario",
  "organization {id}": "organización {id}",
  "an organization": "una organización",
  "{list} and {last}": "{list} y {last}",
  "empty": "vacío",
  "first name from {from} to {to}": "nombre de {from} a {to}",
  "last name from {from} to {to}": "apellido de {from} a {to}",
  "email from {from} to {to}": "correo electrónico de {from} a {to}",
  "role in {org} from {from} to {to}": "rol en {org} de {from} a {to}",
  "Changed {user}'s {changes}": "Cambios para {user}: {changes}",
  "Changed the details of {user}": "Detalles de {user} modificados",
  "on or off": "activación",
  "observability URL": "URL de observabilidad",
  "deployment name": "nombre del despliegue",
  "Turned monitoring on": "Monitorización activada",
  "Turned monitoring off": "Monitorización desactivada",
  "Changed the monitoring {fields}": "Monitorización modificada: {fields}",
  "Changed the monitoring settings": "Ajustes de monitorización modificados",
  "Created organization {org}": "Organización {org} creada",
  "Created organization {org} and invited {user}": "Organización {org} creada e invitado {user}",
  "Created organization {org} and invited {user} as {role}":
    "Organización {org} creada e invitado {user} como {role}",
  "Created organization {org} and added {user}": "Organización {org} creada y añadido {user}",
  "Created organization {org} and added {user} as {role}":
    "Organización {org} creada y añadido {user} como {role}",
  "Created organization {org} with {user}": "Organización {org} creada con {user}",
  "Created organization {org} with {user} as {role}":
    "Organización {org} creada con {user} como {role}",
  "Changed the logo of {org}": "Logotipo de {org} modificado",
  "Renamed organization {from} to {to} and changed its logo":
    "Organización {from} renombrada a {to} y su logotipo modificado",
  "Renamed organization {from} to {to}": "Organización {from} renombrada a {to}",
  "Deleted organization {org}": "Organización {org} eliminada",
  "Deleted organization {org} and removed 1 user":
    "Organización {org} eliminada y 1 usuario quitado",
  "Deleted organization {org} and removed {count} users":
    "Organización {org} eliminada y {count} usuarios quitados",
  "Invited {user} to {org}": "{user} invitado a {org}",
  "Invited {user} to {org} as {role}": "{user} invitado a {org} como {role}",
  "(email not sent)": "(correo electrónico no enviado)",
  "Invitation revoked": "Invitación revocada",
  "Resent {user}'s invitation to {org}": "Invitación de {user} a {org} reenviada",
  "Revoked {user}'s invitation to {org}": "Invitación de {user} a {org} revocada",
  "Created a password reset link for {user}":
    "Enlace de restablecimiento de contraseña creado para {user}",
  "Added {user} to {org}": "{user} añadido a {org}",
  "Added {user} to {org} as {role}": "{user} añadido a {org} como {role}",
  "Created user {user} in {org}": "Usuario {user} creado en {org}",
  "Created user {user} in {org} as {role}": "Usuario {user} creado en {org} como {role}",
  "Removed {user} from {org} and deleted their account":
    "{user} quitado de {org} y su cuenta eliminada",
  "Removed {user} from {org}": "{user} quitado de {org}",
  "Deleted the account of {user}": "Cuenta de {user} eliminada",
  "Generated a monitoring token for {deployment}":
    "Token de monitorización generado para {deployment}",
  "Generated a monitoring token": "Token de monitorización generado",
  "Made {user} a super admin": "{user} es ahora Super Admin",
  "Removed super admin access from {user}": "Acceso de Super Admin retirado a {user}",
  "Generate link": "Generar enlace",
  "Link copied": "Enlace copiado",
  "Reset link": "Enlace de restablecimiento",
  "Reset link created": "Enlace de restablecimiento creado",
  "Email isn't set up on this deployment, so send this link yourself.":
    "El correo electrónico no está configurado en esta implementación, así que envía este enlace tú mismo.",
  "Create a password reset link for {name}.":
    "Crear un enlace de restablecimiento de contraseña para {name}.",
  "this user": "este usuario",
  "The link works once and expires after 7 days. A new link replaces any earlier one. Anyone with the link can set a new password for {email}, so share it only with them.":
    "El enlace funciona una sola vez y caduca a los 7 días. Un enlace nuevo reemplaza a los anteriores. Cualquier persona con el enlace puede establecer una nueva contraseña para {email}, así que compártelo solo con esa persona.",
  "this account": "esta cuenta",
  "Works once. Expires {date}.": "Funciona una sola vez. Caduca el {date}.",
  "Also emailed to {email}.": "También se envió por correo electrónico a {email}.",
  "Couldn't copy the link. Select it and copy it yourself.":
    "No se pudo copiar el enlace. Selecciónalo y cópialo tú mismo.",
  "Failed to create the reset link": "No se pudo crear el enlace de restablecimiento",
  "Connect from Claude or ChatGPT": "Conectar desde Claude o ChatGPT",
  "All outcomes": "Todos los resultados",
  "Call log": "Registro de llamadas",
  "Calls could not be loaded.": "No se pudieron cargar las llamadas.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Llamadas hechas sin organización: las tuyas como superadministrador y las de cada superadministrador a las herramientas de la instalación. Los argumentos se guardan sin secretos; los resultados no se guardan.",
  "Console session": "Sesión de la consola",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Cada llamada que los clientes MCP hicieron en esta organización, las más recientes primero. Los argumentos se guardan sin secretos; los resultados no se guardan.",
  "Filter by outcome": "Filtrar por resultado",
  "HTTP status": "Estado HTTP",
  "Loading calls...": "Cargando llamadas...",
  "MCP client": "Cliente MCP",
  "Method": "Método",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Aún no hay llamadas MCP. Cada llamada de un cliente conectado aparece aquí.",
  "No calls match these filters.": "Ninguna llamada coincide con estos filtros.",
  "Protocol error": "Error de protocolo",
  "Tool error": "Error de la herramienta",
  "User agent": "Agente de usuario",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Añada VerifyWise como conector con esta URL del servidor. Iniciará sesión en VerifyWise en el navegador, igual que arriba; no hace falta pegar ningún token.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude y ChatGPT se conectan desde sus propios servidores, por lo que necesitan una dirección https pública. {origin} no lo es: abra esta página en la dirección pública de la instalación para obtener una URL a la que puedan acceder.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "En claude.ai o la aplicación de escritorio, abra Settings → Connectors, elija Add custom connector, llámelo VerifyWise, pegue la URL y añádalo; después elija Connect. En los planes Team y Enterprise, puede que un propietario tenga que añadirlo antes para la organización.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Abra Settings → Apps & Connectors, active Developer mode en Advanced settings y elija Create. Llámelo VerifyWise, pegue la URL, elija OAuth como autenticación y créelo.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "En ambos casos, su navegador abre VerifyWise: compruebe la organización y permita la conexión. Aparece en Clientes conectados, donde puede desconectarla.",
  "Show call details": "Mostrar detalles de la llamada",
  "Hide call details": "Ocultar detalles de la llamada",
};
