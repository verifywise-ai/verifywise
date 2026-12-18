/**
 * The vendor portal (vendor assessments extension): the screens a contact at a vendor sees,
 * and the preview of them in the questionnaire builder. Loaded for `/vendor-portal`, where no
 * staff dictionary is.
 */

export const de: Record<string, string> = {
  "{organization} may use an AI system to help review your answers. A person makes every decision.":
    "{organization} kann ein KI-System einsetzen, um Ihre Antworten zu prüfen. Jede Entscheidung trifft ein Mensch.",
  "Your earlier answers are filled in. The questions the reviewer asks about are marked. Change what is needed and submit again.":
    "Ihre früheren Antworten sind ausgefüllt. Die Fragen, zu denen es Rückfragen gibt, sind markiert. Ändern Sie, was nötig ist, und senden Sie den Fragebogen erneut ab.",
  "Your earlier answers are filled in. Change what is needed and submit again.":
    "Ihre früheren Antworten sind ausgefüllt. Ändern Sie, was nötig ist, und senden Sie den Fragebogen erneut ab.",
  "Marked question {number}": "Markierte Frage {number}",
  "The reviewer asks": "Rückfrage der prüfenden Person",
  "The reviewer asks you to look at your answers again":
    "Die prüfende Person bittet Sie, Ihre Antworten noch einmal durchzusehen",
  "Language": "Sprache",
  "This link does not work": "Dieser Link funktioniert nicht",
  "The portal cannot be reached": "Das Portal ist nicht erreichbar",
  "The link may be incomplete, expired or replaced by a newer one. Open the link from your latest invitation email, or ask the organization that invited you to send a new one.":
    "Der Link ist möglicherweise unvollständig, abgelaufen oder durch einen neueren ersetzt. Öffnen Sie den Link aus Ihrer neuesten Einladungs-E-Mail oder bitten Sie die Organisation, die Sie eingeladen hat, einen neuen zu senden.",
  "Check your connection and reload the page.":
    "Prüfen Sie Ihre Verbindung und laden Sie die Seite neu.",
  "Your session has ended. Ask for a new code to continue.":
    "Ihre Sitzung ist beendet. Fordern Sie einen neuen Code an, um fortzufahren.",
  "Your answers were submitted": "Ihre Antworten wurden eingereicht",
  "Your answers were approved": "Ihre Antworten wurden genehmigt",
  "Your answers were not accepted": "Ihre Antworten wurden nicht akzeptiert",
  "{organization} asks {vendor} to answer this questionnaire.":
    "{organization} bittet {vendor}, diesen Fragebogen zu beantworten.",
  "Due {date}.": "Fällig am {date}.",
  "{organization} reviewed your answers on {date}.":
    "{organization} hat Ihre Antworten am {date} geprüft.",
  "They were sent to {organization} on {date}. You will get an email if something needs clarifying.":
    "Sie wurden am {date} an {organization} gesendet. Sie erhalten eine E-Mail, falls etwas geklärt werden muss.",
  "Note from the reviewer": "Anmerkung der prüfenden Person",
  "Enter your code": "Geben Sie Ihren Code ein",
  "Confirm it is you": "Bestätigen Sie, dass Sie es sind",
  "To open the questionnaire, we send a 6-digit code to {email}, the address the invitation went to.":
    "Um den Fragebogen zu öffnen, senden wir einen 6-stelligen Code an {email}, die Adresse, an die die Einladung ging.",
  "Sending...": "Wird gesendet...",
  "Send me a code": "Code senden",
  "We sent a code to {email}. It works for {minutes} minutes.":
    "Wir haben einen Code an {email} gesendet. Er gilt {minutes} Minuten.",
  "6-digit code": "6-stelliger Code",
  "Checking...": "Wird geprüft...",
  "Send a new code": "Neuen Code senden",
  "You can ask for a new code in {seconds} seconds.":
    "Sie können in {seconds} Sekunden einen neuen Code anfordern.",
  "You need no account. The link in your invitation and the code are all you need.":
    "Sie brauchen kein Konto. Der Link in Ihrer Einladung und der Code genügen.",
  "This code is not correct.": "Dieser Code ist nicht korrekt.",
  "Too many wrong codes. Ask for a new code.":
    "Zu viele falsche Codes. Fordern Sie einen neuen Code an.",
  "This code no longer works. Ask for a new code.":
    "Dieser Code funktioniert nicht mehr. Fordern Sie einen neuen Code an.",
  "Too many codes were sent. Try again in an hour.":
    "Es wurden zu viele Codes gesendet. Versuchen Sie es in einer Stunde erneut.",
  "The email could not be sent. Try again in a few minutes.":
    "Die E-Mail konnte nicht gesendet werden. Versuchen Sie es in einigen Minuten erneut.",
  "Something went wrong. Try again.": "Etwas ist schiefgelaufen. Versuchen Sie es erneut.",
  "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.":
    "Dieser Dateityp wird nicht akzeptiert. Laden Sie eine PDF-, PNG-, JPG-, DOCX-, XLSX-, TXT- oder CSV-Datei hoch.",
  "This file is larger than 10 MB.": "Diese Datei ist größer als 10 MB.",
  "The files of this questionnaire together are over the limit of 100 MB.":
    "Die Dateien dieses Fragebogens überschreiten zusammen die Grenze von 100 MB.",
  "The file could not be uploaded. Try again.":
    "Die Datei konnte nicht hochgeladen werden. Versuchen Sie es erneut.",
  "A question takes at most 10 files.": "Eine Frage nimmt höchstens 10 Dateien auf.",
  "Supporting files (required)": "Belege (erforderlich)",
  "Supporting files (optional)": "Belege (optional)",
  "Choose a file to upload": "Datei zum Hochladen auswählen",
  "Working...": "Wird bearbeitet...",
  "Upload a file": "Datei hochladen",
  "PDF, PNG, JPG, DOCX, XLSX, TXT or CSV, up to 10 MB each.":
    "PDF, PNG, JPG, DOCX, XLSX, TXT oder CSV, jeweils bis zu 10 MB.",
  "The file could not be downloaded.": "Die Datei konnte nicht heruntergeladen werden.",
  "The file could not be removed.": "Die Datei konnte nicht entfernt werden.",
  "This question needs an answer.": "Diese Frage braucht eine Antwort.",
  "This question needs a supporting file.": "Diese Frage braucht einen Beleg.",
  "This answer is not valid.": "Diese Antwort ist nicht gültig.",
  "Not saved. Your next change is saved again.":
    "Nicht gespeichert. Ihre nächste Änderung wird wieder gespeichert.",
  "Preview: nothing is saved": "Vorschau: Es wird nichts gespeichert",
  "Section": "Abschnitt",
  "Questions": "Fragen",
  "Review and submit": "Prüfen und einreichen",
  "{answered} of {total} questions answered": "{answered} von {total} Fragen beantwortet",
  "Every required question has an answer and the files it needs.":
    "Jede Pflichtfrage hat eine Antwort und die nötigen Dateien.",
  "These questions still need something before you can submit:":
    "Bei diesen Fragen fehlt noch etwas, bevor Sie einreichen können:",
  "Go to question": "Zur Frage",
  "After you submit, the answers and files can no longer be changed unless you are asked to clarify something.":
    "Nach dem Einreichen können die Antworten und Dateien nicht mehr geändert werden, es sei denn, Sie werden um eine Klärung gebeten.",
  "I confirm that these answers are complete and correct.":
    "Ich bestätige, dass diese Antworten vollständig und richtig sind.",
  "Your answers could not be saved, so nothing was submitted. Try again.":
    "Ihre Antworten konnten nicht gespeichert werden, daher wurde nichts eingereicht. Versuchen Sie es erneut.",
  "Some questions still need an answer or a file. They are listed above.":
    "Einige Fragen brauchen noch eine Antwort oder eine Datei. Sie sind oben aufgeführt.",
  "The questionnaire could not be submitted. Try again.":
    "Der Fragebogen konnte nicht eingereicht werden. Versuchen Sie es erneut.",
  "Submitting...": "Wird eingereicht...",
  "Add a note": "Anmerkung hinzufügen",
  "Not answered": "Nicht beantwortet",
  "Preview as vendor": "Vorschau als Anbieter",
  "The questionnaire as the vendor contact sees it in the portal. Nothing you enter here is saved.":
    "Der Fragebogen, wie ihn die Kontaktperson des Anbieters im Portal sieht. Nichts, was Sie hier eingeben, wird gespeichert.",
  "This field is required": "Dieses Feld ist erforderlich",
  "Vendor portal": "Anbieterportal",
};

export const fr: Record<string, string> = {
  "{organization} may use an AI system to help review your answers. A person makes every decision.":
    "{organization} peut utiliser un système d'IA pour l'aider à examiner vos réponses. Chaque décision est prise par une personne.",
  "Your earlier answers are filled in. The questions the reviewer asks about are marked. Change what is needed and submit again.":
    "Vos réponses précédentes sont préremplies. Les questions sur lesquelles porte la demande du réviseur sont signalées. Modifiez ce qui est nécessaire et envoyez à nouveau.",
  "Your earlier answers are filled in. Change what is needed and submit again.":
    "Vos réponses précédentes sont préremplies. Modifiez ce qui est nécessaire et envoyez à nouveau.",
  "Marked question {number}": "Question signalée {number}",
  "The reviewer asks": "Demande du réviseur",
  "The reviewer asks you to look at your answers again":
    "Le réviseur vous demande de revoir vos réponses",
  "Language": "Langue",
  "This link does not work": "Ce lien ne fonctionne pas",
  "The portal cannot be reached": "Le portail est inaccessible",
  "The link may be incomplete, expired or replaced by a newer one. Open the link from your latest invitation email, or ask the organization that invited you to send a new one.":
    "Le lien est peut-être incomplet, expiré ou remplacé par un plus récent. Ouvrez le lien de votre dernier e-mail d'invitation, ou demandez à l'organisation qui vous a invité d'en envoyer un nouveau.",
  "Check your connection and reload the page.": "Vérifiez votre connexion et rechargez la page.",
  "Your session has ended. Ask for a new code to continue.":
    "Votre session est terminée. Demandez un nouveau code pour continuer.",
  "Your answers were submitted": "Vos réponses ont été soumises",
  "Your answers were approved": "Vos réponses ont été approuvées",
  "Your answers were not accepted": "Vos réponses n'ont pas été acceptées",
  "{organization} asks {vendor} to answer this questionnaire.":
    "{organization} demande à {vendor} de répondre à ce questionnaire.",
  "Due {date}.": "À rendre le {date}.",
  "{organization} reviewed your answers on {date}.":
    "{organization} a examiné vos réponses le {date}.",
  "They were sent to {organization} on {date}. You will get an email if something needs clarifying.":
    "Elles ont été envoyées à {organization} le {date}. Vous recevrez un e-mail si un point doit être clarifié.",
  "Note from the reviewer": "Note du réviseur",
  "Enter your code": "Saisissez votre code",
  "Confirm it is you": "Confirmez qu'il s'agit bien de vous",
  "To open the questionnaire, we send a 6-digit code to {email}, the address the invitation went to.":
    "Pour ouvrir le questionnaire, nous envoyons un code à 6 chiffres à {email}, l'adresse à laquelle l'invitation a été envoyée.",
  "Sending...": "Envoi...",
  "Send me a code": "M'envoyer un code",
  "We sent a code to {email}. It works for {minutes} minutes.":
    "Nous avons envoyé un code à {email}. Il est valable {minutes} minutes.",
  "6-digit code": "Code à 6 chiffres",
  "Checking...": "Vérification...",
  "Send a new code": "Envoyer un nouveau code",
  "You can ask for a new code in {seconds} seconds.":
    "Vous pourrez demander un nouveau code dans {seconds} secondes.",
  "You need no account. The link in your invitation and the code are all you need.":
    "Vous n'avez pas besoin de compte. Le lien de votre invitation et le code suffisent.",
  "This code is not correct.": "Ce code est incorrect.",
  "Too many wrong codes. Ask for a new code.": "Trop de codes erronés. Demandez un nouveau code.",
  "This code no longer works. Ask for a new code.":
    "Ce code ne fonctionne plus. Demandez un nouveau code.",
  "Too many codes were sent. Try again in an hour.":
    "Trop de codes ont été envoyés. Réessayez dans une heure.",
  "The email could not be sent. Try again in a few minutes.":
    "L'e-mail n'a pas pu être envoyé. Réessayez dans quelques minutes.",
  "Something went wrong. Try again.": "Une erreur s'est produite. Réessayez.",
  "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.":
    "Ce type de fichier n'est pas accepté. Importez un fichier PDF, PNG, JPG, DOCX, XLSX, TXT ou CSV.",
  "This file is larger than 10 MB.": "Ce fichier dépasse 10 Mo.",
  "The files of this questionnaire together are over the limit of 100 MB.":
    "Les fichiers de ce questionnaire dépassent ensemble la limite de 100 Mo.",
  "The file could not be uploaded. Try again.": "Le fichier n'a pas pu être importé. Réessayez.",
  "A question takes at most 10 files.": "Une question accepte au maximum 10 fichiers.",
  "Supporting files (required)": "Pièces justificatives (obligatoires)",
  "Supporting files (optional)": "Pièces justificatives (facultatives)",
  "Choose a file to upload": "Choisir un fichier à importer",
  "Working...": "En cours...",
  "Upload a file": "Importer un fichier",
  "PDF, PNG, JPG, DOCX, XLSX, TXT or CSV, up to 10 MB each.":
    "PDF, PNG, JPG, DOCX, XLSX, TXT ou CSV, 10 Mo maximum par fichier.",
  "The file could not be downloaded.": "Le fichier n'a pas pu être téléchargé.",
  "The file could not be removed.": "Le fichier n'a pas pu être retiré.",
  "This question needs an answer.": "Cette question nécessite une réponse.",
  "This question needs a supporting file.": "Cette question nécessite une pièce justificative.",
  "This answer is not valid.": "Cette réponse n'est pas valide.",
  "Not saved. Your next change is saved again.":
    "Non enregistré. Votre prochaine modification sera de nouveau enregistrée.",
  "Preview: nothing is saved": "Aperçu : rien n'est enregistré",
  "Section": "Section",
  "Questions": "Questions",
  "Review and submit": "Vérifier et soumettre",
  "{answered} of {total} questions answered": "{answered} questions sur {total} ont une réponse",
  "Every required question has an answer and the files it needs.":
    "Chaque question obligatoire a une réponse et les fichiers requis.",
  "These questions still need something before you can submit:":
    "Il manque encore quelque chose à ces questions avant de pouvoir soumettre :",
  "Go to question": "Aller à la question",
  "After you submit, the answers and files can no longer be changed unless you are asked to clarify something.":
    "Après la soumission, les réponses et les fichiers ne peuvent plus être modifiés, sauf si l'on vous demande une clarification.",
  "I confirm that these answers are complete and correct.":
    "Je confirme que ces réponses sont complètes et exactes.",
  "Your answers could not be saved, so nothing was submitted. Try again.":
    "Vos réponses n'ont pas pu être enregistrées, rien n'a donc été soumis. Réessayez.",
  "Some questions still need an answer or a file. They are listed above.":
    "Certaines questions nécessitent encore une réponse ou un fichier. Elles sont listées ci-dessus.",
  "The questionnaire could not be submitted. Try again.":
    "Le questionnaire n'a pas pu être soumis. Réessayez.",
  "Submitting...": "Soumission...",
  "Add a note": "Ajouter une note",
  "Not answered": "Sans réponse",
  "Preview as vendor": "Aperçu en tant que fournisseur",
  "The questionnaire as the vendor contact sees it in the portal. Nothing you enter here is saved.":
    "Le questionnaire tel que le contact du fournisseur le voit dans le portail. Rien de ce que vous saisissez ici n'est enregistré.",
  "This field is required": "Ce champ est obligatoire",
  "Vendor portal": "Portail fournisseur",
};

export const es: Record<string, string> = {
  "{organization} may use an AI system to help review your answers. A person makes every decision.":
    "{organization} puede utilizar un sistema de IA para ayudar a revisar sus respuestas. Todas las decisiones las toma una persona.",
  "Your earlier answers are filled in. The questions the reviewer asks about are marked. Change what is needed and submit again.":
    "Sus respuestas anteriores ya están rellenadas. Las preguntas sobre las que pregunta el revisor están marcadas. Cambie lo necesario y vuelva a enviar.",
  "Your earlier answers are filled in. Change what is needed and submit again.":
    "Sus respuestas anteriores ya están rellenadas. Cambie lo necesario y vuelva a enviar.",
  "Marked question {number}": "Pregunta marcada {number}",
  "The reviewer asks": "El revisor pide",
  "The reviewer asks you to look at your answers again":
    "El revisor le pide que vuelva a revisar sus respuestas",
  "Language": "Idioma",
  "This link does not work": "Este enlace no funciona",
  "The portal cannot be reached": "No se puede acceder al portal",
  "The link may be incomplete, expired or replaced by a newer one. Open the link from your latest invitation email, or ask the organization that invited you to send a new one.":
    "Puede que el enlace esté incompleto, haya caducado o haya sido sustituido por otro más reciente. Abra el enlace de su último correo de invitación o pida a la organización que le invitó que le envíe uno nuevo.",
  "Check your connection and reload the page.":
    "Compruebe su conexión y vuelva a cargar la página.",
  "Your session has ended. Ask for a new code to continue.":
    "Su sesión ha finalizado. Pida un código nuevo para continuar.",
  "Your answers were submitted": "Sus respuestas se han enviado",
  "Your answers were approved": "Sus respuestas han sido aprobadas",
  "Your answers were not accepted": "Sus respuestas no han sido aceptadas",
  "{organization} asks {vendor} to answer this questionnaire.":
    "{organization} pide a {vendor} que responda a este cuestionario.",
  "Due {date}.": "Fecha límite: {date}.",
  "{organization} reviewed your answers on {date}.":
    "{organization} revisó sus respuestas el {date}.",
  "They were sent to {organization} on {date}. You will get an email if something needs clarifying.":
    "Se enviaron a {organization} el {date}. Recibirá un correo si hay que aclarar algo.",
  "Note from the reviewer": "Nota del revisor",
  "Enter your code": "Introduzca su código",
  "Confirm it is you": "Confirme que es usted",
  "To open the questionnaire, we send a 6-digit code to {email}, the address the invitation went to.":
    "Para abrir el cuestionario, enviamos un código de 6 dígitos a {email}, la dirección a la que se envió la invitación.",
  "Sending...": "Enviando...",
  "Send me a code": "Enviarme un código",
  "We sent a code to {email}. It works for {minutes} minutes.":
    "Hemos enviado un código a {email}. Es válido durante {minutes} minutos.",
  "6-digit code": "Código de 6 dígitos",
  "Checking...": "Comprobando...",
  "Send a new code": "Enviar un código nuevo",
  "You can ask for a new code in {seconds} seconds.":
    "Podrá pedir un código nuevo en {seconds} segundos.",
  "You need no account. The link in your invitation and the code are all you need.":
    "No necesita cuenta. Basta con el enlace de su invitación y el código.",
  "This code is not correct.": "Este código no es correcto.",
  "Too many wrong codes. Ask for a new code.":
    "Demasiados códigos incorrectos. Pida un código nuevo.",
  "This code no longer works. Ask for a new code.":
    "Este código ya no funciona. Pida un código nuevo.",
  "Too many codes were sent. Try again in an hour.":
    "Se han enviado demasiados códigos. Inténtelo de nuevo dentro de una hora.",
  "The email could not be sent. Try again in a few minutes.":
    "No se pudo enviar el correo. Inténtelo de nuevo en unos minutos.",
  "Something went wrong. Try again.": "Algo ha salido mal. Inténtelo de nuevo.",
  "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.":
    "Este tipo de archivo no se acepta. Suba un archivo PDF, PNG, JPG, DOCX, XLSX, TXT o CSV.",
  "This file is larger than 10 MB.": "Este archivo supera los 10 MB.",
  "The files of this questionnaire together are over the limit of 100 MB.":
    "Los archivos de este cuestionario superan en conjunto el límite de 100 MB.",
  "The file could not be uploaded. Try again.": "No se pudo subir el archivo. Inténtelo de nuevo.",
  "A question takes at most 10 files.": "Una pregunta admite como máximo 10 archivos.",
  "Supporting files (required)": "Archivos de respaldo (obligatorios)",
  "Supporting files (optional)": "Archivos de respaldo (opcionales)",
  "Choose a file to upload": "Elegir un archivo para subir",
  "Working...": "Procesando...",
  "Upload a file": "Subir un archivo",
  "PDF, PNG, JPG, DOCX, XLSX, TXT or CSV, up to 10 MB each.":
    "PDF, PNG, JPG, DOCX, XLSX, TXT o CSV, hasta 10 MB cada uno.",
  "The file could not be downloaded.": "No se pudo descargar el archivo.",
  "The file could not be removed.": "No se pudo quitar el archivo.",
  "This question needs an answer.": "Esta pregunta necesita una respuesta.",
  "This question needs a supporting file.": "Esta pregunta necesita un archivo de respaldo.",
  "This answer is not valid.": "Esta respuesta no es válida.",
  "Not saved. Your next change is saved again.":
    "No guardado. Su próximo cambio se volverá a guardar.",
  "Preview: nothing is saved": "Vista previa: no se guarda nada",
  "Section": "Sección",
  "Questions": "Preguntas",
  "Review and submit": "Revisar y enviar",
  "{answered} of {total} questions answered": "{answered} de {total} preguntas respondidas",
  "Every required question has an answer and the files it needs.":
    "Todas las preguntas obligatorias tienen respuesta y los archivos necesarios.",
  "These questions still need something before you can submit:":
    "A estas preguntas aún les falta algo antes de poder enviar:",
  "Go to question": "Ir a la pregunta",
  "After you submit, the answers and files can no longer be changed unless you are asked to clarify something.":
    "Después de enviar, las respuestas y los archivos ya no se pueden cambiar, salvo que se le pida una aclaración.",
  "I confirm that these answers are complete and correct.":
    "Confirmo que estas respuestas son completas y correctas.",
  "Your answers could not be saved, so nothing was submitted. Try again.":
    "No se pudieron guardar sus respuestas, por lo que no se envió nada. Inténtelo de nuevo.",
  "Some questions still need an answer or a file. They are listed above.":
    "Algunas preguntas aún necesitan una respuesta o un archivo. Se enumeran arriba.",
  "The questionnaire could not be submitted. Try again.":
    "No se pudo enviar el cuestionario. Inténtelo de nuevo.",
  "Submitting...": "Enviando...",
  "Add a note": "Añadir una nota",
  "Not answered": "Sin respuesta",
  "Preview as vendor": "Vista previa como proveedor",
  "The questionnaire as the vendor contact sees it in the portal. Nothing you enter here is saved.":
    "El cuestionario tal como lo ve el contacto del proveedor en el portal. Nada de lo que introduzca aquí se guarda.",
  "This field is required": "Este campo es obligatorio",
  "Vendor portal": "Portal de proveedores",
};
