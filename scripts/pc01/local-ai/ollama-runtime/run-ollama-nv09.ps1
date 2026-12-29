$ErrorActionPreference = 'Stop'
$env:OLLAMA_NO_CLOUD = 'true'
$env:OLLAMA_MODELS = 'D:\TigerIQ\OllamaModels'
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:OLLAMA_VULKAN = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:GGML_VK_VISIBLE_DEVICES = '0'
$icd = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\*' -ErrorAction SilentlyContinue | Where-Object DriverDesc -match 'Radeon RX 5500 XT' | Select-Object -First 1).VulkanDriverName
if ($icd -and (Test-Path -LiteralPath $icd)) { $env:VK_DRIVER_FILES = $icd; $env:VK_ICD_FILENAMES = $icd }
$env:VK_LOADER_LAYERS_DISABLE = '~implicit~'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_CONTEXT_LENGTH = '4096'
$env:OLLAMA_KV_CACHE_TYPE = 'q8_0'
$lib = 'D:\TigerIQ\Runtime\ollama-runtime\repair-0.40.26\portable\lib\ollama'
$env:PATH = "$lib;$lib\vulkan;$env:PATH"
$env:OLLAMA_KEEP_ALIVE = '30m'
$env:OLLAMA_MAX_LOADED_MODELS = '1'
$exe = 'D:\TigerIQ\Runtime\ollama-runtime\repair-0.40.26\portable\ollama.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'OLLAMA_EXE_MISSING' }
try {
  $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:11435/api/version' -TimeoutSec 2
  if ($r.StatusCode -eq 200) { exit 0 }
} catch {}
& $exe serve
exit $LASTEXITCODE


