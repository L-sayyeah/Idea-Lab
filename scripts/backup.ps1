#requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Destination)

. "$PSScriptRoot\snapshot.ps1"
$target = Resolve-LabBackupPath $Destination
$final = Join-Path $target "idealab-$labId"
$stage = "$final.partial"
$dump = Join-Path $stage 'database.dump'
$manifest = Join-Path $stage 'manifest.txt'
if (!(Test-Path -LiteralPath $labData -PathType Container)) { throw "Missing data directory: $labData" }

Push-Location -LiteralPath $labRoot
try {
    $lock = Enter-LabLock
    try {
        $services = Get-LabContainers
        $db = $services.Db
        if ([IO.Directory]::Exists($stage) -or [IO.Directory]::Exists($final)) { throw 'Backup already exists.' }
        [void][IO.Directory]::CreateDirectory($stage)
        $resume = $services.Running -contains 'app'
        try {
            # The read-only site may stay online while the only writer is stopped.
            if ($resume) { Invoke-LabDocker compose stop app }
            try {
                # Avoid PowerShell 5 converting binary database output into text.
                Invoke-LabDocker exec $db pg_dump -U idealab -d idealab -Fc -f $labDump
                Invoke-LabDocker exec $db pg_restore --list $labDump | Out-Null
                Invoke-LabDocker cp "${db}:$labDump" $dump
                Assert-LabDumpCopy $db $dump
            } finally {
                Invoke-LabDocker exec $db rm -f $labDump
            }
            $index = Get-LabManifest $labData $dump
            Copy-Item -LiteralPath $labData -Destination (Join-Path $stage 'data') -Recurse -Force
        } finally {
            if ($resume) { Invoke-LabDocker compose start app }
        }
        [IO.File]::WriteAllText($manifest, $index, $utf8)
        [IO.File]::WriteAllText((Join-Path $stage 'COMPLETE'), (Get-LabHash $manifest), $utf8)
        Assert-LabSnapshot $stage
        [IO.Directory]::Move($stage, $final)
        Write-Host "Backup verified: $final"
    } finally { $lock.Dispose() }
} finally { Pop-Location }
