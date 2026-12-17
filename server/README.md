# OpsRelay API

## MongoDB deployment requirement

The API requires MongoDB transactions for incident, task, handover, resolution, verification, and timeline consistency. Use a replica set (including a single-node replica set for local development) or a supported sharded cluster. The API checks the server topology before listening and refuses to start on a standalone or transaction-incompatible deployment. See the root `.env.example` for the local connection-string format.

## Local development Admin account

Create a local Admin account with `npm run seed:admin --workspace server`. The script requires `NODE_ENV=development` and accepts only `mongodb://127.0.0.1:27017/opsrelay?replicaSet=rs0`; it rejects production, remote MongoDB hosts, and any other database URI.

Provide `OPSRELAY_ADMIN_EMAIL` and `OPSRELAY_ADMIN_PASSWORD` in the process environment before running the command. An optional `OPSRELAY_ADMIN_NAME` defaults to `Local Admin`. Use a secure environment-variable injection method; do not put the password in command arguments, source files, or `.env`. The script never prints the password. It hashes it with the same bcryptjs implementation and 12 rounds used by registration. If the email already belongs to an Admin, the script leaves that account unchanged; if it belongs to another role, the script fails without changing it.

## Local development Responder account

Create a local Responder account with the following PowerShell block from the repository root. It prompts for the email, display name, and a hidden password; it does not place the password in command history. The seed command requires `NODE_ENV=development` and accepts only `mongodb://127.0.0.1:27017/opsrelay?replicaSet=rs0`.

```powershell
$securePassword = $null
$bstr = [IntPtr]::Zero
$seedExitCode = 1

try {
    $env:NODE_ENV = 'development'
    $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/opsrelay?replicaSet=rs0'
    $env:OPSRELAY_RESPONDER_EMAIL = Read-Host 'Responder email'
    $env:OPSRELAY_RESPONDER_NAME = Read-Host 'Responder display name'

    $securePassword = Read-Host 'Responder password' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $env:OPSRELAY_RESPONDER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)

    npm run seed:responder --workspace server
    $seedExitCode = $LASTEXITCODE
}
finally {
    Remove-Item Env:OPSRELAY_RESPONDER_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:OPSRELAY_RESPONDER_EMAIL -ErrorAction SilentlyContinue
    Remove-Item Env:OPSRELAY_RESPONDER_NAME -ErrorAction SilentlyContinue
    Remove-Item Env:MONGODB_URI -ErrorAction SilentlyContinue
    Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue

    if ($bstr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    if ($null -ne $securePassword) {
        $securePassword.Dispose()
    }
}

if ($seedExitCode -ne 0) {
    throw "Responder seed failed with exit code $seedExitCode."
}
```

The script hashes the password with bcryptjs using 12 rounds and the same password policy as registration. An existing Responder account is left unchanged; an email belonging to any other role is rejected without modifying that account. The role is fixed by the `seed:responder` command, and no public registration or RBAC behavior is changed.

Incident and related records are written with their activity events in one transaction. Resolution and verification history is append-only; each resolution has one independent QA verification, and a failed verification returns the incident to investigation. A new resolution can be submitted only after the incident is mitigated again. Closing requires a passing verification for the active resolution. Reopening clears active references but preserves all history. Transaction commits request majority write concern. Activity and verification indexes are created during startup; sparse activity `eventId` indexing allows existing records without event IDs to remain readable.

## Retry and consistency limitations

Incident mutation endpoints accept an optional `Idempotency-Key` header, up to 200 characters. Reuse the same key for retries of the same authenticated operation; a retry returns the associated resource, while reusing the key with a different payload returns HTTP 409. If that resource has since changed, the response reflects its current stored state. Without the header, separate HTTP requests are treated as separate operations. MongoDB transaction callback retries reuse the same event ID and cannot commit duplicate activity records.

The application does not support a non-transactional fallback or an asynchronous outbox. If MongoDB transactions are unavailable, mutations fail rather than risk partially written history. Tests inject activity-write failures using transactional test doubles; they do not replace validation against a live replica-set MongoDB deployment.

## Resolution and verification lifecycle

- `POST /api/incidents/:incidentId/resolutions` records a resolution and moves a mitigated incident to `Resolved`. Only admins and assigned responders may submit one.
- `GET /api/incidents/:incidentId/resolutions` returns the append-only resolution and verification history.
- `POST /api/incidents/:incidentId/resolutions/:resolutionId/verifications` records one QA result for that resolution. Only testers and admins may verify, and the resolver cannot verify their own resolution.
- A failed verification returns the incident to `Investigating`. It must reach `Mitigated` again before another resolution can be submitted. A passing verification is required before the existing status endpoint can close the incident.
- Explicit reopening clears the active resolution and verification references while retaining every historical record. The incident must complete a fresh investigation, resolution, and verification cycle before it can close again.

The generic status endpoint cannot submit a resolution, skip investigation or mitigation, or close an incident without a passing verification for its active resolution. Resolution, verification, status, reopening, and activity writes use MongoDB transactions.
