$ErrorActionPreference = 'Stop'
$env:OLLAMA_NO_CLOUD = 'true'
$env:OLLAMA_MODELS = 'D:\TigerIQ\OllamaModels'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_LLM_LIBRARY = 'cpu'
$env:OLLAMA_VULKAN = '0'
$env:GGML_VK_VISIBLE_DEVICES = '-1'
$env:OLLAMA_KEEP_ALIVE = '10m'
$env:OLLAMA_MAX_LOADED_MODELS = '1'
$exe = 'D:\TigerIQ\Runtime\ollama-runtime\repair-0.40.26\portable\ollama.exe'
& $exe serve
exit $LASTEXITCODE


