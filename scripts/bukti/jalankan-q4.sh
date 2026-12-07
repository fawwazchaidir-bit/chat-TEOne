#!/usr/bin/env bash
# Menjalankan scripts/bukti/q4.sql dan menyimpan keluaran MENTAH + hash berkas (D1.3, G3I-02).
# Pakai:  bash scripts/bukti/jalankan-q4.sh <label>        label mis. sebelum | sesudah | sesudah-A3
# Bawaan: staging di VPS (docker exec ke deploy-db-1). Ganti dengan  Q4_PSQL="psql -h … -U … -d …" bash …
set -euo pipefail
label="${1:?pakai: bash scripts/bukti/jalankan-q4.sh <label>}"
[[ "$label" =~ ^[A-Za-z0-9._-]{1,40}$ ]] || { echo "label hanya huruf/angka/._- (maks 40)" >&2; exit 2; }
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${Q4_OUT_DIR:-.}/q4-${label}-$(date -u +%Y%m%dT%H%M%SZ).txt"
psql_cmd="${Q4_PSQL:-sudo docker exec -i deploy-db-1 psql -U postgres -d teone_staging}"

# shellcheck disable=SC2086
$psql_cmd < "$dir/q4.sql" > "$out"

# Hash di baris terakhir harus cocok dengan hitungan ulang dari baris-baris sebelumnya.
dicetak="$(tail -n 1 "$out" | sed -n 's/^sha256_keluaran|//p')"
hitung="$(head -n -1 "$out" | sha256sum | cut -d' ' -f1)"
if [[ -z "$dicetak" || "$dicetak" != "$hitung" ]]; then
  echo "GAGAL: hash di baris terakhir tidak cocok (dicetak='$dicetak' hitung='$hitung'). Jangan pakai berkas ini." >&2
  exit 1
fi
echo "berkas        : $out"
echo "baris         : $(wc -l < "$out")"
echo "hash internal : $dicetak  (cocok dengan hitungan ulang)"
echo "hash berkas   : $(sha256sum "$out" | cut -d' ' -f1)"
echo "Lampirkan berkas MENTAH ini (jangan diketik ulang) dan kedua hash di bukti uji."
