#!/usr/bin/env bash
# Aturan firewall Local Server site: izinkan TCP SITE_PORT hanya dari SITE_LAN_CIDR.
# Dipanggil oleh deploy/local/install.sh; dapat juga dijalankan manual:
#   sudo ./deploy/local/firewall.sh --port 8080 --lan-cidr 192.168.1.0/24 --bind-ip 192.168.1.10
set -euo pipefail

SCRIPT_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
MARKER="karaoke-site"
CHAIN="KARAOKE-SITE"
STATE_DIR="${KARAOKE_SITE_STATE_DIR:-/var/lib/karaoke-site}"
FIREWALLD_STATE_FILE="$STATE_DIR/firewalld-rules"

PORT=""
LAN_CIDR=""
BIND_IP=""
IFACE=""
NON_INTERACTIVE=0
NO_FIREWALL=0

usage() {
  cat <<'USAGE'
Aturan firewall Local Server Karaoke KiosK (ufw/firewalld + lapisan DOCKER-USER).

Pemakaian:
  sudo ./deploy/local/firewall.sh --port <port> --lan-cidr <cidr> [opsi]

Opsi:
  --port <port>        Port TCP situs (wajib, 1-65535)
  --lan-cidr <cidr>    CIDR subnet LAN yang boleh akses (wajib, mis. 192.168.1.0/24)
  --bind-ip <ipv4>     IP LAN host (informasi/log; opsional)
  --iface <iface>      Interface LAN untuk aturan ufw `in on <iface>` (opsional)
  --non-interactive    Jangan memicu prompt sudo; lewati dengan peringatan bila perlu
  --no-firewall        Lewati seluruh langkah firewall
  -h, --help           Tampilkan bantuan ini

Aturan yang dipasang:
  - ufw/firewalld aktif: allow TCP SITE_PORT hanya dari SITE_LAN_CIDR (idempotent,
    rule lama bertanda dibersihkan saat port/CIDR berubah; firewall tidak
    diaktifkan/dimatikan paksa dan aturan SSH tidak disentuh).
  - iptables DOCKER-USER: chain KARAOKE-SITE dibangun ulang tiap run untuk
    meng-allow sumber SITE_LAN_CIDR pada original dst port SITE_PORT dan
    men-DROP sumber lain untuk port itu.
USAGE
}

die() {
  echo "ERROR: $*" >&2
  exit 1
}

info() {
  echo "[firewall] $*"
}

warn() {
  echo "[firewall] PERINGATAN: $*" >&2
}

finish() {
  echo "FIREWALL_STATUS: $1"
  exit 0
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

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)
      [[ $# -ge 2 ]] || die "Opsi --port membutuhkan nilai."
      PORT="$2"
      shift 2
      ;;
    --port=*) PORT="${1#*=}"; shift ;;
    --lan-cidr)
      [[ $# -ge 2 ]] || die "Opsi --lan-cidr membutuhkan nilai."
      LAN_CIDR="$2"
      shift 2
      ;;
    --lan-cidr=*) LAN_CIDR="${1#*=}"; shift ;;
    --bind-ip)
      [[ $# -ge 2 ]] || die "Opsi --bind-ip membutuhkan nilai."
      BIND_IP="$2"
      shift 2
      ;;
    --bind-ip=*) BIND_IP="${1#*=}"; shift ;;
    --iface)
      [[ $# -ge 2 ]] || die "Opsi --iface membutuhkan nilai."
      IFACE="$2"
      shift 2
      ;;
    --iface=*) IFACE="${1#*=}"; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --no-firewall) NO_FIREWALL=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Opsi tidak dikenal: $1 (gunakan --help)" ;;
  esac
done

[[ "$PORT" =~ ^[0-9]+$ ]] || die "--port wajib diisi angka 1-65535."
PORT_NUM=$((10#$PORT))
(( PORT_NUM >= 1 && PORT_NUM <= 65535 )) || die "--port harus angka 1-65535."
PORT="$PORT_NUM"

[[ -n "$LAN_CIDR" ]] || die "--lan-cidr wajib diisi (mis. 192.168.1.0/24)."
LAN_CIDR="$(normalize_cidr "$LAN_CIDR")" || die "--lan-cidr tidak valid; gunakan CIDR IPv4, mis. 192.168.1.0/24."
if [[ -n "$BIND_IP" ]]; then
  is_ipv4 "$BIND_IP" || die "--bind-ip tidak valid: '$BIND_IP'."
fi

if [[ "$NO_FIREWALL" == "1" ]]; then
  info "Langkah firewall dilewati (--no-firewall)."
  finish "dilewati (--no-firewall)"
fi

manual_cmd() {
  local cmd="sudo bash '${SCRIPT_PATH}' --port ${PORT} --lan-cidr ${LAN_CIDR}"
  if [[ -n "$BIND_IP" ]]; then
    cmd+=" --bind-ip ${BIND_IP}"
  fi
  if [[ -n "$IFACE" ]]; then
    cmd+=" --iface ${IFACE}"
  fi
  printf '%s' "$cmd"
}

PRIV=()
if [[ "${EUID:-$(id -u)}" -eq 0 ]]; then
  PRIV_MODE="root"
else
  if ! command -v sudo >/dev/null 2>&1; then
    warn "Bukan root dan sudo tidak tersedia; aturan firewall dilewati."
    echo "  Jalankan sebagai root: ${manual_cmd#sudo }" >&2
    finish "dilewati (bukan root, sudo tidak ada)"
  elif sudo -n true >/dev/null 2>&1; then
    PRIV=(sudo -n)
    PRIV_MODE="sudo (NOPASSWD)"
  elif [[ "$NON_INTERACTIVE" != "1" && -t 0 ]]; then
    info "Butuh hak root untuk aturan firewall; sudo akan meminta password..."
    if ! sudo -v; then
      warn "sudo gagal atau dibatalkan; aturan firewall dilewati."
      echo "  Perintah manual: $(manual_cmd)" >&2
      finish "dilewati (sudo gagal)"
    fi
    PRIV=(sudo)
    PRIV_MODE="sudo (interaktif)"
  else
    warn "Butuh root/sudo untuk aturan firewall, tetapi mode non-interaktif tanpa sudo NOPASSWD."
    echo "  Aturan firewall dilewati; jalankan manual:" >&2
    echo "    $(manual_cmd)" >&2
    finish "dilewati (butuh sudo; jalankan perintah manual)"
  fi
fi

run_priv() {
  if (( ${#PRIV[@]} > 0 )); then
    "${PRIV[@]}" "$@"
  else
    "$@"
  fi
}

UFW_PRESENT=0
UFW_ACTIVE=0
FIREWALLD_PRESENT=0
FIREWALLD_ACTIVE=0
DOCKER_USER_OK=0
STATUS_PARTS=()

if command -v ufw >/dev/null 2>&1; then
  UFW_PRESENT=1
  if run_priv ufw status 2>/dev/null | grep -qi '^Status: active'; then
    UFW_ACTIVE=1
  fi
fi
if command -v firewall-cmd >/dev/null 2>&1; then
  FIREWALLD_PRESENT=1
  if [[ "$(run_priv firewall-cmd --state 2>/dev/null || true)" == "running" ]]; then
    FIREWALLD_ACTIVE=1
  fi
fi

apply_ufw() {
  info "ufw aktif: mengizinkan TCP ${PORT} hanya dari ${LAN_CIDR}${IFACE:+ (in on ${IFACE})}."
  local numbered nums n
  local -a args
  numbered="$(run_priv ufw status numbered 2>/dev/null || true)"
  nums="$(printf '%s\n' "$numbered" \
    | grep -F "$MARKER" \
    | sed -n 's/^\[[[:space:]]*\([0-9][0-9]*\)\].*/\1/p' \
    | sort -rn || true)"
  if [[ -n "$nums" ]]; then
    while IFS= read -r n; do
      [[ -n "$n" ]] || continue
      info "ufw: menghapus rule lama bertanda '${MARKER}' nomor ${n}."
      run_priv ufw --force delete "$n" >/dev/null
    done <<< "$nums"
  fi
  args=(allow)
  if [[ -n "$IFACE" ]]; then
    args+=(in on "$IFACE")
  fi
  args+=(from "$LAN_CIDR" to any port "$PORT" proto tcp comment "$MARKER")
  run_priv ufw "${args[@]}" >/dev/null
  info "ufw: rule allow TCP ${PORT} dari ${LAN_CIDR} dipasang."
}

apply_firewalld() {
  local rule="rule family=\"ipv4\" source address=\"${LAN_CIDR}\" port port=\"${PORT}\" protocol=\"tcp\" accept"
  local old_rules="" line perm_has=0 run_has=0
  old_rules="$(run_priv cat "$FIREWALLD_STATE_FILE" 2>/dev/null || true)"
  if run_priv firewall-cmd --permanent --query-rich-rule="$rule" >/dev/null 2>&1; then
    perm_has=1
  fi
  if run_priv firewall-cmd --query-rich-rule="$rule" >/dev/null 2>&1; then
    run_has=1
  fi
  if [[ "$old_rules" == "$rule" && "$perm_has" == "1" && "$run_has" == "1" ]]; then
    info "firewalld: rule TCP ${PORT} dari ${LAN_CIDR} sudah terpasang (tidak berubah)."
    return 0
  fi
  if [[ -n "$old_rules" ]]; then
    while IFS= read -r line; do
      [[ -n "$line" ]] || continue
      info "firewalld: menghapus rule lama: ${line}"
      run_priv firewall-cmd --permanent --remove-rich-rule="$line" >/dev/null 2>&1 || true
      run_priv firewall-cmd --remove-rich-rule="$line" >/dev/null 2>&1 || true
    done <<< "$old_rules"
  fi
  run_priv firewall-cmd --permanent --add-rich-rule="$rule" >/dev/null
  run_priv firewall-cmd --add-rich-rule="$rule" >/dev/null
  run_priv mkdir -p "$STATE_DIR"
  printf '%s\n' "$rule" | run_priv tee "$FIREWALLD_STATE_FILE" >/dev/null
  info "firewalld: rule rich (runtime + permanent) untuk TCP ${PORT} dari ${LAN_CIDR} dipasang."
}

apply_docker_user() {
  if ! command -v iptables >/dev/null 2>&1; then
    warn "iptables tidak ditemukan; lapisan DOCKER-USER tidak dapat dipasang."
    return 0
  fi
  if ! run_priv iptables -L DOCKER-USER -n >/dev/null 2>&1; then
    warn "Chain DOCKER-USER tidak ada di iptables; port yang dipublish Docker TIDAK terlindungi lapisan DOCKER-USER. Pastikan Docker memakai iptables dan chain DOCKER-USER tersedia, lalu jalankan ulang."
    return 0
  fi
  if ! run_priv iptables -L "$CHAIN" -n >/dev/null 2>&1; then
    run_priv iptables -N "$CHAIN"
  fi
  run_priv iptables -F "$CHAIN"
  run_priv iptables -A "$CHAIN" -p tcp -m conntrack --ctstate NEW --ctdir ORIGINAL --ctorigdstport "$PORT" -s "$LAN_CIDR" -j RETURN
  run_priv iptables -A "$CHAIN" -p tcp -m conntrack --ctstate NEW --ctdir ORIGINAL --ctorigdstport "$PORT" -j DROP
  run_priv iptables -A "$CHAIN" -j RETURN
  if ! run_priv iptables -C DOCKER-USER -j "$CHAIN" >/dev/null 2>&1; then
    run_priv iptables -I DOCKER-USER 1 -j "$CHAIN"
  fi
  DOCKER_USER_OK=1
  info "DOCKER-USER: chain ${CHAIN} dibangun ulang (allow ${LAN_CIDR} -> TCP ${PORT}, DROP sumber lain, rule lama dibersihkan)."
}

if [[ -n "$BIND_IP" || -n "$IFACE" ]]; then
  info "Target: port TCP ${PORT}, LAN ${LAN_CIDR}${BIND_IP:+, bind ${BIND_IP}}${IFACE:+, iface ${IFACE}}; mode ${PRIV_MODE}."
else
  info "Target: port TCP ${PORT}, LAN ${LAN_CIDR}; mode ${PRIV_MODE}."
fi

if (( UFW_ACTIVE )); then
  apply_ufw
  STATUS_PARTS+=("ufw=ok")
fi
if (( FIREWALLD_ACTIVE )); then
  apply_firewalld
  STATUS_PARTS+=("firewalld=ok")
fi
if (( ! UFW_ACTIVE && ! FIREWALLD_ACTIVE )); then
  if (( UFW_PRESENT || FIREWALLD_PRESENT )); then
    warn "Tidak ada firewall host yang aktif (ufw/firewalld terpasang tetapi tidak aktif); firewall tidak diaktifkan otomatis."
  else
    warn "Tidak ada ufw/firewalld terdeteksi; firewall host tidak diatur otomatis."
  fi
  STATUS_PARTS+=("host=tidak ada yang aktif")
fi

apply_docker_user
if (( DOCKER_USER_OK )); then
  STATUS_PARTS+=("DOCKER-USER=ok")
else
  STATUS_PARTS+=("DOCKER-USER=peringatan")
fi

status_str=""
for part in "${STATUS_PARTS[@]}"; do
  [[ -n "$status_str" ]] && status_str+=", "
  status_str+="$part"
done
finish "$status_str"
