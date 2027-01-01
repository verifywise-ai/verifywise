import type { ArticleContent } from '../../contentTypes';

const NODE_RECEIVER = `const crypto = require('node:crypto');
const http = require('node:http');

const MAX_AGE_SECONDS = 5 * 60;
const MAX_BODY_BYTES = 1024 * 1024;

const secret = process.env.WEBHOOK_SECRET || '';
if (!secret.startsWith('whsec_')) throw new Error('Set WEBHOOK_SECRET');

// rawBody is the Buffer that arrived, before any parsing.
function isFromVerifyWise(rawBody, headers) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (!id || !timestamp || !signatures) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!(age <= MAX_AGE_SECONDS)) return false;

  // The key is the part after whsec_, decoded from base64.
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const digest = crypto
    .createHmac('sha256', key)
    .update(id + '.' + timestamp + '.')
    .update(rawBody)
    .digest('base64');
  const expected = Buffer.from('v1,' + digest);

  // The header can hold several signatures. One match is enough.
  return signatures.split(' ').some((signature) => {
    const received = Buffer.from(signature);
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
  });
}

http
  .createServer((request, response) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    request.on('end', () => {
      if (size > MAX_BODY_BYTES) {
        response.writeHead(413).end();
        return;
      }
      const rawBody = Buffer.concat(chunks);
      if (!isFromVerifyWise(rawBody, request.headers)) {
        response.writeHead(401).end();
        return;
      }
      const event = JSON.parse(rawBody.toString('utf8'));
      // Skip event.id if you have it already. Otherwise store the event
      // here, and do the slow work after the answer.
      console.log(event.id, event.type);
      response.writeHead(204).end();
    });
  })
  .listen(Number(process.env.PORT || 8080));`;

const PYTHON_RECEIVER = `import base64
import hashlib
import hmac
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_AGE_SECONDS = 5 * 60
MAX_BODY_BYTES = 1024 * 1024

secret = os.environ.get("WEBHOOK_SECRET", "")
if not secret.startswith("whsec_"):
    raise SystemExit("Set WEBHOOK_SECRET")


# raw_body is the bytes that arrived, before any parsing.
def is_from_verifywise(raw_body, headers):
    event_id = headers.get("webhook-id")
    timestamp = headers.get("webhook-timestamp")
    signatures = headers.get("webhook-signature")
    if not event_id or not timestamp or not signatures:
        return False

    try:
        age = abs(time.time() - int(timestamp))
    except (ValueError, OverflowError):
        return False
    if age > MAX_AGE_SECONDS:
        return False

    # The key is the part after whsec_, decoded from base64.
    key = base64.b64decode(secret[len("whsec_"):])
    signed = f"{event_id}.{timestamp}.".encode() + raw_body
    digest = hmac.new(key, signed, hashlib.sha256).digest()
    expected = b"v1," + base64.b64encode(digest)

    # The header can hold several signatures. One match is enough.
    return any(
        hmac.compare_digest(signature.encode(), expected)
        for signature in signatures.split(" ")
    )


class Receiver(BaseHTTPRequestHandler):
    timeout = 30  # seconds to wait for a slow sender

    def answer(self, status):
        self.send_response(status)
        self.end_headers()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            length = -1
        if length < 0:
            self.answer(401)
            return
        raw_body = self.rfile.read(min(length, MAX_BODY_BYTES + 1))
        if len(raw_body) > MAX_BODY_BYTES:
            self.answer(413)
            return
        if not is_from_verifywise(raw_body, self.headers):
            self.answer(401)
            return
        event = json.loads(raw_body)
        # Skip event["id"] if you have it already. Otherwise store the event
        # here, and do the slow work after the answer.
        print(event["id"], event["type"], flush=True)
        self.answer(204)


ThreadingHTTPServer(("", int(os.environ.get("PORT", 8080))), Receiver).serve_forever()`;

export const webhooksContent: ArticleContent = {
  blocks: [
    { type: 'heading', id: 'overview', level: 2, text: 'Overview' },
    {
      type: 'paragraph',
      text: 'A webhook tells another system when a record changes in VerifyWise. You give VerifyWise an address and choose events, such as "risk updated". When one happens, VerifyWise sends a signed request to that address.',
    },
    {
      type: 'paragraph',
      text: 'The request says which record changed, not what is in it. It holds ids and the names of the changed fields. It never holds names of people, email addresses or the values of fields.',
    },
    {
      type: 'paragraph',
      text: 'The first part of this article is for the Admin who adds the webhook. The part for the developer who receives it starts at [[The request]](integrations/webhooks#request).',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'You need a receiver',
      text: 'The address must belong to a program that understands this request and checks its signature. Your developer writes it, or sets it up in a tool you already use.',
    },

    { type: 'heading', id: 'turn-on-webhooks', level: 2, text: 'Turn on webhooks' },
    {
      type: 'paragraph',
      text: 'Webhooks are off for your organization until an Admin turns them on. In the sidebar, under **Workspace**, open **Settings > Settings**, select the **Webhooks** tab and then **Turn on webhooks**. Admins see the tab, and so do custom roles with the permission "Manage webhooks".',
    },
    {
      type: 'paragraph',
      text: 'To stop all webhooks at once, select **Turn off webhooks** in the same tab and confirm. This is what happens:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Nothing new is sent, not even a test. A request that is being sent at that moment can still arrive.' },
        { text: 'Deliveries that wait are cancelled. Once webhooks are back on, you can [[send them again]](integrations/webhooks#resend).' },
        { text: 'Events that happen while webhooks are off are not sent later either.' },
        { text: 'Your webhooks are kept, and you can still read, edit, pause and delete them. Each has the same status as before when you turn webhooks back on.' },
      ],
    },

    { type: 'heading', id: 'add', level: 2, text: 'Add a webhook' },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the **Webhooks** tab, select **Add webhook**.' },
        { text: 'Enter a **Name** that tells you later where the requests go.' },
        { text: 'Enter the **Address** you got from your developer. It must start with `https://`. See [[Which addresses work]](integrations/webhooks#addresses).' },
        { text: 'Choose the **Events**. **All events** picks the ones that exist today. Events that VerifyWise adds later are not included.' },
        { text: 'If the receiver asks for a token in a header, open **Advanced** and enter the **Header name** and **Header value**.' },
        { text: 'Select **Add webhook**. The dialog **Copy the signing secret** opens.' },
        { text: 'Select **Copy secret** and give the secret to your developer in a safe way, such as a password manager. Then select **Done**.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'The secret is shown once',
      text: 'The receiver needs the signing secret to check that a request comes from VerifyWise. If you lose it, replace it: see [[Replace the signing secret]](integrations/webhooks#replace-secret).',
    },
    {
      type: 'paragraph',
      text: 'The webhook is on at once. It gets the events that happen from then on, not earlier ones.',
    },
    {
      type: 'paragraph',
      text: 'To change a webhook, open it in the list and select **Actions**, then **Edit**. Other event types apply to new events only. If you change the address and a header is stored, enter the header value again. To remove the header, leave its name empty.',
    },

    { type: 'heading', id: 'test', level: 2, text: 'Send a test' },
    {
      type: 'paragraph',
      text: 'Open the webhook in the list and select **Send test**. VerifyWise sends one request with the type `webhook.test` and shows the answer on the page. A test that fails is not tried again and never turns the webhook off. You can also test a webhook that is paused or turned off, as long as webhooks are on for your organization.',
    },

    { type: 'heading', id: 'events', level: 2, text: 'Events' },
    {
      type: 'table',
      columns: [
        { key: 'group', label: 'In the form', width: '25%' },
        { key: 'types', label: 'Type in the request', width: '75%' },
      ],
      rows: [
        { group: 'Use cases', types: 'use_case.created, use_case.updated, use_case.deleted' },
        { group: 'Risks', types: 'risk.created, risk.updated, risk.deleted' },
        { group: 'Vendors', types: 'vendor.created, vendor.updated, vendor.deleted' },
        { group: 'Vendor risks', types: 'vendor_risk.created, vendor_risk.updated, vendor_risk.deleted' },
        { group: 'Models', types: 'model.created, model.updated, model.deleted' },
        { group: 'Model risks', types: 'model_risk.created, model_risk.updated, model_risk.deleted' },
        { group: 'Policies', types: 'policy.created, policy.updated, policy.deleted' },
        { group: 'Incidents', types: 'incident.created, incident.updated, incident.deleted' },
        { group: 'Tasks', types: 'task.created, task.updated, task.deleted' },
        { group: 'Trainings', types: 'training.created, training.updated, training.deleted' },
        { group: 'Datasets', types: 'dataset.created, dataset.updated, dataset.deleted' },
        { group: 'Approvals', types: 'approval.requested, approval.approved, approval.rejected, approval.withdrawn' },
      ],
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Several changes that are saved together to one record give one event.' },
        { text: 'Archiving an incident sends `incident.updated`. Setting a task to Deleted sends `task.deleted`.' },
        { text: 'Approvals of actions that the AI Advisor proposes send no event.' },
        { text: 'A few other changes send no event either, such as assigning a task to someone, linking a task to another record, or clearing the owner of a policy or the approver of a model because that user\'s account was deleted.' },
      ],
    },

    { type: 'heading', id: 'deliveries', level: 2, text: 'See what was sent' },
    {
      type: 'paragraph',
      text: 'A webhook\'s page lists its **Deliveries** of the last 30 days. Each has one of these statuses:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Waiting', text: 'It was not sent yet, or it failed and will be tried again. The page says what it waits for.' },
        { bold: 'Delivered', text: 'The receiver accepted it.' },
        { bold: 'Failed', text: 'The last attempt failed. It is not tried again.' },
        { bold: 'Cancelled', text: 'The webhook was turned off while the delivery waited, or webhooks were turned off for your organization.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Select a delivery to see its attempts and the **Request body**.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Checking a signature by hand',
      text: 'Use **Copy** to get the body exactly as it was signed. The body on the screen has line breaks and spaces added to make it readable, so text that you select there doesn\'t match the signature.',
    },

    { type: 'heading', id: 'resend', level: 3, text: 'Send a delivery again' },
    {
      type: 'paragraph',
      text: 'Open a delivery and select **Send again**. To repeat all failed and cancelled deliveries of the last 24 hours, 7 days or 30 days, select **Send failed again** and choose the **Period**. The webhook must be on, and so must webhooks for your organization.',
    },
    {
      type: 'paragraph',
      text: 'The receiver gets the same event id and the same body as before, so it can tell that it is a repeat. If it fails, it is tried again like a new delivery. Tests, deliveries that still wait and events older than 30 days can\'t be sent again.',
    },

    { type: 'heading', id: 'pause', level: 2, text: 'Pause, turn on or delete' },
    {
      type: 'paragraph',
      text: 'These are in the **Actions** menu of the webhook.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Pause', text: 'Nothing more is sent, except tests. Deliveries that wait are kept for up to 30 days and are sent when you turn the webhook on. Events that happen during the pause are not sent, also not later.' },
        { bold: 'Turn on', text: 'Sends new events again. After a pause, the deliveries that waited are sent too, which can be many requests.' },
        { bold: 'Delete', text: 'Removes the webhook and all its deliveries. This can\'t be undone.' },
      ],
    },

    { type: 'heading', id: 'turned-off', level: 2, text: 'When VerifyWise turns a webhook off' },
    {
      type: 'paragraph',
      text: 'VerifyWise turns a webhook off in two cases:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'A delivery failed on its last attempt, and the webhook has been failing for at least 5 days without one success.' },
        { text: 'The receiver answered with status 410 (Gone). This turns the webhook off at once.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'While a webhook fails, its page shows since when, so you can repair the receiver before the 5 days are over. One delivered event starts the count again, and so does turning webhooks on for your organization. A test does not.',
    },
    {
      type: 'paragraph',
      text: 'Admins get a notification and an email that link to the webhook. Deliveries that waited are cancelled, and events that happen while the webhook is off are not sent.',
    },
    {
      type: 'paragraph',
      text: 'When the receiver works again, select **Actions**, then **Turn on**. Then select **Send failed again** to repeat the deliveries that failed or were cancelled. The **Period** starts at **Last 7 days** and counts from when an event happened, so choose **Last 30 days** if the failure began earlier. For the time the webhook was off there are no deliveries, so compare the records themselves.',
    },

    { type: 'heading', id: 'replace-secret', level: 2, text: 'Replace the signing secret' },
    {
      type: 'paragraph',
      text: 'Replace the secret if you lost it or if someone may have seen it. The old secret works for 24 more hours, so the receiver doesn\'t have to change at the same moment.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open the webhook, select **Actions**, then **Replace secret**, and confirm.' },
        { text: 'Copy the new secret. It is shown once.' },
        { text: 'Put it in the receiver within 24 hours. Until then, every request carries a signature for each of the two secrets.' },
        { text: 'When the receiver uses the new secret, select **Stop the old secret now** and confirm, or wait until the 24 hours are over.' },
        { text: 'Select **Send test**. A test before this step proves little, because it passes with the old secret too.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If someone else may have the old secret, put the new one in the receiver, and remove the old one there, as soon as you can. Until then that person can sign requests that your receiver accepts. **Stop the old secret now** doesn\'t prevent that: it only ends the signatures that VerifyWise makes with the old secret. If you replace the secret twice within 24 hours, the oldest one stops working at once.',
    },

    { type: 'heading', id: 'request', level: 2, text: 'The request' },
    {
      type: 'paragraph',
      text: 'From here on, this article is for the developer of the receiver. VerifyWise sends a `POST` request with a JSON body and these headers:',
    },
    {
      type: 'table',
      columns: [
        { key: 'header', label: 'Header', width: '30%' },
        { key: 'value', label: 'Value', width: '70%' },
      ],
      rows: [
        { header: 'Content-Type', value: 'application/json' },
        { header: 'User-Agent', value: 'VerifyWise-Webhooks/1' },
        { header: 'webhook-id', value: 'The event id, the same as id in the body. It stays the same each time the event is sent to you.' },
        { header: 'webhook-timestamp', value: 'When this attempt was sent, in seconds since 1970. Each attempt has a new one.' },
        { header: 'webhook-signature', value: 'One or more signatures with a space between them. Each is v1, then a comma, then the signature in base64.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If the Admin entered an extra header, it is sent too. The format of the signature is that of the open Standard Webhooks specification, so a library for it can check the request as well.',
    },

    { type: 'heading', id: 'body', level: 3, text: 'The body' },
    {
      type: 'paragraph',
      text: 'A changed risk looks like this. It is shown with line breaks; the real body is one line.',
    },
    {
      type: 'code',
      language: 'json',
      code: `{
  "id": "evt_01JG2V6T0M3X8N4Q5R7S9W1YZA",
  "type": "risk.updated",
  "timestamp": "2026-12-31T10:15:00.000Z",
  "version": 1,
  "data": {
    "organization_id": 1,
    "record": { "type": "risk", "id": 42 },
    "changed_fields": ["risk_owner"],
    "actor": { "type": "user", "id": 7 }
  }
}`,
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '30%' },
        { key: 'meaning', label: 'Meaning', width: '70%' },
      ],
      rows: [
        { field: 'id', meaning: 'The event id. Use it to recognize a repeat.' },
        { field: 'type', meaning: 'The event type from the table above, or webhook.test.' },
        { field: 'timestamp', meaning: 'When the change was made. It is not the time of the request.' },
        { field: 'version', meaning: 'The version of this format. New fields can appear within a version, so ignore fields you don\'t know.' },
        { field: 'data.organization_id', meaning: 'The organization in VerifyWise.' },
        { field: 'data.record', meaning: 'The type and id of the record. In a test, the type is webhook_endpoint and the id is null. In approval events, the type is approval_request.' },
        { field: 'data.subject', meaning: 'Only in approval events: the type and id of what the approval is about. Both can be null.' },
        { field: 'data.changed_fields', meaning: 'Only in events that end in .updated: the changed fields. The list can be empty, for example when only a custom field changed.' },
        { field: 'data.actor', meaning: 'Who made the change: user with the id of the user, or system with null.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If you need more than the ids, read the record with the API. See [[API access]](integrations/api-access). The record can have changed again, or be deleted, by the time you read it.',
    },

    { type: 'heading', id: 'signature', level: 2, text: 'Check the signature' },
    {
      type: 'paragraph',
      text: 'Anyone who knows your address can send a request to it. Check the signature of every request before you use anything in it.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Take the body exactly as it arrived, before you parse it. If a framework parses JSON for you, ask it for the raw body. A body that was parsed and written again can differ, and then the signature doesn\'t match.' },
        { text: 'Refuse the request if `webhook-timestamp` is more than 5 minutes from your own clock. This stops someone from sending an old request again.' },
        { text: 'Join the event id, the timestamp and the raw body with dots: `id.timestamp.body`.' },
        { text: 'Compute the HMAC with SHA-256. The key is the part of the secret after `whsec_`, decoded from base64.' },
        { text: 'Encode the result in base64 and compare it with each signature in the header. Use a comparison that takes the same time whether or not they match.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The two programs below do this with the standard library only. They read the secret from `WEBHOOK_SECRET`, listen on port 8080 and refuse a body of more than 1 MB. They speak plain HTTP, so put them behind a web server or proxy that handles HTTPS.',
    },
    {
      type: 'paragraph',
      text: 'They hold one secret, the old or the new one. That is enough while a secret is being replaced, because every request then carries a signature for both.',
    },

    { type: 'heading', id: 'node', level: 3, text: 'Node.js' },
    { type: 'code', language: 'javascript', code: NODE_RECEIVER },

    { type: 'heading', id: 'python', level: 3, text: 'Python' },
    { type: 'code', language: 'python', code: PYTHON_RECEIVER },

    { type: 'heading', id: 'answer', level: 2, text: 'Answer the request' },
    {
      type: 'paragraph',
      text: 'Answer with any status from 200 to 299 within 15 seconds. Store the event, answer, and do the slow work afterwards. VerifyWise doesn\'t read the body of your answer.',
    },
    {
      type: 'paragraph',
      text: 'Any other answer counts as a failure. That includes redirects, which are not followed. Answer 410 only if you want VerifyWise to turn the webhook off.',
    },

    { type: 'heading', id: 'repeats', level: 2, text: 'Repeats and order' },
    {
      type: 'paragraph',
      text: 'The same event can arrive more than once, for example when your answer got lost on the way. Store the event ids you have handled and skip an id you already have. Still answer with a status from 200 to 299, or it is sent again.',
    },
    {
      type: 'paragraph',
      text: 'Events can arrive in a different order than they happened. A `risk.updated` can come before the `risk.created` of the same risk. If the order matters to you, compare `timestamp` in the body, or read the current record with the API.',
    },

    { type: 'heading', id: 'retries', level: 2, text: 'When a delivery fails' },
    {
      type: 'paragraph',
      text: 'VerifyWise tries 10 times, over about three days. Each wait can be up to 10% longer than in the table.',
    },
    {
      type: 'table',
      columns: [
        { key: 'attempt', label: 'Attempt', width: '30%' },
        { key: 'wait', label: 'Wait after the attempt before', width: '70%' },
      ],
      rows: [
        { attempt: '1', wait: 'None' },
        { attempt: '2', wait: '5 seconds' },
        { attempt: '3', wait: '5 minutes' },
        { attempt: '4', wait: '30 minutes' },
        { attempt: '5', wait: '2 hours' },
        { attempt: '6', wait: '5 hours' },
        { attempt: '7', wait: '10 hours' },
        { attempt: '8', wait: '14 hours' },
        { attempt: '9', wait: '20 hours' },
        { attempt: '10', wait: '24 hours' },
      ],
    },
    {
      type: 'paragraph',
      text: 'If you answer 429 or 503 with a `Retry-After` header, VerifyWise waits that long when it is longer than the wait in the table, up to 24 hours.',
    },

    { type: 'heading', id: 'addresses', level: 2, text: 'Which addresses work' },
    {
      type: 'bullet-list',
      items: [
        { text: 'The address must start with `https://`, and VerifyWise must be able to trust its certificate.' },
        { text: 'It can\'t hold a user name or password. Use a header under **Advanced** instead.' },
        { text: '`localhost` and other loopback addresses are refused. So are link-local addresses (169.254.x.x and fe80::) and the other addresses at which AWS, Azure, Google Cloud, Oracle Cloud and Alibaba Cloud give a server its own settings and keys. This is checked again at every request, for the address that the name leads to.' },
        { text: 'Addresses in a private network, such as 10.x.x.x and 192.168.x.x, work if VerifyWise can reach them, unless whoever runs your deployment has blocked them.' },
      ],
    },

    { type: 'heading', id: 'limits', level: 2, text: 'Limits' },
    {
      type: 'table',
      columns: [
        { key: 'what', label: 'What', width: '50%' },
        { key: 'limit', label: 'Limit', width: '50%' },
      ],
      rows: [
        { what: 'Webhooks in an organization', limit: '10' },
        { what: 'Requests to one webhook at the same time', limit: '5, or 1 while it can\'t be reached or doesn\'t answer in time' },
        { what: 'Tests in an organization', limit: '10 a minute' },
        { what: 'Sending again in an organization', limit: '30 times a minute. Send failed again counts as one.' },
        { what: 'Deliveries are kept', limit: '30 days' },
        { what: 'Length of the address', limit: '2048 characters' },
        { what: 'Length of the header name', limit: '100 characters' },
        { what: 'Length of the header value', limit: '4096 characters' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The extra header can\'t have a name that the connection or VerifyWise uses itself, such as `Host`, `User-Agent` or any name that starts with `Content-`, `Proxy-` or `Webhook-`.',
    },

    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'integrations',
          articleId: 'api-access',
          title: 'API access',
          description: 'Create an API key to read the records that changed',
        },
        {
          collectionId: 'integrations',
          articleId: 'automations',
          title: 'Automations',
          description: 'Send an email or a Microsoft Teams message when something happens',
        },
        {
          collectionId: 'settings',
          articleId: 'role-configuration',
          title: 'Roles and permissions',
          description: 'Give a custom role the permission to manage webhooks',
        },
      ],
    },
  ],
};
