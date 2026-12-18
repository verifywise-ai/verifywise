// authentication strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "This sign-in could not be verified. Please start it again.":
    "Diese Anmeldung konnte nicht überprüft werden. Bitte starten Sie sie erneut.",
  "Sign-in was cancelled.": "Die Anmeldung wurde abgebrochen.",
  "Microsoft sign-in is temporarily unavailable. Please try again later.":
    "Die Microsoft-Anmeldung ist vorübergehend nicht verfügbar. Bitte versuchen Sie es später erneut.",
  "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.":
    "Die Microsoft-Anmeldung ist für diese Organisation nicht richtig eingerichtet. Wenden Sie sich an Ihren Administrator.",
  "Microsoft sign-in failed. Please try again.":
    "Die Microsoft-Anmeldung ist fehlgeschlagen. Bitte versuchen Sie es erneut.",
  "Microsoft sign-in could not start in this browser. Please try again.":
    "Die Microsoft-Anmeldung konnte in diesem Browser nicht gestartet werden. Bitte versuchen Sie es erneut.",
  "Close banner": "Banner schließen",
  "Confirm password": "Passwort bestätigen",
  "Confirm your password": "Passwort bestätigen",
  "Create a password": "Passwort erstellen",
  "Must be at least 8 characters": "Mindestens 8 Zeichen lang",
  "Must contain at least one uppercase letter": "Muss mindestens einen Großbuchstaben enthalten",
  "Must contain at least one lowercase letter": "Muss mindestens einen Kleinbuchstaben enthalten",
  "Must contain atleast one number": "Muss mindestens eine Zahl enthalten",
  "Must contain one special character": "Muss ein Sonderzeichen enthalten",
  "Remember for 30 days": "30 Tage merken",
  "Wise": "Wise",
  "Your organization name": "Name Ihrer Organisation",
  "Your surname": "Ihr Nachname",
  "Enter your email": "E-Mail eingeben",
  "Enter your password": "Passwort eingeben",
  "Back to log in": "Zurück zur Anmeldung",
  "Check your email": "Prüfen Sie Ihre E-Mails",
  "Click to resend": "Zum erneuten Senden klicken",
  "Create VerifyWise user account": "VerifyWise-Benutzerkonto erstellen",
  "Create admin account": "Administratorkonto erstellen",
  "Create your organization": "Erstellen Sie Ihre Organisation",
  "Forgot password?": "Passwort vergessen?",
  "If an account exists with this email, we'll send a password reset link":
    "Falls ein Konto mit dieser E-Mail-Adresse existiert, senden wir einen Link zum Zurücksetzen des Passworts",
  "No worries, we'll send you reset instructions.":
    "Keine Sorge, wir senden Ihnen Anweisungen zum Zurücksetzen.",
  "Password reset": "Passwort-Zurücksetzung",
  "Verify": "Verifizieren",
  "Your password has been successfully reset. Click below to log in.":
    "Ihr Passwort wurde erfolgreich zurückgesetzt. Klicken Sie unten, um sich anzumelden.",
  "Account created successfully.": "Konto erfolgreich erstellt.",
  "Internal Server Error": "Interner Serverfehler",
  "Login successful.": "Anmeldung erfolgreich.",
  "Network error during login.": "Netzwerkfehler bei der Anmeldung.",
  "Organization or account already exists.": "Organisation oder Konto existiert bereits.",
  "Please enter an email address": "Bitte geben Sie eine E-Mail-Adresse ein",
  "Registration failed.": "Registrierung fehlgeschlagen.",
  "Registration successful. Redirecting to login page...":
    "Registrierung erfolgreich. Weiterleitung zur Anmeldeseite...",
  "Super-admin login successful.": "Super-Administrator-Anmeldung erfolgreich.",
  "User with this email already exists. Please use a different email.":
    "Ein Benutzer mit dieser E-Mail-Adresse existiert bereits. Bitte verwenden Sie eine andere E-Mail.",
  "Select your organization": "Wählen Sie Ihre Organisation aus",
  "Completing sign in...": "Anmeldung wird abgeschlossen...",
  "Redirecting to login...": "Weiterleitung zur Anmeldung...",
  "Back to sign in": "Zurück zur Anmeldung",
  "Choose an organization": "Organisation auswählen",
  "Join an organization": "Einer Organisation beitreten",
  "Join organization": "Organisation beitreten",
  "Log in with your existing account to accept the invitation.":
    "Melden Sie sich mit Ihrem bestehenden Konto an, um die Einladung anzunehmen.",
  "Your sign-in expired. Please sign in again.":
    "Ihre Anmeldung ist abgelaufen. Bitte melden Sie sich erneut an.",
  "Could not join the organization. Please try again.":
    "Beitritt zur Organisation fehlgeschlagen. Bitte versuchen Sie es erneut.",
  "Organization changed": "Organisation gewechselt",
  "You logged in to another organization in another tab. Reloading.":
    "Sie haben sich in einem anderen Tab bei einer anderen Organisation angemeldet. Die Seite wird neu geladen.",
  "Account changed": "Konto gewechselt",
  "You signed in as another user in another tab. Reloading.":
    "Sie haben sich in einem anderen Tab als anderer Benutzer angemeldet. Die Seite wird neu geladen.",
  // MCP sign-in consent page (/mcp/authorize)
  "Could not send your answer.": "Ihre Antwort konnte nicht gesendet werden.",
  "This page needs a sign-in request. Start again from your MCP client.":
    "Diese Seite benötigt eine Anmeldeanfrage. Starten Sie erneut in Ihrem MCP-Client.",
  "Use the {count} VerifyWise tool your account has":
    "{count} VerifyWise-Tool Ihres Kontos verwenden",
  "Use the {count} VerifyWise tools your account has":
    "Die {count} VerifyWise-Tools Ihres Kontos verwenden",
  "Use the VerifyWise tools your account has": "Die VerifyWise-Tools Ihres Kontos verwenden",
  "Act as you in {organization}": "In {organization} in Ihrem Namen handeln",
  "Stay connected until you disconnect it in Settings → MCP":
    "Verbunden bleiben, bis Sie die Verbindung unter Einstellungen → MCP trennen",
  "Allow only if you started this in your MCP client. Your browser then goes back to {host}.":
    "Erlauben Sie dies nur, wenn Sie den Vorgang in Ihrem MCP-Client gestartet haben. Ihr Browser kehrt danach zu {host} zurück.",
  "Loading the sign-in request…": "Anmeldeanfrage wird geladen…",
  "Allow {client} to use VerifyWise": "{client} die Nutzung von VerifyWise erlauben",
  "Allow an MCP client to use VerifyWise": "Einem MCP-Client die Nutzung von VerifyWise erlauben",
  "This client runs on a website, {host}, not on your computer. Anyone can register a client under any name, so allow it only if you trust {host} and started this connection there.":
    "Dieser Client läuft auf einer Website, {host}, nicht auf Ihrem Computer. Jeder kann einen Client unter beliebigem Namen registrieren. Erlauben Sie ihn daher nur, wenn Sie {host} vertrauen und diese Verbindung dort gestartet haben.",
  "This connection is for {assistant} on {host}. {assistant} will use VerifyWise as you, from its own servers. Allow it only if you just added VerifyWise as a connector in {assistant}.":
    "Diese Verbindung ist für {assistant} auf {host}. {assistant} nutzt VerifyWise dann von seinen eigenen Servern aus in Ihrem Namen. Erlauben Sie sie nur, wenn Sie VerifyWise gerade als Connector in {assistant} hinzugefügt haben.",
  "Super admin, no organization": "Super-Admin, keine Organisation",
  "{client} will be able to": "{client} kann dann",
  "The client will be able to": "Der Client kann dann",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Nur Admins und Super-Admins können einen MCP-Client verbinden. Melden Sie sich mit einem solchen Konto an oder brechen Sie ab.",
  "Allowing...": "Wird erlaubt...",
  "Allow": "Erlauben",
  "Continue with SSO": "Weiter mit SSO",
  "If you have access, we've sent your sign-in options to that address. You can also sign in with your password.":
    "Wenn Sie Zugriff haben, haben wir Ihre Anmeldeoptionen an diese Adresse gesendet. Sie können sich auch mit Ihrem Passwort anmelden.",
  "Use a different email": "Andere E-Mail-Adresse verwenden",
  "Choose your organization from a list": "Organisation aus einer Liste auswählen",
};

export const fr: Record<string, string> = {
  "This sign-in could not be verified. Please start it again.":
    "Cette connexion n'a pas pu être vérifiée. Veuillez la recommencer.",
  "Sign-in was cancelled.": "La connexion a été annulée.",
  "Microsoft sign-in is temporarily unavailable. Please try again later.":
    "La connexion Microsoft est temporairement indisponible. Veuillez réessayer plus tard.",
  "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.":
    "La connexion Microsoft n'est pas correctement configurée pour cette organisation. Contactez votre administrateur.",
  "Microsoft sign-in failed. Please try again.":
    "La connexion Microsoft a échoué. Veuillez réessayer.",
  "Microsoft sign-in could not start in this browser. Please try again.":
    "La connexion Microsoft n'a pas pu démarrer dans ce navigateur. Veuillez réessayer.",
  "Close banner": "Fermer la bannière",
  "Confirm password": "Confirmer le mot de passe",
  "Confirm your password": "Confirmez votre mot de passe",
  "Create a password": "Créer un mot de passe",
  "Must be at least 8 characters": "Doit contenir au moins 8 caractères",
  "Must contain at least one uppercase letter": "Doit contenir au moins une majuscule",
  "Must contain at least one lowercase letter": "Doit contenir au moins une minuscule",
  "Must contain atleast one number": "Doit contenir au moins un chiffre",
  "Must contain one special character": "Doit contenir un caractère spécial",
  "Remember for 30 days": "Mémoriser pendant 30 jours",
  "Wise": "Wise",
  "Your organization name": "Nom de votre organisation",
  "Your surname": "Votre nom de famille",
  "Enter your email": "Saisir votre e-mail",
  "Enter your password": "Saisir votre mot de passe",
  "Back to log in": "Retour à la connexion",
  "Check your email": "Vérifiez votre e-mail",
  "Click to resend": "Cliquez pour renvoyer",
  "Create VerifyWise user account": "Créer un compte utilisateur VerifyWise",
  "Create admin account": "Créer un compte administrateur",
  "Create your organization": "Créez votre organisation",
  "Forgot password?": "Mot de passe oublié ?",
  "If an account exists with this email, we'll send a password reset link":
    "Si un compte existe avec cet e-mail, nous enverrons un lien de réinitialisation du mot de passe",
  "No worries, we'll send you reset instructions.":
    "Pas d'inquiétude, nous vous enverrons les instructions de réinitialisation.",
  "Password reset": "Réinitialisation du mot de passe",
  "Verify": "Vérifier",
  "Your password has been successfully reset. Click below to log in.":
    "Votre mot de passe a été réinitialisé avec succès. Cliquez ci-dessous pour vous connecter.",
  "Account created successfully.": "Compte créé avec succès.",
  "Internal Server Error": "Erreur interne du serveur",
  "Login successful.": "Connexion réussie.",
  "Network error during login.": "Erreur réseau pendant la connexion.",
  "Organization or account already exists.": "L'organisation ou le compte existe déjà.",
  "Please enter an email address": "Veuillez saisir une adresse e-mail",
  "Registration failed.": "L'enregistrement a échoué.",
  "Registration successful. Redirecting to login page...":
    "Enregistrement réussi. Redirection vers la page de connexion...",
  "Super-admin login successful.": "Connexion super administrateur réussie.",
  "User with this email already exists. Please use a different email.":
    "Un utilisateur avec cet e-mail existe déjà. Veuillez utiliser un autre e-mail.",
  "Select your organization": "Sélectionnez votre organisation",
  "Completing sign in...": "Finalisation de la connexion...",
  "Redirecting to login...": "Redirection vers la page de connexion...",
  "Back to sign in": "Retour à la connexion",
  "Choose an organization": "Choisissez une organisation",
  "Join an organization": "Rejoindre une organisation",
  "Join organization": "Rejoindre l'organisation",
  "Log in with your existing account to accept the invitation.":
    "Connectez-vous avec votre compte existant pour accepter l'invitation.",
  "Your sign-in expired. Please sign in again.":
    "Votre connexion a expiré. Veuillez vous reconnecter.",
  "Could not join the organization. Please try again.":
    "Impossible de rejoindre l'organisation. Veuillez réessayer.",
  "Organization changed": "Organisation modifiée",
  "You logged in to another organization in another tab. Reloading.":
    "Vous vous êtes connecté à une autre organisation dans un autre onglet. Rechargement.",
  "Account changed": "Compte modifié",
  "You signed in as another user in another tab. Reloading.":
    "Vous vous êtes connecté avec un autre utilisateur dans un autre onglet. Rechargement.",
  // MCP sign-in consent page (/mcp/authorize)
  "Could not send your answer.": "Impossible d'envoyer votre réponse.",
  "This page needs a sign-in request. Start again from your MCP client.":
    "Cette page nécessite une demande de connexion. Recommencez depuis votre client MCP.",
  "Use the {count} VerifyWise tool your account has":
    "Utiliser {count} outil VerifyWise de votre compte",
  "Use the {count} VerifyWise tools your account has":
    "Utiliser les {count} outils VerifyWise de votre compte",
  "Use the VerifyWise tools your account has": "Utiliser les outils VerifyWise de votre compte",
  "Act as you in {organization}": "Agir en votre nom dans {organization}",
  "Stay connected until you disconnect it in Settings → MCP":
    "Rester connecté jusqu'à ce que vous le déconnectiez dans Paramètres → MCP",
  "Allow only if you started this in your MCP client. Your browser then goes back to {host}.":
    "N'autorisez que si vous avez lancé cette demande dans votre client MCP. Votre navigateur retournera ensuite vers {host}.",
  "Loading the sign-in request…": "Chargement de la demande de connexion…",
  "Allow {client} to use VerifyWise": "Autoriser {client} à utiliser VerifyWise",
  "Allow an MCP client to use VerifyWise": "Autoriser un client MCP à utiliser VerifyWise",
  "This client runs on a website, {host}, not on your computer. Anyone can register a client under any name, so allow it only if you trust {host} and started this connection there.":
    "Ce client s'exécute sur un site web, {host}, et non sur votre ordinateur. N'importe qui peut enregistrer un client sous n'importe quel nom : autorisez-le uniquement si vous faites confiance à {host} et si vous y avez lancé cette connexion.",
  "This connection is for {assistant} on {host}. {assistant} will use VerifyWise as you, from its own servers. Allow it only if you just added VerifyWise as a connector in {assistant}.":
    "Cette connexion est destinée à {assistant} sur {host}. {assistant} utilisera VerifyWise en votre nom, depuis ses propres serveurs. Autorisez-la uniquement si vous venez d'ajouter VerifyWise comme connecteur dans {assistant}.",
  "Super admin, no organization": "Super administrateur, aucune organisation",
  "{client} will be able to": "{client} pourra",
  "The client will be able to": "Le client pourra",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Seuls les administrateurs et les super administrateurs peuvent connecter un client MCP. Connectez-vous avec un tel compte ou annulez.",
  "Allowing...": "Autorisation...",
  "Allow": "Autoriser",
  "Continue with SSO": "Continuer avec le SSO",
  "If you have access, we've sent your sign-in options to that address. You can also sign in with your password.":
    "Si vous avez accès, nous avons envoyé vos options de connexion à cette adresse. Vous pouvez aussi vous connecter avec votre mot de passe.",
  "Use a different email": "Utiliser une autre adresse e-mail",
  "Choose your organization from a list": "Choisir votre organisation dans une liste",
};

export const es: Record<string, string> = {
  "This sign-in could not be verified. Please start it again.":
    "No se pudo verificar este inicio de sesión. Vuelva a iniciarlo.",
  "Sign-in was cancelled.": "Se canceló el inicio de sesión.",
  "Microsoft sign-in is temporarily unavailable. Please try again later.":
    "El inicio de sesión con Microsoft no está disponible temporalmente. Inténtelo de nuevo más tarde.",
  "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.":
    "El inicio de sesión con Microsoft no está configurado correctamente para esta organización. Póngase en contacto con su administrador.",
  "Microsoft sign-in failed. Please try again.":
    "Error al iniciar sesión con Microsoft. Inténtelo de nuevo.",
  "Microsoft sign-in could not start in this browser. Please try again.":
    "No se pudo iniciar sesión con Microsoft en este navegador. Inténtelo de nuevo.",
  "Close banner": "Cerrar banner",
  "Confirm password": "Confirmar contraseña",
  "Confirm your password": "Confirme su contraseña",
  "Create a password": "Cree una contraseña",
  "Must be at least 8 characters": "Debe tener al menos 8 caracteres",
  "Must contain at least one uppercase letter": "Debe contener al menos una letra mayúscula",
  "Must contain at least one lowercase letter": "Debe contener al menos una letra minúscula",
  "Must contain atleast one number": "Debe contener al menos un número",
  "Must contain one special character": "Debe contener un carácter especial",
  "Remember for 30 days": "Recordar durante 30 días",
  "Wise": "Wise",
  "Your organization name": "El nombre de tu organización",
  "Your surname": "Tus apellidos",
  "Enter your email": "Introduce tu correo electrónico",
  "Enter your password": "Introduce tu contraseña",
  "Back to log in": "Volver al inicio de sesión",
  "Check your email": "Revisa tu correo electrónico",
  "Click to resend": "Haz clic para reenviar",
  "Create VerifyWise user account": "Crear cuenta de usuario de VerifyWise",
  "Create admin account": "Crear cuenta de administrador",
  "Create your organization": "Crea tu organización",
  "Forgot password?": "¿Olvidaste tu contraseña?",
  "If an account exists with this email, we'll send a password reset link":
    "Si existe una cuenta con este correo electrónico, le enviaremos un enlace para restablecer la contraseña",
  "No worries, we'll send you reset instructions.":
    "No se preocupe, le enviaremos instrucciones para restablecerla.",
  "Password reset": "Restablecimiento de contraseña",
  "Verify": "Verificar",
  "Your password has been successfully reset. Click below to log in.":
    "Su contraseña se ha restablecido correctamente. Haga clic abajo para iniciar sesión.",
  "Account created successfully.": "Cuenta creada correctamente.",
  "Internal Server Error": "Error interno del servidor",
  "Login successful.": "Inicio de sesión correcto.",
  "Network error during login.": "Error de red durante el inicio de sesión.",
  "Organization or account already exists.": "La organización o la cuenta ya existe.",
  "Please enter an email address": "Introduce una dirección de correo electrónico",
  "Registration failed.": "Error en el registro.",
  "Registration successful. Redirecting to login page...":
    "Registro completado correctamente. Redirigiendo a la página de inicio de sesión...",
  "Super-admin login successful.": "Inicio de sesión de superadministrador correcto.",
  "User with this email already exists. Please use a different email.":
    "Ya existe un usuario con este correo electrónico. Utiliza un correo electrónico diferente.",
  "Select your organization": "Seleccione su organización",
  "Completing sign in...": "Completando el inicio de sesión...",
  "Redirecting to login...": "Redirigiendo al inicio de sesión...",
  "Back to sign in": "Volver a iniciar sesión",
  "Choose an organization": "Elige una organización",
  "Join an organization": "Unirse a una organización",
  "Join organization": "Unirse a la organización",
  "Log in with your existing account to accept the invitation.":
    "Inicia sesión con tu cuenta existente para aceptar la invitación.",
  "Your sign-in expired. Please sign in again.":
    "Tu inicio de sesión caducó. Vuelve a iniciar sesión.",
  "Could not join the organization. Please try again.":
    "No se pudo unir a la organización. Inténtalo de nuevo.",
  "Organization changed": "Organización cambiada",
  "You logged in to another organization in another tab. Reloading.":
    "Iniciaste sesión en otra organización en otra pestaña. Recargando.",
  "Account changed": "Cuenta cambiada",
  "You signed in as another user in another tab. Reloading.":
    "Iniciaste sesión con otro usuario en otra pestaña. Recargando.",
  // MCP sign-in consent page (/mcp/authorize)
  "Could not send your answer.": "No se pudo enviar tu respuesta.",
  "This page needs a sign-in request. Start again from your MCP client.":
    "Esta página necesita una solicitud de inicio de sesión. Vuelve a empezar desde tu cliente MCP.",
  "Use the {count} VerifyWise tool your account has":
    "Usar {count} herramienta de VerifyWise de tu cuenta",
  "Use the {count} VerifyWise tools your account has":
    "Usar las {count} herramientas de VerifyWise de tu cuenta",
  "Use the VerifyWise tools your account has": "Usar las herramientas de VerifyWise de tu cuenta",
  "Act as you in {organization}": "Actuar en tu nombre en {organization}",
  "Stay connected until you disconnect it in Settings → MCP":
    "Seguir conectado hasta que lo desconectes en Configuración → MCP",
  "Allow only if you started this in your MCP client. Your browser then goes back to {host}.":
    "Permítelo solo si iniciaste esto en tu cliente MCP. Después, tu navegador volverá a {host}.",
  "Loading the sign-in request…": "Cargando la solicitud de inicio de sesión…",
  "Allow {client} to use VerifyWise": "Permitir que {client} use VerifyWise",
  "Allow an MCP client to use VerifyWise": "Permitir que un cliente MCP use VerifyWise",
  "This client runs on a website, {host}, not on your computer. Anyone can register a client under any name, so allow it only if you trust {host} and started this connection there.":
    "Este cliente se ejecuta en un sitio web, {host}, no en tu ordenador. Cualquiera puede registrar un cliente con cualquier nombre, así que permítelo solo si confías en {host} y empezaste esta conexión allí.",
  "This connection is for {assistant} on {host}. {assistant} will use VerifyWise as you, from its own servers. Allow it only if you just added VerifyWise as a connector in {assistant}.":
    "Esta conexión es para {assistant} en {host}. {assistant} usará VerifyWise en tu nombre, desde sus propios servidores. Permítela solo si acabas de añadir VerifyWise como conector en {assistant}.",
  "Super admin, no organization": "Superadministrador, sin organización",
  "{client} will be able to": "{client} podrá",
  "The client will be able to": "El cliente podrá",
  "Only Admins and super admins can connect an MCP client. Log in with such an account, or cancel.":
    "Solo los administradores y superadministradores pueden conectar un cliente MCP. Inicia sesión con una cuenta así o cancela.",
  "Allowing...": "Permitiendo...",
  "Allow": "Permitir",
  "Continue with SSO": "Continuar con SSO",
  "If you have access, we've sent your sign-in options to that address. You can also sign in with your password.":
    "Si tienes acceso, hemos enviado tus opciones de inicio de sesión a esa dirección. También puedes iniciar sesión con tu contraseña.",
  "Use a different email": "Usar otro correo electrónico",
  "Choose your organization from a list": "Elegir tu organización de una lista",
};
