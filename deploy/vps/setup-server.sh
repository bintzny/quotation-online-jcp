#!/bin/sh
# One-time preparation of a fresh Ubuntu 24.04 VPS (docs/deploy.md, step 2). Run as root:
#   sh setup-server.sh
# Safe to run again. It does NOT change SSH settings (a mistake there locks you out): do that by hand.
set -eu
[ "$(id -u)" = "0" ] || { echo "run as root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== system updates, firewall, automatic security updates"
apt-get update
apt-get -y upgrade
apt-get install -y --no-install-recommends ca-certificates curl git ufw fail2ban unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== swap (4 GB) so building the app image cannot run out of memory"
if ! swapon --show | grep -q .; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== firewall: only SSH, HTTP and HTTPS"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "== Docker (official packages)"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "== folders"
mkdir -p /opt/quotation /var/backups/quotation
chmod 700 /var/backups/quotation

echo
echo "Done. Next: clone the repository into /opt/quotation (docs/deploy.md, step 3)."
docker --version
docker compose version
