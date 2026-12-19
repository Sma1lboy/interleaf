#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export LC_ALL=C
mkdir -p .local
if [ ! -e .local/whisper ]; then
 git clone --quiet --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp.git .local/whisper
fi
test "$(git -C .local/whisper rev-parse HEAD)" = 96ec4d9823e9d0211944172da35f9f29134af990
cmake -S .local/whisper -B .local/whisper/build -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=ON -DGGML_METAL_EMBED_LIBRARY=ON
cmake --build .local/whisper/build --target whisper-server --config Release -j 4
model=ggml-large-v3-turbo-q5_0.bin
if [ ! -f ".local/$model" ]; then
 curl -fL --retry 2 "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$model" -o ".local/$model.part"
 echo "e050f7970618a659205450ad97eb95a18d69c9ee  .local/$model.part" | shasum -c -
 mv ".local/$model.part" ".local/$model"
fi
echo "e050f7970618a659205450ad97eb95a18d69c9ee  .local/$model" | shasum -c -
