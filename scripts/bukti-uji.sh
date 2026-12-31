#!/usr/bin/env bash
# scripts/bukti-uji.sh — alat BUKTI UJI lokal untuk PR R2 Tahap 6 (BUKAN bagian CI; tidak dipakai verify-all).
#
#   sudo bash scripts/bukti-uji.sh tiga-jam <berkas-tes...>
#
# Menjalankan berkas tes Vitest yang diberikan pada TIGA jam berbeda (dini hari 03.10, siang 12.30, malam 22.45 WIB),
# dengan jam APLIKASI (Node/Vitest) DAN jam DATABASE (PostgreSQL) digeser serempak memakai libfaketime. Jam nyata yang
# dipakai = jam label + 7 menit (03.17, 12.37, 22.52 WIB) supaya tidak jatuh di "tepi jam" `recentLocalInstant`
# (tests/helpers/tahap6-followup.ts). Sebelum tes dijalankan, jam DB dan jam aplikasi dibaca dan dibandingkan dengan
# target; bila selisih > 90 detik, bukti DIBATALKAN (bukan dicatat lulus). Klaster PostgreSQL SELALU dikembalikan ke
# jam normal (trap), juga bila gagal atau diinterupsi.
#
# Syarat: Linux Debian/Ubuntu, root, paket `faketime` (apt-get install -y faketime), klaster PostgreSQL Debian yang
# online, dan TIDAK ada vitest/playwright/next lain yang berjalan (klaster dipakai bersama; database uji dibuat ulang
# tiap run). Hasil: ringkasan terukur ke KELUARAN (bawaan docs/reports/bukti/tahap-6-r2/uji-tiga-jam.md) dan
# log/JSON per jam ke .test-results/jam-<id>.{log,json} (di-ignore git). Tidak memakai `npm run test:report`: pelapor
# menilai hasil pada jam digeser sebagai USANG. Semua hasil berstatus TERBUKTI SIMULASI (Meta tiruan), bukan nyata.
#
# Variabel opsional: TANGGAL (YYYY-MM-DD, bawaan hari ini WIB), KELUARAN, FAKETIME_LIB, JEDA_MENIT (bawaan 7).
set -euo pipefail
cd "$(dirname "$0")/.."

sub="${1:-}"
[ "$sub" = "tiga-jam" ] || { echo "Pemakaian: sudo bash scripts/bukti-uji.sh tiga-jam <berkas-tes...>"; exit 2; }
shift
[ "$#" -gt 0 ] || { echo "Beri daftar berkas tes (path)."; exit 2; }

FT_LIB="${FAKETIME_LIB:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}"
TANGGAL="${TANGGAL:-$(TZ=Asia/Jakarta date +%F)}"
JEDA="${JEDA_MENIT:-7}"
KELUARAN="${KELUARAN:-docs/reports/bukti/tahap-6-r2/uji-tiga-jam.md}"
# id|label|jam|menit — dini hari, siang, malam (WIB)
JAM=("dini-hari|dini hari 03.10 WIB|3|10" "siang|siang 12.30 WIB|12|30" "malam|malam 22.45 WIB|22|45")

[ -f "$FT_LIB" ] || { echo "libfaketime tidak ada ($FT_LIB). Pasang: apt-get install -y faketime"; exit 2; }
[ "$(id -u)" = 0 ] || { echo "Butuh root (menyalakan ulang PostgreSQL sebagai pengguna postgres)."; exit 2; }
if pgrep -f 'node.*(vitest|playwright|next)' >/dev/null; then
  echo "Ada vitest/playwright/next lain yang berjalan; hentikan dulu (klaster PostgreSQL dipakai bersama)."; exit 2
fi
KLASTER="$(pg_lsclusters --no-header 2>/dev/null | awk '$4=="online"{print $1, $2, $6; exit}' || true)"
[ -n "$KLASTER" ] || { echo "Tidak ada klaster PostgreSQL yang online."; exit 2; }
read -r PGVER PGNAME PGDATA <<<"$KLASTER"
PGBIN="/usr/lib/postgresql/$PGVER/bin"
PGCONF="/etc/postgresql/$PGVER/$PGNAME/postgresql.conf"
PGFAKELOG="$(mktemp /tmp/pg-faketime.XXXXXX.log)"; chmod 666 "$PGFAKELOG"

restore() { # SELALU kembalikan klaster ke jam NORMAL
  runuser -u postgres -- "$PGBIN/pg_ctl" -D "$PGDATA" stop -m fast >/dev/null 2>&1 || true
  pg_ctlcluster "$PGVER" "$PGNAME" start
  echo "[pulih] klaster $PGVER/$PGNAME dinyalakan ulang dengan jam normal"
}
trap restore EXIT

mkdir -p .test-results "$(dirname "$KELUARAN")"
FAIL=0
ROWS=()
for entri in "${JAM[@]}"; do
  IFS='|' read -r ID LABEL H M <<<"$entri"
  RC=0
  # dua langkah (bukan `date -d "… +7 minutes"`: "+7" terbaca sebagai zona waktu +07:00, bukan selisih)
  TARGET=$(( $(TZ=Asia/Jakarta date -d "$TANGGAL $H:$M:00" +%s) + JEDA * 60 ))
  OFF=$(( TARGET - $(date +%s) ))
  FT_VAL=$(printf '%+ds' "$OFF") # offset tetap (mis. +4800s / -18000s); jam terus berjalan
  pg_ctlcluster "$PGVER" "$PGNAME" stop >/dev/null 2>&1 || true
  runuser -u postgres -- "$PGBIN/pg_ctl" -D "$PGDATA" stop -m fast >/dev/null 2>&1 || true
  runuser -u postgres -- env LD_PRELOAD="$FT_LIB" FAKETIME="$FT_VAL" FAKETIME_NO_CACHE=1 \
    "$PGBIN/pg_ctl" -D "$PGDATA" -o "-c config_file=$PGCONF" -l "$PGFAKELOG" -w start >/dev/null
  DB0=$(runuser -u postgres -- psql -Atq -c "select floor(extract(epoch from clock_timestamp()))::bigint")
  APP0=$(LD_PRELOAD="$FT_LIB" FAKETIME="$FT_VAL" FAKETIME_NO_CACHE=1 node -p 'Math.floor(Date.now()/1000)')
  for v in "$DB0" "$APP0"; do
    d=$(( v > TARGET ? v - TARGET : TARGET - v ))
    [ "$d" -le 90 ] || { echo "jam tidak sesuai target ($ID): db=$DB0 app=$APP0 target=$TARGET — bukti DIBATALKAN"; exit 3; }
  done
  echo "[$ID] jam DB $(TZ=Asia/Jakarta date -d "@$DB0" '+%H.%M') WIB; jam aplikasi $(TZ=Asia/Jakarta date -d "@$APP0" '+%H.%M') WIB"
  rm -f ".test-results/jam-$ID.json"
  LD_PRELOAD="$FT_LIB" FAKETIME="$FT_VAL" FAKETIME_NO_CACHE=1 \
    npx vitest run --reporter=json --outputFile=".test-results/jam-$ID.json" "$@" >".test-results/jam-$ID.log" 2>&1 || RC=$?
  DB1=$(runuser -u postgres -- psql -Atq -c "select floor(extract(epoch from clock_timestamp()))::bigint")
  RINGKAS=$(node -e 'const r=require("./.test-results/jam-"+process.argv[1]+".json"); console.log([r.numTotalTests,r.numPassedTests,r.numFailedTests,r.numFailedTestSuites].join(" / "))' "$ID" 2>/dev/null || echo "tidak terbaca")
  echo "[$ID] tes total/lulus/gagal/suite gagal: $RINGKAS; exit $RC"
  ROWS+=("| $LABEL | $(TZ=Asia/Jakarta date -d "@$DB0" '+%H.%M') | $(TZ=Asia/Jakarta date -d "@$APP0" '+%H.%M') | $(TZ=Asia/Jakarta date -d "@$DB1" '+%H.%M') | $RINGKAS | exit $RC |")
  [ "$RC" -eq 0 ] || FAIL=1
done

{
  echo "# Uji tiga jam (simulasi): jam aplikasi DAN database digeser (libfaketime)"
  echo
  echo "Terbukti simulasi (Meta tiruan); BUKAN bukti nyata. Dihasilkan oleh \`scripts/bukti-uji.sh tiga-jam\` pada commit \`$(git rev-parse --short HEAD)\` ($(git status --porcelain | grep -vc "$KELUARAN" || true) berkas belum dikomit saat dijalankan, tidak termasuk berkas ini). Tanggal acuan: $TANGGAL (WIB); jam nyata yang dipakai = jam label + $JEDA menit."
  echo "Perangkat: $(dpkg-query -W -f='faketime ${Version}' faketime 2>/dev/null || echo 'faketime (versi tidak terbaca)'); $("$PGBIN/postgres" --version); node $(node -v)."
  echo
  echo "| Jam (label) | Jam DB sebelum (WIB) | Jam aplikasi sebelum (WIB) | Jam DB sesudah (WIB) | Tes total / lulus / gagal / suite gagal | Hasil |"
  echo "|---|---|---|---|---|---|"
  printf '%s\n' "${ROWS[@]}"
  echo
  echo "Berkas tes: $*"
} >"$KELUARAN"
echo "Ringkasan: $KELUARAN"
exit "$FAIL"
