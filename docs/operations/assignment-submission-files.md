# Secure assignment submission files

## Scope

Students can attach one PDF, DOCX, PNG, or JPEG file (maximum 10 MiB) to an assignment submission, with optional written response text. The backend stores only opaque object keys in the existing `assignment_submissions.fileUrl` column. API responses expose a `hasFile` flag, never the storage key or a public URL. Files are downloaded through the authenticated backend.

Parent accounts cannot upload or download student submission attachments. A student can download only their own file; an administrator or a teacher assigned to the class and subject can download it for grading.

## Required production services

Uploads intentionally return a service-unavailable response until both private object storage and malware scanning are configured.

### Private S3-compatible bucket

Configure the backend service with:

- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`: a dedicated, rotatable account limited to the assignment submission object prefix.
- `AWS_S3_BUCKET`: a private bucket with public access blocked.
- `AWS_REGION`: the bucket's signing region.
- `AWS_S3_ENDPOINT`: only for an S3-compatible provider that requires a custom HTTPS endpoint; omit for AWS S3.

Grant only object read, write, and delete actions for `schoolms-assignment-submissions/*`. Do not grant bucket administration or public ACL permissions. Enable provider encryption at rest. Set lifecycle/retention rules to meet the school's student-record retention policy; do not expire active work.

### Malware scanner

Configure `CLAMAV_HOST` and `CLAMAV_PORT` for a ClamAV daemon reachable over a private network from the backend. Do not expose the daemon publicly. Keep virus definitions updated and monitor scanner health. The backend fails closed: if the scanner is missing, unavailable, times out, or rejects a file, the upload does not proceed.

On Render, the backend container's local filesystem is ephemeral, so it is not used for durable uploads. Confirm the selected Render plan and private-network arrangement can keep the scanner reachable before enabling storage variables.

## Data protection and recovery

Treat uploaded assignments as student records. Restrict access to school staff and the submitting student, use HTTPS for all application and storage traffic, and avoid including file contents or object keys in logs.

Database backups alone do not contain these objects. Enable object versioning or an equivalent protected copy, define a retention period aligned with school policy, and keep an independent backup in a separate failure domain. Before a real-school pilot, perform a restore drill that restores both the database and a sample submission object, then verify that the application can still download the restored file through its authorization checks.

## Safe activation sequence

1. Provision and harden the private bucket and scanner.
2. Add the backend environment variables in Render without sharing their values in chat or GitHub.
3. Confirm the backend can reach both services and the scanner has current signatures.
4. Deploy the reviewed code and run a synthetic upload/download/access-control check.
5. Verify the object backup and restore process before using real student work.

Until these steps are complete, keep uploads disabled and continue accepting text submissions.
