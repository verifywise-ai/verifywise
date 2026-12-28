import type { ArticleContent } from '../../contentTypes';

export const lockedLogCopyContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise keeps its logs tamper-evident in the database: AI Gateway logs are sealed in hash-chained batches, and the audit ledger is a hash chain. Someone with full access to the database could delete them. A locked copy covers that case. Once a night, a job copies the sealed logs and the audit ledger to a storage bucket your organization owns. With a retention lock on the bucket, no user or administrator can change or delete the copied files until the retention period ends. That includes whoever runs VerifyWise.',
    },
    {
      type: 'paragraph',
      text: 'The copy is a deployment setting. Whoever runs your VerifyWise deployment switches it on in the Helm values and creates the bucket in your cloud account. Inside VerifyWise you only see its status. It is off by default.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'A locked copy cannot be removed',
      text: 'Spend logs include the prompts and responses when request body logging is on, so those go into the copy too, as do the encrypted original prompts. Once a file is in a locked bucket, no one can delete it before its retention period ends, not even to answer a privacy or erasure request. Choose the retention period with that in mind. Check with whoever handles privacy requests before you lock the bucket.',
    },
    {
      type: 'heading',
      id: 'what-is-copied',
      level: 2,
      text: 'What is copied',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'AI Gateway logs', text: 'Spend logs, guardrail logs, Agent Control logs and original prompts, once they are sealed. Each seal becomes one file. A row removed with a removal record (for example, with the demo data) is copied as its hash only.' },
        { bold: 'Original prompts', text: 'Copied as stored, so they stay encrypted. To open one from a downloaded copy, use `AIGateway/scripts/read_raw_prompt_copy.py` with the encryption key and the reference of the prompt. It needs the Python package `cryptography`.' },
        { bold: 'Audit ledger', text: 'Entries older than an hour, plus the checkpoints that retention cleanup leaves, so a copy that starts after a cleanup verifies.' },
        { bold: 'Run manifests', text: 'Each run writes a manifest that lists every file with its SHA-256 checksum and size.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Each exported row carries the exact text its hash was computed from. You can check the copy against the seals with a short script that needs no VerifyWise code and no database. See "Check the copy yourself" below.',
    },
    {
      type: 'table',
      columns: [
        { key: 'path', label: 'File in the bucket', width: '50%' },
        { key: 'content', label: 'What it holds', width: '50%' },
      ],
      rows: [
        { path: '`gateway/<log type>/org-<id>/seal-<seq>.jsonl`', content: 'One seal. The first line is the seal; then one line per row, in id order, with its row hash and text. The log type is spend, guardrail, agent_control or raw_prompt.' },
        { path: '`ledger/org-<id>/entries-<first id>-<last id>.jsonl`', content: 'Audit ledger entries copied in one run, with each entry\'s text, hash and previous hash.' },
        { path: '`ledger/org-<id>/checkpoint-<id>.json`', content: 'A ledger retention checkpoint.' },
        { path: '`runs/<UTC time>/manifest.json`', content: 'The run\'s manifest. It is uploaded last, after every file it lists.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The first run starts with the first seal, so a deployment that has been running for a while gets its older logs copied too. One run copies at most 20,000 seals and 200,000 audit ledger entries by default. The rest follow on later nights. The job only adds files to the bucket. It never replaces or deletes one.',
    },
    {
      type: 'heading',
      id: 'cleanup',
      level: 2,
      text: 'How cleanup works with the copy',
    },
    {
      type: 'paragraph',
      text: 'Once the copy is on, a cleanup of AI Gateway logs that starts never deletes a sealed batch that is not in the bucket yet. If the job stops, logs remain in the database and the status shows a warning. Audit ledger cleanup waits the same way: it never deletes an entry that is not in the bucket yet. One exception: a cleanup that was already running when the copy was switched on can finish deleting its batch. Those rows count as removed before the copy, like the ones below.',
    },
    {
      type: 'paragraph',
      text: 'Logs that retention deleted before the copy was switched on cannot be copied. Their seals are written to the bucket marked as pruned. The status counts the missing records.',
    },
    {
      type: 'heading',
      id: 'setup',
      level: 2,
      text: 'Set up the bucket',
    },
    {
      type: 'paragraph',
      text: 'These steps are done in your cloud account by whoever runs your deployment. The full operator reference, including Docker Compose, is the "Locked copy of logs" section of the production deployment guide (`docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`) and the configuration reference (`docs/deployment/CONFIGURATION_REFERENCE.md`).',
    },
    {
      type: 'heading',
      id: 'setup-gcs',
      level: 3,
      text: 'Google Cloud Storage',
    },
    {
      type: 'paragraph',
      text: 'Create the bucket with a retention policy, then lock the policy. Locking is permanent: after it, the period can be made longer but never shorter. The policy cannot be removed.',
    },
    {
      type: 'code',
      language: 'bash',
      code: `gcloud storage buckets create gs://my-company-verifywise-logs \\
  --location=europe-west1 \\
  --uniform-bucket-level-access \\
  --retention-period=7y

# Check the period, then lock it
gcloud storage buckets update gs://my-company-verifywise-logs --lock-retention-period`,
    },
    {
      type: 'heading',
      id: 'setup-s3',
      level: 3,
      text: 'Amazon S3',
    },
    {
      type: 'paragraph',
      text: 'Create the bucket with Object Lock and set a default retention in Compliance mode. Do not use Governance mode: users who hold the bypass permission can delete objects under it, so it does not give the same guarantee. The upload uses `put-object --if-none-match \'*\'`, so an object that is already there is never overwritten with a new version.',
    },
    {
      type: 'code',
      language: 'bash',
      code: `aws s3api create-bucket --bucket my-company-verifywise-logs \\
  --region eu-west-1 \\
  --create-bucket-configuration LocationConstraint=eu-west-1 \\
  --object-lock-enabled-for-bucket

aws s3api put-object-lock-configuration --bucket my-company-verifywise-logs \\
  --object-lock-configuration '{"ObjectLockEnabled":"Enabled","Rule":{"DefaultRetention":{"Mode":"COMPLIANCE","Years":7}}}'`,
    },
    {
      type: 'heading',
      id: 'setup-identity',
      level: 3,
      text: 'Give the job access',
    },
    {
      type: 'paragraph',
      text: 'The job signs in to the bucket with its Kubernetes service account. No key is stored in the Helm values or in a Secret. It needs to create objects and read their metadata, nothing more: `storage.objects.create`, `storage.objects.get` and `storage.objects.list` on GCS, or `s3:PutObject` and `s3:GetObject` on S3.',
    },
    {
      type: 'paragraph',
      text: 'On GKE, use Workload Identity. Create a Google service account and give it access to the bucket. Then let the chart\'s Kubernetes service account (`verifywise-log-export` in your release\'s namespace) act as it:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `gcloud iam service-accounts create log-copy --project=my-project

gcloud storage buckets add-iam-policy-binding gs://my-company-verifywise-logs \\
  --member=serviceAccount:log-copy@my-project.iam.gserviceaccount.com \\
  --role=roles/storage.objectCreator
gcloud storage buckets add-iam-policy-binding gs://my-company-verifywise-logs \\
  --member=serviceAccount:log-copy@my-project.iam.gserviceaccount.com \\
  --role=roles/storage.objectViewer

gcloud iam service-accounts add-iam-policy-binding \\
  log-copy@my-project.iam.gserviceaccount.com \\
  --role=roles/iam.workloadIdentityUser \\
  --member="serviceAccount:my-project.svc.id.goog[<namespace>/verifywise-log-export]"`,
    },
    {
      type: 'paragraph',
      text: 'On EKS, use an IAM role for the service account (IRSA) with the S3 permissions above. Annotate the service account with `eks.amazonaws.com/role-arn`.',
    },
    {
      type: 'heading',
      id: 'helm',
      level: 3,
      text: 'Switch it on in Helm',
    },
    {
      type: 'code',
      language: 'bash',
      code: `helm upgrade --install verifywise ./kubernetes/helm/verifywise \\
  --set logExport.enabled=true \\
  --set logExport.bucketUrl=gs://my-company-verifywise-logs/prod \\
  --set logExport.createServiceAccount=true \\
  --set 'logExport.serviceAccountAnnotations.iam\\.gke\\.io/gcp-service-account=log-copy@my-project.iam.gserviceaccount.com'`,
    },
    {
      type: 'table',
      columns: [
        { key: 'value', label: 'Value', width: '35%' },
        { key: 'description', label: 'What it does', width: '65%' },
      ],
      rows: [
        { value: '`logExport.enabled`', description: 'Adds the nightly `log-export` CronJob and turns on the status and the cleanup hold. Default `false`.' },
        { value: '`logExport.bucketUrl`', description: '`gs://bucket[/prefix]` or `s3://bucket[/prefix]`. Required when enabled.' },
        { value: '`logExport.schedule`', description: 'When the job runs. Default `30 2 * * *`. Only one run at a time.' },
        { value: '`logExport.maxSealsPerRun`', description: 'Most seals copied per run. Default `20000`.' },
        { value: '`logExport.maxLedgerEntriesPerRun`', description: 'Most audit ledger entries copied per run, across organizations. Default `200000`.' },
        { value: '`logExport.createServiceAccount`, `logExport.serviceAccountName`', description: 'Have the chart create the service account (`verifywise-log-export` by default), or name one you already manage.' },
        { value: '`logExport.serviceAccountAnnotations`', description: 'The Workload Identity or IRSA annotation.' },
        { value: '`logExport.scratchSizeLimit`', description: 'Scratch space in the job\'s pod for the export. Default `20Gi`.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The Google Cloud uploader image is built for amd64 only, so on GCS the job needs an amd64 node. Check a run with `kubectl get jobs` and `kubectl logs job/<name> -c record`.',
    },
    {
      type: 'heading',
      id: 'status',
      level: 2,
      text: 'Read the status',
    },
    {
      type: 'paragraph',
      text: 'Admins and Auditors find the status on the Log integrity card, under **AI Gateway → Settings → Guardrail settings**, in the "Locked copy in your bucket" section. When the copy is off, it says "Not set up. Whoever runs this deployment can switch on a nightly copy of these logs to a locked bucket you own." with a "Set up a locked copy" link to this page.',
    },
    {
      type: 'paragraph',
      text: 'When the copy is on, the section shows:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Bucket', text: 'The bucket the copy goes to.' },
        { bold: 'Copied through', text: 'For spend, guardrail and Agent Control logs and original prompts, the time of the newest log that is in the bucket, or "nothing copied yet".' },
        { bold: 'Seals waiting', text: 'Seals that are sealed but not copied yet. A long backlog is copied over several nights.' },
        { bold: 'Removed before the copy', text: '"{count} records were removed by retention before the copy was switched on." These records cannot be copied.' },
        { bold: 'Last copy', text: 'The oldest of the log types\' last successful copies, shown once every log type has been copied.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The card cannot tell whether the bucket is locked, so it says: "The bucket\'s lock is set in your cloud account. VerifyWise cannot see or change it."',
    },
    {
      type: 'paragraph',
      text: 'A warning appears when the last run failed ("The last copy failed: …") or when there has been no successful copy in the last 36 hours. Both end with "Database cleanup waits until the copy catches up."',
    },
    {
      type: 'paragraph',
      text: 'The **Audit ledger** section in Settings shows the same for the ledger after you verify it: "Copied to your locked bucket through …", "Nothing copied yet." or the warning. **Data retention** in Settings adds a note while the copy is on: "Removed AI Gateway logs and audit records stay in your locked bucket. Cleanup waits for the copy."',
    },
    {
      type: 'heading',
      id: 'size-mismatch',
      level: 3,
      text: 'When the copy stops on a size mismatch',
    },
    {
      type: 'paragraph',
      text: 'After each upload, the job checks the size of every object in the bucket against the exported file, including objects an earlier run already put there. If a size differs, the run fails with "Checking the uploaded files failed". Nothing is marked as copied, so the logs remain in the database.',
    },
    {
      type: 'paragraph',
      text: 'There is one known case where this happens without anything being wrong. If a run failed partway and a row was then removed with a removal record (for example, by removing the demo data), the seal file changes before the retry. The bucket holds the old version, so the copy stops until an operator steps in. No logs are lost, because the database keeps them. The operator inspects the object. Only if it is a stale partial copy, and the bucket\'s lock allows it, the operator deals with it in the cloud account. VerifyWise cannot change the bucket.',
    },
    {
      type: 'heading',
      id: 'verify',
      level: 2,
      text: 'Check the copy yourself',
    },
    {
      type: 'paragraph',
      text: '`AIGateway/scripts/verify_log_copy.py` in the VerifyWise repository checks a downloaded copy of the bucket. It uses only the Python standard library. Download the bucket (or its prefix) into an empty folder and run the script on that folder:',
    },
    {
      type: 'code',
      language: 'bash',
      code: `mkdir verifywise-logs
gcloud storage rsync -r gs://my-company-verifywise-logs/prod verifywise-logs
# or: aws s3 sync s3://my-company-verifywise-logs/prod verifywise-logs

python3 verify_log_copy.py verifywise-logs`,
    },
    {
      type: 'paragraph',
      text: 'The script checks that:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'every file a manifest lists is there and matches its SHA-256 checksum and size. No seal or ledger range a manifest names is missing;' },
        { text: 'every row text hashes to its row hash. Each seal\'s batch hash and seal hash recompute, and each seal links to the one before it;' },
        { text: 'every audit ledger entry hashes to its entry hash. The chain of previous hashes is unbroken.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'It prints one line per problem, then a summary. It exits with 0 only when it found no problem. A seal whose rows retention deleted before the copy was switched on is listed as a problem ("rows were deleted before the copy was made"), so a copy that started late exits with 1 even when everything else holds.',
    },
    {
      type: 'paragraph',
      text: 'To tie the copy to what VerifyWise shows, open your organization\'s folder for a log type (`gateway/<log type>/org-<id>/`) and read the `seal_hash` on the first line of its newest seal file. When the Log integrity card shows no seals waiting for that log type, it equals the latest seal hash on the card.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'settings',
          title: 'Gateway settings',
          description: 'Log retention and the Log integrity card.',
        },
        {
          collectionId: 'settings',
          articleId: 'organization-settings',
          title: 'Organization settings',
          description: 'Data retention periods, including keeping Agent Control logs indefinitely.',
        },
      ],
    },
  ],
};
