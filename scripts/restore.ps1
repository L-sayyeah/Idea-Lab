#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Backup,
    [switch]$Apply
)

. "$PSScriptRoot\snapshot.ps1"
$source = Resolve-LabBackupPath $Backup
if ($source.TrimEnd('\').EndsWith('.partial', 'OrdinalIgnoreCase')) { throw 'Incomplete backup folder.' }
Assert-LabSnapshot $source
Write-Host "Backup files verified: $source"
if (!$Apply) { Write-Host 'Verification only. No data changed.'; return }

$stage = Join-Path $labBackups "restore-$labId"
$previousFiles = Join-Path $stage 'previous-data'
$nextFiles = Join-Path $stage 'next-data'
$dump = Join-Path $source 'database.dump'
$previousDb = "idealab_old_$labId"
$nextDb = "idealab_new_$labId"

Push-Location -LiteralPath $labRoot
try {
    $lock = Enter-LabLock
    try {
        $services = Get-LabContainers
        $db = $services.Db
        $running = $services.Running
        if ([IO.Directory]::Exists($stage)) { throw 'Recovery directory already exists.' }
        [void][IO.Directory]::CreateDirectory($stage)
        Write-Host "Preparing $nextDb and $nextFiles"
        Copy-Item -LiteralPath (Join-Path $source 'data') -Destination $nextFiles -Recurse -Force
        $expected = [IO.File]::ReadAllText((Join-Path $source 'manifest.txt'))
        if (![string]::Equals((Get-LabManifest $nextFiles $dump), $expected, [StringComparison]::Ordinal)) {
            throw 'Staged files do not match this backup.'
        }
        try {
            Invoke-LabDocker cp $dump "${db}:$labDump"
            Assert-LabDumpCopy $db $dump
            Invoke-LabDocker exec $db createdb -U idealab -T template0 $nextDb
            Invoke-LabDocker exec $db pg_restore -U idealab --no-owner --no-privileges --exit-on-error --single-transaction -d $nextDb $labDump
        } finally {
            Invoke-LabDocker exec $db rm -f $labDump
        }

        # All validation and the complete import finish before touching live files.
        Write-Host "Preserving the current database as $previousDb and files in $previousFiles"
        $safeToResume = $true
        try {
            if ($running.Count) { Invoke-LabDocker compose stop @running }
            $safeToResume = $false
            $movedOld = $false
            $movedNew = $false
            $attemptedSql = $false
            try {
                if ([IO.Directory]::Exists($labData)) {
                    [IO.Directory]::Move($labData, $previousFiles)
                    $movedOld = $true
                }
                [IO.Directory]::Move($nextFiles, $labData)
                $movedNew = $true
                # Both renames commit together. Existing connections block, never get killed.
                $sql = "BEGIN; ALTER DATABASE idealab RENAME TO $previousDb; ALTER DATABASE $nextDb RENAME TO idealab; COMMIT;"
                $attemptedSql = $true
                Invoke-LabDocker exec $db psql -X -U idealab -d postgres -v ON_ERROR_STOP=1 -c $sql
                $safeToResume = $true
            } catch {
                if ($attemptedSql) {
                    $check = "SELECT count(*) FROM pg_database WHERE datname IN ('idealab','$nextDb')"
                    $original = Invoke-LabDocker exec $db psql -X -U idealab -d postgres -At -c $check
                    if ($original -ne '2') { throw 'Database switch status uncertain. Check database and files before restarting.' }
                }
                if ($movedNew) { [IO.Directory]::Move($labData, $nextFiles) }
                if ($movedOld) { [IO.Directory]::Move($previousFiles, $labData) }
                $safeToResume = $true
                throw
            }
        } finally {
            if (!$safeToResume) { Write-Warning "Services left stopped. Inspect $stage and $previousDb before restarting." }
            elseif ($running.Count) { Invoke-LabDocker compose start @running }
        }
        Write-Host 'Restore complete. Check sign-in, attachments and the public gallery.'
    } finally { $lock.Dispose() }
} finally { Pop-Location }
