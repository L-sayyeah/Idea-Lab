#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$name = 'idea-kb-check-' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$composeArgs = @('compose','-p',$name,'-f',(Join-Path $PSScriptRoot 'knowledge-test.yaml'))
$previous = $env:KB_TEST_SECRET
try {
    $env:KB_TEST_SECRET = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    & docker @composeArgs up -d --build --wait --wait-timeout 150 app
    if ($LASTEXITCODE -ne 0) { throw 'Test services did not start.' }
    & docker @composeArgs exec -T app node scripts/check-knowledge.ts
    if ($LASTEXITCODE -ne 0) { throw 'Knowledge tests failed.' }
} finally {
    try {
        & docker @composeArgs down --rmi local
        if ($LASTEXITCODE -ne 0) { Write-Warning "Check temporary test services in $name." }
    } finally { $env:KB_TEST_SECRET = $previous }
}
