param([ValidateSet('water','rollback')] [string]$Version = 'water')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$target=Join-Path $root '.astra-shader-lab\water'
$from=Join-Path $PSScriptRoot $Version
$previous=Join-Path $PSScriptRoot $(if($Version -eq 'water'){'rollback'}else{'water'})
$files=@('river-wave-motion.mts','shaders\river-water.frag.c','shaders\river-water.generated.mts')
foreach($file in $files){
 $current=(Get-FileHash -LiteralPath (Join-Path $target $file)).Hash
 if($current -ne (Get-FileHash -LiteralPath (Join-Path $previous $file)).Hash -and $current -ne (Get-FileHash -LiteralPath (Join-Path $from $file)).Hash){throw "Local changes in $file"}
}
foreach($file in $files){Copy-Item -LiteralPath (Join-Path $from $file) -Destination (Join-Path $target $file)}
foreach($file in $files){
 if((Get-FileHash -LiteralPath (Join-Path $target $file)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $from $file)).Hash){throw "Mismatch in $file"}
}
Write-Output "Verified $Version"
