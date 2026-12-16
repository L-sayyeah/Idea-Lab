#requires -Version 5.1
# Shared by backup.ps1 and restore.ps1. Keep this file ASCII for Windows PowerShell.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$labRoot = Split-Path -Parent $PSScriptRoot
$labData = Join-Path $labRoot 'data'
$labBackups = Join-Path $labRoot 'backups'
$labId = [DateTime]::UtcNow.ToString('yyyyMMdd_HHmmss') + '_' + [Guid]::NewGuid().ToString('N').Substring(0,10)
$labDump = "/tmp/idealab_$labId.dump"
$utf8 = [Text.UTF8Encoding]::new($false)

function Assert-LabPath([string]$Path) {
    # Reject junctions and symlinks, including those in parent directories.
    $part = $Path
    while ($part) {
        if (Test-Path -LiteralPath $part) {
            if ([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) {
                throw "Links and junctions are not supported: $part"
            }
        }
        $part = [IO.Path]::GetDirectoryName($part)
    }
}

function Resolve-LabBackupPath([string]$Path) {
    $full = [IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path))
    Assert-LabPath $full
    $test = $full.TrimEnd('\') + '\'
    if ($test.StartsWith("$labRoot\", 'OrdinalIgnoreCase') -and
        !$test.StartsWith("$labBackups\", 'OrdinalIgnoreCase')) {
        throw 'Use a destination outside this project or inside its backups directory.'
    }
    return $full
}

function Enter-LabLock {
    Assert-LabPath $labData
    Assert-LabPath $labBackups
    [void][IO.Directory]::CreateDirectory($labBackups)
    return [IO.File]::Open((Join-Path $labBackups 'snapshot.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
}

function Invoke-LabDocker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed ($LASTEXITCODE): $args" }
}

function Get-LabContainers {
    # A Compose project name alone can match a different checkout on the same host.
    $db = @(Invoke-LabDocker compose ps -q db)
    if ($db.Count -ne 1) { throw 'Start one db service with docker compose up -d db.' }
    $running = @()
    foreach ($service in 'db','app','site') {
        $ids = @(Invoke-LabDocker compose ps -a -q $service)
        if ($ids.Count -gt 1) { throw "Expected a single $service service." }
        if (!$ids.Count) { continue }
        $id = $ids[0]
        $labels = (Invoke-LabDocker inspect --format '{{json .Config.Labels}}' $id) | ConvertFrom-Json
        $working = $labels.'com.docker.compose.project.working_dir'
        if (!$working -or [IO.Path]::GetFullPath($working).TrimEnd('\') -ne $labRoot) {
            throw "Refusing a container from another project: $working"
        }
        $state = Invoke-LabDocker inspect --format '{{.State.Status}}' $id
        if ($state -notin 'running','exited','created') { throw "Unexpected $service state: $state" }
        if ($state -eq 'running' -and $service -ne 'db') { $running += $service }
    }
    return @{ Db = $db[0]; Running = $running }
}

function Get-LabHash([string]$File) {
    return (Get-FileHash -LiteralPath $File -Algorithm SHA256 -ErrorAction Stop).Hash
}

function Assert-LabDumpCopy([string]$Db, [string]$File) {
    $remote = (Invoke-LabDocker exec $Db sha256sum $labDump) -split '\s+'
    if ($remote[0] -ne (Get-LabHash $File)) { throw 'Database transfer checksum failed.' }
}

function Get-LabManifest([string]$Data, [string]$Dump) {
    # Rebuild from disk. Paths in a supplied manifest are never used to open files.
    Assert-LabPath $Data
    Assert-LabPath $Dump
    $stream = [IO.File]::OpenRead($Dump)
    try {
        $magic = [byte[]]::new(5)
        if ($stream.Read($magic, 0, 5) -ne 5 -or [Text.Encoding]::ASCII.GetString($magic) -ne 'PGDMP') {
            throw 'Invalid PostgreSQL archive.'
        }
    } finally { $stream.Dispose() }
    $entries = [Collections.Generic.List[string]]::new()
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Data)
    while ($pending.Count) {
        foreach ($item in [IO.Directory]::EnumerateFileSystemEntries($pending.Pop())) {
            $attr = [IO.File]::GetAttributes($item)
            if ($attr -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $item" }
            $relative = $item.Substring($Data.Length).Replace('\','/')
            if ($attr -band [IO.FileAttributes]::Directory) {
                $pending.Push($item)
                $entries.Add("DIR  data$relative/")
            } else {
                $entries.Add("$(Get-LabHash $item)  data$relative")
            }
        }
    }
    $entries.Sort([StringComparer]::Ordinal)
    return "IDEA LAB v1`n$(Get-LabHash $Dump)  database.dump`n" + ($entries -join "`n")
}

function Assert-LabSnapshot([string]$Folder) {
    $manifest = Join-Path $Folder 'manifest.txt'
    $marker = Join-Path $Folder 'COMPLETE'
    Assert-LabPath $manifest
    Assert-LabPath $marker
    if (!(Test-Path -LiteralPath $marker -PathType Leaf) -or
        [IO.File]::ReadAllText($marker) -cne (Get-LabHash $manifest)) {
        throw 'Incomplete or damaged backup.'
    }
    $actual = Get-LabManifest (Join-Path $Folder 'data') (Join-Path $Folder 'database.dump')
    if (![string]::Equals($actual, [IO.File]::ReadAllText($manifest), [StringComparison]::Ordinal)) {
        throw 'The files do not match the backup manifest.'
    }
}
