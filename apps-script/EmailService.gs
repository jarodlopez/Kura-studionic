// Servicio de correo de KURA STUDIO (Google Apps Script).
//
// IMPORTANTE: los correos salen DESDE LA CUENTA que publica este script ("Ejecutar como: Yo").
// Para que el remitente sea el correo de la marca, publícalo con la cuenta de la marca.
//
// INSTALACIÓN
// 1. Entra a script.google.com con la cuenta de Gmail de la MARCA (la que quieres que
//    aparezca como remitente) y crea un proyecto nuevo. Pega este archivo completo en Code.gs.
// 2. Ajustes del proyecto (engranaje) → Propiedades del script → agrega:
//      SECRET = una clave larga y aleatoria (la misma que pondrás en Vercel)
// 3. Implementar → Nueva implementación → tipo "Aplicación web"
//      Ejecutar como: Yo   |   Quién tiene acceso: Cualquier persona
//    Autoriza los permisos y copia la URL que termina en /exec.
// 4. En Vercel agrega las variables de entorno:
//      EMAIL_SCRIPT_URL = la URL /exec
//      EMAIL_SECRET     = la misma clave del paso 2
//      OWNER_EMAIL      = el correo donde quieres recibir los avisos de órdenes
//      EMAIL_REPLY_TO   = (opcional) correo al que llegan las respuestas de los clientes
// 5. Comprobar el remitente: abre la URL /exec en el navegador. Debe mostrar
//      {"ok":true,"sender":"correo-de-la-marca@gmail.com"}
//
// Si cambias este código, haz Implementar → Administrar implementaciones →
// editar → Nueva versión, para que la URL siga igual.

// Abrir la URL /exec en el navegador muestra desde qué cuenta se enviará (no revela el SECRET).
function doGet() {
  return out_({ ok: true, sender: Session.getEffectiveUser().getEmail() });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || data.secret !== secret) return out_({ ok: false, error: 'unauthorized' });
    if (!data.to || !data.subject || !data.html) return out_({ ok: false, error: 'missing_fields' });

    MailApp.sendEmail({
      to: data.to,
      subject: data.subject,
      htmlBody: data.html,
      body: data.text || 'Abre este correo en un cliente que soporte HTML.',
      name: 'KURA STUDIO',
      replyTo: data.replyTo || undefined,
    });
    return out_({ ok: true, sender: Session.getEffectiveUser().getEmail() });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
