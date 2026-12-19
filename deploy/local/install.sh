#!/usr/bin/env bash
# Instalasi Local Server Karaoke KiosK satu perintah untuk site.
# Kontrak lengkap: docs/karaoke-saas/SITE_INSTALL.md
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"
ENV_FILE="$SCRIPT_DIR/.env"

ENV_SITE_HOST="${SITE_HOST:-}"
ENV_SITE_PORT="${SITE_PORT:-}"
ENV_SITE_SCHEME="${SITE_SCHEME:-}"
ENV_SITE_BIND_IP="${SITE_BIND_IP:-}"
ENV_SITE_LAN_CIDR="${SITE_LAN_CIDR:-}"
ENV_CLOUD_API_URL="${CLOUD_API_URL:-}"
ENV_SITE_CODE="${SITE_CODE:-}"
ENV_SITE_API_TOKEN="${SITE_API_TOKEN:-}"
ENV_LICENSE_PUBLIC_KEY="${LICENSE_PUBLIC_KEY:-}"
ENV_OWNER_NAME="${OWNER_NAME:-}"
ENV_OWNER_EMAIL="${OWNER_EMAIL:-}"
ENV_OWNER_PASSWORD="${OWNER_PASSWORD:-}"

FLAG_SITE_HOST=""
FLAG_SITE_PORT=""
FLAG_SITE_SCHEME=""
FLAG_BIND_IP=""
FLAG_LAN_CIDR=""
FLAG_CLOUD_API_URL=""
FLAG_SITE_CODE=""
FLAG_SITE_TOKEN=""
FLAG_LICENSE_PUBLIC_KEY=""
FLAG_OWNER_NAME=""
FLAG_OWNER_EMAIL=""
FLAG_OWNER_PASSWORD=""
NON_INTERACTIVE=0
SKIP_CLOUD_CHECK=0
NO_FIREWALL=0

usage() {
  cat <<'EOF'
Instalasi Local Server Karaoke KiosK (Docker Compose) untuk satu site.

Pemakaian:
  ./deploy/local/install.sh [opsi]

Opsi:
  --site-host <host>            IP LAN / domain host site (boleh disertai :port/skema)
  --site-port <port>            Port web site (default 8080)
  --site-scheme <http|https>    Skema URL publik (default http)
  --bind-ip <ipv4>              IP LAN host untuk bind port (default: deteksi otomatis)
  --lan-cidr <ipv4/cidr>        CIDR subnet LAN yang boleh akses (default: deteksi otomatis)
  --cloud-api-url <url>         Base URL Cloud (akhiran /api/cloud dipangkas)
  --site-code <kode>            Kode site dari Superadmin
  --site-token <token>          Token site dari Superadmin
  --license-public-key <key>    Kunci publik lisensi (isi atau path berkas)
  --owner-name <nama>           Nama owner pertama
  --owner-email <email>         Email owner
  --owner-password <password>   Password owner (minimal 8 karakter)
  --non-interactive             Jangan bertanya; gagal bila nilai wajib kosong
  --skip-cloud-check            Lewati license:refresh setelah instalasi
  --no-firewall                 Lewati pengaturan firewall (ufw/firewalld/DOCKER-USER)
  -h, --help                    Tampilkan bantuan ini

Nilai juga dapat diberikan lewat variabel lingkungan atau file deploy/local/.env.
Variabel: SITE_HOST, SITE_PORT, SITE_SCHEME, SITE_BIND_IP, SITE_LAN_CIDR,
CLOUD_API_URL, SITE_CODE, SITE_API_TOKEN, LICENSE_PUBLIC_KEY, OWNER_NAME,
OWNER_EMAIL, OWNER_PASSWORD.

SITE_BIND_IP & SITE_LAN_CIDR selalu dideteksi ulang dari interface default host
kecuali di-override lewat flag atau variabel lingkungan; hasilnya ditulis ke
deploy/local/.env. Jalankan ulang install.sh bila IP LAN host berubah.
EOF
}

die() {
  echo "ERROR: $*" >&2
  exit 1
}

msg() {
  echo "==> $*"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --site-host)
      [[ $# -ge 2 ]] || die "Opsi --site-host membutuhkan nilai."
      FLAG_SITE_HOST="$2"
      shift 2
      ;;
    --site-host=*) FLAG_SITE_HOST="${1#*=}"; shift ;;
    --site-port)
      [[ $# -ge 2 ]] || die "Opsi --site-port membutuhkan nilai."
      FLAG_SITE_PORT="$2"
      shift 2
      ;;
    --site-port=*) FLAG_SITE_PORT="${1#*=}"; shift ;;
    --site-scheme)
      [[ $# -ge 2 ]] || die "Opsi --site-scheme membutuhkan nilai."
      FLAG_SITE_SCHEME="$2"
      shift 2
      ;;
    --site-scheme=*) FLAG_SITE_SCHEME="${1#*=}"; shift ;;
    --bind-ip)
      [[ $# -ge 2 ]] || die "Opsi --bind-ip membutuhkan nilai."
      FLAG_BIND_IP="$2"
      shift 2
      ;;
    --bind-ip=*) FLAG_BIND_IP="${1#*=}"; shift ;;
    --lan-cidr)
      [[ $# -ge 2 ]] || die "Opsi --lan-cidr membutuhkan nilai."
      FLAG_LAN_CIDR="$2"
      shift 2
      ;;
    --lan-cidr=*) FLAG_LAN_CIDR="${1#*=}"; shift ;;
    --cloud-api-url)
      [[ $# -ge 2 ]] || die "Opsi --cloud-api-url membutuhkan nilai."
      FLAG_CLOUD_API_URL="$2"
      shift 2
      ;;
    --cloud-api-url=*) FLAG_CLOUD_API_URL="${1#*=}"; shift ;;
    --site-code)
      [[ $# -ge 2 ]] || die "Opsi --site-code membutuhkan nilai."
      FLAG_SITE_CODE="$2"
      shift 2
      ;;
    --site-code=*) FLAG_SITE_CODE="${1#*=}"; shift ;;
    --site-token)
      [[ $# -ge 2 ]] || die "Opsi --site-token membutuhkan nilai."
      FLAG_SITE_TOKEN="$2"
      shift 2
      ;;
    --site-token=*) FLAG_SITE_TOKEN="${1#*=}"; shift ;;
    --license-public-key)
      [[ $# -ge 2 ]] || die "Opsi --license-public-key membutuhkan nilai."
      FLAG_LICENSE_PUBLIC_KEY="$2"
      shift 2
      ;;
    --license-public-key=*) FLAG_LICENSE_PUBLIC_KEY="${1#*=}"; shift ;;
    --owner-name)
      [[ $# -ge 2 ]] || die "Opsi --owner-name membutuhkan nilai."
      FLAG_OWNER_NAME="$2"
      shift 2
      ;;
    --owner-name=*) FLAG_OWNER_NAME="${1#*=}"; shift ;;
    --owner-email)
      [[ $# -ge 2 ]] || die "Opsi --owner-email membutuhkan nilai."
      FLAG_OWNER_EMAIL="$2"
      shift 2
      ;;
    --owner-email=*) FLAG_OWNER_EMAIL="${1#*=}"; shift ;;
    --owner-password)
      [[ $# -ge 2 ]] || die "Opsi --owner-password membutuhkan nilai."
      FLAG_OWNER_PASSWORD="$2"
      shift 2
      ;;
    --owner-password=*) FLAG_OWNER_PASSWORD="${1#*=}"; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --skip-cloud-check) SKIP_CLOUD_CHECK=1; shift ;;
    --no-firewall) NO_FIREWALL=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Opsi tidak dikenal: $1 (gunakan --help)" ;;
  esac
done

trim() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

is_ipv4() {
  local ip="$1" octet
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  for octet in "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"; do
    [[ "$octet" =~ ^(0|[1-9][0-9]{0,2})$ ]] || return 1
    (( octet <= 255 )) || return 1
  done
}

normalize_cidr() {
  local cidr="$1" ip prefix a b c d value mask net
  [[ "$cidr" == */* ]] || return 1
  ip="${cidr%%/*}"
  prefix="${cidr#*/}"
  is_ipv4 "$ip" || return 1
  [[ "$prefix" =~ ^(0|[1-9][0-9]?)$ ]] || return 1
  (( prefix <= 32 )) || return 1
  IFS=. read -r a b c d <<< "$ip"
  value=$(( (a << 24) | (b << 16) | (c << 8) | d ))
  if (( prefix == 0 )); then
    mask=0
  else
    mask=$(( (0xFFFFFFFF << (32 - prefix)) & 0xFFFFFFFF ))
  fi
  net=$(( value & mask ))
  printf '%d.%d.%d.%d/%d' "$(( (net >> 24) & 255 ))" "$(( (net >> 16) & 255 ))" "$(( (net >> 8) & 255 ))" "$(( net & 255 ))" "$prefix"
}

DETECTED_LAN_IFACE=""
DETECTED_LAN_IP=""
DETECTED_LAN_CIDR=""

detect_lan_info() {
  DETECTED_LAN_IFACE=""
  DETECTED_LAN_IP=""
  DETECTED_LAN_CIDR=""
  command -v ip >/dev/null 2>&1 || return 1

  local route iface="" line ipaddr prefix cidr candidate
  route="$(ip -4 route show default 2>/dev/null | head -n1 || true)"
  if [[ "$route" =~ dev[[:space:]]+([^[:space:]]+) ]]; then
    iface="${BASH_REMATCH[1]}"
  fi

  if [[ -z "$iface" ]]; then
    while IFS= read -r line; do
      if [[ "$line" =~ ^[0-9]+:[[:space:]]+([^[:space:]]+)[[:space:]]+inet[[:space:]] ]]; then
        candidate="${BASH_REMATCH[1]}"
        case "$candidate" in
          lo|docker*|br-*|veth*|virbr*) continue ;;
        esac
        iface="$candidate"
        break
      fi
    done < <(ip -4 -o addr show 2>/dev/null || true)
  fi
  [[ -n "$iface" ]] || return 1

  line="$(ip -4 -o addr show dev "$iface" scope global 2>/dev/null | grep -F ' inet ' | head -n1 || true)"
  if [[ -z "$line" ]]; then
    line="$(ip -4 -o addr show dev "$iface" 2>/dev/null | grep -F ' inet ' | head -n1 || true)"
  fi
  if [[ "$line" =~ inet[[:space:]]+([0-9.]+)/([0-9]+) ]]; then
    ipaddr="${BASH_REMATCH[1]}"
    prefix="${BASH_REMATCH[2]}"
  else
    return 1
  fi
  cidr="$(normalize_cidr "${ipaddr}/${prefix}")" || return 1
  DETECTED_LAN_IFACE="$iface"
  DETECTED_LAN_IP="$ipaddr"
  DETECTED_LAN_CIDR="$cidr"
  return 0
}

# ---- Baca deploy/local/.env (tanpa mengeksekusi isi file) ----
declare -A DOTENV=()
if [[ -f "$ENV_FILE" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]] || continue
    key="${BASH_REMATCH[1]}"
    val="$(trim "${BASH_REMATCH[2]}")"
    if [[ "$val" =~ ^\"(.*)\"$ ]]; then
      val="${BASH_REMATCH[1]}"
    elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
      val="${BASH_REMATCH[1]}"
    fi
    DOTENV["$key"]="$val"
  done < "$ENV_FILE"
fi

resolve_value() {
  local key="$1" envval="$2" flagval="$3"
  if [[ -n "$flagval" ]]; then
    printf '%s' "$flagval"
  elif [[ -n "$envval" ]]; then
    printf '%s' "$envval"
  elif [[ -n "${DOTENV[$key]:-}" ]]; then
    printf '%s' "${DOTENV[$key]}"
  fi
}

if [[ "$NON_INTERACTIVE" == "1" || ! -t 0 ]]; then
  INTERACTIVE=0
else
  INTERACTIVE=1
fi

# ---- Prasyarat: Docker + Compose ----
check_prerequisites() {
  command -v docker >/dev/null 2>&1 || die "Docker tidak ditemukan. Pasang Docker Engine terlebih dahulu."
  docker compose version >/dev/null 2>&1 || die "Plugin 'docker compose' (v2.20+) tidak ditemukan."

  local ver major minor
  ver="$(docker compose version --short 2>/dev/null || true)"
  ver="${ver#v}"
  if [[ "$ver" =~ ^([0-9]+)\.([0-9]+) ]]; then
    major="${BASH_REMATCH[1]}"
    minor="${BASH_REMATCH[2]}"
    if (( major < 2 || (major == 2 && minor < 20) )); then
      die "Docker Compose versi $ver terlalu lama; butuh v2.20+."
    fi
  fi

  docker info >/dev/null 2>&1 || die "Docker daemon tidak dapat diakses. Pastikan Docker berjalan dan akun ini punya izin (mis. grup docker)."
}

# ---- Resolusi nilai wajib ----
SITE_HOST_RAW="$(trim "$(resolve_value SITE_HOST "$ENV_SITE_HOST" "$FLAG_SITE_HOST")")"
SITE_PORT_RAW="$(trim "$(resolve_value SITE_PORT "$ENV_SITE_PORT" "$FLAG_SITE_PORT")")"
SITE_SCHEME_RAW="$(trim "$(resolve_value SITE_SCHEME "$ENV_SITE_SCHEME" "$FLAG_SITE_SCHEME")")"
CLOUD_API_URL_RAW="$(trim "$(resolve_value CLOUD_API_URL "$ENV_CLOUD_API_URL" "$FLAG_CLOUD_API_URL")")"
SITE_CODE_RAW="$(trim "$(resolve_value SITE_CODE "$ENV_SITE_CODE" "$FLAG_SITE_CODE")")"
SITE_API_TOKEN_RAW="$(trim "$(resolve_value SITE_API_TOKEN "$ENV_SITE_API_TOKEN" "$FLAG_SITE_TOKEN")")"
LICENSE_PUBLIC_KEY_RAW="$(trim "$(resolve_value LICENSE_PUBLIC_KEY "$ENV_LICENSE_PUBLIC_KEY" "$FLAG_LICENSE_PUBLIC_KEY")")"
OWNER_NAME_RAW="$(trim "$(resolve_value OWNER_NAME "$ENV_OWNER_NAME" "$FLAG_OWNER_NAME")")"
OWNER_EMAIL_RAW="$(trim "$(resolve_value OWNER_EMAIL "$ENV_OWNER_EMAIL" "$FLAG_OWNER_EMAIL")")"
OWNER_PASSWORD_RAW="$(resolve_value OWNER_PASSWORD "$ENV_OWNER_PASSWORD" "$FLAG_OWNER_PASSWORD")"

check_prerequisites

if [[ "$INTERACTIVE" == "1" ]]; then
  if [[ -z "$SITE_HOST_RAW" ]]; then
    read -r -p "SITE_HOST (IP LAN atau domain host site): " SITE_HOST_RAW || true
    SITE_HOST_RAW="$(trim "$SITE_HOST_RAW")"
  fi
  if [[ -z "$CLOUD_API_URL_RAW" ]]; then
    read -r -p "CLOUD_API_URL (base URL Cloud, mis. https://cloud.example.id): " CLOUD_API_URL_RAW || true
    CLOUD_API_URL_RAW="$(trim "$CLOUD_API_URL_RAW")"
  fi
  if [[ -z "$SITE_CODE_RAW" ]]; then
    read -r -p "SITE_CODE (kode site dari Superadmin): " SITE_CODE_RAW || true
    SITE_CODE_RAW="$(trim "$SITE_CODE_RAW")"
  fi
  if [[ -z "$SITE_API_TOKEN_RAW" ]]; then
    read -r -p "SITE_API_TOKEN (token site dari Superadmin): " SITE_API_TOKEN_RAW || true
    SITE_API_TOKEN_RAW="$(trim "$SITE_API_TOKEN_RAW")"
  fi
  if [[ -z "$LICENSE_PUBLIC_KEY_RAW" ]]; then
    read -r -p "LICENSE_PUBLIC_KEY (kunci publik Ed25519 base64/hex, atau path berkas): " LICENSE_PUBLIC_KEY_RAW || true
    LICENSE_PUBLIC_KEY_RAW="$(trim "$LICENSE_PUBLIC_KEY_RAW")"
  fi
fi

missing=()
[[ -n "$SITE_HOST_RAW" ]] || missing+=("SITE_HOST")
[[ -n "$CLOUD_API_URL_RAW" ]] || missing+=("CLOUD_API_URL")
[[ -n "$SITE_CODE_RAW" ]] || missing+=("SITE_CODE")
[[ -n "$SITE_API_TOKEN_RAW" ]] || missing+=("SITE_API_TOKEN")
[[ -n "$LICENSE_PUBLIC_KEY_RAW" ]] || missing+=("LICENSE_PUBLIC_KEY")
if (( ${#missing[@]} > 0 )); then
  die "Nilai wajib belum diisi: ${missing[*]}. Isi di deploy/local/.env atau berikan lewat flag/variabel lingkungan."
fi

# ---- Normalisasi & validasi ----
if [[ "$SITE_HOST_RAW" =~ ^(https?)://(.*)$ ]]; then
  embedded_scheme="${BASH_REMATCH[1]}"
  SITE_HOST_RAW="${BASH_REMATCH[2]}"
  [[ -n "$SITE_SCHEME_RAW" ]] || SITE_SCHEME_RAW="$embedded_scheme"
fi
SITE_HOST_RAW="${SITE_HOST_RAW%%/*}"
if [[ "$SITE_HOST_RAW" =~ ^([^:]+):([0-9]+)$ ]]; then
  embedded_port="${BASH_REMATCH[2]}"
  SITE_HOST_RAW="${BASH_REMATCH[1]}"
  [[ -n "$SITE_PORT_RAW" ]] || SITE_PORT_RAW="$embedded_port"
fi
SITE_HOST="$SITE_HOST_RAW"
SITE_SCHEME="${SITE_SCHEME_RAW:-http}"
SITE_PORT="${SITE_PORT_RAW:-8080}"

[[ "$SITE_HOST" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] \
  || die "SITE_HOST tidak valid: '$SITE_HOST'. Gunakan IP LAN atau domain tanpa path/skema."
[[ "$SITE_SCHEME" == "http" || "$SITE_SCHEME" == "https" ]] \
  || die "SITE_SCHEME harus 'http' atau 'https'."
[[ "$SITE_PORT" =~ ^[0-9]+$ ]] || die "SITE_PORT harus angka 1-65535."
SITE_PORT_NUM=$((10#$SITE_PORT))
(( SITE_PORT_NUM >= 1 && SITE_PORT_NUM <= 65535 )) || die "SITE_PORT harus angka 1-65535."
SITE_PORT="$SITE_PORT_NUM"

# ---- Bind IP LAN & CIDR subnet ----
detect_lan_info || true

SITE_BIND_IP_INPUT="$(trim "${FLAG_BIND_IP:-${ENV_SITE_BIND_IP:-}}")"
SITE_LAN_CIDR_INPUT="$(trim "${FLAG_LAN_CIDR:-${ENV_SITE_LAN_CIDR:-}}")"

if [[ -n "$SITE_BIND_IP_INPUT" ]]; then
  SITE_BIND_IP="$SITE_BIND_IP_INPUT"
elif [[ -n "$DETECTED_LAN_IP" ]]; then
  SITE_BIND_IP="$DETECTED_LAN_IP"
else
  SITE_BIND_IP="${DOTENV[SITE_BIND_IP]:-}"
fi
if [[ -n "$SITE_LAN_CIDR_INPUT" ]]; then
  :
elif [[ -n "$DETECTED_LAN_CIDR" ]]; then
  SITE_LAN_CIDR_INPUT="$DETECTED_LAN_CIDR"
else
  SITE_LAN_CIDR_INPUT="${DOTENV[SITE_LAN_CIDR]:-}"
fi

if [[ -z "$SITE_BIND_IP" || -z "$SITE_LAN_CIDR_INPUT" ]]; then
  die "Tidak dapat mendeteksi IP LAN/subnet host. Berikan --bind-ip <ipv4> dan --lan-cidr <ipv4/cidr> (atau SITE_BIND_IP/SITE_LAN_CIDR), atau pastikan perintah 'ip' tersedia dan host punya interface LAN."
fi
is_ipv4 "$SITE_BIND_IP" \
  || die "SITE_BIND_IP tidak valid: '$SITE_BIND_IP'. Gunakan alamat IPv4, mis. 192.168.1.10."
[[ "$SITE_BIND_IP" != "0.0.0.0" ]] \
  || die "SITE_BIND_IP tidak boleh 0.0.0.0; gunakan IP LAN host atau 127.0.0.1."
SITE_LAN_CIDR="$(normalize_cidr "$SITE_LAN_CIDR_INPUT")" \
  || die "SITE_LAN_CIDR tidak valid: '$SITE_LAN_CIDR_INPUT'. Gunakan CIDR IPv4, mis. 192.168.1.0/24."

SITE_LAN_IFACE=""
if [[ "$SITE_BIND_IP" == 127.* ]]; then
  SITE_LAN_IFACE=""
elif [[ "$SITE_BIND_IP" == "$DETECTED_LAN_IP" && -n "$DETECTED_LAN_IFACE" ]]; then
  SITE_LAN_IFACE="$DETECTED_LAN_IFACE"
elif command -v ip >/dev/null 2>&1; then
  iface_line="$(ip -4 -o addr show 2>/dev/null | grep -F " inet ${SITE_BIND_IP}/" | head -n1 || true)"
  if [[ "$iface_line" =~ ^[0-9]+:[[:space:]]+([^[:space:]]+) ]]; then
    SITE_LAN_IFACE="${BASH_REMATCH[1]}"
  fi
fi

[[ "$SITE_CODE_RAW" =~ ^[a-z0-9][a-z0-9_-]*$ ]] \
  || die "SITE_CODE hanya boleh huruf kecil, angka, '-' dan '_' serta diawali huruf/angka."
(( ${#SITE_CODE_RAW} >= 3 && ${#SITE_CODE_RAW} <= 64 )) \
  || die "SITE_CODE harus 3-64 karakter."
SITE_CODE="$SITE_CODE_RAW"

[[ "$SITE_API_TOKEN_RAW" =~ ^[^[:space:]]+$ ]] \
  || die "SITE_API_TOKEN tidak valid (tidak boleh kosong/berisi spasi)."
SITE_API_TOKEN="$SITE_API_TOKEN_RAW"

CLOUD_API_URL="$CLOUD_API_URL_RAW"
while [[ "$CLOUD_API_URL" == */ ]]; do CLOUD_API_URL="${CLOUD_API_URL%/}"; done
CLOUD_API_URL="${CLOUD_API_URL%/api/cloud}"
while [[ "$CLOUD_API_URL" == */ ]]; do CLOUD_API_URL="${CLOUD_API_URL%/}"; done
[[ "$CLOUD_API_URL" =~ ^https?://[^[:space:]]+$ ]] \
  || die "CLOUD_API_URL tidak valid: '$CLOUD_API_URL_RAW'. Gunakan base URL http(s), mis. https://cloud.example.id."

if [[ -f "$LICENSE_PUBLIC_KEY_RAW" ]]; then
  LICENSE_PUBLIC_KEY="$(tr -d '[:space:]' < "$LICENSE_PUBLIC_KEY_RAW")"
else
  LICENSE_PUBLIC_KEY="$(trim "$LICENSE_PUBLIC_KEY_RAW")"
fi
if [[ ! "$LICENSE_PUBLIC_KEY" =~ ^[0-9a-fA-F]{64}$ ]]; then
  decoded_bytes=""
  if printf '%s' "$LICENSE_PUBLIC_KEY" | base64 -d >/dev/null 2>&1; then
    decoded_bytes="$(printf '%s' "$LICENSE_PUBLIC_KEY" | base64 -d | wc -c | tr -d '[:space:]')"
  fi
  [[ "$decoded_bytes" == "32" ]] \
    || die "LICENSE_PUBLIC_KEY harus kunci publik Ed25519 base64 32 byte atau hex 64 karakter (atau path berkas yang berisi kunci)."
fi

# ---- Secret & penulisan deploy/local/.env ----
rand_hex() {
  od -An -N "$1" -tx1 /dev/urandom | tr -d ' \n'
}

rand_alnum() {
  local n="$1"
  rand_hex "$(( n / 2 + 4 ))" | cut -c1-"$n"
}

LOCAL_APP_KEY="${DOTENV[LOCAL_APP_KEY]:-}"
if [[ -z "$LOCAL_APP_KEY" ]]; then
  LOCAL_APP_KEY="base64:$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
fi
DB_PASSWORD="${DOTENV[DB_PASSWORD]:-}"
[[ -n "$DB_PASSWORD" ]] || DB_PASSWORD="$(rand_alnum 32)"
DB_DATABASE="${DOTENV[DB_DATABASE]:-karaoke_local}"
DB_USERNAME="${DOTENV[DB_USERNAME]:-karaoke}"
REVERB_APP_ID="${DOTENV[REVERB_APP_ID]:-}"
[[ -n "$REVERB_APP_ID" ]] || REVERB_APP_ID="site-$(rand_hex 4)"
REVERB_APP_KEY="${DOTENV[REVERB_APP_KEY]:-}"
[[ -n "$REVERB_APP_KEY" ]] || REVERB_APP_KEY="$(rand_alnum 32)"
REVERB_APP_SECRET="${DOTENV[REVERB_APP_SECRET]:-}"
[[ -n "$REVERB_APP_SECRET" ]] || REVERB_APP_SECRET="$(rand_alnum 48)"
if [[ "$SITE_SCHEME" == "https" ]]; then
  SITE_WS_SCHEME="wss"
else
  SITE_WS_SCHEME="ws"
fi

MANAGED_KEYS=(
  SITE_HOST SITE_PORT SITE_SCHEME SITE_WS_SCHEME
  SITE_BIND_IP SITE_LAN_CIDR
  CLOUD_API_URL SITE_CODE SITE_API_TOKEN LICENSE_PUBLIC_KEY
  LOCAL_APP_KEY DB_DATABASE DB_USERNAME DB_PASSWORD
  REVERB_APP_ID REVERB_APP_KEY REVERB_APP_SECRET
)

write_env_file() {
  local tmp
  tmp="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
  declare -A written=()
  if [[ -f "$ENV_FILE" ]]; then
    local line key
    while IFS= read -r line || [[ -n "$line" ]]; do
      if [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)= ]]; then
        key="${BASH_REMATCH[1]}"
        if [[ -n "${UPDATES[$key]+x}" ]]; then
          printf '%s=%s\n' "$key" "${UPDATES[$key]}" >> "$tmp"
          written["$key"]=1
        else
          printf '%s\n' "$line" >> "$tmp"
        fi
      else
        printf '%s\n' "$line" >> "$tmp"
      fi
    done < "$ENV_FILE"
  fi
  local key
  for key in "${MANAGED_KEYS[@]}"; do
    if [[ -z "${written[$key]:-}" ]]; then
      printf '%s=%s\n' "$key" "${UPDATES[$key]}" >> "$tmp"
    fi
  done
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

declare -A UPDATES=(
  [SITE_HOST]="$SITE_HOST"
  [SITE_PORT]="$SITE_PORT"
  [SITE_SCHEME]="$SITE_SCHEME"
  [SITE_WS_SCHEME]="$SITE_WS_SCHEME"
  [SITE_BIND_IP]="$SITE_BIND_IP"
  [SITE_LAN_CIDR]="$SITE_LAN_CIDR"
  [CLOUD_API_URL]="$CLOUD_API_URL"
  [SITE_CODE]="$SITE_CODE"
  [SITE_API_TOKEN]="$SITE_API_TOKEN"
  [LICENSE_PUBLIC_KEY]="$LICENSE_PUBLIC_KEY"
  [LOCAL_APP_KEY]="$LOCAL_APP_KEY"
  [DB_DATABASE]="$DB_DATABASE"
  [DB_USERNAME]="$DB_USERNAME"
  [DB_PASSWORD]="$DB_PASSWORD"
  [REVERB_APP_ID]="$REVERB_APP_ID"
  [REVERB_APP_KEY]="$REVERB_APP_KEY"
  [REVERB_APP_SECRET]="$REVERB_APP_SECRET"
)

write_env_file
chmod 600 "$ENV_FILE"
msg "Konfigurasi ditulis ke deploy/local/.env (izin 600)."

cd "$REPO_ROOT"

compose() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

# ---- Build & jalankan service ----
msg "Build image dan menjalankan service (postgres, redis, local-app, local-nginx, local-queue, local-scheduler, local-reverb, youtube-search)..."
compose up -d --build --remove-orphans

# ---- Firewall LAN (allow TCP SITE_PORT hanya dari SITE_LAN_CIDR) ----
FIREWALL_SCRIPT="$SCRIPT_DIR/firewall.sh"
FIREWALL_STATUS="tidak dijalankan"
if [[ "$NO_FIREWALL" == "1" ]]; then
  msg "Melewati aturan firewall (--no-firewall)."
  FIREWALL_STATUS="dilewati (--no-firewall)"
elif [[ -f "$FIREWALL_SCRIPT" ]]; then
  msg "Mengatur firewall LAN (allow TCP ${SITE_PORT} hanya dari ${SITE_LAN_CIDR})..."
  fw_args=(--port "$SITE_PORT" --lan-cidr "$SITE_LAN_CIDR" --bind-ip "$SITE_BIND_IP")
  if [[ -n "$SITE_LAN_IFACE" ]]; then
    fw_args+=(--iface "$SITE_LAN_IFACE")
  fi
  if [[ "$NON_INTERACTIVE" == "1" || ! -t 0 ]]; then
    fw_args+=(--non-interactive)
  fi
  fw_log="$(mktemp)"
  set +e
  bash "$FIREWALL_SCRIPT" "${fw_args[@]}" 2>&1 | tee "$fw_log"
  fw_rc=${PIPESTATUS[0]}
  set -e
  FIREWALL_STATUS="$(sed -n 's/^FIREWALL_STATUS:[[:space:]]*//p' "$fw_log" | tail -n1)"
  rm -f "$fw_log"
  if [[ "$fw_rc" != "0" ]]; then
    echo "PERINGATAN: pengaturan firewall gagal (kode ${fw_rc}); periksa pesan di atas." >&2
    [[ -n "$FIREWALL_STATUS" ]] || FIREWALL_STATUS="gagal (kode ${fw_rc})"
  fi
  [[ -n "$FIREWALL_STATUS" ]] || FIREWALL_STATUS="selesai"
else
  echo "PERINGATAN: $FIREWALL_SCRIPT tidak ditemukan; aturan firewall dilewati." >&2
  FIREWALL_STATUS="dilewati (script firewall.sh tidak ditemukan)"
fi

wait_health() {
  local service="$1" timeout="${2:-180}"
  local start="$SECONDS" id status
  while (( SECONDS - start < timeout )); do
    id="$(compose ps -q "$service" 2>/dev/null || true)"
    if [[ -n "$id" ]]; then
      status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || true)"
      if [[ "$status" == "healthy" ]]; then
        echo "    - $service: healthy"
        return 0
      fi
    fi
    sleep 2
  done
  echo "ERROR: service '$service' tidak sehat dalam ${timeout} detik." >&2
  compose logs --tail=60 "$service" >&2 || true
  return 1
}

msg "Menunggu health service..."
wait_health postgres 120
wait_health redis 60
wait_health youtube-search 120
wait_health local-app 180

msg "Menjalankan migrasi database..."
compose exec -T local-app php artisan migrate --force

HEALTH_HOST="$SITE_BIND_IP"
if [[ "$HEALTH_HOST" == 127.* ]]; then
  HEALTH_HOST="127.0.0.1"
fi

http_health_code() {
  if command -v curl >/dev/null 2>&1; then
    curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://${HEALTH_HOST}:${SITE_PORT}/api/local/health" 2>/dev/null || true
  else
    compose exec -T local-app curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://local-nginx/api/local/health 2>/dev/null || true
  fi
}

msg "Menunggu API /api/local/health di ${HEALTH_HOST}:${SITE_PORT}..."
deadline=$(( SECONDS + 180 ))
http_code="000"
while (( SECONDS < deadline )); do
  http_code="$(http_health_code)"
  if [[ "$http_code" == "200" ]]; then
    break
  fi
  sleep 2
done
if [[ "$http_code" != "200" ]]; then
  echo "ERROR: /api/local/health belum mengembalikan 200 (kode terakhir: $http_code)." >&2
  compose logs --tail=40 local-app local-nginx >&2 || true
  exit 1
fi
echo "    - local-nginx /api/local/health: 200"

# ---- Owner pertama ----
owner_exists() {
  local count
  count="$(compose exec -T -e PGPASSWORD="$DB_PASSWORD" postgres \
    psql -U "$DB_USERNAME" -d "$DB_DATABASE" -tAc "select count(*) from users where role = 'owner'" 2>/dev/null \
    | tr -d '[:space:]' || true)"
  [[ "$count" =~ ^[0-9]+$ ]] && (( count > 0 ))
}

OWNER_CREATED_EMAIL=""
OWNER_GENERATED_PASSWORD=""
OWNER_UPDATED_EMAIL=""

if owner_exists; then
  if [[ -n "$OWNER_EMAIL_RAW" && -n "$OWNER_PASSWORD_RAW" ]]; then
    msg "Memperbarui akun owner..."
    if (( ${#OWNER_PASSWORD_RAW} < 8 )); then
      die "Password owner minimal 8 karakter."
    fi
    if [[ -n "$OWNER_NAME_RAW" ]]; then
      compose exec -T local-app php artisan local:create-owner \
        --email="$OWNER_EMAIL_RAW" --password="$OWNER_PASSWORD_RAW" --name="$OWNER_NAME_RAW"
    else
      compose exec -T local-app php artisan local:create-owner \
        --email="$OWNER_EMAIL_RAW" --password="$OWNER_PASSWORD_RAW"
    fi
    OWNER_UPDATED_EMAIL="$(trim "$OWNER_EMAIL_RAW")"
  elif [[ -n "$OWNER_EMAIL_RAW" || -n "$OWNER_PASSWORD_RAW" ]]; then
    die "Owner sudah ada. Sertakan --owner-email dan --owner-password sekaligus untuk mengganti password owner."
  else
    msg "Akun owner sudah ada; pembuatan owner dilewati."
  fi
else
  default_owner_email="owner@$(printf '%s' "$SITE_CODE" | tr '_' '-').local"
  owner_email="$(trim "$OWNER_EMAIL_RAW")"
  owner_name="$(trim "$OWNER_NAME_RAW")"
  owner_password="$OWNER_PASSWORD_RAW"

  if [[ "$INTERACTIVE" == "1" ]]; then
    if [[ -z "$owner_email" ]]; then
      read -r -p "Email owner [$default_owner_email]: " input || true
      owner_email="$(trim "${input:-$default_owner_email}")"
    fi
    if [[ -z "$owner_name" ]]; then
      read -r -p "Nama owner [Owner]: " input || true
      owner_name="$(trim "${input:-Owner}")"
    fi
    if [[ -z "$owner_password" ]]; then
      read -r -s -p "Password owner (kosongkan untuk dibuat otomatis): " input || true
      echo
      owner_password="$input"
    fi
  else
    owner_email="${owner_email:-$default_owner_email}"
    owner_name="${owner_name:-Owner}"
  fi

  if [[ -z "$owner_password" ]]; then
    owner_password="$(rand_alnum 24)"
    OWNER_GENERATED_PASSWORD="$owner_password"
    echo "    Password owner dibuat otomatis (akan ditampilkan sekali di ringkasan)."
  fi

  if (( ${#owner_password} < 8 || ${#owner_password} > 100 )); then
    die "Password owner harus 8-100 karakter."
  fi

  msg "Membuat akun owner pertama..."
  compose exec -T local-app php artisan local:create-owner \
    --name="$owner_name" --email="$owner_email" --password="$owner_password"
  OWNER_CREATED_EMAIL="$owner_email"
fi

# ---- Cek koneksi Cloud / lisensi ----
LICENSE_REFRESH_STATUS="dilewati (--skip-cloud-check)"
if [[ "$SKIP_CLOUD_CHECK" != "1" ]]; then
  msg "Menyegarkan lisensi dari Cloud..."
  if compose exec -T local-app php artisan license:refresh; then
    LICENSE_REFRESH_STATUS="berhasil"
  else
    LICENSE_REFRESH_STATUS="gagal (periksa CLOUD_API_URL, SITE_CODE, SITE_API_TOKEN, LICENSE_PUBLIC_KEY)"
    echo "PERINGATAN: license:refresh gagal. Periksa nilai Cloud di deploy/local/.env lalu jalankan:" >&2
    echo "  docker compose -f deploy/local/docker-compose.yml exec local-app php artisan license:refresh" >&2
  fi
fi

# ---- Ringkasan ----
protocol_url="${SITE_SCHEME}://${SITE_HOST}:${SITE_PORT}"
if [[ "$SITE_BIND_IP" == 127.* ]]; then
  access_host="127.0.0.1"
  access_label="lokal (tidak terbuka ke LAN)"
else
  access_host="$SITE_BIND_IP"
  access_label="LAN (hanya dari ${SITE_LAN_CIDR})"
fi
access_url="${SITE_SCHEME}://${access_host}:${SITE_PORT}"
echo
echo "=================================================================="
echo "Instalasi Local Server selesai."
echo "=================================================================="
echo "Akses ${access_label}:"
echo "Tablet:  ${access_url}/tablet/"
echo "Kasir:   ${access_url}/cashier/"
echo "Health:  ${access_url}/api/local/health"
echo "Pairing: ${access_url}/pair?code=<6-digit>"
if [[ "$SITE_HOST" != "$access_host" || "$SITE_SCHEME" != "http" ]]; then
  echo "SITE_HOST: ${protocol_url}/cashier/"
fi
echo
echo "Bind port: ${SITE_BIND_IP}:${SITE_PORT} -> local-nginx:80"
echo "LAN CIDR : ${SITE_LAN_CIDR}${SITE_LAN_IFACE:+ (interface ${SITE_LAN_IFACE})}"
echo "Firewall : ${FIREWALL_STATUS}"
echo
if [[ -n "$OWNER_CREATED_EMAIL" ]]; then
  echo "Akun owner (login Kasir):"
  echo "  Email : ${OWNER_CREATED_EMAIL}"
  if [[ -n "$OWNER_GENERATED_PASSWORD" ]]; then
    echo "  Password: ${OWNER_GENERATED_PASSWORD}  (ditampilkan sekali; simpan sekarang)"
  fi
elif [[ -n "$OWNER_UPDATED_EMAIL" ]]; then
  echo "Akun owner diperbarui: ${OWNER_UPDATED_EMAIL}"
else
  echo "Akun owner sudah ada; kredensial tidak diubah."
fi
echo
echo "Lisensi Cloud: ${LICENSE_REFRESH_STATUS}"
echo
echo "Langkah berikutnya:"
echo "  1. Tablet: buka ${access_url}/tablet/ (atau link /pair?code=...) lalu masukkan kode pairing dari menu Perangkat di Kasir."
echo "  2. Room Client: salin karaoke-room-<versi>.AppImage ke Mini PC ruangan, chmod +x, jalankan, lalu masukkan kode pairing yang sama."
echo "  3. Lisensi & sinkronisasi Cloud berjalan otomatis lewat local-scheduler (license:refresh tiap jam, cloud:sync tiap 5 menit)."
echo "     Cek manual: docker compose -f deploy/local/docker-compose.yml exec local-app php artisan license:refresh"
echo "                 docker compose -f deploy/local/docker-compose.yml exec local-app php artisan cloud:sync"
echo "  4. Operasional: docker compose -f deploy/local/docker-compose.yml ps | logs -f | down"
echo "     (down biasa tidak menghapus volume data; jangan tambahkan -v kecuali ingin reset total)."
echo


